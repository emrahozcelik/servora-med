// V08: real wall clock. Four fixtures started together; each saves a valid result and submits at its offset.
import { api, createVisit, start, newStaff, uuid, record, save } from './lib.mjs';
const offsets = [30, 60, 299, 301];
const fixtures = [];
for (const o of offsets) { const who = await newStaff(`V08-${o}`); const job = await createVisit(who); fixtures.push({ o, who, job }); }
const t0 = Date.now();
for (const f of fixtures) { f.started = await start(f.who, f.job); f.startedAt = Date.now(); }
await Promise.all(fixtures.map(async (f) => {
  await new Promise((r) => setTimeout(r, Math.max(0, f.startedAt + f.o * 1000 - Date.now())));
  const elapsed = (Date.now() - f.startedAt) / 1000;
  const p = await api(f.who, 'PATCH', `/api/job-cards/${f.job.id}/meeting-details`, { clientActionId: uuid(), expectedVersion: f.started.version, meetingAt: new Date().toISOString(), outcome: 'POSITIVE', meetingSummary: 'VS001 V08 sentetik özet' });
  const s = await api(f.who, 'POST', `/api/job-cards/${f.job.id}/submit-for-approval`, { clientActionId: uuid(), expectedVersion: p.body.jobCardVersion, note: 'VS001 V08' });
  record(`V08-${f.o}s`, `START'tan ${f.o} sn sonra kaydet+submit (gerçek saat)`, 'Geçerli sonuçla başarılı; minimum süre yok', `elapsed=${elapsed.toFixed(1)}s PATCH ${p.status} SUBMIT ${s.status} ${s.body?.status ?? s.body?.code}`, s.status === 200 ? 'PASS' : 'FAIL');
}));
console.log(`total ${(Date.now() - t0) / 1000}s`);
save('v08');
