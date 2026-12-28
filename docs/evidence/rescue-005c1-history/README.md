# RESCUE-005/C1 PostgreSQL evidence

Runtime source `11d39d48b85191a89e6a9cb5ea90aa95387491c4`. PostgreSQL 17.11 on loopback, Node 22.23.3. The
benchmark created and removed a scratch schema in the isolated test database.
It applied the repository migration catalog through 077. The cohorts contain
1,200 and 12,000 synthetic jobs, three offers per job and one closed request
per three jobs, spread over 90 days. The large tenant has 36,000 offer rows
and 4,000 request rows. No production or staging data was used.

The published runner executes the same reader SQL used by the endpoint. It
records `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` separately from the 11 measured
page reads after two warm-up reads. Latency includes service projection. The
serialized JSON body is measured separately. The broad range is 31 days and every
scenario requests the maximum page limit of 100.

| Scenario | Filtered episodes | Returned | p50 ms | p95 ms | EXPLAIN ms | JSON bytes | Temp blocks written |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| small narrow | 52 | 52 | 5.00 | 6.16 | 2.73 | 34,572 | 0 |
| small broad first | 1,452 | 100 | 7.73 | 8.69 | 5.29 | 66,161 | 0 |
| small broad next | 1,452 | 100 | 7.79 | 8.69 | 5.27 | 66,273 | 0 |
| small broad request | 153 | 100 | 2.92 | 3.35 | 1.13 | 65,550 | 0 |
| small post-worker broad | 1,452 | 100 | 6.61 | 6.98 | 4.53 | 67,001 | 0 |
| large narrow | 532 | 100 | 23.64 | 23.89 | 21.75 | 65,525 | 0 |
| large broad first | 13,932 | 100 | 43.00 | 45.07 | 46.19 | 65,527 | 384 |
| large broad next | 13,932 | 100 | 43.99 | 44.59 | 44.62 | 65,745 | 384 |
| large broad request | 1,473 | 100 | 5.24 | 5.67 | 3.12 | 65,551 | 0 |
| large post-worker broad | 13,932 | 100 | 38.40 | 42.15 | 39.55 | 65,527 | 388 |

Post-worker rows were materialized in a bulk fixture step, then measured with
the runtime reader again. Both filtered episode counts stayed stable. The
permanent PostgreSQL race tests exercise the actual worker and lifecycle
commands. The largest observed response in these samples was 67,001 bytes.
The broad large-tenant plan used temporary blocks. These measurements describe
a warm local workload and are neither a payload ceiling in bytes nor a
production latency guarantee.

The [JSON plan summaries](measurements.json) record selected scan names,
actual rows, loops and buffers. The runtime source and CI receipt are
recorded on the implementing PR.

## Reproduce

Run from the repository's server directory with an isolated database
provisioned according to the [local test environment](../../operations/local-test-environment.md).

~~~sh
npm run build
node --env-file=.env ../docs/evidence/rescue-005c1-history/benchmark.mjs
~~~
