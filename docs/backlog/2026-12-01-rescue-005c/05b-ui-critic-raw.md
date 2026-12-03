# 05b — Independent UI/UX critic (raw)

> Provenance: read-only fleet run `20261201-153940-hydrogen-5ece` (Gemini 4 Hydrogen High) against the first drafts of 05, 06 and 08. The lead verified `formatDurationDeltaMs`, the report-shell date form, `WITHDRAW_REASONS`, the leftover `.intervention-view-tabs` CSS and the DESIGN.md Takip badge in code, then revised 05, 06 and 08; line references to those documents below point to the first drafts.

# RESCUE-005/C — C4 UI/UX, Test/Acceptance & Handoff Independent Critique

**Targets:**
- `docs/backlog/2026-12-01-rescue-005c/05-c4-ui-ux-architecture.md`
- `docs/backlog/2026-12-01-rescue-005c/06-test-and-acceptance.md`
- `docs/backlog/2026-12-01-rescue-005c/08-implementation-handoff.md`

**Scope:** Read-only static audit against accepted contracts and current checkout (`web/`, `server/`, `DESIGN.md`, `DECISIONS.md`, `docs/features/`). No tests or Playwright captures were executed.

---

## Point 1 — `05` Compliance with `DESIGN.md`, `UI-001`, UI Acceptance Gate, `intervention-center.md §4`, `SettingsTabs`, and `?view=` Route Identity

**Verdict:** **PARTIAL** (Query-param `?view=` and `SettingsTabs` adapter choice fit the architecture, **but** `05` has a Two-Channel icon omission in §4, unverified wrapping/keyboard gaps in `SettingsTabs` vs. `IconSegmented`, and incomplete History date-form rules.)

**Severity:** **P1** (Two-Channel icon omission & `SettingsTabs` keyboard/wrapping gap at 320 px / 200% text) / **P2** (History date-form/preset UX gaps)

### Evidence

1. **`?view=` fits `route-identity.ts` and `DESIGN.md`:**
   - `DESIGN.md:328-330`: distinct `RouteId`s are required only for distinct canonical titles, hierarchy positions, or document-title identities; *"Route metadata MUST NOT contain primary/secondary actions, tabs, filters..."*. `DESIGN.md:340`: *"Tabs and filters remain page composition below the header."*
   - `web/src/shell/route-identity.ts:52`: `interventions` is registered with `title: 'Müdahale Merkezi'`, `parentId: 'jobs'`, `section: 'Operasyon'`. All three views share the same title and hierarchy.
   - Codebase precedent: `web/src/settings/BackupRecoveryPage.tsx:36-41, 480-482, 604` already uses `SettingsTabs` with `?section=overview|backups|schedule|storage` under single route identity `settingsBackupRecovery` (`route-identity.ts:97`).
   - `web/src/shell/context-return.ts:89-90, 112` preserves `search` (`?view=...`) across navigation to Job Detail and back.

2. **`SettingsTabs` is an authorized adapter (`DESIGN.md:182, 207`), but `05 §1` (lines 21–24) assumes behavior `SettingsTabs` does not have today:**
   - **No wrapping at 320 px / 200% text:** `web/src/ui/antd/SettingsTabs.tsx:27-33` wraps Ant `Tabs` with `.servora-settings-tabs`, and `web/src/styles.css:6629-6649` only overrides `padding-block`, `min-width`/`min-height: var(--control-height)`, and link colors. Ant Design `Tabs` defaults to `nowrap` + overflow `...` menu / horizontal nav transform; it does **not** wrap onto multiple lines unless `.servora-ant-tabs-nav-list` / `.servora-ant-tabs-nav-wrap` CSS is extended (and `SettingsTabs` has no `wrap` prop).
   - **Keyboard roving-focus vs `<Link>` trap:** `web/scripts/focus-target-geometry.mjs:152-161` documents that Ant 6.7 places `role="tab"` on the wrapper with roving `ArrowRight`/`ArrowLeft` focus, while `<Link>` is nested inside (`SettingsTabs.tsx:24`). `SettingsTabs.tsx` passes no `onChange`/`onTabClick` navigation handler, so `ArrowRight` + `Enter` on `role="tab"` does not navigate unless the user Tabs into the inner `<a>` (and `focus-target-geometry.mjs` only tested `ArrowRight` focus movement, not `Enter` navigation).
   - **`IconSegmented` fallback mismatch:** `05 §1:23` proposes full-width `IconSegmented` as a narrow fallback. `web/src/ui/antd/IconSegmented.tsx:42-70` wraps Ant `Segmented` (`onChange: (value: string) => void`, not `<Link>`), loses link semantics (open in new tab, middle-click), and only switches vertical below `30rem` when `responsiveVertical` is explicitly passed (`IconSegmented.tsx:21-22`). Furthermore, `05 §4:92` already uses `IconSegmented` for `Bugün / 7 gün / 31 gün`, so falling back to `IconSegmented` for views stacks two visually identical segmented groups on mobile.
   - **Leftover CSS:** `web/src/jobs/intervention-center.css:43-62` already contains unused `.intervention-view-tabs` rules from 005/B that `05` does not mark for removal.

3. **Two-Channel Rule gap in `05 §4` (`Geçmiş`):**
   - `docs/features/connected-workflows-ui-acceptance.md:25`: *"Communicate every action outcome through **text, a status icon and a semantic status color**."* Also `DESIGN.md:56, 235` (Two-Channel Rule).
   - `05 §3:72` explicitly includes icon + text + color (`bilgi tonu (Information Blue) + ikon + "Yanıt bekleniyor"`).
   - `05 §4:97, 109-111` and `06 §6:67-84` specify text + color (`Delay Amber` / `Nötr` / `Nötr-muted`), **omitting status icons** on History outcome chips/labels.

