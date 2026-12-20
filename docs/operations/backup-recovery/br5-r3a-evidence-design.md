# BR5-R3-A evidence and ledger design

Design for independent review. Baseline [`e8cb8418`](https://github.com/emrahozcelik/servora-med/commit/e8cb8418a4582c30824a07b5e40767d0bf41a385) has migration catalog 080. [#539](https://github.com/emrahozcelik/servora-med/pull/539) supplies scheduled-day replay protection. [#540 at `e9b4040`](https://github.com/emrahozcelik/servora-med/tree/e9b404073418cdd3c792c1a2ab47cf8332375b2f) is historical input. Its proposed migration 077 collides with the current catalog. Preserve the historical ledger and [evidence inventory](br5-recovery-history.md). SQL, migrations, tool implementation, writer grants and positive public BR5 health are HOLD.

## Logical records

| Record | Identity and binding | Write rule |
| --- | --- | --- |
| Scheduled run | Existing run ID, origin, consumed slot and persisted scheduled run pointer | Only the scheduler's committed claim of a later eligible slot advances the #539 high-water mark and replaces the pointer in the same transaction. |
| Artifact generation | Unique generation ID bound to run, source release and immutable producer evidence. Preserve the original generation-time record or explicit unavailability. | Allocate once per dump generation. An identical retry may acknowledge the existing record. A conflicting second write fails. A retry that produces a new dump requires a new run/generation identity. |
| Verified copy | Run and generation IDs, digest, byte size, storage identity, verifier attempt, integrity result, optional verification-time proof and accepted release/producer identity | Bind only after read-back evidence matches that artifact. Seal the first committed proof, including explicit time unavailability, with its audit in the same transaction. |
| Worker and scheduler observation | Separate channel, release and producer identity, monotonic sample or explicit unavailability | Accept only a newer applicable sample under its policy. A heartbeat cannot create or replace generation evidence, a successful copy or a scheduled decision. |

#540 used nullable JSONB for worker and scheduler samples, a unique artifact generation ID, original generation evidence and a verification proof tied to the run, generation, remote key, digest, size, origin and before/after samples. Preserve those durable bindings and the no-backfill rule. The physical record layout, canonical encoding, identifier widths, owner, producer and verifier grants remain design decisions. R3-B depends on an accepted BR5-R2 object policy, effective-role proofs, trusted-owner custody, independent audit and exact-release BR7 sealing. No fallback reader may grant older writers access to evidence fields. A database admin or owner remains a trusted authority and needs independent controls.

### Retry and scheduled authority

The scheduler evaluates the candidate local date under the existing #539 lock. An equal or older date leaves the consumed slot, high-water mark and scheduled pointer intact. A retry of the same immutable dump uses the original run and generation identities. Regenerating a dump requires a new run and generation. A recovery run may retain a provenance link to the scheduled run, while the original run remains authoritative for the consumed slot. Any success on a manual or replacement run leaves scheduled freshness and its incident unchanged. The next eligible scheduler claim establishes its own scheduled run and pointer.

### First committed copy proof

Replay with the same attempt and identical bound proof, including the original time value or its explicit absence, acknowledges the existing acceptance without a second write or audit event. A different attempt or any change to the bound proof conflicts, including adding later time evidence to a proof accepted without it. Rejected writes leave the sealed proof and its audit intact. An audit failure rolls back the acceptance, so only the first successful proof-and-audit commit establishes the immutable record. Later time samples remain separate observations.

## Compatibility and verification

- Preserve original bytes, record version, proof version and time sample format as separate attributes. Outer host observation schema 2, a #540 verification proof version and the nested time sample format are distinct.
- Format 2 remains readable with its own boot and policy binding. Old or incomplete samples can support historical inspection or copy integrity when independently verified. They cannot satisfy a later positive policy by conversion or by choosing a fresh UTC time.
- Format 3 needs an approved decoder, canonicalization rules, producer provenance and version-specific test vectors before admission. The archived Format3 design is recorded in the evidence inventory and still needs exact attachment verification. Unknown, malformed, cross-policy or unsupported samples fail closed for freshness. No historical sample is reconstructed.
- A future verification tool should consume a pinned release and ledger identity, a synthetic evidence bundle and an explicit policy/version set. It should independently return artifact integrity, provenance validation and time qualification with safe reason codes. Its reproducible report should include input/output digests and version IDs while omitting storage keys, credentials and raw evidence. Proving an upper bound at the 26-hour boundary remains R3-C with OT3-C and OT3-D.

## Acceptance design

| Fixture | Expected outcome |
| --- | --- |
| Upgrade from the exact supported legacy head with existing runs, expired samples and missing historical proof | Ledger and prior rows remain intact. Unavailable evidence remains unavailable. An out-of-order or colliding ledger is rejected. |
| Successful copy with missing trusted time, identical replay, late time backfill, and simulated audit-write failure | Missing time cannot qualify freshness. An audit failure leaves no accepted proof. The first successful commit seals the absence, identical replay leaves one proof and one audit, and late time backfill conflicts without a write. |
| Competing writes, wrong run or generation, changed digest/size/release/time/attempt, invalid producer or old writer | Conflicting or mixed-version writes fail without replacing the first committed provenance or audit. |
| Format 2 and Format 3 fixtures, bad policy, boot/reset discontinuity, and exact 26-hour boundary | Each valid format only uses its approved policy. Missing, cross-policy and invalid input never produce a positive decision. Verify before/at/after the boundary with full error budgets only in R3-C. |
| Exact-release BR7 restore for legacy, transitional and future marked ledgers | Verify package and history independently. Preserve proof bytes and effective ACL, keep marked READY fenced, and deny wrong cluster/OID or writer. Test both supported and unsupported release/ledger combinations. |
| Scheduled failure, identical dump retry, regenerated dump in a new run, manual success, heartbeat, same/older local-date replay and then the next eligible slot | The scheduler state and failure authority stay bound to the consumed slot's run during retries and replay. The new dump has distinct run/generation identities. Only the next committed eligible claim advances the high-water mark and installs its scheduled pointer. |

These are specifications for future fixtures. R3-A does not qualify a release, a physical time bound, real Cloudflare R2 or production activation.
