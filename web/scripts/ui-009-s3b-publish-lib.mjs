/**
 * UI-009 S3-B — pure helpers for ui-009-s3b-publish-manifest.mjs.
 * Kept free of file and process side effects so ui-009-s3b-publish-lib.test.mjs
 * can exercise them with synthetic matrices and cases.
 */

export const VIEWPORTS = ['390x844', '1440x960'];
const ROLE_LETTER = { ADMIN: 'A', MANAGER: 'M', STAFF: 'S', OPERATOR: 'O' };
export const SURFACE_STATES = ['open', 'validation-error', 'pending', 'server-error', 'rejected', 'dismissed'];

/** Matrix state name -> harness state names that capture it. */
const ROUTE_STATE_ALIASES = {
  populated: (s) => s === 'populated' || ['in-progress', 'waiting-approval', 'revision-requested', 'completed'].includes(s),
  empty: (s) => s === 'empty' || s === 'empty-period',
  'empty-period': (s) => s === 'empty-period' || s === 'empty',
  loading: (s) => s === 'loading',
  error: (s) => s === 'error',
  'record-not-found': (s) => s === 'record-not-found',
  'filter-active': (s) => s === 'filter-active' || s.startsWith('view-'),
  initial: (s) => s === 'initial' || s === 'open',
  'validation-error': (s) => s.startsWith('validation-error'),
  'submit-pending': (s) => s === 'submit-pending' || s === 'pending',
  'server-error': (s) => s === 'server-error',
  saving: (s) => s === 'saving' || s === 'submit-pending' || s === 'pending',
  denied: (s) => s === 'denied',
  'capability-off': (s) => s === 'capability-off',
  'action-pending': (s) => s === 'action-pending',
  'decision-pending': (s) => s === 'decision-pending',
};

/**
 * Route states a page action produces. A route row may meet them with a
 * CAPTURED pending case of a surface on the same route and role. A surface
 * that is not shown to the role never meets them: only the route row's own
 * NOT_APPLICABLE_FOR_HARNESS record for that state does.
 */
const SURFACE_BACKED = new Set(['action-pending', 'decision-pending', 'saving']);
const isPendingState = (s) => s === 'pending' || s.endsWith('-pending');

/** Page forms captured through their route rows; status comes from those role rows. */
export const COVERED_BY_ROUTE = { F02: 'R20', F03: 'R21', F12: 'R27' };

const surfaceStateMatches = (required, state) => state === required
  || state.endsWith(`-${required}`) || state.startsWith(`${required}-`);
const belongsTo = (record, rowId) => record.row === rowId || record.row.startsWith(`${rowId}-`);

/** Newest run wins per case id; each case keeps the id of the run that holds it. */
export function latestCases(runs) {
  const byCase = new Map();
  const ordered = [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const run of ordered) for (const record of run.cases) byCase.set(record.caseId, { ...record, runId: run.id });
  return [...byCase.values()];
}

export function routeRequirement(cells) {
  // ID | Route | Screen | Role | Type | States | Patterns | Priority | Viewports | Capability | Runners | Evidence | Status
  const [id, , , role, type, states, , priority, , capability] = cells;
  const roles = role.split(',').map((value) => value.trim().split(' ')[0]);
  const roleRows = roles.length > 1 ? roles.map((value) => `${id}-${ROLE_LETTER[value]}`) : [id];
  const names = type === 'denied' ? ['denied'] : states.split(' · ').map((value) => value.trim());
  if (capability && capability !== '—') names.push('capability-off');
  return {
    kind: 'route',
    id,
    high: priority === 'High',
    roleRows,
    required: names.map((name) => ({ name, match: ROUTE_STATE_ALIASES[name] ?? ((s) => s === name) })),
  };
}

export function surfaceRequirement(cells) {
  // ID | Surface | Owner | Host | Kind | Opened by | Roles | Patterns | Priority | Runner | Evidence | Status
  const [id, , , , , , roles, , priority] = cells;
  const letters = roles.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter((value) => /^[AMSO]$/.test(value));
  return {
    kind: 'surface',
    id,
    high: priority === 'High',
    letters,
    roleRows: letters.map((letter) => `${id}-${letter}`),
    required: SURFACE_STATES.map((name) => ({ name, match: (s) => surfaceStateMatches(name, s) })),
  };
}

/** Returns the missing items of one requirement against the published cases. */
export function missingFor(requirement, all) {
  const missing = [];
  const label = (name, caseRow, extra) => `${name}${requirement.roleRows.length > 1 ? `[${caseRow}]` : ''}@${extra}`;
  for (const caseRow of requirement.roleRows) {
    const rowCases = all.filter((record) => belongsTo(record, caseRow));
    const roleNotShown = requirement.kind === 'surface' && rowCases.some((record) => record.state === 'surface-not-shown'
      && record.status === 'NOT_APPLICABLE_FOR_HARNESS');
    if (roleNotShown) continue;
    for (const state of requirement.required) {
      for (const viewport of VIEWPORTS) {
        const own = rowCases.some((record) => state.match(record.state) && record.status !== 'BLOCKED'
          && (record.status === 'NOT_APPLICABLE_FOR_HARNESS' || record.viewport === viewport));
        if (own) continue;
        if (requirement.kind === 'route' && SURFACE_BACKED.has(state.name)) {
          const routes = new Set(rowCases.map((record) => record.route));
          const roles = new Set(rowCases.map((record) => record.role));
          const backed = all.some((record) => record.row.startsWith('F') && record.status === 'CAPTURED'
            && routes.has(record.route) && roles.has(record.role)
            && isPendingState(record.state) && record.viewport === viewport);
          if (backed) continue;
        }
        missing.push(label(state.name, caseRow, viewport.split('x')[0]));
      }
    }
    if (requirement.high) {
      const captured = rowCases.filter((record) => record.status === 'CAPTURED');
      // Routes: any state; surfaces: the open state, where the overlay is on screen.
      const relevant = requirement.kind === 'surface'
        ? captured.filter((record) => surfaceStateMatches('open', record.state) || record.state.startsWith('open'))
        : captured;
      if (!relevant.some((record) => record.viewport === '320x800')) missing.push(label('reflow', caseRow, '320'));
      if (!relevant.some((record) => record.state.includes('text200'))) missing.push(label('text200', caseRow, '390'));
    }
  }
  return missing;
}