4. **Semantic colors & green prohibition:**
   - `05 §3:72-73` (Information Blue, no green) and `05 §4:110-111` / `06 §6:83` (Delay Amber for decline/release/expiry/window-passed; Neutral/Neutral-muted for manager/cancellation/superseded; no green) comply with `DESIGN.md:49-52, 314, 459-462`.
   - Note on inherited 005/B baseline (`05 §2:48` *"005/B aynen korunur"*): `web/src/jobs/intervention-center.css:207-211` currently styles `.intervention-risk--normal` with `--success` / `--success-soft` / `--border-success` even though `DESIGN.md:51` reserves Confirmed Green for *"Successful completion and approval only"*. `05` does not introduce this, and `05` adds no green in C4.

5. **`WheelDateTimeField` (`date` mode), 44 px, one primary action, reflow:**
   - `WheelDateTimeField` with `mode="date"` is compliant and already used in `web/src/reports/report-shell.tsx:153-175`.
   - **Gaps in `05 §4:90-92`:**
     - Preset buttons/segmented options (`Bugün / 7 gün / 31 gün`) depend on `range.timeZone` (`report-shell.tsx:208` disables presets until org timezone is resolved; `web/src/reports/report-range.ts:41-67` has `last30`, not `last31`). `05` does not state this dependency or whether `WheelDateTimeField` sets `max` (e.g., today in org timezone).
     - `05 §4:92` uses `IconSegmented` for `Bugün / 7 gün / 31 gün`, without `responsiveVertical` (risking overflow at 320 px / 200% text), without handling a custom range outside the 3 presets (`report-shell.tsx:255-266` adds a separate `Özel aralık` button), and without an explicit `Uygula` submit button (`report-shell.tsx:277`) to avoid firing invalid mid-edit requests while changing `fromDate` and `toDate` sequentially.
   - `05 §4:101` (`İşin güncel durumunu aç`) does not state button variant; using `.secondary-button` or link rather than `.primary-button` in History avoids flooding a 25-row read-only log with primary Mineral Blue CTAs (`DESIGN.md:54`).

### Minimal Doc Fix
- In `05 §1`: specify extending `.servora-settings-tabs` CSS for wrapping (and verifying `Enter`/`Space` keyboard activation on `role="tab"` with `SettingsTabs`), instead of leaving `IconSegmented` as an unstyled non-link fallback; note removal of dead `.intervention-view-tabs` CSS (`intervention-center.css:43-62`).
- In `05 §4` & `06 §6`: add explicit status icons (e.g. `SignalGlyph`) alongside text and tone on History outcome labels per `connected-workflows-ui-acceptance.md:25`.
- In `05 §4`: specify `Uygula` submit (like `ReportDateRangeForm`), disabling presets until `range.timeZone` arrives, custom-range state for `IconSegmented` + `responsiveVertical`, and `secondary-button` (or link) for History row links.

---

## Point 2 — Tab Label `"Yanıt beklenenler"` vs `intervention-center.md §4` (`"Takip edilenler"`) and `"Takip"` Badge Conflict

**Verdict:** **CONFIRMED** (Explicit contract amendment to `intervention-center.md §4` is required; the domain conflict with `"Takip"` is real, though `05` slightly misstates what the `Takip` badge marks in `DESIGN.md`.)

**Severity:** **P2**

### Evidence

1. **Conflict with `intervention-center.md §4`:**
   - `docs/features/intervention-center.md:47`: *"2. Takip edilenler (C): evidence-linked intervention completed, awaiting new acceptance..."*
   - `docs/features/intervention-center.md:54-55`:
     `[Müdahale gereken: 8 iş / 11 vaka] [Yanıt beklenen: 3] [Sonuçlanan: 18 / son 7 gün]`
     `Müdahale gerekenler | Takip edilenler | Geçmiş (C adds last two)`
   - `05-c4-ui-ux-architecture.md:25-27` proposes `"Yanıt beklenenler"` for the tab and `[Geçmiş: 18 kayıt · son 7 gün]` (`05:36`) instead of `[Sonuçlanan: 18 / son 7 gün]`.
   - `08-implementation-handoff.md:49` correctly records `Sekme adı "Yanıt beklenenler"` under `Açık kalan karar`, meaning it is **not** yet authorized and requires an explicit owner amendment to `intervention-center.md §4` (note: `08 §4` should also list `[Sonuçlanan: ...]` → `[Geçmiş: ...]` summary copy change).

2. **Is the `"Takip"` badge conflict real?**
   - **Yes — real domain terminology overlap:** Across the app, `"Takip"` is used for **sales follow-up continuity** (`FollowUpContinuity.tsx:33`, `StaffProfiles.tsx:77`, `CustomerDetail.tsx:102`, `CalendarPage.tsx:668` all render `<span className="follow-up-badge">Takip</span>`; `job-labels.ts:51` defines `FOLLOW_UP: 'Takip görüşmesi'`). Naming an offer-acceptance waiting tab `"Takip edilenler"` risks confusing managers between follow-up child jobs and post-intervention assignment offers.
   - **Minor misstatement in `05:26-27`:** `05` writes *"Takvim/iş kartındaki `Takip` (takip ziyareti) rozetiyle karışmaz (DESIGN.md 'Status and priority chips')"*, whereas `DESIGN.md:314` explicitly says: *"The `Takip` badge marks follow-up continuity (a card created from another card's follow-up), not the `Takip görüşmesi` meeting kind, which is already the type label."*
   - Note also internal terminology drift inside `005c` docs: `04-c3-tracking-architecture.md` still uses `"takip edilenler"`, and `05 §2:51` still writes *"takipten döndüğünü"*.

