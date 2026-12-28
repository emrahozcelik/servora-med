# BR5-R5 External Alert Research

Status: **GO — documentation, research and test design only. HOLD — monitor implementation, external resource provisioning, production configuration, rollout and mode switch.** Approved direction on 2026-12-03; this is the target architecture and acceptance design, not an active production contract. See the [restart roadmap](br5-recovery-roadmap.md).

## Source baseline and observed gaps

Reviewed main `a154373b3f3f608f4163258d613e2f4d4a0729b6`, migration catalog 078. [Monitor source](https://github.com/emrahozcelik/servora-med/blob/a154373b3f3f608f4163258d613e2f4d4a0729b6/ops/scripts/operator-alerting.mjs#L243-L357) and [operator alerting runbook](../operator-alerting.md) show a host-local one-shot process (systemd/launchd), disk checks and legacy directory checks. A host-wide failure can stop both the application and monitor. In verified-runs mode, the monitor computes age using its own clock and configurable threshold while also consuming backend compatibility status. The parser preserves only host-observation identity, discarding br5-r2 and none; host-observation mode already consumes backend providerStatus with additional validation.

[Provider wiring](https://github.com/emrahozcelik/servora-med/blob/a154373b3f3f608f4163258d613e2f4d4a0729b6/server/src/index.ts#L74-L96) selects exactly one provider: host-observation, br5-r2 or none. [Host projection](https://github.com/emrahozcelik/servora-med/blob/a154373b3f3f608f4163258d613e2f4d4a0729b6/server/src/modules/health/host-backup-observation.ts#L90-L120) uses the [trusted-time evaluator](https://github.com/emrahozcelik/servora-med/blob/a154373b3f3f608f4163258d613e2f4d4a0729b6/server/src/modules/health/backup-freshness.ts#L43-L60); [current BR5 PostgreSQL adapter](https://github.com/emrahozcelik/servora-med/blob/a154373b3f3f608f4163258d613e2f4d4a0729b6/server/src/modules/health/postgres-backup-health.ts#L67-L86) maps the legacy binary aggregate to healthy/unavailable. That adapter is not yet qualified for the new positive BR5 verdict. Its `ok` requires only a verified run plus fresh worker/scheduler heartbeats and has no backup-age bound, so the verified-runs monitor's own age threshold is currently the only age check on the br5-r2 path. Retain that threshold until BR5-R3-C acceptance; removing it belongs to the separately approved R5 switch, not to this research. The reported 171/171 local synthetic monitor tests and fake webhook evidence do not establish independent external delivery or production readiness.

## Target architecture

```text
PRODUCTION HOST
  Active backup provider -> Backend authoritative backup decision
  Local disk / process / legacy file observations
                          |
                 Existing host monitor
                   |                |
      monitor execution signal   backup decision / local incidents
                   |                |
          authenticated outbound delivery
                          |
INDEPENDENT FAILURE DOMAIN
  Dead-man's switch / independent availability probe
  Separate incident state and operator notification
  No database access or backup-age recomputation
```

Retain the existing local monitor for local-only observations. Prefer an outbound authenticated heartbeat to an independent receiver, with an optional external public availability probe to distinguish reachability from missing monitor signals. Compare this hybrid with an off-host monitor in research; do not select a vendor, create an account, configure endpoints, or deploy in this slice. The receiver must not share the production host's process, disk, power/network failure domain, or sole notification path. A missing heartbeat indicates loss of monitor visibility (host, process, network or receiver path), not proof of a particular root cause.

Two independent signals: (1) monitor execution/liveness, including a completed evaluation even when backup or application health is negative, and (2) backup decision/incident state. Do not suppress liveness merely because backup failed; do not let a successful liveness delivery clear a backup incident. A stale or missing backup observation must not be represented as healthy. A start-only signal cannot prove completed monitoring. Define bounded expected heartbeat cadence, grace, delivery retry, deduplication, incident reopening and recovery; use receiver-observed freshness and monotonic elapsed time where appropriate for communication liveness, not as a second backup freshness calculation. Separate receiver outage and recovery from host/application failures; compare shared notification dependencies.

## Authoritative contract

The selected backend provider is the sole source of backup freshness and failure semantics. Future br5-r2 must emit qualified providerStatus only after accepted BR5-R2/R3-B/C and OT3-C/D evidence. Host-observation retains its own current contract. None represents intentional disablement, not success. The monitor validates expected provider, schema/version, compatibility status consistency and current response provenance; it consumes the decision without recomputing age, changing thresholds, substituting another provider or upgrading a negative/unknown result. Preserve scheduled success semantics; a manual success cannot clear a scheduled failure or satisfy scheduled freshness. Historical legacy mode and existing production behavior stay unchanged until authorized cutover.

| Input | Required monitor handling |
| --- | --- |
| healthy from expected, qualified provider with valid fresh response | Normal backup result only; other incidents remain independent. Before positive BR5 qualification, never use legacy br5-r2 healthy as new accepted evidence. |
| stale | Freshness incident; retain category. |
| failed | Backup failure incident; retain allowlisted reason; failure wins under the backend contract. |
| unavailable | Evidence unavailable incident, including unqualified time or proof. No fallback. |
| disabled | Explicit disabled state; alert if unexpected. Approved maintenance/alternate mode may suppress only explicitly scoped alerts with an expiry and audit; never convert to healthy. |
| Missing/malformed backup, unknown/mismatched provider or status, inconsistent compatibility fields | Contract incident; fail closed. |
| HTTP 503 | Application readiness incident; retain valid negative/unknown backup category if present; never promote backup to healthy on a failed transport/readiness contract. |
| Timeout, TLS/connection error, redirect, non-200 other than 503, auth failure | Transport/auth incident; backup observation unavailable; never reuse prior healthy. |
| Missing/replayed/expired heartbeat or stale cached response | Visibility/provenance incident; no positive reuse. |

Define no-store/cache controls end to end, response version and provider validation, request/response freshness and replay handling, credential rotation/revocation, bounded payload size, and authenticated sender/receiver protocol. Transport freshness is not a claim about backup age. Never rely on a timestamp alone as trusted backup proof. Preserve application health, backup result, monitor liveness and notification delivery as separate facts, with recovery only on a fresh valid observation for the same incident type.

## Security boundaries and dependencies

[AGENTS.md](../../../AGENTS.md) prohibits unauthenticated detailed infrastructure disclosure. Existing [PublicBackupHealth](https://github.com/emrahozcelik/servora-med/blob/a154373b3f3f608f4163258d613e2f4d4a0729b6/server/src/modules/health/service.ts) is explicitly limited to safe statuses/instants; review the actual public route and proxy exposure rather than assuming full detail requires public access or that current public projection authorizes new fields. Prefer outbound allowlisted status/incident messages from the host, not an external database connection or direct detailed endpoint exposure. If a private detailed health read is required, design dedicated least-privilege monitor authentication, scoped to read only, with TLS, rotation, expiry, revocation and negative tests. Receiver authentication is independent of DB runtime/producer/admin roles. Do not put credentials, raw errors, paths, customer data, or infrastructure identifiers in payloads or logs. No credential creation or provider selection in this research slice.

R5 research can proceed alongside #596 and R3-A. Consuming qualified BR5 decisions in operation requires accepted BR5-R2 writer/owner and R3-B/C time/provenance gates; actual integration requires separate approval and applicable R4 host/recovery acceptance. No DB grants or BR5-R2 bypass for the monitor. Retain legacy backup/monitor path until cutover gates are met.

## Open research questions

1. Compare external dead-man's switch and off-host probing, including independent failure domains, cost/operational ownership, notification failure, no egress and receiver outage. Select exact cadence/grace and failure/recovery policy only with evidence and review.
2. Define versioned safe payload, provider/expected mode contract, all five states, HTTP/parse/auth failures and independent incident state; reconcile old/new monitor mixed-version behavior without fallback.
3. Specify authority boundary for active provider and explicit denial of unqualified br5-r2 positive health; ensure 26-hour physical guarantee remains backend-only. Keep legacy compatibility and activation gates distinct.
4. Design outbound sender/receiver credentials and optional private read identity; assess existing public projection against AGENTS.md, proxy/cache exposure and least privilege. No direct database access.
5. Define durable delivery, heartbeat and incident idempotency, restart behavior, clock discontinuity, replay resistance, maintenance suppression expiry, alert routing and operator recovery evidence.

## Acceptance test design (not executed)

| Scenario | Expected evidence |
| --- | --- |
| Each provider/state pair and unknown enum; inconsistent status; missing or malformed section; manual success after scheduled failure | Correct category, no positive fallback, no local backup-age threshold. |
| Monitor clock ahead/behind, DST change, backend time proof unavailable, exact 26-hour boundary | Backend verdict unchanged by monitor clock; communication freshness separate. |
| Healthy cached reply, replay, unexpected provider or old schema, redirect, 503, 401/403, TLS failure, timeout | Fail closed, independent transport and backup incident tracking. |
| Backup fails while monitor executes | Liveness continues; backup incident remains open. |
| Host power/network failure; app only down; monitor process stops; disk full; receiver/notification unavailable | Distinct visibility/delivery categories; external signal loss detected even without production host; no assumed cause. |
| Lost/duplicate/out-of-order delivery, receiver restart with retained state, credential expiry/revocation, no egress | Preserve incident state and last accepted order. Validate message freshness and deduplicate delivery. A stale or replayed decision cannot close an incident. |
| Receiver state loss, authenticated new epoch, old healthy replay, then a fresh qualified result | Preserve a known open incident or report unknown when state cannot be recovered. The new epoch, replay, heartbeat and credential renewal leave this outcome intact. Only a fresh qualified result matching the same backup incident and expected provider can close it. |
| Approved maintenance and expiry, unexpected disablement, legacy/host/br5-r2 transition, mixed versions, rollback | No silent fallback or second authority; explicit scope and audit, fail closed on incompatible provider. |
| Independent disposable external receiver and real notification delivery | Separately approved future acceptance only; fake webhooks insufficient. |

Deliver a source-linked research report, decision matrix, protocol and threat model, test matrix and proposed rollout/rollback gates for independent review. Actual scripts, config, workflow, live probes, vendor resources, credentials and production changes are out of scope.

## Receiver and changeover design

The local monitor owns evaluation completion and host-local observations. An
independent receiver owns deadlines based on its observed arrivals. A public
off-host availability probe may corroborate reachability in a separate incident.
It cannot observe a completed local backup evaluation when the application
remains reachable. Compare receiver power, network and notification dependencies
before selecting any provider. Independent delivery remains a later gate.

### Signal and incident contract

Use a versioned envelope with a scoped sender and stream identity, event ID
and bounded order/freshness evidence. Carry only allowlisted types and
reason codes. The completion stream reports whether a monitor evaluation
finished. The backup stream carries the validated backend provider and its
healthy, stale, failed, unavailable or disabled decision. Each stream
has its own expiry, incident history and recovery. A duplicate may
acknowledge delivery without extending freshness. A receiver restart restores
the last accepted order and open incident state from durable records. If state
is lost, preserve any independently known open backup incident and otherwise
report the backup incident outcome as unknown. An authenticated new stream
epoch can reestablish transport ordering. Incident recovery still requires a
fresh, qualified backup result from the expected provider that matches the same
incident scope and satisfies the backend's recovery contract. Old healthy
replays, reordered results, heartbeats, liveness and credential renewal cannot
close that incident. Delivery gaps open a visibility incident with the root
cause unspecified.

Protect outbound transport with TLS and a dedicated authenticated sender,
per-sender scope and revocation. Keep allocation of event IDs, duplicate
handling and recovery deterministic across retries. Compare self-operated
and managed dead-man receivers on loss detection, credential rotation, receipt
auditability, notification isolation and recovery without the production host.
Select cadence, grace and retry limits after measuring expected evaluation
and network latency. Record the selected incident owner and tested route.

### Rollout and rollback gates

1. Keep the verified-runs backup-age check and existing alert destinations.
   A separately approved shadow receiver can observe the two streams without
   clearing or replacing current operator incidents.
2. Before switching backup verdict authority, require R3-C acceptance and
   separate R5 switch approval, applicable R4 qualification and real delivery
   acceptance on an independent disposable receiver. Compare expiry, duplicate
   recovery and scheduled failure semantics with shadow receipts. A receiver or
   notification outage keeps the switch on HOLD.
3. Pin the prior monitor, configuration and expected provider together. Rollback
   to verified-runs must restore its backup-age threshold before it resumes
   evaluation. Keep pending incidents until the restored provider supplies a
   fresh valid result for the same incident.

Add an acceptance fixture with fresh worker and scheduler heartbeats, a
verified backup beyond the legacy age threshold, and a legacy adapter result
of `ok`. Before switch and after rollback, the old backup must remain
unhealthy. Test rollback with an incompatible schema, late healthy receipts
and unexpected disablement. For restart, establish a backup incident and
exercise retained state and complete state loss independently. After loss,
accept a new authenticated epoch, replay the previous healthy event, restore
liveness and rotate the credential. Check that the backup incident stays open
or unknown at every step. Reject an otherwise valid result for a different
provider or incident. Then deliver a fresh qualified result for the original
incident and verify one recovery transition, including duplicate delivery.
No live service or resource is set up by this design.
