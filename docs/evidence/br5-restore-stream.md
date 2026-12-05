# BR5 BR7 SQL stream rehearsal

## Scope and fixtures

The comparison used PostgreSQL 17.12 and Node 22.23.5 on a disposable loopback
database. Both archives were generated with `pg_dump -Fc` from synthetic
tables. The random fixture used 262,144 rows with 256 random bytes encoded as
hex per row. The repeating fixture used 393,216 rows with 1,024 characters of
repeating data per row. Every successful restore checked the exact row count.

Direct is the main branch's historical `pg_restore --single-transaction` load
pattern. Spool uses the exact `18f2daf` restore implementation. Stream uses the
same bound new-target entry point in the preparation change. Spool and stream
include target creation and archive inspection. Direct starts the timer after
fixture target creation. Two measurements were made in reversed order per
fixture. Wall time includes local host contention. Scratch peak was sampled
every 20 ms over a fresh private workspace and excludes PostgreSQL data/WAL and
outer archive processing, which must be budgeted independently.

## Raw measurements

| Fixture | Path | Trial | Compressed dump bytes | Peak SQL scratch bytes | Dump plus scratch bytes | Seconds |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Random | Direct | 1 | 77,803,113 | 0 | 77,803,113 | 7.586 |
| Random | Direct | 2 | 77,803,113 | 0 | 77,803,113 | 4.875 |
| Random | Spool | 1 | 77,803,113 | 136,204,826 | 214,007,939 | 6.323 |
| Random | Spool | 2 | 77,803,113 | 136,204,826 | 214,007,939 | 10.180 |
| Random | Stream | 1 | 77,803,113 | 0 | 77,803,113 | 4.938 |
| Random | Stream | 2 | 77,803,113 | 0 | 77,803,113 | 5.191 |
| Repeating | Direct | 1 | 10,425,931 | 0 | 10,425,931 | 14.205 |
| Repeating | Direct | 2 | 10,425,931 | 0 | 10,425,931 | 21.513 |
| Repeating | Spool | 1 | 10,425,931 | 405,688,866 | 416,114,797 | 13.652 |
| Repeating | Spool | 2 | 10,425,931 | 405,688,866 | 416,114,797 | 19.553 |
| Repeating | Stream | 1 | 10,425,931 | 0 | 10,425,931 | 12.861 |
| Repeating | Stream | 2 | 10,425,931 | 0 | 10,425,931 | 14.277 |

The stream measurements predate the final bounded commit receipt and explicit
psql version probe. Those checks do not write a scratch file. The two archives
demonstrate the workspace capacity difference without asserting a throughput
advantage or production recovery time.

## Constrained scratch volume

A private mount namespace provided a 2 MiB temporary filesystem while the
393,216-row fixture dump and isolated PostgreSQL data volume stayed outside
that mount. Direct spool generation reported `No space left on device`. The
old bound loader returned `RESTORE_PG_RESTORE_FAILED` and left no legacy target.
The stream restored all 393,216 rows. The failure matrix separately exercises
producer failure, consumer failure, cancellation and process death against
retained fenced targets. No production disk limit or host failure was induced.

In a separate RED run, SIGKILL of the old Node loader left a 7,471,104-byte
expanded SQL file in its private scratch directory. The temporary legacy
target had no restored fixture table. The streaming SIGKILL case waits until
the server has executed fixture DDL inside the transaction, then kills the
loader and verifies backend exit, DDL rollback, retained marked identity,
denial for runtime/migrator and no expanded file.

The restore path still consumes the verified backup bytes and the same
generation snapshot. The 24-hour RPO and four-hour production RTO are unchanged
and remain subject to the full production-volume [acceptance gate](../operations/backup-recovery/production-cutover-runbook.md).
