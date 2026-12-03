# RESCUE-006/B UI handoff

The [V1 report contract](../../features/intervention-operations-report.md)
and [JOB-018 API](../../../SERVORA_MED_API_DRAFT.md#job-018-intervention-operations-report)
own these rules. This handoff covers the report and how it carries the selected
scope to the Intervention Center in 006/B.

## Repeat metrics

- Label `repeat.liveReenteredJobs` as a live count of jobs with a verified
  repeat offer in the active queue. These are distinct jobs whose current
  JOB-016 active offer is a C2 or JOB-012 successor with a C1 refusal, release
  or expiry. The data scope applies across all dates.
- Describe `REPEAT` detail as historical successor offer events in the selected
  date window. It counts offers and uses each offer's C1 event time.
  `inLiveQueue` flags a historical row when that same offer is currently the
  job's active offer case.
- Give the live count its own label and reference time. A generic
  re-intervention label or a link presenting the historical detail as a
  complete drill-down for the live count would overstate the available
  evidence.

## Restarting detail pagination

On `409 CURSOR_RESTART_REQUIRED`, clear the previous result and request the
first page with the current date range, data scope and metric. Present the
new summary and page together. Keep the evaluation time visible. A change
such as an acceptance followed by a release can require this restart even
within the 15-minute cursor lifetime.

## Rendered acceptance record

The [006/B evidence](../../evidence/rescue-006b/README.md) records the
AppShell matrix, shared scope and date navigation, cursor restart, and the
canonical job return. Hosted checks and independent review belong to the
implementation PR.

The [pre-merge follow-up evidence](../../evidence/rescue-006b-followup/README.md)
covers the single-row strips, bidirectional scope/date return and invalid-date
fallback notice. Users choose the data scope in the report. The Center displays
a non-default scope as text and puts its report link in the page header.
The evidence compares the same standard-phone fixture across the three
layouts and records the runtime source.
