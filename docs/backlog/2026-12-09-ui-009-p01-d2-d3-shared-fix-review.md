# UI-009 / P-01 — D2 shared scroll review and D3 target-height inventory

Original design review: 2026-12-09. **Current implementation and acceptance record: §10 (2026-12-11).**
Sections 1–9 preserve the design review, capture limits and decisions at their original revisions.
Owner decisions this answers: D2 ("mimari inceleme ve yeniden üretim GO; ürün
kodu HOLD") and D3 ("43.59px istisnası oluşturma"; inventory `--control-height`
consumers and dense layouts before any global compact-button change) from the
Final D decision of 2026-12-09.

Base: `main` `56f2896`. Node `v22.23.3`, Playwright `1.55.1`, Chromium
`140.0.7339.186`. Frozen harness unchanged (SHA-256 audit `64fe28df…`, fixtures
`0ce91ecd…`). All data synthetic.

Related: [Final D reconciliation](https://github.com/emrahozcelik/servora-med/blob/docs/ui-009-p01-closeout-review/docs/backlog/2026-12-09-ui-009-p01-final-d-reconciliation.md),
[P-01 closeout review](https://github.com/emrahozcelik/servora-med/blob/docs/ui-009-p01-closeout-review/docs/backlog/2026-12-08-ui-009-p01-closeout-review.md) (both on the
[#637](https://github.com/emrahozcelik/servora-med/pull/637) branch, not merged; they become relative links once on `main`),
evidence directory [`p01-d2-scroll`](../evidence/ui-009-s3b-audit/p01-d2-scroll/).

## 1. Method

The loader [`capture-d2-scroll.mjs`](../evidence/ui-009-s3b-audit/p01-d2-scroll/capture-d2-scroll.mjs)
extends the frozen S3-B harness only through `node:module` load-time marker
replacement (same pattern as Final C2/D). Every case renders the real React
screen with production CSS. Each footer button is reached three ways and
measured separately (full method in [`cases.md`](../evidence/ui-009-s3b-audit/p01-d2-scroll/cases.md)):

- **(a) Keyboard** — set an initial scroll, focus the form's first field, Tab to
  each footer button and Shift+Tab back. The browser's own focus scrolling is the
  only scroll source.
- **(b) Programmatic** — `scrollTo(0,0)` + `scrollIntoView({block:'nearest'})`
  (the Final D probe).
- **(c) User scroll** — mouse wheel to the maximum scroll position.

Per button: rect, under `.mobile-bottom-nav` / `.mobile-top-bar`, 5-point
`elementFromPoint` hit-test, `:focus-visible`. A button "fails" below when it is
under shell chrome **and** the hit-test misses. Every screen scrolls the
document; `html` `scroll-padding` is `auto` except on `F32`.

`D2_PROBE_CSS=<file>` (evidence-only hook added to the loader, no-op when unset)
injects a candidate stylesheet after load. This is how Option A and the `F32`
and D3 candidates were measured **without changing any product file**. The probe
stylesheets are committed under [`probes/`](../evidence/ui-009-s3b-audit/p01-d2-scroll/probes/).
The summarised booleans for all four runs are in
[`measurements.json`](../evidence/ui-009-s3b-audit/p01-d2-scroll/measurements.json).

## 2. Reproduction results (baseline `main`)

34 cases, `34 CAPTURED / 0 BLOCKED`. Failing buttons (under chrome and hit-test
miss) per path:

| Finding | Case | (a) Keyboard | (b) Programmatic | (c) Wheel to max |
| --- | --- | --- | --- | --- |
| `F13` ContactDetailView | `320x800` | `Bilgileri kaydet` | `Bilgileri kaydet` | clear |
| | `390x844`, `720x844` (ADMIN, MANAGER) | clear¹ | clear¹ | clear |
| | `200%` text `390x844`, `720x844` | `Vazgeç` | both | clear |
| `F22` ContactCreateForm | `100%` initial scroll top / middle, `320/390/720` | `İlgili kişiyi ekle` | both | clear |
| | `100%` initial scroll bottom | clear | both | clear |
| | `200%` text, all three initial scrolls | clear | both | clear |
| `R07` profile photo | `200%` text `720x844` | `Fotoğraf yükle` | `Fotoğraf yükle` | (artifact)² |
| | `200%` text `390x844` | clear | `Fotoğraf yükle` | (artifact)² |
| | `100%` `320/390/720` | clear | clear | clear |
| `FD-1` F05 GeneralTaskCreate STAFF | `720x844` | `Vazgeç` | both | clear |
| `F32` WeeklyReport editor | `200%` text `390x844` | sticky bar over top bar³ | `Kontrole gönder` | above viewport² |
| | `200%` text `720x844`, `32px` font `800x844` | sticky bar over top bar³ | clear | above viewport² |
| | `100%` `390/720/800` | clear | clear | above viewport² |

¹ `4.3` px of the button is under the nav but all five hit points land on it.
² Wheeling to the maximum scroll moves these buttons above the viewport on long
pages; it does not show a defect a user cannot undo by scrolling back. Path (c)
is not used for any conclusion on those rows.
³ Buttons are hit-testable; the `241` px sticky actions bar (`z-index: 15`)
paints over the `121` px top bar (`z-index: 10`), covering the route title and
the notification control.

### Conclusions per finding

- **`F13` — confirmed on the keyboard path (P2, `G1`).** Reproduces at `320x800`
  and at `200%` text. STAFF has no edit form (`AppRouter.tsx:318`
  `canManage={user.role !== 'STAFF'}`, `ContactManagement.tsx:116-123`), so the
  finding is ADMIN/MANAGER only; their geometry is identical. `F13` stays a dual
  finding: scroll (`G1`) and target height (`G2`, §5).
- **`F22` — confirmed on the keyboard path (P2, `G1`), correction.** The
  closeout note "appeared only with a non-zero initial scroll" (`C2-P3-1`) is
  refined: at `100%` it fails from initial scroll `0` and from the middle, at all
  three widths; it does not fail when the user starts at the bottom of the page,
  and not at `200%` text on the keyboard path.
- **`R07` — confirmed on the keyboard path at `200%` text `720x844` only (P2,
  narrow).** The button lands at `y 723.4` against a wrapped nav top of `721.6`.
- **`FD-1` — confirmed on the keyboard path; the Final D downgrade is reversed.**
  Starting at `#task-title`, `Vazgeç` receives focus at Tab step 8 at
  `y 795.8` under the nav (top `782.3`); all five hit points hit the nav
  (`span.new-job-menu-trigger-label`, nav links). The focused control is fully
  hidden (raw screenshot `D2-F05/staff-open-720x844-d2-a-fwd-1.png` in the archived bundle, §8). Final D's "forward and
  reverse Tab pass" did not start from the first field; the D2 path is the real
  keyboard path. `FD-1` belongs to `G1` (P2), not to a separate P3. This is still
  not a Final C2 regression (§1 of the Final D document stands on that point).
- **`G3` / `F32` — two mechanisms, both independent of `G1`:**
  1. **Bar over top bar (keyboard).** At root font `32px` the rem-based
     `scroll-padding-bottom: calc(13.5rem + …)` becomes `432` px (`styles.css`
     WR-WEEK block, `@media (max-width: 63.9375rem)`). Focus scrolling parks the
     sticky bar at its in-flow position at the top, where it paints over the top
     bar. The focused buttons stay visible and hit-testable, so this is not a
     focus-obscured failure; it hides shell chrome. **P3**, as recorded.
  2. **Bar under wrapped nav (initial state, `200%` `390x844`).** The bar's
     `bottom: calc(3.75rem + …)` (`120` px at `32` px root) is below the wrapped
     nav height (`151` px), so the bar's lower `31` px sit under the nav, and the
     programmatic probe leaves `Kontrole gönder` under it. Keyboard path clear.
     **P3**, new sub-finding `G3b`.
  Neither is a keyboard P2. `F32` does need its own fix: Option A does not change
  either mechanism (§3).

Updated `G1` scope: `F13`, `F22`, `R07`, `FD-1`; all four reproduce on the
keyboard path. `G3` stays P3 with sub-findings `G3a` (bar over top bar) and
`G3b` (bar under wrapped nav).

## 3. Option A — measured design (no product code)

### Candidate rule

```css
/* Shell-level focus/scroll clearance for every mobile authenticated route,
   reusing the accepted F31 / R22.1 values. */
html:has(.authenticated-shell--mobile) {
  scroll-padding-top: calc(4.5rem + env(safe-area-inset-top, 0px));
  scroll-padding-bottom: calc(6.5rem + env(safe-area-inset-bottom, 0px));
}
```

`.authenticated-shell--mobile` is only rendered below the `64rem` shell
breakpoint (`AppShell.tsx:282`), so desktop is unaffected. The values are the
ones already accepted for `F31` (`.weekly-report-removal`), `R22.1`
(`.delivery-actual-time-form`) and Final B (`.product-form`, `.people-form`);
`6.5rem` covers the wrapped nav at `200%` text (`208` px ≥ `151` px), `4.5rem`
the grown top bar (`144` px ≥ `121` px).

### Measured effect (same 34 cases, probe injected)

| Finding | Keyboard failures before → after | Programmatic before → after |
| --- | --- | --- |
| `F13` | 3 → **0** | 3 → **0** |
| `F22` | 6 → **0** | 15 → **0** |
| `R07` | 1 → **0** | 2 → **0** |
| `FD-1` | 1 → **0** | 1 → **0** |
| `F32` | `G3a` 3 → 3 (unchanged) | 1 → 1 (unchanged) |

Option A closes the whole `G1` class plus `FD-1` with one rule and no per-screen
opt-in. It does not address `G3`.

### `F32` candidate (measured)

Capping the weekly editor's own clearance so large text cannot push the bar to
the top:

```css
@media (max-width: 63.9375rem) {
  html:has(.authenticated-shell--mobile .weekly-editor-actions) {
    scroll-padding-bottom: min(calc(13.5rem + env(safe-area-inset-bottom, 0px)), 25dvh);
  }
  .authenticated-shell--mobile .weekly-report-editor :is(textarea, input, button) {
    scroll-margin-bottom: min(calc(13.5rem + env(safe-area-inset-bottom, 0px)), 25dvh);
  }
}
```

With Option A: `G3a` 3 → **0** (`200%` `390/720`, `32px` `800`); `100%` cases
unchanged (`216` → `211` px at `844` px height). `G3b` (bar under the wrapped
nav) remains. It needs the bar's bottom offset to follow the real nav height,
which CSS cannot read today. Candidates: a shell-owned
`--mobile-bottom-nav-height` custom property (runtime, AppShell contract), or the
static fallback for large text. Both need a separate decision; not proposed for
the first slice.

### Contract placement (correction to Final D)

Final D said Option A "touches `AppShell` scroll behaviour, which is `P-14`
protected". That conflates two contracts. `P-14` is the JobCard Operational
Workflow Stepper (`DESIGN.md` §P-14); Option A does not touch it. Option A is a
CSS rule on the shell's mobile composition, which the AppShell contract owns
(`DESIGN.md` AppShell section: "topbar/bottom-nav/content composition"). It
changes no `AppShell.tsx` code, but it is a shell-level behaviour change and
needs owner approval as such. The `P-14` job-detail geometry check stays in the
regression set because job detail is a mobile route.

### Proposed slice shape (when approved)

One PR, one deploy unit. Do not split across a deploy.

1. Add the Option A rule next to the existing per-surface clearance blocks.
   Keep those blocks unchanged in this slice (same values, no behaviour change);
   removing them is a later cleanup with its own evidence.
2. Optionally include the `F32` `G3a` cap as a separate commit in the same PR,
   or as its own PR. `G3b` stays open.
3. Guard: one CSS contract test that the shell rule exists with the shared
   values, in the style of the existing OVR-5b style tests.
4. Evidence: re-run this D2 set without the probe, plus the existing regression
   sets for `F31`, `R22.1`, `F08/F10/F44` (Final B), PEOPLE-001 avatar (`R07`),
   `F32` 100%, and `smoke:responsive` (includes `P-14` job-detail geometry).
   Check that `#hash`/anchor scrolling and drawer-internal scrolling are
   unaffected (drawers scroll their own containers, not `html`).

Risk: on very short viewports at `200%` text (`max-height: 540px`) the combined
padding is `352` px of `540`; `F32` already switches to a static bar there.
Other screens keep a `188` px focus band, more than a `88` px control. Not yet
measured; part of the slice evidence.

## 4. Recommendation for D2

- **`D2-a`:** approve Option A as a shell-level P2 fix for `G1` + `FD-1`
  (`F13`, `F22`, `R07`, `F05`), with the evidence set above.
- **`D2-b`:** treat `F32` separately: `G3a` cap (P3) can ride with Option A or
  follow it; `G3b` stays open pending a nav-height decision.
- Option B (more per-surface opt-ins) is no longer recommended: the class
  reaches at least four more surfaces than the existing opt-ins, and the shell
  rule is measured to close all of them.

## 5. D3 — `compact-button` target-height inventory

Read-only inventory of `web/src/**/*.tsx` at `56f2896`, spot-checked against the
source in this session.

**Root cause.** `.btn-sm, .compact-button { min-height: 2.5rem; padding: 0.55rem
0.85rem }` (`styles.css:426`) and `.destructive-button.compact-button`
(`styles.css:419`, higher specificity). The `40` px floor never binds: padding
`17.6` + border `2` + line box `24` = **`43.59` px** intrinsic. A floor of
`var(--control-height)` (`2.75rem`) therefore changes rendered height by
**+`0.41` px** at `100%`, and lets the button scale with text
(`80` → `88` px at `200%`). Measured with the probe on `F13`: `43.59` → `44`
(`100%`), `80` → `88` (`200%`); non-compact `Vazgeç` unchanged at `47.75`.

`btn-sm` has no TSX consumer (CSS alias only). `compact-button` appears `72`
times in `33` TSX files (`67` rendered elements; conditional-class expressions
counted once):

| Group | Count | Meaning |
| --- | --- | --- |
| A — form/decision action groups not yet lifted | 12 | `CustomerList.tsx:388` (`F09`), `ContactManagement.tsx:121` (`F13`), `CustomerDetail.tsx:184` (`F21`), `CustomerCompletenessAction.tsx:253/265` (`F35`, `F35-KAPAT`), `:190`, `UserManagement.tsx:98`, `StaffConfidentialNotes.tsx:191`, `jobs/JobNotes.tsx:255`, `people/StaffOffboardingWorkflow.tsx:559`, `ui/antd/ResponsiveDrawer.tsx:89/98` (filter sheet) |
| B — already lifted to `--control-height` by a scoped rule | 43 | review-button groups, dialogs, recovery drawer, product/people forms, decision panel (`<64rem`), mobile nav create, etc. Several lifts are mobile-only (`≤48rem`/`<64rem`), so desktop instances still render `43.59` |
| C — dense layouts / toolbars | 12 | filter reset buttons (`CustomerList.tsx:226`, `ProductList.tsx:61`, `jobs/JobFilters.tsx:384`), page-header create actions (`CustomerList.tsx:264`, `ProductList.tsx:103`, `UserManagement.tsx:50`), inline retry buttons in error lines (`CustomerCompletenessAction.tsx:180/211`, `ChangeRequests.tsx:692`, `AssignmentTransferForm.tsx:261`, `FollowUpProposalSection.tsx:125`), alert link (`SalePairPanels.tsx:262`) |

All five measured `43.59` px cases (`F09`, `F13`, `F21`, `F35`, `F35-KAPAT`) are
in group A. In group C the change is `+0.41` px per button: filter rows,
header rows and inline error lines grow by under half a pixel. No group-C site
is a table row, list row or chip row.

`DESIGN.md` defines `btn-sm` (alias `compact-button`) without a pixel value
(§Button) and requires `44 × 44` CSS px targets where applicable (§Do, §Job
lifecycle guidance; `DECISIONS.md` UI-001). No text records a `40` px or
`43.59` px exception, and none is proposed.

### Options

- **D3-G (global, recommended):** change both `styles.css:419` and `:426`
  `min-height` to `var(--control-height)`. Two declarations; closes all group A,
  the desktop residuals of group B, and group C at `+0.41` px. The existing
  scoped lifts become redundant but harmless; leave them. Evidence: re-measure
  the five `G2` cases plus one rendered spot check per group-C layout (filter
  row, page header, inline retry) at `390` and `1440`; `ui-button-contract` and
  OVR-5b style tests stay green (no file in `web/tests` asserts `2.5rem`; checked with `grep`).
- **D3-S (scoped):** one rule over six selectors (`.form-actions
  .compact-button`, `.job-notes form > button[type="submit"].compact-button`,
  `.job-completeness > .primary-button.compact-button`,
  `.servora-result-state .compact-button`, `.filter-sheet-header
  .compact-button`, `.filter-sheet-actions .compact-button`). Closes group A
  only; desktop residuals stay; the next new surface needs another selector.

`F13` stays a dual finding: Option A closes its scroll dimension, D3 its target
dimension. Out of scope: `.content-categories button { min-height: 2.5rem }`
(`styles.css:5220`), a separate control family, noted only.

## 6. Historical owner decisions

| # | Decision | Default if silent |
| --- | --- | --- |
| `D2-a` | Option A shell rule for `G1` + `FD-1` as one slice | `G1` open, P2; product code HOLD |
| `D2-b` | `F32` `G3a` cap with or after Option A; `G3b` nav-height approach | `G3` stays P3 |
| `D3` | `D3-G` global floor or `D3-S` scoped | `G2` stays P3 |

Owner answers, 2026-12-09:

- **`D2-a` accepted.** Implemented as its own slice from the local `b2e0d37`
  in [#653](https://github.com/emrahozcelik/servora-med/pull/653): the global
  mobile `scroll-padding` rule stays; the existing scoped rules are not removed
  in that slice; `DESIGN.md` AppShell contract updated; the `34` D2 cases
  re-verified with real product code, plus short viewport, WebKit, drawer
  scroll, anchor scroll and the earlier accepted surfaces.
- **`D2-b`:** `F32` `G3a`/`G3b` stay outside Option A. A separate design
  compares a shared solution that uses the real navigation geometry with a
  short-viewport static layout.
- **`D3`: `D3-G` accepted** (global control-height standard) as a separate
  slice after Option A closes: bind both global `compact-button` `min-height`
  declarations to the existing `--control-height` token; cover the `67`
  consumers and render the `12` dense layouts; verify normal and `200%` text,
  responsive thresholds, hit-test, keyboard and overflow; re-measure `R22.1`,
  `F44` `Tamam`, the `R23`/`R36` headers and `SHELL-44`. Scoped-rule cleanup is
  out of that slice.

## 7. Original probe limits

- No product file changed. The probe results show the candidate rules' measured
  effect in Chromium only; they are not an implementation and not a PASS.
- No WebKit/Safari, real device, or assistive-technology run.
- `G3b` and the `max-height: 540px` + `200%` text combination are not measured
  with Option A.
- D3 group-C density was not rendered after the change; only `F13`/`F22` heights
  were measured with the global probe.

## 8. Evidence archive

- Committed: loader, [`cases.md`](../evidence/ui-009-s3b-audit/p01-d2-scroll/cases.md),
  [`measurements.json`](../evidence/ui-009-s3b-audit/p01-d2-scroll/measurements.json)
  (booleans for all four runs), and the three probe stylesheets.
- Raw (screenshots, per-case JSON, manifests, run logs; `1021` files):
  `web/.ui-evidence/ui-009-p01-d2-scroll-56f2896.zip` in the main checkout,
  SHA-256 `580651dbda7980570bb8ff5c7a3a62f7e34492b0cd724cb8f325b26fb2bfc9fe`.
  Published as the pre-release asset `p01-d2-scroll-raw.zip` of
  [`ui-009-p01-d2-scroll-evidence-56f2896`](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-d2-scroll-evidence-56f2896)
  (GitHub digest equals the SHA-256 above).
- Reproduce: the command in `cases.md`; add `D2_PROBE_CSS=<abs path to a probe>`
  and a separate `S3B_OUT` for the probe runs.

### 8.1 Run provenance (`gitDirty=true`) and clean rerun

The five manifests in the archive record `gitHead` `56f2896` and
`gitDirty: true`. The harness sets `gitDirty` from `git status --porcelain`
over the whole repository (`web/scripts/ui-009-s3b-audit.mjs:3966-3970`), not
over `web/`; at run time the only uncommitted paths were the new, untracked
files under `docs/` (loader, probes, `cases.md`). Product source equivalence:
this branch changes only `docs/` relative to `56f2896`, and `web/` is
identical between `56f2896` and `main` `6657b93`.

A clean rerun from this branch at `cf421ec` (`gitDirty: false`, Chromium
`140.0.7339.186`, run as the "before" side of
[#653](https://github.com/emrahozcelik/servora-med/pull/653)) reproduced all `34`
D2 baseline cases identically (button labels, viewport positions, nav/top-bar
overlap and hit-test on the keyboard, programmatic and wheel paths).

## 9. Independent review — 2026-12-09

Read-only review by a separate worker (Hydrogen Medium, run
`20261209-203406-hydrogen-medium-e03f`) recomputed every count from
`measurements.json`, read all 24 cited D3 `file:line` references and the source
and contract claims, and checked the probe hook is a no-op when unset. No P1.
Two corrections applied in this commit:

| Severity | Finding | Correction |
| --- | --- | --- |
| P2 | §3 `F22` programmatic baseline said `12`; all `15` `F22` cases fail path (b) | `15 → 0` |
| P3 | §5 said `36` files; `compact-button` occurs in `33` TSX files (`72` matches) | count restated |

All other numbers, booleans, conclusions and source claims were confirmed.

## 10. Current acceptance record — 2026-12-11

The decisions below apply to the measured scope of each merged slice. The original design probes, proposed alternatives, case classifications and permanent archives in §§1–9 retain their historical meanings.

| Owner decision | Current result | Capture and verdict scope |
| --- | --- | --- |
| `D2-a` | Option A [#653](https://github.com/emrahozcelik/servora-med/pull/653) merged as `a71493fcda88ecdd8a7c1b08e8542c022d784a3a` | **G1 / FD-1 CLOSED** for measured Chromium/WebKit clearance. Both keyboard directions, short viewports, drawer and anchor paths, and UI-010 refresh/retry were checked in their recorded scenarios. Existing scoped rules remain. |
| `D3` | D3-G [#663](https://github.com/emrahozcelik/servora-med/pull/663) merged as `777147cd14e2176a6c6cda589d448e37825f53b3` | **G2 / FD-2 CLOSED** for the measured compact-button minimum height, including F09, F13, F21, R22.1, F44, R23/R36 and SHELL-44. The two global declarations use `--control-height`. Verified at 44 CSS px and 88 CSS px with 200% text. |
| `D2-b` | The separate F32 hybrid design [#664](https://github.com/emrahozcelik/servora-med/pull/664) merged as `fcd40c540533c9b2da811cb8d56675f8631ae957` from approved HEAD `82fe657335204b9598f18cfb25251d9e8544831b` | **G3a / G3b CLOSED** in the measured F32 scope. Original cases 18/18, real Chromium 32px font cases 2/2, textarea Tab/Shift+Tab 120/120 and dynamic acceptance passed. P2 editable field clearance and P3 AppShell breakpoint/cleanup are closed. See [F32 review delta](../evidence/ui-009-s3b-audit/p01-f32/review-delta/README.md). |

- **Option A** resulting-main CI **10/10**, package SHA-256 `23defbf2b2dbfe2564c3fcde1d463ad7d5e5fc47fd04b6c5ff99f9d23d331ba5`. The prior evidence and WebKit delta remain intact. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/48745338580) · [Option A delta](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-option-a-webkit-delta-2818533)
- **D3-G inventory** was **33 files / 67 JSX sites** before PM. The post-#662 inventory adds four sites and records **34 files / 71 JSX sites** at the D3-G merge. The count was rerun on the #664 merge and remained 34/71. The **148 original before/after pairs** (12 dense layouts) and **56 targeted PM before/after pairs** remain separate. All measured candidate heights met 44/88 CSS px. The register records two latent F39 reverse-focus failures and four active PM drawer visible-focus failures separately from the measured height verdict. [D3-G evidence](../evidence/ui-009-s3b-audit/p01-d3-g/README.md) · [PM delta](../evidence/ui-009-s3b-audit/p01-d3-g/pm-delta/README.md)
- **F32** resulting-main CI **10/10**. The downloaded release-package artifact passed independent SHA-256 and gzip integrity checks. Package SHA-256 `0f3d67fcfda74b300cbe5601d9ec95a3210517825b10720a78995b077eb8778a`. The original 50-payload archive and separate 63-payload review delta are preserved. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/48805818188) · [Release package](https://github.com/emrahozcelik/servora-med/actions/runs/48805818188/artifacts/16536870605) · [Review delta ZIP](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f32-review-delta-5c6c67c)

All six [P-02 WebKit overlay focus observations](2026-12-11-p02-overlay-focus-webkit-tracking.md) stay **NOT PASS**. The two latent F39 observations were captured in the component fixture, while active route ownership stays in F40. The four active PM retry observations retain focus arrival, trap and hit-test evidence with visible focus still failing. The owner reviews the effect of the active exception on the general P-01 decision in #637. #637 merge, P-01 final closeout, P-02 and Production remain HOLD. P-14 remains protected.
