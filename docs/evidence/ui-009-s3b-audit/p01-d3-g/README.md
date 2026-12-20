# UI-009 / P-01 D3-G compact action height

D3-G binds both global compact button minimum heights to the existing
`--control-height` token. The floor is 44 CSS px at a 16 px root and 88 CSS px
at a 32 px root. The destructive variant shares that floor. Existing scoped
rules, button components and Option A scroll clearance remain in place.

## Provenance and inventory

Before source `a71493fcda88ecdd8a7c1b08e8542c022d784a3a` is Option A's verified
main commit. After source `993cf40f52f685bd1b07db98120452b176cfd9e7` contains
the D3-G product change and the contract test. The archive's source-hash
ledger binds each disposable capture checkout to its commit. The frozen audit
and fixture files have identical bytes on both sides.

The [current inventory](inventory.json) enumerates JSX opening-tag class
assignments by parsing the source at the original inventory commit and current
main. Both have 72 textual mentions, 67 distinct JSX class assignment sites
and 33 files. Since the original inventory, the class expressions and their
elements remained the same. UI-010 adds runtime states for existing actions
and separate full-size feedback controls. PM #661 is in this main baseline.
The separately tracked PM web PR #662 remains outside this reviewed source.

## Acceptance and evidence

The table in [measurements.json](measurements.json) distinguishes a captured
case from its evaluated result. A D3-G PASS requires the computed minimum and
rendered target to meet the scaled floor, clear forward and reverse native
keyboard focus with a visible indicator and five hit-test points, and no
new document/group overflow, sibling overlap or responsive group direction
change. Existing large-text overflow is recorded explicitly as baseline
geometry. CSS 200% root enlargement is a controlled text-resize simulation.

The before/after matrix includes all 12 dense source examples, the five G2
surfaces, R22.1 **Kontrole gönder**, F44 **Tamam** and SHELL-44 **Yeni iş**.
R23 and R36 header actions are included in the dense cases. Phone layouts,
short screens and desktops use actual Chromium and WebKit keyboard traversal.
WebKit uses Option+Tab and Option+Shift+Tab. Four dense cases use the real
source components mounted with production CSS and AppShell in isolated fixture
states. The route results use the mounted product routes and synthetic APIs.
The archive keeps selected action captures and raw per-case readings.
The Chromium header supplement supersedes four initial blocked fixture
locators in each phase after selecting the actual shell create mount.

Chromium and WebKit each produced 74 evaluated before/after case pairs.
All candidate targets met the scaled height floor. Chromium passed 74/74
bidirectional keyboard checks. WebKit passed 72/74. In the desktop transfer
retry fixture at 100% and 200%, reverse traversal skipped the retry on both
before and after, even from the production JobDetail overlay host. Forward
focus, hit testing and the height floor passed in those two captures. The
30-step reverse trace and the baseline comparison preserve the existing
keyboard gap for independent review. D3-G changes the shared height only.
The measurements retain document and group overflow already present in the
enlarged desktop baselines. No measured overflow increased.

Option A regression reruns cover its active D2 and 540 px cases, drawer
scrolling and R29 anchor focus. F32 G3a/G3b remain separate. The current
UI-010 route fixture exercises refresh, a failing read, retry, F40 reload
and the reconciled submit in both engines, including the scaled short screen.
No production data or deployment is involved.

The preceding Option A and P-01 Releases retain their own manifests and
checksums. This focused archive describes the D3-G slice only, and P-01
general closeout and P-02 remain on HOLD.

## Reproduce

With Node 22 and the web dependencies installed, run the capture tooling
from the review checkout. For the baseline, use the same evidence loader
and fragments in a checkout of the before source. Set `D3_ENGINE` to
`chromium` or `webkit`.

```sh
S3B_OUT=/tmp/d3g-capture D3_ENGINE=webkit \
  node --import ./docs/evidence/ui-009-s3b-audit/p01-d3-g/capture-d3g.mjs \
  web/scripts/ui-009-s3b-audit.mjs --rows D3
node docs/evidence/ui-009-s3b-audit/p01-d3-g/inventory.mjs "$PWD" \
  56f28963468b952c81ca6e858fbcf6c0252ce672 a71493fcda88ecdd8a7c1b08e8542c022d784a3a
```

## Archive

The [D3-G evidence release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-d3-g-evidence-993cf40)
contains the before/after ZIP and its
[SHA-256 sidecar](p01-d3-g-before-after-993cf40.zip.sha256). The ZIP has 729
payload files in its internal SHA-256 manifest. CRC and per-file verification
passed locally before upload.

## Post-#662 alignment delta

After PM web PR #662 merged onto `main` (`2589403`), the targeted 4-site PM
delta, authorized S3-B fixture baseline record, cross-engine Chromium/WebKit
measurements, and separate delta archive are recorded in
[pm-delta/README.md](pm-delta/README.md) while keeping the `993cf40` archive
and the two latent WebKit transfer Shift+Tab records unchanged.
