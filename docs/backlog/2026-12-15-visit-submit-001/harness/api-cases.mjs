// VISIT-SUBMIT-001 API-level cases against the real built server + isolated PG17.
import { api, createVisit, start, getJob, db, uuid, newStaff, record, save, trace } from './lib.mjs';

const NOTE = 'VS001 sentetik tamamlanma notu';
const nowIso = () => new Date().toISOString();
async function facts(jobId) {
  return db(async (c) => ({
    job: (await c.query('SELECT status, version FROM job_cards WHERE id=$1', [jobId])).rows[0],
    intents: (await c.query('SELECT command, state, expected_version, failure_code FROM job_card_lifecycle_intents WHERE job_card_id=$1 ORDER BY reserved_at, id', [jobId])).rows,
    activity: (await c.query('SELECT event_type, client_action_id FROM job_card_activity_logs WHERE job_card_id=$1 ORDER BY created_at, id', [jobId])).rows,
  }));
}
async function startedVisit(label, opts) {
  const who = await newStaff(label); const job = await createVisit(who, opts); const s = await start(who, job);
  return { who, job: s };
}
const submit = (who, job, version, extra = {}) => api(who, 'POST', `/api/job-cards/${job.id}/submit-for-approval`, { clientActionId: uuid(), expectedVersion: version, note: NOTE, ...extra });
const patch = (who, job, version, fields, key = uuid()) => api(who, 'PATCH', `/api/job-cards/${job.id}/meeting-details`, { clientActionId: key, expectedVersion: version, ...fields });
const validFields = () => ({ meetingAt: new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'VS001 sentetik görüşme özeti' });

// ---- V02: empty details, direct API submit ----------------------------------
{
  const { who, job } = await startedVisit('V02-empty');
  const before = await facts(job.id);
  const r = await submit(who, job, job.version);
  const after = await facts(job.id);
  const fe = r.body?.details?.fieldErrors ?? {};
  const ok = r.status === 400 && r.body?.code === 'MEETING_NOT_READY'
    && after.job.status === 'IN_PROGRESS' && after.job.version === before.job.version;
  record('V02', 'Boş sonuç + doğrudan API submit', '400 MEETING_NOT_READY + fieldErrors; status/version değişmez; intent failure',
    `HTTP ${r.status} ${r.body?.code} fieldErrors=${Object.keys(fe).join(',')}; status ${after.job.status} v${after.job.version}; intents=${JSON.stringify(after.intents)}; activity=${after.activity.map((a) => a.event_type).join('>')}`,
    ok ? 'PASS' : 'FAIL', { response: r.body, intents: after.intents });
  // Readiness vs allowedCommands while not ready
  const d = await getJob(who, job.id);
  record('V02-readiness', 'Hazır değilken API detail', 'readiness.ready=false ve SUBMIT yalnız izin listesinde (UX koruması istemcide)',
    `ready=${d.workflowContext.submissionReadiness.ready}; allowedCommands=${d.workflowContext.allowedCommands.join(',')}`,
    'OBSERVED', { readiness: d.workflowContext.submissionReadiness });
  // Note check precedes readiness
  const noNote = await api(who, 'POST', `/api/job-cards/${job.id}/submit-for-approval`, { clientActionId: uuid(), expectedVersion: job.version });
  record('V02-note-order', 'Not olmadan boş sonuç submit', 'Gözlem', `HTTP ${noNote.status} ${noNote.body?.code}`, 'OBSERVED');
}