function summarize(matched, missing) {
  if (matched.length === 0) return null;
  const count = (status) => matched.filter((record) => record.status === status).length;
  const captured = count('CAPTURED');
  const notApplicable = count('NOT_APPLICABLE_FOR_HARNESS');
  const blocked = count('BLOCKED');
  const status = blocked > 0 || missing.length > 0
    ? 'PARTIAL'
    : captured > 0 ? 'CAPTURED' : 'NOT_APPLICABLE_FOR_HARNESS';
  const runIds = [...new Set(matched.map((record) => record.runId))];
  const label = [`${captured} captured`, notApplicable && `${notApplicable} n/a`, blocked && `${blocked} blocked`]
    .filter(Boolean).join(' · ');
  const links = runIds.map((id, index) => `[${index === 0 ? label : id}](runs/${id}/cases.jsonl)`).join(', ');
  const shown = missing.slice(0, 4).join(', ') + (missing.length > 4 ? ` +${missing.length - 4}` : '');
  return { status, missing, evidence: missing.length ? `${links} · missing: ${shown}` : links };
}

const WORST = ['NOT_RUN', 'PARTIAL', 'CAPTURED', 'NOT_APPLICABLE_FOR_HARNESS'];

/**
 * Recomputes the Evidence/Status columns of both matrices.
 * routesMd/surfacesMd: file text; runs: [{ id, createdAt, cases }].
 */
export function computeMatrices(routesMd, surfacesMd, runs) {
  const all = latestCases(runs);
  const results = new Map();

  function rewrite(text, toRequirement, coveredFor) {
    return text.split('\n').map((line) => {
      const match = /^\| ([RF][0-9][^ |]*) \|/.exec(line);
      if (!match) return line;
      const cells = line.slice(2, -2).split(' | ');
      const requirement = toRequirement(cells);
      if (!requirement) return line;
      let result = coveredFor?.(requirement);
      if (!result) {
        const matched = all.filter((record) => belongsTo(record, requirement.id));
        result = summarize(matched, matched.length ? missingFor(requirement, all) : [])
          ?? { status: 'NOT_RUN', missing: [], evidence: '—' };
      }
      results.set(requirement.id, result);
      cells[cells.length - 2] = result.evidence;
      cells[cells.length - 1] = result.status;
      return `| ${cells.join(' | ')} |`;
    }).join('\n');
  }

  // Page forms covered by route rows: combine the host route's role rows for the form's roles.
  const coveredByRoute = (requirement) => {
    const host = COVERED_BY_ROUTE[requirement.id];
    if (!host) return null;
    const parts = requirement.letters.map((letter) => [`${host}-${letter}`, results.get(`${host}-${letter}`)]);
    if (parts.some(([, part]) => !part)) {
      const absent = parts.filter(([, part]) => !part).map(([id]) => id);
      return { status: 'NOT_RUN', missing: absent, evidence: `via ${host}: no matrix row ${absent.join(', ')}` };
    }
    const status = parts.map(([, part]) => part.status)
      .reduce((worst, next) => (WORST.indexOf(next) < WORST.indexOf(worst) ? next : worst), 'NOT_APPLICABLE_FOR_HARNESS');
    return {
      status,
      missing: parts.flatMap(([, part]) => part.missing ?? []),
      evidence: `via ${parts.map(([id, part]) => `${id} (${part.status})`).join(', ')}`,
    };
  };

  // Route rows first so page forms can reuse their role results.
  const routes = rewrite(routesMd, (cells) => (cells.length >= 13 ? routeRequirement(cells) : null));
  const surfaces = rewrite(surfacesMd, (cells) => (cells.length >= 12 ? surfaceRequirement(cells) : null), coveredByRoute);
  return { routes, surfaces, results };
}

/**
 * tar arguments that pack <dir>/<name> into <bundle> with neutral owner
 * fields, for the tar flavour reported by `tar --version`.
 */
export function tarArgs(versionText, bundle, dir, name) {
  if (/bsdtar/i.test(versionText)) {
    return ['--uid', '0', '--gid', '0', '--uname', 's3b', '--gname', 's3b', '-czf', bundle, '-C', dir, name];
  }
  if (/GNU tar/i.test(versionText)) {
    return ['--owner=s3b:0', '--group=s3b:0', '-czf', bundle, '-C', dir, name];
  }
  throw new Error(`Unsupported tar implementation: ${versionText.split('\n')[0]}`);
}
