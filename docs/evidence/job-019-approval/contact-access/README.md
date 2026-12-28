# JOB-019 · Contact access and reselection

Tested application commit `8a56a67c8e8028ac317e00de6182bc016df323f4` on 26 December 2026.
Use the [same local commands](../README.md#reproduction-and-coverage). The browser
fixture uses synthetic accounts on PostgreSQL 17 with a local HTTP API and real AppShell.

## P2-02 · Distinguish contact permissions from loss of job access

- Removing the session cookie before the CRM POST produced a real 401 and the sign-in
  screen. Switching to a manager in a separate synthetic organization before the POST
  produced a denial confirmed by the canonical job GET. [The old card disappeared](webkit-lost-card-cleared.png).
  A separate intercepted CRM and job 403 also removed the card. Each case had
  one CRM request and zero approval requests.
- An injected CRM 403 followed by a real job 200 kept the dialog. The next verification
  GET returned an injected 503. The read-only retry received keyboard focus. Enter
  restored [the contact choices](webkit-visit-reselect-denied.png) without another POST.
- After a normal visit approval, an intercepted history 403 and card 404 cleared the
  new receipt too. Unit tests cover late 401/403 after dialog close and an inconclusive
  card check followed by another GET.

## P2-03 · Require an explicit contact choice

A manager entered complete evidence for A and tried to add B. A real duplicate-number
response, a browser-aborted CRM request and a CRM-only denial each left an empty
[contact selection](chromium-visit-reselect-duplicate.png). Direct form submission
produced zero approvals. The note and follow-up survived. Deliberately choosing A
with unchanged proof restored the statement. Unit tests additionally cover an
ineligible new contact, changed proof, a different selection and a rejected save.

The fixture verified that the first active contact became primary. In the separate
delivery replay case the server committed the approval and the browser dropped its
response. A separate authenticated GET confirmed COMPLETED before the second POST.
Only explicit retry sent the identical body. Focus after restoring history moved to
the saved confirmation. Sale retry kept focus in the dialog.

## Coverage

4,781 web tests passed. Chromium and WebKit each passed seven scenarios. The
[36 measurements](checks.json) cover 332 target instances using the [same sampling
rules](../sale-retry/README.md#acceptance-boundary), with no overflow or undersized
targets. PM candidate passed with 123 mock API captures. Real V3 HTTP acceptance
passed T1, T2, E1, S1 and G1–G6. [Checksums](SHA256SUMS) cover the selected captures
and measurements. Physical devices, installed Safari, assistive technology, ENG V2
activation, archive integrity and production acceptance remain separate.