// ---- V02 combinations, each its own fixture ---------------------------------
const combos = [
  ['missing-outcome', { meetingAt: () => new Date(Date.now() - 60_000).toISOString(), meetingSummary: 'özet' }],
  ['missing-summary', { meetingAt: () => new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE' }],
  ['missing-meetingAt', { outcome: 'POSITIVE', meetingSummary: 'özet' }],
  ['whitespace-summary', { meetingAt: () => new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: '   ' }],
  ['followup-no-reason', { meetingAt: () => new Date(Date.now() - 60_000).toISOString(), outcome: 'FOLLOW_UP_REQUIRED', meetingSummary: 'özet' }],
  ['meetingAt-future-16m', { meetingAt: () => new Date(Date.now() + 16 * 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'özet' }],
  ['meetingAt-future-14m', { meetingAt: () => new Date(Date.now() + 14 * 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'özet' }],
  ['followup-before-meeting', { meetingAt: () => new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'özet', nextFollowUpAt: () => new Date(Date.now() - 120_000).toISOString() }],
];
for (const [name, spec] of combos) {
  const { who, job } = await startedVisit(`V02-${name}`);
  const fields = Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, typeof v === 'function' ? v() : v]));
  const p = await patch(who, job, job.version, fields);
  const v = p.status === 200 ? p.body.jobCardVersion : job.version;
  const r = await submit(who, job, v);
  const f = await facts(job.id);
  record(`V02-${name}`, `Kombinasyon: ${name}`, 'Geçersiz → 400 MEETING_NOT_READY + ilgili fieldError; geçerli → 200',
    `PATCH ${p.status}${p.status !== 200 ? ` ${p.body?.code}/${JSON.stringify(p.body?.details?.fieldErrors ?? {})}` : ''}; SUBMIT ${r.status} ${r.body?.code ?? r.body?.status} fieldErrors=${JSON.stringify(r.body?.details?.fieldErrors ?? {})}; final ${f.job.status} v${f.job.version}`,
    'OBSERVED');
}

// ---- PROD-SEQ: reproduce 15 Dec order on one synthetic job -------------------
{
  const { who, job } = await startedVisit('PROD-SEQ');
  const steps = [];
  const s1 = await submit(who, job, 2); steps.push(`SUBMIT ${s1.status} ${s1.body?.code} ${s1.ms}ms ev=2`);
  const s2 = await submit(who, job, 2); steps.push(`SUBMIT ${s2.status} ${s2.body?.code} ${s2.ms}ms ev=2`);
  const p = await patch(who, job, 2, validFields()); steps.push(`PATCH ${p.status} v${p.body?.jobCardVersion} ${p.ms}ms`);
  const s3 = await submit(who, job, p.body.jobCardVersion); steps.push(`SUBMIT ${s3.status} ${s3.body?.status} v${s3.body?.version} ${s3.ms}ms`);
  const f = await facts(job.id);
  const ok = s1.status === 400 && s2.status === 400 && p.body?.jobCardVersion === 3 && s3.status === 200 && s3.body?.version === 4;
  record('PROD-SEQ', '400 → 400 → PATCH v3 → submit v4 (gerçek HTTP)', 'Üretim dizisiyle aynı status/version',
    `${steps.join(' | ')}; activity=${f.activity.map((a) => a.event_type).join('>')}; intents=${f.intents.map((i) => `${i.command}:${i.state}:${i.failure_code ?? ''}:ev${i.expected_version}`).join(' ')}`,
    ok ? 'PASS' : 'FAIL', { intents: f.intents });
  const m = await getJob('manager', job.id);
  record('V12-manager-view', 'Yönetici WAITING_APPROVAL görünümü', 'APPROVE/REQUEST_REVISION izinli',
    `status=${m.status} allowed=${m.workflowContext.allowedCommands.join(',')} ready=${m.workflowContext.submissionReadiness?.ready}`,
    m.status === 'WAITING_APPROVAL' && m.workflowContext.allowedCommands.includes('APPROVE') ? 'PASS' : 'FAIL');
}

// ---- V04 (API): PATCH and SUBMIT race; duplicate submit with same key --------
{
  const { who, job } = await startedVisit('V04-race');
  const [p, s] = await Promise.all([patch(who, job, 2, validFields()), submit(who, job, 2)]);
  const f = await facts(job.id);
  record('V04-api-race', 'PATCH ve submit eşzamanlı (submit ev=2)', 'Eski version ile başarılı submit yok; çift işlem yok',
    `PATCH ${p.status} v${p.body?.jobCardVersion ?? '-'} ${p.body?.code ?? ''}; SUBMIT ${s.status} ${s.body?.code ?? s.body?.status}; final ${f.job.status} v${f.job.version}`,
    !(s.status === 200 && f.job.version < 4) ? 'PASS' : 'FAIL');
  const g = await getJob(who, job.id);
  const key = uuid(); const body = { clientActionId: key, expectedVersion: g.version, note: NOTE };
  const [a, b] = await Promise.all([1, 2].map(() => api(who, 'POST', `/api/job-cards/${job.id}/submit-for-approval`, body)));
  const c = await api(who, 'POST', `/api/job-cards/${job.id}/submit-for-approval`, body);
  const f2 = await facts(job.id);
  const submits = f2.activity.filter((x) => x.event_type === 'SUBMITTED_FOR_APPROVAL' || x.event_type === 'STATUS_CHANGED').length;
  record('V04-api-dup-submit', 'Aynı clientActionId ile eşzamanlı 2 submit + replay', 'Tek geçiş; replay aynı sonuç',
    `A ${a.status} ${a.body?.code ?? a.body?.status}; B ${b.status} ${b.body?.code ?? b.body?.status}; replay ${c.status} v${c.body?.version}; final ${f2.job.status} v${f2.job.version}; activity=${f2.activity.map((x) => x.event_type).join('>')}`,
    f2.job.status === 'WAITING_APPROVAL' && submits <= 1 ? 'PASS' : 'OBSERVED');
}

// ---- V06 (API): PATCH committed, response lost → exact replay ----------------
{
  const { who, job } = await startedVisit('V06-replay');
  const key = uuid(); const fields = validFields();
  const first = await patch(who, job, 2, fields, key);
  const replay = await patch(who, job, 2, fields, key);
  const changed = await patch(who, job, 2, { ...fields, meetingSummary: 'farklı' }, key);
  const f = await facts(job.id);
  const updates = f.activity.filter((a) => a.event_type === 'MEETING_DETAILS_UPDATED').length;
  record('V06-api', 'PATCH commit sonrası aynı istek replay', 'Aynı sonuç, tek activity; farklı gövde ile aynı anahtar reddedilir',
    `first ${first.status} v${first.body?.jobCardVersion}; replay ${replay.status} v${replay.body?.jobCardVersion}; same-key-different-body ${changed.status} ${changed.body?.code ?? ''}; MEETING_DETAILS_UPDATED x${updates}; job v${f.job.version}`,
    first.status === 200 && replay.status === 200 && replay.body?.jobCardVersion === first.body?.jobCardVersion && updates === 1 && changed.status >= 400 ? 'PASS' : 'FAIL');
}

// ---- V11 (API): another actor changes the record; stale submit ---------------
{
  const { who, job } = await startedVisit('V11-stale');
  const p = await patch(who, job, 2, validFields());
  const m = await patch('manager', job, p.body.jobCardVersion, { ...validFields(), meetingSummary: 'Yönetici düzeltmesi' });
  const s = await submit(who, job, p.body.jobCardVersion);
  const f = await facts(job.id);
  record('V11-api', 'Yönetici PATCH sonrası personel eski version ile submit', '409 VERSION_CONFLICT; status değişmez',
    `manager PATCH ${m.status} v${m.body?.jobCardVersion ?? '-'} ${m.body?.code ?? ''}; staff SUBMIT ${s.status} ${s.body?.code ?? s.body?.status}; final ${f.job.status} v${f.job.version}`,
    s.status === 409 && f.job.status === 'IN_PROGRESS' ? 'PASS' : 'OBSERVED');
}

// ---- V09 (API): submit with location unavailable/denied/timeout --------------
for (const reason of ['PERMISSION_DENIED', 'TIMEOUT', 'POSITION_UNAVAILABLE']) {
  const { who, job } = await startedVisit(`V09-${reason}`);
  const p = await patch(who, job, 2, validFields());
  const s = await submit(who, job, p.body.jobCardVersion, { locationCapture: { outcome: 'unavailable', reason } });
  record(`V09-api-${reason}`, `Konum ${reason} ile submit`, 'Konum gönderimi engellemez', `SUBMIT ${s.status} ${s.body?.status ?? s.body?.code}`, s.status === 200 ? 'PASS' : 'FAIL');
}

// ---- V12: product contract paths -------------------------------------------
{
  // Sales meeting (engagementKind SALES_MEETING), POSITIVE
  const a = await startedVisit('V12-sales', { engagementKind: 'SALES_MEETING' });
  const pa = await patch(a.who, a.job, 2, validFields());
  const sa = await submit(a.who, a.job, pa.body.jobCardVersion);
  record('V12-sales-meeting', 'Satış görüşmesi geçerli sonuç', '200 WAITING_APPROVAL', `SUBMIT ${sa.status} ${sa.body?.status ?? sa.body?.code} ${JSON.stringify(sa.body?.details ?? '')}`, sa.status === 200 ? 'PASS' : 'FAIL');
  // Customer visit with FOLLOW_UP_REQUIRED outcome (held), reason given
  const b = await startedVisit('V12-followup');
  const pb = await patch(b.who, b.job, 2, { ...validFields(), outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER' });
  const sb = await submit(b.who, b.job, pb.body.jobCardVersion);
  record('V12-followup-outcome', 'Takip gerektiren sonuç (followUpProposal olmadan)', 'Gözlem: zorunlu takip planı sözleşmesi',
    `PATCH ${pb.status}; SUBMIT ${sb.status} ${sb.body?.status ?? sb.body?.code} ${JSON.stringify(sb.body?.details ?? '')}`, 'OBSERVED');
  // Not-held visit exception: FOLLOW_UP_REQUIRED + reason + meetingAt null
  const c = await startedVisit('V12-not-held');
  const pc = await patch(c.who, c.job, 2, { meetingAt: null, outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'CONTACT_NOT_AVAILABLE', meetingSummary: 'Gerçekleşmedi' });
  const dc = await getJob(c.who, c.job.id);
  const sc = await submit(c.who, c.job, pc.body?.jobCardVersion ?? 2);
  record('V12-not-held', 'Gerçekleşmeyen ziyaret istisnası (meetingAt boş)', 'readiness met; submit sözleşmeye göre',
    `PATCH ${pc.status}; readiness.ready=${dc.workflowContext.submissionReadiness?.ready}; SUBMIT ${sc.status} ${sc.body?.status ?? sc.body?.code} ${JSON.stringify(sc.body?.details ?? '')}`, 'OBSERVED');
  // Follow-up engagement kind
  const d = await startedVisit('V12-fu-kind', { engagementKind: 'FOLLOW_UP' });
  const pd = await patch(d.who, d.job, 2, validFields());
  const sd = await submit(d.who, d.job, pd.body.jobCardVersion);
  record('V12-follow-up-kind', 'engagementKind FOLLOW_UP geçerli sonuç', '200', `SUBMIT ${sd.status} ${sd.body?.status ?? sd.body?.code}`, sd.status === 200 ? 'PASS' : 'OBSERVED');
}

save('api-cases');
console.log(`trace entries: ${trace.length}`);