### Minimal Doc Fix
- In `05 §1:26`: replace `(takip ziyareti)` with `(takip sürekliliği / sonraki takip işi)` to match `DESIGN.md:314`.
- In `08 §4:49`: expand the open decision item to cover updating `intervention-center.md §4` for both `"Takip edilenler"` → `"Yanıt beklenenler"` and summary `"Sonuçlanan"` → `"Geçmiş"`, and align `05 §2:51` wording if approved.

---

## Point 3 — `05 §1` Summary Strip: Three Parallel First-Page Reads vs `005/B` Behavior, C1 Evidence, and `IC-05`/`IC-06`

**Verdict:** **CONFIRMED** (Three parallel 25-row reads with always-mounted refresh lifecycles conflict with `005/B`'s `useInterventionQueue` single-read/fallback/boundary model and `IC-06`, waste C1/005A query & payload work for discarded rows, and leave hidden-tab stale/refresh behavior underspecified.)

**Severity:** **P1**

### Evidence

1. **Conflict with `005/B` (`useInterventionQueue.ts`) & `IC-06` (`intervention-center.md:39, 110`, `06:15`):**
   - `web/src/jobs/useInterventionQueue.ts:90-141` fires automatic `refresh()` (a full `limit=25` first-page read) on:
     1. Mount (`line 117`),
     2. Initial SSE connection `reason === 'initial'` (`lines 91-95`, aborting mount read — verified in `web/tests/intervention-queue-hook.test.tsx:108-120`),
     3. Reconnect / visibility return `reason === 'reconcile'` (`lines 91-95`),
     4. Disconnected 60 s polling `reason === 'fallback'` (`lines 91-95`, `RealtimeProvider.tsx:13`),
     5. Server `nextRefreshAt` boundary (`lines 121-141`).
   - If `05 §1:39-42` keeps all 3 lists mounted to populate the 3 summary counters:
     - **Page open:** 3 parallel reads fire immediately (and 3 more on SSE `initial` if not coordinated), contradicting *"single read"* expectations.
     - **Boundary refresh (`IC-06`, `06:15` `"✓ tek otomatik okuma"`):** When an offer's `acceptanceDueAt` expires while in Tracking (`C3`), that exact instant is simultaneously `C3`'s `nextRefreshAt` (`04:100`) AND `005/A`'s `nextRefreshAt` (`intervention-center.md:35`). Two independent hooks fire **two** automatic reads at the same boundary (even if the user is reading `Geçmiş`), and because each endpoint runs its own PostgreSQL snapshot (`04 §6:113`), tiny clock skew between the two reads can transiently show the job in both or neither counter.
     - **60 s fallback & History:** C1 History has no `nextRefreshAt` and no realtime boundary need, yet keeping a queue-like hook mounted would either re-scan History on every 60 s fallback / visibility reconcile or diverge from `05 §6:141-142` (*"Realtime olayı üç listeyi de bayat işaretler"*).
     - **`05 §5:130` return refresh & `05 §1:42` hidden stale counters:** Returning from Job Detail refreshes *"ilk sayfa"* — unclear if 1 or 3 endpoints re-read. And when realtime marks hidden counters stale, `05 §1:42` requires each counter to carry a separate `"güncel değil"` marker in a 320 px / 400% reflow strip, with no mechanism to clear hidden counters unless the user clicks each tab.

2. **Waste vs C1 performance evidence (`docs/evidence/rescue-005c1-history/README.md:16-35`):**
   - `05 §1:39-40` rationalizes: *"her biri sınırlı, ≤ 25 satır. Görünür olmayan listelerin satırları gösterilmez, yalnız sayaçları."*
   - **This rationale is wrong for cost:**
     - In C1 (`server/src/modules/job-cards/intervention-history-repository.ts:178-259, 293`) and 005/A (`intervention-queue-repository.ts:111-155`), `LIMIT 25` does **not** bound the cohort scan because `totalEpisodes` / `totals.jobs` materializes and counts the entire qualifying cohort!
     - In `docs/evidence/rescue-005c1-history/README.md:18-27`, a 12,000-job tenant (`large`) took **23.64 ms p50** (narrow) to **43.00–43.99 ms p50 + 384 temp blocks written** (broad 31 d). Meanwhile, `005/A` (`intervention-center.md:129`) returned **48,243 bytes** for a 25-row page at 3,000 jobs. Fetching `limit=25` for two hidden views transfers ~40–65 KB of unused item DTOs on every open just to read two integers!

3. **Simpler, correct design:**
   - **Lazy tab loading (recommended):** Fetch **only the active visible view** on mount (and run realtime/`nextRefreshAt`/return refresh **only for the active view**). Non-visited tabs do not fire background queries or hidden `nextRefreshAt` timers. Either:
     - Show the summary bar for the active view (matching shipped 005/B `InterventionCenterPage.tsx:179-182`), or display `Yanıt beklenen: —` / `Geçmiş: —` (or last-known count marked stale on realtime) until a tab is opened; OR
     - If the owner insists on showing all 3 counts on initial open (`intervention-center.md:54`), fetch non-visible tabs with `limit=1` **once on mount/explicit refresh only** (never on 60 s fallback, SSE `initial` abort-loop, or hidden `nextRefreshAt` boundaries — hidden tabs simply mark their counter stale on realtime until opened/refreshed).

### Minimal Doc Fix
- Replace `05 §1:39-42` *"Sayfa açılışında üç ilk sayfa paralel okunur (her biri sınırlı, ≤ 25 satır)"* with lazy per-tab fetching (active tab only on mount/boundary/return/fallback), OR restrict initial cross-tab count reads to `limit=1` one-shot reads without active background `nextRefreshAt`/fallback timers on hidden tabs. Clarify that `05 §5:130` reloads only the active view on return.

---

## Point 4 — `05 §4` / `06 §6` History Labels, Actor-Type Mapping, `managerResolution`, and `OFFBOARDING_TRANSFER`

**Verdict:** **REFUTED / PARTIAL** (C1 forbidden claims for expiry/`ACKNOWLEDGED_ONLY`/`SUPERSEDED`/`CANCELLED` are mostly avoided, **but** `06 §6` misclassifies `OFFBOARDING_TRANSFER`, `INVALIDATED`, and `CANCELLED` offer withdrawals as `"Yönetici kararı"`, creates a contradiction on `OFFER_PLANNED_WINDOW_PASSED` having non-null `closedByUserId` while labeled `"Sistem"`, and omits `CHANGE_REQUEST` `managerResolution` / `linkedJobCardId` / `successorOfferId` handling.)

**Severity:** **P1** (Misattributing `OFFBOARDING_TRANSFER` / `INVALIDATED` / `CANCELLED` offer withdrawals as `"Yönetici kararı"`) / **P2** (`OFFER_PLANNED_WINDOW_PASSED` actor display & `CHANGE_REQUEST` `managerResolution` duplication)

### Evidence

1. **Checked all 13 `outcomeCode`s in `server/src/modules/job-cards/intervention-history.ts:30-44` & `intervention-history-repository.ts:68-111`:**
   - `OFFER_DECLINED`, `OFFER_RELEASED` (`06 §6:69-70`): accurate (`Personel yanıtı`, Delay Amber). Note `job-labels.ts:156` uses `'Geri bırakıldı'` while `06 §6:70` uses `'İş bırakıldı'` (minor wording difference).
   - `OFFER_EXPIRED` (`06 §6:71`): accurate (`Sistem`, Delay Amber). Never claims manager action; `closed_by` is `null` in both worker (`assignment-offer-expiry-worker.ts:208`) and reoffer (`service.ts:5732`) and effective OPEN (`intervention-history-repository.ts:75-86`).
   - `REQUEST_CLOSED_BY_CANCELLATION` (`06 §6:75`): accurate (`İşlem sonucu (iptal)`, `Nötr-muted`). Importantly, under `JOB-004` (`DECISIONS.md:762`), Staff can cancel their own `WAITING_APPROVAL` job with an open change request (`service.ts:7800-7808`), so `closedByUserId` may be Staff — NOT calling this `"Yönetici kararı"` is correct.
   - `REQUEST_CORRECTION_RECORDED`, `REQUEST_RESCHEDULE_RECORDED`, `REQUEST_LINK_RECORDED`, `REQUEST_REJECTED`, `REQUEST_ACKNOWLEDGED` (`06 §6:76-79, 81`): accurate; `REQUEST_ACKNOWLEDGED` explicitly says `"Talep alındı (düzeltme yok)"` (`IC-13`), `REQUEST_LINK_RECORDED` says `"Bağlantılı iş kaydedildi"` (does not claim replacement per `intervention-history.md:53-54`), and none use green.
   - `REQUEST_SUPERSEDED` (`06 §6:80`): accurate (`İşlem sonucu (onay / geçersiz kılma)`, `Nötr-muted`), `managerResolution` is `null` (`intervention-history-repository.ts:317`).

2. **COUNTEREXAMPLE 1 (P1): `OFFER_WITHDRAWN_AFTER_DEADLINE` & `OFFER_URGENT_WITHDRAWN` (`06 §6:73-74`):**
   - `06 §6:73-74` hardcodes `Varsayılan aktör türü: Yönetici kararı` for both codes.
   - In `intervention-history-repository.ts:26-28, 89-95`, **both** codes include all five `WITHDRAW_REASONS`:
     `REASSIGNED`, `RESCHEDULED`, `CANCELLED`, `INVALIDATED`, **`OFFBOARDING_TRANSFER`**.
   - Checking actual producers in `server/src/`:
     - **`OFFBOARDING_TRANSFER`** (`server/src/modules/people/offboarding.ts:803-809`): executed by an **`ADMIN`** during Staff Offboarding (`POST /api/users/:userId/offboarding/execute`). Accepted decision `C3-S1` (`07-decisions-and-risks.md:68`, `02-c2-storage-architecture.md:60`) explicitly defines this as *"Merkez kararı değil"*. Labeling it `"Yönetici kararı"` is factually wrong.
     - **`INVALIDATED`** (`server/src/modules/job-cards/service.ts:1748, 1883-1888`): executed by **`ADMIN`** (`JOB_INVALIDATED`) for duplicate/mistaken/test records, not an operational manager decision.
     - **`CANCELLED`** (`server/src/modules/job-cards/service.ts:7786-7793`): job cancellation; `06 §6:75` labels request closure by cancel as `"İşlem sonucu (iptal)"`, so labeling offer withdrawal by `CANCELLED` as `"Yönetici kararı"` is internally inconsistent as well.
   - Because C1 exposes `offer.closeReason` (`intervention-history.ts:87`), the UI **can and must** branch on `offer.closeReason` for both label and actor type (`REASSIGNED` / `RESCHEDULED` → `Yönetici kararı`; `OFFBOARDING_TRANSFER` → `Personel devri (Sistem yöneticisi)` or `İşlem sonucu (personel devri)`; `CANCELLED` → `İşlem sonucu (iptal)`; `INVALIDATED` → `İşlem sonucu (geçersiz kılma)`).

3. **COUNTEREXAMPLE 2 (P2): `OFFER_PLANNED_WINDOW_PASSED` (`06 §6:72, 85-86`):**
   - `06 §6:72` sets `Varsayılan aktör türü: Sistem`, while `06 §6:85-86` states *"Gösterilen kişi her zaman C1'in `closedByUserId` ve `managerResolution` alanlarından gelir... Alan boşsa 'Kayıtlı değil'."*
   - In `server/src/modules/job-cards/service.ts:1410` and `server/src/modules/people/offboarding.ts:834`, `PLANNED_WINDOW_PASSED` writes **`closedBy: input.actor.id`** (non-null! the manager/admin/staff who created the job or triggered offboarding), NOT `null`!
   - Thus `06 §6` leaves undefined whether the UI prints `"Sistem (Ad Soyad)"` (mixing `Sistem` with a human actor name) or omits `closedByUserId` for `Sistem` outcomes (like `OFFER_EXPIRED`, where `closedByUserId` is always `null`).

4. **COUNTEREXAMPLE 3 (P2): `managerResolution` on `CHANGE_REQUEST` + `linkedJobCardId` + `successorOfferId`:**
   - `intervention-history-repository.ts:316-322` populates `managerResolution` (`CORRECTED`, `RESCHEDULED`, `LINKED_JOB_CREATED`, `REJECTED`, `ACKNOWLEDGED_ONLY`) on `CHANGE_REQUEST` items **in addition to** `outcomeCode` (`REQUEST_*`).
   - `05 §4:100` shows a second line `Yönetici kararı: Önerilen zaman onaylandı (Yönetici B)` (which is `PROPOSAL_ACCEPTED` on `ASSIGNMENT_OFFER`, `06 §6:84-85`), **but neither `05` nor `06` states**:
     - that `CHANGE_REQUEST` items must NOT render a duplicate second `managerResolution` line repeating `outcomeCode`;
     - whether `managerResolution.successorOfferId` (present on `PROPOSAL_ACCEPTED`, `intervention-history.ts:77`) or `request.linkedJobCardId` (present on `REQUEST_LINK_RECORDED`, `intervention-history.ts:95`) is rendered as text/link or intentionally omitted.

### Minimal Doc Fix
- In `06 §6`: branch `OFFER_WITHDRAWN_AFTER_DEADLINE` and `OFFER_URGENT_WITHDRAWN` actor type (and optional sub-label) on `offer.closeReason` (`REASSIGNED`/`RESCHEDULED` → `Yönetici kararı`; `OFFBOARDING_TRANSFER` → `Personel devri (Sistem yöneticisi)` or `İşlem sonucu (personel devri)`; `CANCELLED` → `İşlem sonucu (iptal)`; `INVALIDATED` → `İşlem sonucu (geçersiz kılma)`).
- Clarify `closedByUserId` rendering for `Sistem` rows: `OFFER_EXPIRED` does not show `"Kayıtlı değil"` (expected `null`), and `OFFER_PLANNED_WINDOW_PASSED` either suppresses `closedByUserId` or labels it explicitly as triggering user (`Açan: ...`).
- Clarify in `05 §4` / `06 §6` that the extra `Yönetici kararı:` line renders **only** for `managerResolution.kind === 'PROPOSAL_ACCEPTED'` (not duplicated on `CHANGE_REQUEST`), and state explicitly how `request.linkedJobCardId` and `managerResolution.successorOfferId` are handled.

---

## Point 5 — `05 §4` C4-D02 (Extend C1 Projection) & Client-Side Entity Resolution Check

**Verdict:** **CONFIRMED** (C1 excludes names/titles intentionally; 005/A exposes `title`/`customer`/`assignee`; there is **no** safe client-side entity resolution in `web/`, so `05 §4` rightly rejects client-side resolution. Minor accuracy notes on `05 §4:121` noted below.)

**Severity:** **P3** (Minor doc-accuracy notes on `05 §4:121` precedent & test impact)

### Evidence

1. **C1 excludes names/titles intentionally:**
   - `docs/features/intervention-history.md:87-88`: *"Notes, descriptions, titles, names, raw activity records and client action identities are excluded."*
   - `server/src/modules/job-cards/intervention-history.ts:98-113` & `intervention-history-repository.ts:214-243`: joins `job_cards` only for `j.type` (`job_type`), does not project `j.title` and does not join `customers` or `users`.
   - `server/tests/intervention-history-postgres.test.ts:29, 52, 159, 237` uses `title = privateText` as a redaction assertion (`expect(JSON.stringify(page)).not.toContain(privateText)`).

2. **005/A (and C3) expose names:**
   - `server/src/modules/job-cards/intervention-queue-repository.ts:129-134` joins `users u` and `customers c` on the `LIMIT`-bounded `page` CTE; `web/src/jobs/intervention-queue-api.ts:11-17` & `SERVORA_MED_API_DRAFT.md:1856-1859` expose `title`, `customer: { id, name } | null`, and `assignee: { id, name, active }`.

3. **No safe client-side entity resolution exists in `web/`:**
   - **Users (`closedByUserId`, `openedByUserId`, `managerResolution.actorUserId`):**
     - `GET /api/users` (`server/src/modules/people/service.ts:158-160`) calls `requireAdmin(actor)` — **`MANAGER` gets 403**, and `web/src/shell/route-access.ts:53` restricts `/users` to `ADMIN`.
     - `GET /api/staff?status=...` (`server/src/modules/people/service.ts:361-365`) returns **`STAFF` profiles only** (excludes `MANAGER`/`ADMIN` actors who make intervention decisions!) AND rejects `status !== 'active'` for `MANAGER` (`if (actor.role === 'MANAGER' && status !== 'active') throw forbidden()`, `line 363`).
   - **Customers:** `GET /api/customers` (`web/src/services/crm-api.ts:241-243`, `server/src/modules/crm/routes.ts:22`) is paginated (`limit`/`offset`); there is no batch-by-ID lookup endpoint.
   - **Job titles:** No bulk ID lookup exists; per-row `GET /api/job-cards/:id` is N+1.

4. **Minor accuracy gaps in `05 §4:121`:**
   - `05 §4:121` claims *"005/A ve C3 ile aynı emsal: `title`, `customer {id,name} | null`, teklif `assignee {id,name,active}`, karar aktörü `{id,name}`."* In fact, **neither 005/A nor C3 projects `karar aktörü {id,name}`** (`openedByUser`, `closedByUser`, `managerResolution.actorUser`) — they only project `title`, `customer`, and `assignee` (and C1 `CHANGE_REQUEST` items currently do not even select `j.assigned_to` in `intervention-history-repository.ts:226-243`).
   - Extending C1 with `title` also requires updating `docs/features/intervention-history.md:87-88`, `SERVORA_MED_API_DRAFT.md:1877-1887`, and the redaction canary in `server/tests/intervention-history-postgres.test.ts:52, 159, 237` (moving `privateText` away from `title` to `description`/`reason_text`/`close_text`/`resolution_note`).

### Minimal Doc Fix
- In `05 §4:121`: note that `title`/`customer`/`assignee` follow 005/A+C3 precedent while `karar aktörü {id,name}` is a new C1-specific projection addition; note that `CHANGE_REQUEST` rows also need `j.assigned_to` if `assignee` is projected uniformly, and that `intervention-history.md` + `intervention-history-postgres.test.ts` redaction canary must be updated if `C4-D02` is accepted.

---

## Point 6 — `05 §5` Return-State Extension & Job Detail Navigation vs `005/B` Code & Focus/Accessibility

**Verdict:** **PARTIAL** (Consistent with `005/B`'s `buildContextState(location)` + `sessionStorage` pattern for Active/Tracking, **but** fails for multi-episode `Geçmiş` rows, lacks view-matching & URL-vs-storage precedence rules, and has an empty-list focus-return edge case.)

**Severity:** **P1** (Wrong focus target in `Geçmiş` when one job has multiple episodes) / **P2** (View mismatch & empty-list focus trap/fallback)

### Evidence

1. **Multi-episode `jobCardId` collision in `Geçmiş` (`05 §5:128-129` vs `intervention-history.md:5-6`):**
   - `web/src/jobs/InterventionCenterPage.tsx:32, 113, 152-154` keys return focus by `jobId` (`data-return-job={item.jobCardId}`). That works for Active (`005/A`) and Tracking (`C3`) because each `jobCardId` appears at most once.
   - In `C1` (`docs/features/intervention-history.md:5-6`): *"An episode has a stable (sourceKind, sourceId) identity. A single transaction can close an assignment offer and a change request, producing two episodes."* Multiple declined/expired offers for the same job also appear as separate rows.
   - `05 §5:128-129` only extends `sessionStorage` with `(view, filtre, tarih aralığı, kaydırma, iş kimliği)`. On return to `Geçmiş`, `querySelectorAll('[data-return-job]').find(...)` will always focus the **first** episode for that `jobCardId` instead of the episode link the user actually activated.

2. **Missing `view` matching & URL-vs-storage precedence (`05 §5:128-130` vs `InterventionCenterPage.tsx:134-158`):**
   - `InterventionCenterPage.tsx:147` clears `sessionStorage` **only** inside the `queue.phase === 'ready'` `useEffect`. If a user opens a job, leaves via sidebar to `/jobs`, and later opens `/jobs/interventions?view=tracking`, the unconsumed `sessionStorage` entry from `/jobs/interventions?view=history` is still present.
   - Without an explicit rule that URL `?view=` wins and `pendingReturn` is applied **only when `pendingReturn.view === activeView`** (and discarded otherwise), returning to a different view would restore the wrong view, wrong scroll, and wrong filter.
   - Also, storing History `filter` and `fromDate`/`toDate` only in `sessionStorage` (instead of URL query params like `web/src/reports/report-search.ts`) means `sessionStorage`-disabled browsers or page reloads lose the History filter/date range (`DESIGN.md:306` expects URL-backed date presets; `05 §1:19` claims *"yenileme ve geri dönüş aynı görünümü açar"*).

3. **Empty-list & page-2+ focus return edge cases (`InterventionCenterPage.tsx:151-158, 219-220`):**
   - After resolving the last active item in Job Detail and returning, `activeRows.length === 0`. In `InterventionCenterPage.tsx:219-220`, `EmptyState`/empty message is rendered *before* `<ol ref={listRef} tabIndex={-1}>`, and `<ol>` is still mounted empty so `(target ?? listRef.current)?.focus()` moves focus onto an empty `0`-item `<ol>` with no accessible announcement.
   - Returning from page 2+ (`Daha fazla yükle`) reloads only page 1 (`05 §5:130`), so `target` is absent and `window.scrollTo(scrollY)` scrolls past the end of page 1 while focusing `<ol>`.
   - Desktop contextual return label note: `web/src/shell/route-navigation.ts:95` produces `"Müdahale Merkezi'e dön"` (pre-existing grammar behavior for non-calendar routes, not a regression of `05`, though worth noting).

### Minimal Doc Fix
- In `05 §5:128-130`:
  1. Key History return target by **`(sourceKind, sourceId)`** (not `jobCardId` alone).
  2. Specify URL `?view=` takes precedence over `sessionStorage`; discard `pendingReturn` if `pendingReturn.view !== activeView`.
  3. Consider storing History `fromDate`, `toDate`, `filter` in URL search params (matching `report-search.ts` & `DESIGN.md:306`) or explicitly limit `05 §1:19`'s reload guarantee to `?view=`.
  4. Define focus fallback when the returned item is no longer on page 1 or the list is now empty (focus status/empty region or `PageHeader`/list container with screen-reader status, and skip stale `scrollY` when `target` is absent).

---

## Point 7 — `06` IC Matrix, Acceptance Rules, and `08` Slice Order & Dependencies

**Verdict:** **REFUTED / PARTIAL** (`IC-03` is omitted from `06 §1`, `MF-01–MF-14` / `R-A` / `UI-F` and `DEFERRED` recording rules are missing from `06`/`08`, and `08`'s claim that `C4-a` with the view selector is independent of `C2`/`C3` creates a "fake/empty tab" violation against `agent-execution-plan.md`.)

**Severity:** **P1** (`C4-a` shipping a view selector for `Yanıt beklenenler` before `C3`/`C4-b` violates `agent-execution-plan.md:18`; missing `MF-01–14` & `IC-03`) / **P2** (`DEFERRED` recording rule, `IC-04`/`IC-08`/`IC-13` coverage gaps, missing doc-update file ownership)

### Evidence

1. **Missing rows & gaps in `06 §1` IC matrix vs `intervention-center.md §7` (`lines 101–120`):**
   - **`IC-03` is missing completely** from `06 §1:9-23` (jumps from `IC-02` on line 12 to `IC-04` on line 13), breaking the 14-item matrix claim (`06:3-4`).
   - **`IC-04` (`06:13`) for `C4` is `—`:** If `C4-D02` adds `customers`/`users` joins to C1 (`08:25`), `C4-a` **does** change PostgreSQL queries and must carry `IC-04` (`EXPLAIN (ANALYZE, BUFFERS)` + no N+1 + payload size).
   - **`IC-08` (`06:17`) & `IC-13` (`06:22`) for `C2`/`C3`:** `IC-08` checks *"existing endpoint ordering/OVR ownership unchanged"* (`intervention-center.md:112`), which `C2`/`C3` affect; `C2` and `PRE-1`/`PRE-2` also touch offer/activity writers read by `C1`, so `IC-13` regression applies to `C2` too (note `06 §2:31` already requires C1 regression for `PRE-1`).

2. **Missing requirements from `connected-workflows-ui-acceptance.md` & `agent-execution-plan.md`:**
   - **`MF-01–MF-14`, `R-A05–11`, `UI-F01–12` omitted:** `connected-workflows-ui-acceptance.md:47-50` and `intervention-center.md:115` (`IC-11`) explicitly require evaluating each applicable `MF-01–MF-14` row individually (`PASS`/`FAIL`/`DEFERRED`/`N/A`) plus `R-A`/`UI-F` regressions (just as `docs/evidence/rescue-005b-intervention-center/README.md:43-58` did for `005/B`). Neither `06` nor `08` mentions `MF-01–14`, `R-A`, or `UI-F`.
   - **Rendered evidence gaps in `06 §5`:** Missing required History date-validation error states in the runner (`connected-workflows-ui-acceptance.md:43`), exact source SHA + `sourceFileHashes` + uncommitted diff disclosure + supplemental image status + `Jobs` panel baseline preservation + emulation limits (`connected-workflows-ui-acceptance.md:45, 57-61`).
   - **Independent reviewer rule weakened in `08 §2:33`:** `08 §2:33` writes *"Bağımsız kaynak **veya** görsel inceleme"* ("or"), whereas `agent-execution-plan.md:18, 26` and `intervention-center.md:120` require independent contract/code review **and** independent visual review for UI slices, plus independent reviewer reporting per IC row with exact head, actual commands/results, and remaining limitations.
   - **`DEFERRED` recording rule missing:** `intervention-center.md:99` and `agent-execution-plan.md:22` require explicitly recording `DEFERRED` and missing functionality if `C` (or part of `C`) is deferred. Neither `06` nor `08` includes this closure rule (e.g., if `C4-a` ships while `C2`/`C3`/`C4-b` are deferred).
   - **Production / rollback gate omitted in `08 §3`:** `agent-execution-plan.md:26, 33` requires explicit owner authorization for production activation and rollback gate; `08 §3:42` mentions C3/C4-b activation, but omits C2/C4-a release/rollback checklist items.

3. **Dependency / file-ownership errors in `08 §1`:**
   - **Fake/empty tab conflict (`08 §1:12, 21-22` vs `agent-execution-plan.md:18`):** `08 §1:21` puts `Görünüm seçici + Geçmiş görünümü` in **`C4-a`** and marks it *"C2/C3'ten bağımsız"* (`line 12`), while putting `Yanıt beklenenler görünümü + özet şeridi` in **`C4-b`** (`line 22`).
     - If `C4-a` ships the 3-tab selector (`Müdahale gerekenler | Yanıt beklenenler | Geçmiş`) before `C3`/`C4-b`, `Yanıt beklenenler` has no backend and would render fake/placeholder UI — prohibited by `agent-execution-plan.md:18` (*"no fake tracking/history UI"*) and `AGENTS.md §4`.
     - If `C4-a` instead ships a 2-tab selector (`Müdahale gerekenler | Geçmiş`) and `C4-b` changes it to 3 tabs, neither `05` nor `08` specifies the 2-tab intermediate UX, `?view=tracking` fallback during `C4-a`-only state, or the `C4-a` summary strip state (since `08:22` defers the 3-counter strip to `C4-b`).
   - **Missing file ownership in `08 §1:21` & `08 §1:19-20`:**
     - `C4-a` (`line 21`) omits `server/src/modules/job-cards/intervention-history*.ts`, `server/tests/intervention-history-postgres.test.ts`, `docs/features/intervention-history.md`, and `SERVORA_MED_API_DRAFT.md` (all needed if `C4-D02` is approved), and omits `docs/features/intervention-center.md §4` if `"Geçmiş"` summary wording or tab naming changes.
     - `C3` (`line 20`) includes `intervention-queue-repository.ts`, so `08` should list `intervention-queue-postgres.test.ts` regression in `C3`'s gate.

### Minimal Doc Fix
- Add `IC-03` to `06 §1` (with `—` / regression rationale), add `IC-04` to `C4-a` when `C4-D02` applies, and add `IC-08` / `IC-13` regression coverage to `C2`/`C3`.
- Add `MF-01–MF-14` + `R-A05–11`/`UI-F01–12` applicability and full `connected-workflows-ui-acceptance.md` evidence provenance (date-validation errors, `sourceFileHashes`, `Jobs` baseline check, emulation limits) to `06 §5`.
- In `08 §1`: either explicitly scope `C4-a` as a **2-tab** (`Müdahale gerekenler | Geçmiş`) UI with `?view=tracking` failing closed to active (never a 3rd placeholder tab!) and update `C4-a`'s server/doc file list for `C4-D02`, **or** sequence the unified tab bar + summary strip after `C3` (`C4-b` or unified `C4`).
- In `08 §2–§3`: require both source and visual independent review for UI slices, add the `intervention-center.md:99` `DEFERRED` recording rule, and include owning-doc update paths (`intervention-center.md §4`, `intervention-history.md`).

---

## Point 8 — Other Errors, Omissions, and Inconsistencies Across `05`, `06`, `08`

**Verdict:** **CONFIRMED** (Four additional concrete gaps found.)

**Severity:** **P2** (Missing `recovery.sources` states in `05 §3`; ambiguous History timestamps without dates; `05 §2` dead optional line) / **P3** (Duration formatter inconsistency)

### Evidence & Minimal Fixes

1. **`05 §3:74-78` omits valid `02 §2` `recovery.sources` states (`P2`):**
   - `02-c2-storage-architecture.md:44-45` defines `OFFER.state` in `recovery.sources` as `DECLINED | RELEASED | EXPIRED | WITHDRAWN_PLANNED_WINDOW_PASSED | OPEN_URGENT`, and `CHANGE_REQUEST.resolution` as `'RESCHEDULED' | 'CORRECTED' | null`.
   - `05 §3:75` lists only `(teklif reddedildi/bırakıldı/süresi doldu, personel talebi, kabul edilmeden başlangıç geçti)` — omitting `WITHDRAWN_PLANNED_WINDOW_PASSED`, `OPEN_URGENT`, and distinguishing `CHANGE_REQUEST` with `resolution: null` (closed later) vs `RESCHEDULED`/`CORRECTED`.
   - **Fix:** Map every enum member of `02 §2:44-45` in `05 §3`.

2. **`05 §4:97-99` History mockup omits dates on `eventAt`/`sourceCaseAt` and omits `CHANGE_REQUEST` card layout (`P2`):**
   - History spans 7–31 days (`fromDate`–`toDate`), yet `05 §4:97, 99` shows only `12.03` and `11.40` (HH.mm without day/month), making multi-day rows indistinguishable by date, and shows only `ASSIGNMENT_OFFER` (`11.40 açılan teklif`), never `CHANGE_REQUEST` (`sourceCaseAt` = `requested_at`, `request.reasonCode` label, optional `linkedJobCardId`).
   - **Fix:** Include local date + time (in `range.timeZone`) on History timestamps and add a `CHANGE_REQUEST` card example.

3. **`05 §2:50-53` optional "takipten döndü" secondary line has no data producer (`P2`):**
   - `05 §2:51-53` proposes an optional secondary line on `Müdahale gerekenler` (*"Önceki müdahale: yeniden atandı · yanıt: reddedildi"*) while explicitly stating *"JOB-016 DTO'su C4'te değiştirilmez"*. Without a JOB-016 DTO change (`intervention-queue-api.ts:7-17`), no server data exists to render this line.
   - **Fix:** Mark it explicitly out-of-scope / deferred post-C (not a C4 optional step).

4. **`05 §3:66` duration format reinvents `web/src/ui/duration.ts` (`P3`):**
   - `05 §3:66` uses `(2 sa 10 dk)`, whereas `web/src/ui/duration.ts:74-89` (`formatDurationDeltaMs`) already owns server-`evaluatedAt` remaining-time wording (`"2 saat 10 dakika kaldı"` / `"1 dakikadan az kaldı"`).
   - **Fix:** Reuse `formatDurationDeltaMs` from `web/src/ui/duration.ts`.
