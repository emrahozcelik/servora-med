# Servora-Med Decisions

Bu dosya ürün ve mimari için kabul edilmiş, uzun ömürlü kararları kaydeder. Yeni kararlar mevcut kayıtları sessizce değiştirmez; değişiklik gerekiyorsa yeni bir karar eski kaydın yerini aldığını açıkça belirtir.

## Documentation Index

- Product scope: `PRODUCT_REQUIREMENTS.md`
- Product design context: `PRODUCT.md`
- Architecture: `SERVORA_MED_ARCHITECTURE_PLAN.md`
- Data model: `SERVORA_MED_SCHEMA_DRAFT.md`
- API contract: `SERVORA_MED_API_DRAFT.md`
- Delivery order: `SERVORA_MED_MVP_SLICES.md`
- Slice 07 JobCard workspace design: `docs/superpowers/specs/2026-07-13-jobcard-workspace-design.md`
- Slice 08 operational reports design: `docs/superpowers/specs/2026-07-14-operational-reports-design.md`
- Slice 09 General Task design: `docs/superpowers/specs/2026-07-14-general-task-design.md`
- Slice 10 Structured Sales Meeting design: `docs/superpowers/specs/2026-07-15-sales-meeting-design.md`
- Slice 11 production deployment design: `docs/superpowers/specs/2026-07-15-production-deployment-design.md`
- Slice 12 local pilot cutover design: `docs/superpowers/specs/2026-07-15-local-pilot-cutover-design.md`
- Job lifecycle clarity design: `docs/superpowers/specs/2026-07-17-job-lifecycle-clarity-design.md`
- Job acceptance and scheduling design: `docs/superpowers/specs/2026-07-17-job-acceptance-scheduling-design.md`
- Agent discipline: `AGENTS.md`
- Historical inputs: `docs/archive/inputs/`

## UI-001: Product UI design direction and skill usage

- **Date:** 2026-07-10
- **Status:** Accepted
- **Scope:** Servora-Med authenticated product interface

### Context

Servora-Med sahada mobil cihaz kullanan personel ile masaüstünde operasyon izleyen yöneticilere hizmet eden bir B2B ürün arayüzüdür. Arayüzün kurumsal güven vermesi gerekir; ağır ERP, oyuncak Kanban, steril hastane yazılımı veya dekoratif Apple kopyası görünümüne dönüşmemelidir.

### Decision

Servora-Med UI çalışmaları `product` register'ında yürütülecektir.

`impeccable`, UI tasarımı ve değerlendirmesi için birincil kalite çerçevesidir. Ürün bağlamı `PRODUCT.md`, görsel sistem ve ortak bileşen kuralları ise `DESIGN.md` üzerinden yüklenir.

Apple Design skill, görsel tema veya birebir Apple görünümü olarak kullanılmayacaktır. Şu etkileşim ilkeleri için seçici bir referanstır:

- Dokunma anında görünür geri bildirim
- Öngörülebilir ve mekansal olarak tutarlı geçişler
- Gesture kullanan etkileşimlerde kesintiye uğratılabilir hareket
- Mobil sheet ve drawer davranışında doğrudan manipülasyon
- Hareketin yalnızca durum ve sonuç anlatması
- `prefers-reduced-motion` ve hareket dışı eşdeğer geri bildirim
- Platforma uygun dokunma ve klavye davranışı

Kanban sürükle ve bırak özelliği zorunlu olmayacaktır. Aynı durum değişikliği erişilebilir buton veya menü komutuyla yapılabilecektir. Backend state machine her durumda tek karar kaynağıdır.

### Visual direction

- Marka kişiliği: güvenilir, sade, düzenli
- Görsel strateji: sakin, düşük kromalı nötrler ve sınırlı semantik vurgu
- Renk, JobCard'ları dekoratif olarak çeşitlendirmek için kullanılmaz
- Kırmızı, turuncu ve yeşil hata, gecikme, uyarı ve başarı gibi anlamlı durumlara ayrılır
- Tipografi yoğun iş akışlarında okunabilir ve taranabilir kalır
- Mobil düzen, masaüstü Kanban'ın küçültülmüş hali olmaz
- Kartlar müşteri, durum, öncelik, tarih ve ürün miktarını kontrollü hiyerarşiyle gösterir
- Glassmorphism, gradient text, ağır blur, aşırı büyük boşluk ve dekoratif motion varsayılan değildir

### Accessibility requirements

- Hedef standart `WCAG 2.2 Level AA`dır
- Etkileşim hedefleri mümkün olduğunca en az `44 × 44 CSS px` olur
- Temel akışlar klavye ile tamamlanabilir
- Renk hiçbir zaman tek bilgi taşıyıcısı değildir
- Yüzde 200 metin büyütme ve uygun ekranlarda yüzde 400 reflow test edilir
- `prefers-reduced-motion` desteklenir
- Kritik erişilebilirlik ihlali bulunan akış tamamlanmış kabul edilmez

### Consequences

- *(2026-11-24 durum notu)* `DESIGN.md`, `web/src/ui/servora-visual-tokens.ts` ve sahip olunan `web/src/ui/antd/` adaptörleri canlı uygulamaya geçmiştir; aşağıdaki 2026-07-10 tarihî başlangıç notu korunur ancak aktif görsel kaynak artık `DESIGN.md` ve `servora-visual-tokens.ts` dosyalarıdır.
- Mevcut `DESIGN.md` başlangıçta pre-implementation seed olarak yazılmıştır. İlk görsel UI slice'ı gerçek CSS token ve ortak bileşenleri oluşturduğunda `impeccable document` scan modu çalıştırılmalı; sonraki ekranlara geçmeden renk, tipografi, spacing, elevation, component state ve motion token'ları kesinleştirilmelidir.
- Yeni ortak bileşenler default, hover, focus, active, disabled, loading ve error durumlarını kapsamalıdır.
- Apple tarzı spring veya gesture kodu yalnızca kullanıcı doğrudan manipülasyon yaptığında ve standart web davranışı yeterli olmadığında eklenmelidir.
- Sırf bu tasarım yönü için yeni bir animation dependency eklenmez. İhtiyaç gerçek bir etkileşimle kanıtlanırsa ayrıca değerlendirilir.
- UI acceptance criteria mobil kullanım, klavye, focus, zoom, reduced motion ve hata durumlarını içermelidir.

### UI Skill Precedence

UI çalışmaları şu bağlayıcı öncelik sırasına göre yürütülür:

1. `PRODUCT_REQUIREMENTS.md`, `PRODUCT.md`, `DECISIONS.md`, `AGENTS.md` ve kabul kriterleri ürün kararlarını belirler.
2. WCAG 2.2 Level AA ve kullanıcı güvenliği, estetik veya motion önerilerinin üzerindedir.
3. `DESIGN.md` onaylanan görsel sistemin kaynağıdır; seed durumunda kod oluşunca scan modunda gerçek token'larla yenilenir.
4. Impeccable, ürün arayüzünün birincil tasarım, değerlendirme ve kalite çerçevesidir.
5. Apple Design yalnızca dokunma geri bildirimi, doğrudan manipülasyon, gesture, sheet/drawer, kesintiye uğratılabilir hareket ve mekansal tutarlılık için seçici referanstır.
6. Apple Design'ın translucency, blur, bounce, haptic, sound ve dekoratif motion önerileri otomatik olarak uygulanmaz.
7. Backend state machine, yetki, idempotency, concurrency ve activity kuralları hiçbir UI skill'i tarafından değiştirilemez.
8. Yeni animation dependency yalnızca CSS ve mevcut web platformu yetersiz kaldığında, somut bir etkileşimle gerekçelendirilerek değerlendirilebilir.
9. Skill önerisi ürün bağlamıyla çelişirse Servora-Med ürün belgeleri kazanır.

### References

- Local UI quality framework: `impeccable` skill (`DESIGN.md` companion rules)
- Apple interaction reference: <https://github.com/emilkowalski/skills/blob/main/skills/apple-design/SKILL.md>
- Product context: `PRODUCT.md`

## UI-002: Configurability boundary

- **Date:** 2026-07-10
- **Status:** Accepted
- **Scope:** MVP and future UI configuration

### Decision

Servora-Med kontrollü kullanıcı tercihlerini ve kayıtlı görünümleri destekleyebilir. Canonical domain alanları, roller, state machine, onay kuralları, zorunlu teslim verileri, organization sınırı ve audit davranışı kullanıcı tarafından değiştirilemez.

MVP'de genel amaçlı `organization_settings` JSONB torbası, kullanıcı tanımlı tablo, özel alan sistemi, form builder veya workflow designer yapılmayacaktır.

Firma profili mevcut admin/auth kapsamı içinde; küçük kullanıcı tercihleri Kanban UI kapsamında ele alınabilir. Kalıcı kart düzenleri ve paylaşılan görünümler gerçek pilot ihtiyacı doğrulandıktan sonra tasarlanacaktır.

### Consequences

- Ürün birimleri, müşteri türleri, kart öncelikleri ve canonical status değerleri kullanıcı ayarı değildir.
- Görünen etiket veya renk ileride değişebilse bile backend canonical değerleri değişmez.
- Firma ayarı audit'i gerekirse JobCard activity tablosuna yazılmaz; ayrı bir audit tasarımı gerektirir.
- Bildirim tercihleri bildirim sistemi, logo yükleme ise dosya yönetimi kapsamı oluşmadan eklenmez.

## UI-003: Default rendered UI evidence workflow

- **Date:** 2026-11-05
- **Status:** Accepted by the product owner
- **Scope:** UI design, visual reviews and visual implementation by all contributors

### Decision

Use local Playwright + headless Chromium with deterministic synthetic data and
the actual React components as the default visual inspection method. Render
the real CSS, tokens, Ant provider and relevant shell/router context. Computer
Use is not the default; an explicit user request or a documented environment
limitation may justify another method.

The execution and evidence contract is
[docs/ui/visual-review-workflow.md](docs/ui/visual-review-workflow.md). It covers
fixture consistency, role/state coverage, responsive captures, reproducibility,
and bounded verification. Screenshots and mocked API responses establish rendered
UI behavior only; they do not establish backend correctness, production behavior,
physical-device behavior or complete accessibility acceptance.

This adds a review method to UI-001 without replacing its design direction,
skill precedence or accessibility requirements. It authorizes no new UI framework,
domain policy, blanket redesign or implementation of audit recommendations.

## UI-004: Single mobile navigation entry

- **Date:** 2026-11-19
- **Status:** Accepted by the product owner
- **Scope:** Authenticated shell below the 64rem breakpoint (mobile and tablet)

### Decision

Mobile and tablet (`< 64rem`) expose exactly **one** `Menü` control, and it lives
in the bottom navigation. The single mobile top bar keeps the resolved route
title and the notifications affordance only; it no longer owns a menu trigger.

The panel opens from the **right** edge, the same side as its trigger, and keeps
the existing interaction contract: focus enters the panel, focus is trapped while
it is open, Escape and the close control close it, and focus returns to the
trigger.

Menu content order is fixed:

1. account row — user name, role, and `Oturumu kapat`;
2. destinations in two groups: `Çalışma` (operational destinations) and
   `Hesap ve destek` (settings, documentation, help, backup);
3. no large brand block: the panel carries no logo, so the heading/close
   control, the account row, the grouped destinations, and the build label are
   the whole menu content.

The bottom navigation holds at most five slots. Each destination shows a small
inline SVG icon above an always-visible text label; the glyph is `aria-hidden`
and no icon library is introduced. Every target stays at least `44 × 44` CSS px.
One centered `Yeni iş` action opens the existing `NewJobMenu` sheet for the roles
that could already create jobs, replacing the jobs-list sticky create bar; it is
the only mobile create entry and it is reachable on every mobile route.

Bottom destinations, the menu panel, and the create action all derive from
`buildNavigationModel`. The previous `full`/`overflow` drawer split, the second
top-bar trigger, and the sticky jobs-list create bar are removed. Desktop
(`>= 64rem`) keeps the sidebar and its destination sections unchanged.

This record supersedes the conflicting lines of `DESIGN.md`:

- `Layout` → `Shell`: "drawer overflow" as part of mobile chrome;
- `Mobile top bar`: the Menu affordance and its target-size sentence;
- `New job control`: the mobile part that allowed a sticky jobs-list control in
  addition to the bottom-navigation entry;
- `Bottom navigation and Menü`: the overflow-drawer model and the
  "Overflow holds lower-frequency items" sentence;
- `Brand`: "Mobile/tablet (<1024px): the top bar shows no brand; the drawer
  shows brand" (the mobile menu now carries no brand);
- `Shell responsibility matrix` → `MobileTopBar`: the Menu affordance;
- `Preserved shell systems`: "bottom/overflow navigation behavior".

### Consequences

- `buildNavigationModel` owns placement for both the bottom navigation and the
  grouped menu panel; no shell component keeps a second role list.
- `AppShell` keeps one drawer mode and one trigger, so `aria-expanded` /
  `aria-controls` describe a single control per viewport.
- Removing the drawer brand keeps the account row and sign-out reachable without
  scrolling on small phones; the desktop sidebar brand and the login hero brand
  are unchanged.

### Short-viewport and enlarged-text exception (user-approved)

Normal mobile and tablet layouts (default text size and standard viewport
heights) remain unchanged: the bottom navigation holds up to five slots and
owns the sole `Menü` trigger, while the mobile top bar has none.

Two responsive adaptations apply strictly under constrained geometry:

1. **Enlarged-text 3/4-slot contraction:** When root text size exceeds
   `16.5px` (e.g. 200% text scaling) and the measured bottom navigation cannot
   fit five non-truncating slots at `>= 44 × 44` CSS px (`2.75rem`) targets,
   `AppShell` / `selectMobileBottomItems` steps the slot budget down to **4**
   (top two direct destinations + `Yeni iş` + `Menü`) or **3** (`İşler` +
   `Yeni iş` + `Menü`, or `İşler` + `Yeni iş` when in flow). Dropped direct
   destinations stay reachable inside the `Menü` panel.
2. **Short-viewport top-bar `Menü` exception:** Only when critically short
   mobile viewport geometry forces both bars out of fixed/sticky chrome and into
   document flow (`barsInFlow`, setting `--shell-mobile-top-height` and
   `--shell-mobile-bottom-height` to `0px`), the **single** `Menü` trigger
   moves from the bottom navigation into the mobile top bar (`drawerAction`)
   so the in-flow bottom bar stays compact. Only one `Menü` trigger exists in
   the DOM at any time; when layout changes remove a focused `Menü` trigger or
   a focused bottom-navigation link, focus transfers to the surviving `Menü`
   opener, and closing the drawer restores focus to the active opener.

## UI-005: Mobile job work priority

- **Date:** 2026-11-19
- **Status:** Accepted by the product owner
- **Scope:** Job detail and jobs list below 1024px (`64rem` shell gate)

### Context

The 2026-11-18 UI audit measured the real application at 390×844. On a job
detail page the five-step vertical lifecycle stepper consumed about 420px, so the
responsibility panel ("Şimdi sizden beklenen") and the primary commands
(**Kontrole gönder**, **Kontrolü tamamla ve işi kapat**, **Düzeltme için personele
geri gönder**) sat below the first screen. Manager-only overdue history rendered
as a long paragraph list above the stepper. Page heights reached 3.4k–6.1k px.

The jobs list spent the first screen on chrome: eyebrow, a horizontally clipped
quick-view strip with no scroll affordance, a search row and a Liste/Pano toggle
all preceded the first record, which started around 480px.

The revision-loop "attention" step used Ant `status: 'error'`, which renders
Critical Red and a failure glyph for a revision request. `DESIGN.md` reserves
Critical Red for errors and destructive outcomes; a revision request is an
attention state owned by Delay Amber.

### Decision

**Job detail below 1024px** renders in this order:

1. title and status/priority chips,
2. the compact lifecycle strip — five phase markers joined by a line plus the
   ordinal phase text such as `3 / 5 · Uygulanıyor` — as the card's signature
   header, directly below the heading,
3. the responsibility panel together with its primary command(s),
4. requirements, record details, notes and history.

*(2026-11-25 owner decision)* The lifecycle strip is the first surface below the
heading on both viewports: the owner reads the assignment-to-execution strip as
the job card's signature and asked for it "at the very top, right under the
heading, compact". The strip therefore precedes the responsibility panel and
every warning/notice surface; the primary command stays in the first screen for
a typical delivery job. The narrow strip keeps one row (markers plus
`3 / 5 · Uygulanıyor`); an attention phase shows `Dikkat gerekiyor` in Delay
Amber instead of the phase name. The expanded stepper and the always-present
ordered list keep the full phase list and state wording.

Manager-only lateness history becomes a collapsed disclosure below the workflow
instead of a paragraph list above it. The open lateness signal (deadline,
elapsed time, reminder action) keeps its place because it is an active
operational warning, not history.

**Desktop (≥1024px)** keeps the horizontal five-step stepper directly below the
heading — the same first position as the narrow strip — and keeps the decision
group in the work rail; its structure does not otherwise change.

**Attention semantics.** The revision/attention step uses Delay Amber with
explicit text (`Dikkat gerekiyor`) and an icon. It must never use Critical Red or
the Ant `error` status.

**Jobs list below 1024px** keeps the search field visible and moves the filters
and the Liste/Pano view switch into the existing filter sheet, so the first
record is reachable in the first screen. The status quick-view strip must show an
overflow affordance whenever it can scroll; clipping without an affordance is a
defect. A single select is an accepted alternative for that strip.

This supersedes the `DESIGN.md` "Job lifecycle guidance (detail-first)" bullet
`Mobile: vertical` **for the collapsed default only**: the full stepper is still
vertical when expanded, and the compact summary is the mobile default.

### Consequences

- Backend lifecycle, capability and permission rules remain the only source of
  the commands, their order and their visibility; this decision changes
  presentation order only.
- Accessible semantics stay intact: the ordered phase list with
  `aria-current="step"`, one primary action per responsibility region, native
  `<details>/<summary>` disclosure behavior, ≥44×44 CSS px targets, visible
  focus, and text/icon channels in addition to color.
- The disclosure must be a native `<details>/<summary>` or an existing owned
  adapter; no new dependency or motion system is introduced.
- The mobile create entry (UI-004 bottom-navigation `Yeni iş`), `NewJobMenu`,
  `AppShell` and shell surfaces are outside this decision.
- *(2026-11-25)* First-screen guarantee is measured against the real mobile
  shell, not the raw viewport: the in-flow sticky top bar and the fixed bottom
  navigation are both `3.75rem`, so at 390×844 the visible content band ends at
  y=784. A typical delivery job keeps its primary command fully inside that
  band. The open-lateness stress state (open lateness signal plus the
  responsibility and command panels) does not: its primary command starts near
  y=833, under the fixed bottom navigation. That case is a recorded, bounded
  exception in
  `web/scripts/job-detail-mobile-priority-geometry.mjs` (`firstScreen` evidence
  per case); the runner asserts it stays off-screen *and* cannot regress past its
  recorded budget, instead of claiming visibility.
- Visual evidence follows UI-003; geometry checks must prove that the primary
  command and the first job record are inside the first viewport at 390×844.

## UI-006: Scoped React performance skill

- **Date:** 2026-11-23
- **Status:** Accepted by the product owner
- **Scope:** Performance work in `web/` by all contributors and agents

### Decision

Vercel's `react-best-practices` skill is vendored at
`.claude/skills/react-best-practices/` (upstream `vercel-labs/agent-skills`
commit `5a37a63`, MIT). It is a selective performance reference, not a
design framework or a mandate to refactor. The binding Servora-Med scope note
at the top of its `SKILL.md` owns the details.

- Apply it only to a measured or reported `web/` performance problem, a
  `bundle:check` failure, an explicit performance review, or new data-fetching
  and large-list screens.
- Next.js, RSC, SSR/hydration, `server-*` and SWR rules do not apply to the
  Vite SPA. The Vite equivalent of `next/dynamic` is `React.lazy` + `Suspense`.
- The skill does not authorize new dependencies (`better-all`, SWR,
  `lru-cache`, etc.). AGENTS.md §10 still applies.
- No codebase-wide `memo` / `useMemo` / import rewrites. Applied rules cite
  evidence (React Profiler, Playwright timing or `bundle:report`).
- UI-001 precedence, accessibility, loading/error states, backend-owned truth
  and UI-003 rendered evidence win over any performance rule.

### Consequences

- Updating the vendored copy is a deliberate change that re-checks this scope
  against the new upstream rules. The skill must not be auto-updated.
- The upstream compiled `AGENTS.md` is not vendored, so that agent hosts do not
  read it as directory instructions.

## UI-007: Screen principles, screen types and decision form surface

- **Date:** 2026-12-01
- **Status:** Accepted by the product owner
- **Scope:** New and changed UI in `web/` by all contributors and agents

### Decision

Servora-Med adopts six screen principles: status-first, action-oriented,
progressive disclosure, context-aware, connected navigation and responsive
composition. Dashboard, list or queue, detail and form screens get separate
but compatible composition standards. A dashboard is an operations center for
decisions, not a passive data wall. Modules share one design language and
build the workflow they need instead of copying a fixed template.
[DESIGN.md § Screen principles and screen types](DESIGN.md#screen-principles-and-screen-types)
owns the rules.

- The principles complement DESIGN.md, UI-001/003/005, the AppShell contract
  and the Connected Workflows UI/UX acceptance gate. They do not replace them.
  They are not a reason to redesign an accepted screen, and a change made in
  their name must not regress accepted behavior or evidence without explicit
  owner approval.
- Decision surfaces are chosen by the decision's shape: a direct action stays
  a button, a short confirmation uses `CompactConfirmationAction`, a single
  reason uses `ReasonDialog`, a single consequence confirmation uses
  `ConfirmationAction`, and alternatives, conditional fields or a broad
  consequence review use the owned `ResponsiveFormDrawer` with a truthful
  `İşlem sonucu` preview. Existing dedicated form pages and accepted workflow
  surfaces such as `JobWorkflowDialog` keep their surface.
- Every decision surface follows the general safety rules in DESIGN.md: a
  recommendation is never applied automatically, a destructive option is never
  preselected, a preview is not a receipt, valid input survives refresh and
  conflict, unknown write outcomes are never resent automatically, and
  success, neutral, warning and error stay semantically distinct. Domain rules
  such as JOB-014 stay with their owning decisions.
- A standard list and an operational queue are different screen types. A
  queue's ordering policy (for example JOB-015/JOB-016) belongs to its owning
  decision and is not a default for other lists.
- Detail screens share the visual language but use a domain-specific
  information hierarchy. The JobCard order from UI-005 stays as accepted and is
  not copied to other record types.
- Dashboard counts match the scope and permissions of the screen they open,
  and not loaded, failed, stale and true zero stay distinct. Connected screens
  link to canonical records and never copy another module's data into a second
  source of truth.
- No generic decision form framework is introduced. The pattern grows through
  the existing drawer, form controls and feedback components.
- The first outcome-preview rollout candidates are the calendar job plan edit
  and linked follow-up creation. They and the later candidates listed in
  DESIGN.md each need their own slice, acceptance and rendered evidence.

### Consequences

- UI work reads the DESIGN.md section together with UI-001, PRODUCT.md and the
  applicable feature gate; AGENTS.md §15 lists UI-007 in the UI reading set.
  UI-007 alone does not authorize redesigning an accepted screen or opening
  new development scope. Reviews may cite a principle as a finding, but the
  principle does not override an accepted feature contract.
- Workflow stages remain those of the owning domain decisions. For example,
  recording a meeting outcome and creating its follow-up job stay separate
  stages (JOB-008).

## UI-008: Vendored, scoped impeccable skill

- **Date:** 2026-12-03
- **Status:** Accepted by the product owner
- **Scope:** UI design, review and implementation in `web/` by all contributors and agents

### Context

UI-001 names `impeccable` as the primary UI design and quality framework, but
the repository did not ship it. Claude Code sessions could not load it, and
other agent hosts used different, unpinned user-level copies (4.3.1 and 4.9.0
at the time of this decision), so agents started UI work from different
baselines.

### Decision

The upstream `impeccable` skill (`pbakaus/impeccable`, Apache-2.0, tag
`skill-v4.13.1`, commit `1fa36c1d1b478d7bb3bc8ec51c9a5e94ce2e7b61`, Claude Code
build) is vendored at `.claude/skills/impeccable/`. The binding OPNEX scope
section at the top of its `SKILL.md` owns the details.

- Only `SKILL.md`, `reference/`, `LICENSE` and `NOTICE.md` are vendored. The
  launcher, native binary, design-detector hooks, live-browser scripts, sign-in
  and update flows are not, so the skill adds no executable code, network
  access or project hooks.
- The authenticated product is an Operate surface. The skill refines work inside
  the existing OPNEX design language; a redesign, a new visual world and the
  expressive commands (`bolder`, `colorize`, `delight`, `overdrive`, `animate`)
  need an explicit owner request.
- `DESIGN.md`, `PRODUCT.md` and `DECISIONS.md` stay owner-approved policy. Skill
  commands that would write them produce a proposed diff for owner review.
- UI-001 precedence, UI-003 rendered evidence, UI-007 screen rules, accepted
  feature gates and AGENTS.md dependency rules win over any skill instruction.

### Consequences

- UI work loads the skill together with the UI reading set in AGENTS.md §15.
  A skill critique or audit is review input, not acceptance.
- Updating the vendored copy is a deliberate change that pins a new upstream
  commit, keeps the text-only scope and re-checks the scope section. The skill
  must not be auto-updated.
- User-level copies in other agent hosts are outside this repository; the
  vendored copy and its scope section are the project baseline. Hosts that do
  not discover `.claude/skills/` automatically, such as Codex, Gemini or
  OpenCode, read the pinned `SKILL.md` and its references directly, as AGENTS.md
  §15 states.

## UI-009: OPNEX UI pattern catalog

- **Date:** 2026-12-03
- **Status:** Accepted by the product owner (2026-12-05), including the wording of the five Wave 1 cards P-05, P-01, P-02, P-03 and P-14. It takes effect when merged.
- **Scope:** Wave 1 catalog selection/composition, review and incremental readiness for authenticated product UI. Documentation only; no implementation authorization.

### Context

The owner-approved structure in [UI-STANDARD-001 / S1](docs/backlog/2026-12-03-opnex-ui-pattern-catalog.md)
(#595) and UI-008 (#597) preserves the existing design language and addresses
repeated UI corrections by adding a pattern selection layer between design
tokens and owned components. The reviewed
[P-05 and enforcement proposal](docs/backlog/2026-12-03-ui-standard-001.md)
is input, not a replacement authority.

### Decision

- Keep [Pattern catalog](DESIGN.md#pattern-catalog) in DESIGN.md as the
  single owner of cross-screen pattern selection and composition; existing
  detailed design, UI-001/003/004/005/007/008 and feature/domain contracts
  remain binding. Adopt the five Wave 1 cards P-05, P-01, P-02, P-03 and P-14
  only with explicit owner approval of their wording. Do not adopt Wave 2/3
  candidates by implication. Existing accepted feature layout/behavior is
  not retroactively rejected or redesigned.
- P-14 is a protected OPNEX signature: existing UI-005 below-heading
  position, mobile compact/expandable and desktop horizontal presentations,
  attention semantics and domain-owned phases are retained. Extending or
  changing it requires an explicit scoped owner decision.
- Use the catalog selection, exception/owner-correction closure and evidence
  procedure in DESIGN.md and AGENTS.md §15; keep the vendored impeccable
  UI-008 baseline across agent hosts. Host-provided modern-web-guidance
  remains optional, not vendored. Skill findings are review input.
- Acceptance of a card is separate from readiness of a component or guard.
  No new framework, dependency, generic workflow engine or React Button
  wrapper. New owned layout primitives need a demonstrated gap, separate
  owner approval, one per slice, and tests/fixture evidence. Scoped
  ratchet and risk-tiered evidence never weaken existing acceptance.
  Preserve all stricter feature gates; no broad migration or retroactive
  forcing of a not-ready adapter.

### Consequences

S2 establishes the accepted policy text. S3 route/role
audit, S4 E0-L/fixture/ratchet (including CI changes and measured red/green
proof), S5 component hardening, S6 consumer adoption and later waves require
separate approval; the E0-F full existing acceptance stays in force. The
catalog does not change business state, permission, migration, release or
production rules. Preserve accepted exceptions and evidence; owner must
approve any new generalization, exception or supersession. S3–S6, runtime
code, CI changes, migration and production remain HOLD.

Amendment (2026-12-06, owner): delivery is restructured into per-pattern packets
(P-05 -> P-01 -> P-02 -> P-03; P-14 protected) as recorded in the catalog plan
§12. S3-B closes at its High/Medium scope; remaining Low rows are captured by
the packet that needs them. This changes sequencing only; every packet step
still needs separate approval and the HOLD list above is unchanged.

### P-01 closeout amendment — 2026-12-11

The owner accepted the [final P-01 report](docs/backlog/2026-12-08-ui-009-p01-closeout-review.md) and recorded **P-01 CLOSED — measured scope, tracked exceptions**. The closure exception covers the four recorded active PM-DRAWER-RETRY WebKit visible-focus cases. Those four cases and the two latent F39 reverse-focus cases retain **NOT PASS**. The F40/F36 focus-frame and NAV-200 follow-ups remain open. Existing measurement limits and NOT_RUN states are retained.

The [shared overlay-focus correction](docs/backlog/2026-12-11-p02-overlay-focus-webkit-tracking.md) is the first prioritized P-02 implementation slice. P-02 and the next UI-010 slice remain HOLD, P-14 remains protected, and Production remains HOLD.

### UI-GUARD-001 amendment — 2026-12-15

The owner accepted the [UI-GUARD-001 shared unsaved-changes guard](docs/features/ui-guard-001/README.md)
(data-router shell, one guard, `ConfirmationAction` leave confirmation and its
three-state copy) and asked for it to become part of the catalog rather than
stay a feature-only rule. P-02 now states how a form reports unsaved input and
that the topmost dialog alone owns keyboard and focus; P-03 states which
navigations the guard holds. This does not open a new packet, change a
business rule or widen UI-010: an open edit still never holds back access
loss (R-3), and an unconfirmed save keeps its original request (R-4). Other
forms adopt the guard in the authorized UI-GUARD-001 phases 4–5; production
HOLD is unchanged.

### P-06.5 amendment — 2026-12-16

The owner requested live results as the default across new modules and
development. [DESIGN.md P-06.5](DESIGN.md#p-065--live-search) owns the rule.
This supersedes the explicit-only Jobs search in #697. Keep advanced filters
explicit and keep record selection distinct from free-text filtering. Initial
adoption covers Customers, Products, Jobs and their shared search controls.
The 2026-12-17 follow-up moves all nine remaining raw search fields to
ListSearch. Scope, explicit selection, report filter drafts and palette
keyboard behavior remain specific to each surface. The source test has no
legacy exceptions. See the [migration checks](docs/evidence/ui-009-p065/README.md#remaining-nine-fields).
No backend matching, permissions, data model or release policy changes.

### OPNEX decisions and user effort

**2026-12-27 · Product owner decision.** Applies across OPNEX to new and changed workflows. Extends UI-007 and UI-009 within the existing six screen principles and pattern families. The [product principles](PRODUCT.md#opnex-genel-uygulama-ilkeleri) explain the intent. [DESIGN.md](DESIGN.md#decisions-and-user-effort) owns interaction rules and [UI-009 §9](docs/backlog/2026-12-12-ui-009-standardization-roadmap.md#9-operating-procedure-for-every-new-or-changed-ui) describes review.

Ask users for facts only they can supply and decisions they are authorized to make. Let the system reuse current data and enforce its own invariants. Show the consequence of the action. Reserve separate confirmation for a material consequence or independent evidence. Acknowledging an internal guarantee is never a substitute for enforcing it.

**Specific supersession.** For [JOB-008 independent routine start](#job-008--controlled-eng-b1-independent-routine-start-d03-5), this supersedes the product requirement for a separate no-takeover attestation and an unconditional second explanation in D03-5 and its UI handoff. An explicit action to plan a separate visit expresses the decision. Ask for a reason only under a defined, permitted exception. Keep authorized review, distinct purpose, assignee, future time, duplicate and conflict checks and preservation of prior work. A reason cannot override a conflict. Other approval, cancellation, sensitive action and customer verification requirements remain in force.

**Compatibility.** The current [API](SERVORA_MED_API_DRAFT.md#eng-b1-controlled-independent-routine-start) still requires `confirmIndependent: true` and `reason`. Coordinate client, server, validation, command identity, replay and restore before adopting the new interaction. Never fabricate a flag or reason for older servers. Preserve old receipts and historical interpretations. Record other conflicts against their owning contracts before changing behavior. This documentation decision does not authorize a release, alter permissions or certify existing screens.

## UI-010: Clean-state auto-refresh and protected edit sessions

- **Date:** 2026-12-10
- **Status:** Accepted by the product owner (2026-12-10): architecture, the `F40` pilot, rules R-1..R-7, status text `A-2` and `A-3` (changed-field highlighting later, separate). Slice 1 implementation authorized on 2026-12-10. It takes effect when merged.
- **Scope:** How a screen reacts when another session changes the record it shows. Slice 1 covers job detail and the `F40` manager recovery drawer only; other screens follow in later authorized slices.
- **Builds on:** [ARC-001](#arc-001-jobcard-concurrency-and-command-idempotency), the Weekly Report V1 Slice 2 remediation rule F-2, [UI-007](#ui-007-screen-principles-screen-types-and-decision-form-surface) and [DESIGN.md Decision forms](DESIGN.md#decision-forms).

### Context

Two-session reproduction (2026-12-10) showed that a change in another session
locks an open `F40` drawer and that its reload closes the drawer and drops the
manager's selections (`G-d`); that a deferred update stays pending after the
record editor is cancelled (`G-a`); and that a failed background read claims a
kept draft that does not exist (`G-b`). Proposal, evidence and the Slice 1
contract: [clean-state auto-refresh proposal](docs/backlog/2026-12-09-ui-clean-state-auto-refresh-proposal.md),
[evidence](docs/evidence/ui-010-auto-refresh/README.md).

### Decision

- With no open edit session and nothing in flight, a realtime or conflict
  signal reloads the canonical record automatically and the screen says
  *"Güncel bilgiler yüklendi."* as a non-focus-stealing status. The browser
  window is never reloaded.
- An open edit session (record editor, form drawer or dialog with input) is
  protected from the moment it opens, whether or not anything changed yet (R-6).
  The draft is kept, the change is explained and the user reloads explicitly;
  the reload keeps the form open and the draft, and re-validates it.
- R-1: after `VERSION_CONFLICT` the record and the draft are reconciled; the
  mutation is never resent automatically; the user confirms again.
- R-2: the opening snapshot, the canonical record and the draft stay distinct.
  Unchanged fields follow the record, changed fields are kept, and a same-field
  change on both sides is shown, never resolved silently.
- R-3: an open edit never holds back authorization loss, terminal status, offer
  validity or the JOB-015 risk evaluation.
- R-4: an ambiguous outcome is not a conflict; its original `clientActionId`,
  `expectedVersion` and payload are kept and never rebound by a refresh.
- R-5: opening during a read, fast close/reopen, repeated invalidations, late
  older responses and navigation to another record are covered by the existing
  session-lifetime, mutation-epoch and mutation-owner guards.
- R-7: if the selected decision is no longer possible, no other decision is
  selected automatically.
- A failed background read is reported as a failed update with a retry, never
  as a kept draft.
- RESCUE canonical refresh, mutation epoch, session lifetime, risk boundary and
  committed-receipt contracts are unchanged. No server, API or schema change;
  ENG scope is not widened. P-02 product work does not start before P-01 is
  complete. Production HOLD applies until separately released.

## DOM-001: Delivery purpose without financial tracking

- **Date:** 2026-07-10
- **Status:** Accepted
- **Scope:** MVP product delivery

### Context

A product left with a customer can represent a sale, sample, consignment, return, or another operational purpose. Quantity alone cannot distinguish these outcomes. The pilot does not need accounting or revenue tracking.

### Decision

Every delivery item stores one canonical purpose: `SALE`, `SAMPLE`, `CONSIGNMENT`, `RETURN`, or `OTHER`. It also stores positive quantity and actual delivery time.

MVP does not store unit price, discount, line total, revenue, margin, commission, invoice state, or payment state. `CONSIGNMENT` and `RETURN` do not create stock movements.

### Consequences

- Staff performance and delivery reports group quantities by purpose.
- Financial and inventory side effects require separate future domain designs.
- `staff_completed_at` remains submission time; `delivered_at` is the real delivery time.

## DOM-002: Structured Sales Meeting deferral

- **Date:** 2026-07-10
- **Status:** Superseded by DOM-007 after Slice 10 verification
- **Scope:** Pilot JobCard types

### Context

`SALES_MEETING` was listed as active without a structured model for meeting time, outcome, follow-up, and summary. Treating notes as the entire model would weaken reporting and create a false completion claim.

### Decision

Pilot core supports `PRODUCT_DELIVERY` and `GENERAL_TASK`. `SALES_MEETING` is delivered in a later slice with structured meeting details.

### Consequences

- The initial JobCard enum contains only pilot-core types.
- Quick-create and pilot completion criteria do not claim Sales Meeting support.
- Meeting details are designed and tested as a separate vertical slice.

## ARC-001: JobCard concurrency and command idempotency

- **Date:** 2026-07-10
- **Status:** Accepted
- **Scope:** JobCard mutations

### Context

Idempotency prevents one command from executing twice, but it does not prevent two different clients from overwriting each other's JobCard changes.

### Decision

JobCard stores `version INTEGER NOT NULL DEFAULT 1`. Field updates and named lifecycle commands provide `expectedVersion`; a stale value returns `409 VERSION_CONFLICT` without mutation.

Processed-action idempotency is required for JobCard creation, delivery-item creation, approval submission, manager approval, revision request, and cancellation. Ordinary reference-data updates do not use response-caching idempotency by default.

JobCard critical-action keys are bound to normalized semantic request identity, including
`expectedVersion` where applicable. Reusing a key with different intent returns
`409 CLIENT_ACTION_REUSED`; historical rows without a request hash fail closed.
Operation-key namespaces remain unchanged.

An unresolved client attempt retains its original key, version and complete request.
Retryable/ambiguous failures do not authorize a new key or edited request. The lifecycle,
meeting-result and retained-key JobCard create forms freeze semantic inputs and retry
the original request until replay/reconciliation succeeds or a definitive response
resolves the attempt. Realtime refresh must not rebind its version or payload.


### Consequences

- Successful JobCard writes increment version atomically.
- Idempotency and optimistic concurrency remain separate service concerns.
- UI must reconcile and explain stale-version conflicts.

## SEC-001: Hashed opaque cookie sessions

- **Date:** 2026-07-10
- **Status:** Accepted
- **Scope:** Browser authentication

### Context

Persisting raw bearer tokens and exposing them to Web Storage increases the impact of database disclosure and frontend script compromise.

### Decision

The server issues a high-entropy opaque session token, persists only `token_hash`, and sends the raw token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Sessions expire, can be revoked, and login is rate limited. Credentialed CORS and CSRF behavior are explicit.

### Consequences

- Login JSON does not contain a session token.
- Frontend does not store auth tokens in `sessionStorage` or `localStorage`.
- Raw tokens, cookies, and hashes are redacted from logs.

## ARC-002: Single-organization ownership boundary

- **Date:** 2026-07-10
- **Status:** Accepted
- **Scope:** V1 deployment and data ownership

### Context

The schema carries `organization_id`, but V1 is one company per deployment and does not provide SaaS tenant administration. Organization-scoped email uniqueness would also make email-only login ambiguous across future organizations.

### Decision

V1 is described as single organization. `organization_id` is retained as an explicit ownership boundary. Login email is globally unique case-insensitively. Client payload cannot choose organization identity.

All related JobCard, customer, contact, product, delivery-item, and assigned-user records must share the authenticated organization.

### Consequences

- V1 is not marketed or documented as multi-tenant SaaS.
- Service tests reject cross-organization access and relationships.
- Composite constraints may reinforce ownership where they remain maintainable.

## DOM-003: Canonical JobCard activity vocabulary

- **Date:** 2026-07-10
- **Status:** Accepted; vocabulary extended by JOB-006 with `JOB_ACCEPTED`
- **Scope:** JobCard activity timeline

### Context

The earlier documents mixed a generic `status_changed` event with specific lifecycle events, leaving duplicate activity behavior ambiguous.

### Decision

Canonical events are:

```text
JOB_CREATED
JOB_ASSIGNED
JOB_PLANNED
JOB_ACCEPTED
JOB_STARTED
JOB_SUBMITTED_FOR_APPROVAL
JOB_APPROVED
JOB_REVISION_REQUESTED
JOB_RESUMED
JOB_CANCELLED
JOB_FIELDS_UPDATED
DELIVERY_ITEM_ADDED
DELIVERY_ITEM_UPDATED
DELIVERY_ITEM_REMOVED
NOTE_ADDED
```

Lifecycle events carry old and new status. The same command does not also create a generic status-change event.

### Consequences

- Schema, API, tests, reports, and UI timeline use the same uppercase vocabulary.
- Activity rows are append-only and written in the business transaction.
- Organization-setting audit is not mixed into JobCard activity.

## ARC-003: Customer aggregate, Contact routing, and shared lock protocol

- **Date:** 2026-07-13
- **Status:** Accepted
- **Scope:** Slice 05 CRM

### Context

Customers are organizations such as clinics or dealers, while Contacts are people such
as doctors or purchasing officers. Treating both as one record would make ownership,
primary-person defaults, JobCard history, and lifecycle rules ambiguous. CRM lifecycle
commands also share rows with People deactivation and JobCard creation, so independent
check-then-write transactions could race.

### Decision

Customer is the aggregate root and Contact is always addressed below it at
`/api/customers/:customerId/contacts/:contactId`. A Customer has at most one optional
responsible Staff user in the pilot. The first active Contact becomes primary;
`make-primary` atomically replaces it. JobCards may reference one optional active Contact
that belongs to their selected Customer.

Cross-module writes use `users -> customers -> contacts -> job_cards` lock order and
stable UUID ordering within one row type. Customer and Contact mutations use integer
versions and explicit lifecycle commands. React Router supplies stable list/detail URLs;
backend authorization remains the source of truth. Identity and login state remain owned
by the application shell: an authenticated visit to `/login` replaces that history entry
with `/jobs`, while requested Customer/Contact deep links and refreshes remain intact.

### Consequences

- There is no top-level Contact collection, generic CRM notes field, or many-to-many
  Customer/Staff assignment table in the pilot.
- Staff can read organization CRM records but mutations remain Admin/Manager-only.
- Staff deactivation clears Customer assignments in the same transaction.
- Customer detail JobCard summaries are bounded and preserve assigned-Staff visibility.
- UI route guards are navigation behavior, never an authorization boundary.
- JobCard notes, safe timeline, role-scoped list, and read-only desktop board were completed in Slice 07.

## DOM-004: Informational Product catalog boundary

- **Date:** 2026-07-13
- **Status:** Accepted
- **Scope:** Slice 06 Product Catalog

### Context

Servora-Med needs Products that field teams can find and select in operational records.
Treating the catalog as an inventory or accounting master would prematurely introduce
SKU discipline, stock units, currencies, price history, and warehouse policy that the MVP
does not use.

### Decision

Only Product name is user-required. SKU, brand, category, model, unit, and reference price
are optional informational fields. SKU is neither normalized nor unique. Unit has no
invented default. Reference price is nullable, non-negative when present, has no currency
or financial meaning, and is not copied into delivery items.

Product reliability is protected through organization ownership, Admin/Manager mutation
authority, Staff read-only access, integer optimistic versions, named activate/deactivate
commands, and safe management audit. Deactivation blocks future selection but does not
rewrite historical delivery snapshots.

### Consequences

- Migration 005 relaxes existing SKU/unit constraints instead of creating a new table.
- Delivery unit snapshots become nullable; historical values remain unchanged.
- The Product HTTP API becomes the canonical web catalog source with search and pagination.
- JobCard validates Product eligibility within its own transaction and never calls HTTP.
- The legacy `/api/reference/products` path is removed after delivery creation adopts the
  canonical paginated catalog selector; Customer reference loading is unchanged.
- Inventory, warehouse, barcode, costing, currency, price-history, invoice, and accounting
  behavior require a later separately approved design.

### Verification

Implemented and verified on 2026-07-13 through migration 005, transaction/concurrency
tests, authenticated disposable-PostgreSQL tracing, full server/web gates, and Playwright
desktop/mobile/accessibility acceptance. No inventory or accounting behavior was added.

## DOM-005: JobCard notes use application-contract append-only semantics

- **Date:** 2026-07-13
- **Status:** Accepted
- **Scope:** Slice 07 JobCard Workspace

### Context

Operational notes must remain visible with historical JobCards and must not have ordinary
edit or delete flows. They are not a regulatory ledger that requires physical database
immutability under every controlled maintenance operation.

### Decision

Notes are append-only through the application contract. The public API and repository
expose no update or delete operation, the service offers append/list behavior only, and
the UI offers no edit or delete control. Note insertion and its `NOTE_ADDED` activity are
atomic. Migration 006 does not add an `UPDATE`/`DELETE` prevention trigger.

### Consequences

- Route, service/repository-surface, transaction, and UI tests protect the application
  contract.
- Documentation must not claim that note rows are physically immutable in PostgreSQL.
- Controlled data correction and maintenance remain possible without hidden trigger
  behavior; any future stronger compliance requirement needs a separate decision.

### Verification

Migration 006, real PostgreSQL note concurrency/replay/rollback, terminal note append,
application-surface mutation absence, Unicode whitespace validation, and web retry/action
ID behavior were verified in Slice 07. Notes do not increment JobCard version.

## DOM-006: Operational reports use approved work and canonical event time

- **Date:** 2026-07-14
- **Status:** Accepted; universal personal-result attribution partially superseded
  by REPORT-001 (2026-11-04, product contract accepted; implementation pending),
  then confirmed for every Staff report metric by REPORT-002 (2026-11-23).
- **Scope:** Slice 08 Staff Profile and Operational Reports

The original decision below is retained. REPORT-001 replaces current-assignee
attribution for the new approved personal-activity/commercial-result metrics.
REPORT-002 (2026-11-23) amends that replacement for every Staff report metric:
attribution stays with the assignee at completion and no separate performer
capture is added. Current workload and existing delivery-report contracts
remain unchanged.

### Context

Operational delivery and Staff summaries could otherwise mix unapproved field input,
approval time, actual delivery time, nullable units, and current catalog labels. That
would make the same business question produce different answers across profile,
dashboard, and delivery-report screens.

### Decision

Delivery quantities and Staff delivery output use only manager-approved `COMPLETED`
Product Delivery JobCards. Quantity is grouped by persisted `delivered_at`, purpose, and
nullable unit and remains an exact three-decimal-scale string. Persisted unit spelling,
case, and `null` are not normalized during reporting. Product grouping uses delivery-time
snapshots. Returns remain positive under `RETURN` and are not netted against sales. Group
pagination counts canonical grouped rows rather than raw delivery-item rows.

Every Staff operational and delivery report attributes work through
`job_cards.assigned_to`. Submitter, creator, approver, and activity actors describe
lifecycle actions but never replace the assigned Staff owner. The same rule governs Staff
summaries, Staff grouping, and Staff filters.

Dashboard counters and trend, Staff JobCard counters, and approval queue metrics include
every JobCard type. Delivery report quantities and Staff purpose quantities include only
`PRODUCT_DELIVERY`. Activating `GENERAL_TASK` therefore extends operational and approval
metrics without giving a General Task any delivery quantity.

Completed JobCard counts use `manager_approved_at`; cancelled counts use `cancelled_at`;
approval age uses `staff_completed_at`; overdue state compares `due_date` with the
organization-local current date. Reports use paired inclusive local dates, default to the
current local month, and permit at most 366 calendar dates.

A read-only Reports module owns and implements the canonical
`StaffOperationalSummaryPort`. Existing People profile counters remove their second SQL
definition and consume `getOne`/batch `getMany` through composition-root injection.
`listStaff` uses one batch aggregation rather than a query per person. Reports never calls
People service or HTTP, and the dependency direction creates no circular runtime
dependency. The initial UI uses counters, accessible tables, and one daily
completed-JobCard trend without a chart dependency.

Approval elapsed time is non-negative through
`GREATEST(requestTime - staff_completed_at, interval '0 seconds')`. Approval summaries
cover the complete queue before pagination; pending count equals both response `total`
and the sum of the four age buckets. A future submission timestamp contributes zero
minutes to the first bucket.

### Consequences

- Waiting-approval, revision-requested, and cancelled deliveries do not inflate approved
  delivery output.
- A record approved later appears under its actual historical delivery date.
- Unknown, `adet`, `kutu`, and other units remain distinct and are never summed together.
- Delivery totals mean grouped-row counts, quantities always expose three decimal places,
  and frontend code never parses quantities for arithmetic aggregation.
- Dashboard state counters are point-in-time; completion and cancellation counters are
  period-based and labeled accordingly.
- Missing, cross-organization, non-Staff, and malformed Staff report identifiers share
  `404 STAFF_PROFILE_NOT_FOUND`; malformed UUIDs are rejected before PostgreSQL access.
- Stable `/reports`, `/reports/deliveries`, `/reports/approvals`, and
  `/staff/:staffUserId/reports` routes own their defined date, grouping, Staff, and offset
  state in the URL; changes reset pagination and invalid URL values use replace navigation.
- Slice 08 adds no report table, materialized view, cache, or speculative index migration.
- Revenue, margin, commission, stock, invoice, payment, and employee-ranking metrics
  remain outside MVP.

## DOM-007: Structured Sales Meeting uses two-stage planning and actual-result reporting

- **Date:** 2026-07-15
- **Status:** Accepted and verified; planned-time field superseded in part by JOB-006
- **Scope:** Slice 10 Structured Sales Meeting

### Context

A Sales Meeting must be schedulable before it occurs, but outcome reporting must use the
actual event rather than a planned date or free-text note. Requiring the result at create
time would prevent planning; modeling the meeting as General Task plus notes would make
outcomes and follow-up intent unreliable.

### Decision

`SALES_MEETING` is the third canonical JobCard type and uses two stages. Create records a
required planned calendar day and atomically creates one nullable one-to-one detail row.
After the meeting, the assignee records `meetingAt`, meaning the actual instant, one
canonical outcome, and a normalized summary.

**Historical note:** Slice 10 originally used `dueDate` as the planned organization-local
day and explicitly rejected a separate `scheduledAt`. JOB-006 introduces canonical
`scheduledAt` as the planned instant; Sales Meeting create now requires both
`scheduledAt` (planned instant) and `dueDate` (organization-local calendar day derived or
supplied for list/deadline presentation).

The closed outcome vocabulary and Turkish labels are:

```text
POSITIVE           -> Olumlu
FOLLOW_UP_REQUIRED -> Takip gerekli
NO_DECISION        -> Karar verilmedi
NOT_INTERESTED     -> İlgilenmiyor
```

`nextFollowUpAt` is optional for every outcome, including `FOLLOW_UP_REQUIRED`; the UI
strongly recommends it for that outcome without required semantics. When present it must
be strictly later than `meetingAt`. Submit checks Customer, assignee, then structured
readiness and permits actual meeting time up to 15 minutes after authoritative request
time for clock tolerance.

Meeting result mutation uses the parent JobCard version and appends only changed field
names in `MEETING_DETAILS_UPDATED`. Staff outcome reporting attributes ownership through
`job_cards.assigned_to`, includes only manager-approved completed Sales Meetings, and
filters by actual `meeting_at`. Operational counters include the type; delivery quantity
reports remain Product Delivery-only.

### Consequences

- Planning and result capture remain separate mobile tasks under one lifecycle.
- Notes supplement but never replace the structured outcome and summary.
- Adding an outcome requires an explicit migration and API/UI/report vocabulary change.
- No automatic follow-up JobCard, notification, scheduler, calendar event, generic JSON
  details model, report cache/table/view, financial behavior, or inventory behavior is
  created by this decision.

### Verification

Verified at implementation commit `d93441802832f91fe149b603fb55ef2a29b04089` with
migration 007 clean/upgrade/rollback/no-reapply coverage, ordinary and PostgreSQL-enabled
server suites, complete web suite, production builds/audits, and the Staff/Manager
Playwright acceptance flow.

## JOB-004: Approval review is an explicit immutable snapshot

- **Date:** 2026-07-16
- **Status:** Accepted
- **Scope:** Shared JobCard approval lifecycle and Sales Meeting visibility

### Decision

1. `WAITING_APPROVAL` content is read-only. Assigned Staff must call the named,
   idempotent `withdraw-from-approval` command before editing; withdrawal returns the card
   to `IN_PROGRESS` and appends `JOB_APPROVAL_WITHDRAWN` without rewriting submission history.
2. Assigned Staff may cancel only their own `WAITING_APPROVAL` JobCard with a mandatory
   reason. This does not grant Staff cancellation in any other state.
3. Sales Meeting result and Staff-note writes begin at `IN_PROGRESS`, remain correctable in
   `REVISION_REQUESTED`, and use exact `409 JOB_NOT_EDITABLE` elsewhere.
4. `COMPLETED` and `CANCELLED` remain terminal. Reviewers retain approve/request-revision;
   they do not silently edit submitted content.

### Consequences

- Migration 008 additively extends the activity check constraint; applied migration 007 is
  unchanged.
- Approve, revision, withdrawal, and cancellation races serialize through the existing
  versioned row lock and critical-action transaction.
- Product Delivery and General Task note behavior is unchanged.

## JOB-005: Job lifecycle clarity uses backend workflow facts and frontend presentation SSOT

- **Date:** 2026-07-17
- **Status:** Accepted
- **Scope:** JobCard workflow read model, presentation adapter, approval UX language
- **Supersedes in part:** JOB-004 item that implied only assigned Staff may withdraw; the
  2026-07-16 meeting-lifecycle design sentence that excluded Manager/Admin withdrawal

### Context

The JobCard state machine, named commands, and immutable `WAITING_APPROVAL` snapshot already
existed. Detail UI still presented short command buttons without phase, responsibility, or
consequence guidance, and React risked reimplementing permission and readiness rules.

### Decision

1. **Manager/Admin withdrawal is intentional.** Assigned Staff, Manager, and Admin may
   execute `WITHDRAW_FROM_APPROVAL` from `WAITING_APPROVAL`. Another Staff user remains
   forbidden. Management editing of a waiting Sales Meeting first withdraws, then opens
   edit after the canonical `IN_PROGRESS` response.
2. **Submission readiness is backend-owned.** One structured evaluator powers both
   `submissionReadiness` on detail and `SUBMIT_FOR_APPROVAL` validation. Frontend maps
   stable requirement codes to Turkish labels and must not recompute `ready`.
3. **Turkish copy and layout are frontend-owned.** One pure presentation adapter owns phase
   labels, responsibility copy, transition labels/consequences/confirmations, success
   messages, and compact list/board summaries. Backend responses stay label-free.
4. **No migration and no new dependency.** Lifecycle facts reuse existing columns and
   activity; future revision/cancel reasons use existing activity `metadata`. Historical
   rows without reason metadata return `reason: null`.
5. **Permission and expected responsibility remain separate.** Management intervention on
   Staff-owned phases may stay secondary even when the backend allows it.

### Consequences

- Detail responses include actor-scoped `workflowContext`; list/board receive only
  actor-scoped `allowedCommands`.
- User-facing controls use consequence-led labels such as `Kontrole gönder`,
  `Kontrolü tamamla ve işi kapat`, and `Düzeltme için personele geri gönder` rather than
  ambiguous `Onaya gönder` / `Onayla` alone.
- Automated gates cover policy matrices, readiness parity, presentation matrices, and UI
  composition. Live keyboard/focus role acceptance and remote CI remain explicit evidence
  gates when environment access allows.

### References

- Design: `docs/superpowers/specs/2026-07-17-job-lifecycle-clarity-design.md`
- Plan: `docs/superpowers/plans/2026-07-17-job-lifecycle-clarity.md`

## JOB-006: Staff assignment acceptance and planned/actual scheduling separation

- **Date:** 2026-07-17
- **Status:** Accepted
- **Scope:** JobCard lifecycle statuses, acceptance authority, scheduling facts, delivery
  planned vs actual times, assignment-stage notes, list-card navigation
- **Supersedes in part:**
  - Active state machine rows that listed `PLANNED` / `PLAN` as an operational status and
    command (PRODUCT_REQUIREMENTS, architecture, API, schema drafts; AGENTS.md historical
    status list remains product-goal language until this decision is applied in code)
  - DOM-007 sentence “No `scheduledAt` is introduced”
  - JOB-005 presentation that treated optional planning as a skippable `PLANNING` phase
    with direct `NEW -> IN_PROGRESS`
  - Note policies that forbade Sales Meeting notes before `START`

### Context

`PLANNED` did not prove that the assigned Staff member accepted the work: Managers and
Admins could execute `PLAN`, Staff could start from `NEW` without planning, and planned
instants were mixed with actual delivery/meeting times. Assignment-stage communication
was blocked for meetings before start, and list cards required an expand-summary step.

### Decision

1. **Acceptance replaces planning as a lifecycle state.** Active statuses are
   `NEW | ACCEPTED | IN_PROGRESS | WAITING_APPROVAL | REVISION_REQUESTED | COMPLETED |
   CANCELLED`. Canonical command `ACCEPT_ASSIGNMENT` moves `NEW -> ACCEPTED` and appends
   `JOB_ACCEPTED`. Only the currently assigned Staff member may accept. Manager/Admin may
   assign or reassign but never accept on behalf of Staff. Staff-created self-assigned
   jobs are created as `ACCEPTED`.
2. **Start requires acceptance.** `START` is allowed only from `ACCEPTED`. Direct
   `NEW -> IN_PROGRESS` is removed. Historical jobs already past `ACCEPTED` may lack
   acceptance facts; the UI presents absence as “not recorded,” never fabricated.
3. **Migration 009 maps legacy `PLANNED -> NEW`.** Historical `planned_at` and
   `JOB_PLANNED` activity remain readable legacy history. New application code does not
   write `plannedAt` or execute `PLAN`. Active filters, board columns, and status labels
   must not expose `PLANNED`.
4. **`scheduledAt` is the canonical planned instant.** Product Delivery and Sales Meeting
   require it on create (web defaults via one pure local-time helper); General Task is
   optional. `meetingAt` and delivery-item `deliveredAt` remain actual times and must not
   be backfilled from the planned default. Pre-submission delivery lines may omit
   `deliveredAt`; submission still requires a valid actual time on every item.
5. **Acceptance invalidation.** Management may change `assignedTo` or `scheduledAt` only
   while status is `NEW` or `ACCEPTED`. Reassigning `ACCEPTED` or management changing the
   schedule after acceptance returns the job to `NEW` and clears `acceptedAt` /
   `acceptedBy`. Staff schedule edits do not clear their own acceptance. After `START`,
   schedule and assignee are immutable for normal patch.
6. **Assignment-stage notes.** Assigned Staff (and management with reach) may
   `VIEW_NOTES` / `ADD_NOTE` in `NEW` and `ACCEPTED` for all types, including Sales
   Meeting. Meeting result fields remain blocked until `IN_PROGRESS`.
7. **List interaction.** Job list/board cards open detail directly; expand-summary
   disclosure is removed. Commands remain separate controls above the stretched title link.
8. **Readiness refresh.** After a successful Sales Meeting result save, the client reloads
   canonical Job detail so `submissionReadiness` and version facts stay backend-owned.

### Consequences

- Board columns and staff open counters use `ACCEPTED` instead of `PLANNED`.
- API surface: `POST /api/job-cards/:id/accept`; no public `/plan` route.
- Applied migrations 001–008 remain immutable; only migration 009 introduces the new
  columns and status constraint.
- Frontend presentation uses phases without a skippable “Planlama atlandı” planning step;
  scheduling appears as independent planned-time copy or badge, never as a status.

### References

- Design: `docs/superpowers/specs/2026-07-17-job-acceptance-scheduling-design.md`
- Plan: `docs/superpowers/plans/2026-07-17-job-acceptance-scheduling-plan.md`

## OPS-001: Initial pilot topology is macOS + Cloudflare Tunnel

- **Date:** 2026-07-15
- **Status:** Accepted
- **Scope:** Pilot hosting topology for Servora-Med

### Context

Slice 11 delivered Ubuntu VPS-oriented hardening (systemd, public Caddy TLS templates, backup scripts). The immediate pilot needs a path that does not require opening inbound application or database ports on a public VPS.

### Decision

1. **Initial pilot topology** is a single macOS host running loopback Fastify + loopback Caddy, reached via a **named Cloudflare Tunnel** with HTTPS at Cloudflare Edge.
2. **Ubuntu VPS** (Slice 11) remains a **supported reference** topology, not abandoned.
3. **No inbound** application (e.g. 3000) or PostgreSQL ports for pilot; no router port forwarding for the app.
4. Cloudflare Tunnel **does not** replace Servora-Med session authentication and **does not** satisfy offsite backup requirements.
5. **WebSocket** remains evidence-gated and is scheduled as Slice 13 (entry criteria unchanged).

### Consequences

- Pilot operators follow `docs/operations/local-macos-cloudflare-tunnel.md`.
- Canonical cloudflared service model for pilot is **boot-time LaunchDaemon** (`sudo cloudflared service install`) with config under `/etc/cloudflared/`. Login-dependent LaunchAgent is a development alternative only.
- Tunnel Caddy uses explicit `http://<public-fqdn>:8080` with `bind 127.0.0.1` so public `Host` matches the site address; origin is local HTTP while browsers use HTTPS at Cloudflare edge.
- Client IP for login rate limits flows: `CF-Connecting-IP` → Caddy trusted loopback proxy + `client_ip_headers` → `X-Forwarded-For {client_ip}` + `X-Forwarded-Proto: https` → Fastify `TRUSTED_PROXY=loopback`.
- Local header spoof toward loopback Caddy is treated as **host compromise**, not a remote rate-limit bypass claim.
- Ingress validation against non-default config paths must pass explicit `--config` so personal `~/.cloudflared` configs are not silently used.

## OPS-002: Backup & Recovery V1 architecture is R2 + age + worker, with BR0 contracts

- **Date:** 2026-08-22
- **Status:** Accepted
- **Scope:** Backup & Recovery V1 mimarisi ve BR1–BR7 uygulama kontratları (BR0, yalnızca dokümantasyon)

### Context

MVP, betik tabanlı bir yedekleme yığınını (`backup-postgres.sh`, systemd/launchd timer, `restore-rehearsal.sh`) teslim etti ve ürün sınırı olarak "backup_status tablosu yok, uygulama içi yedekleme arayüzü yok" kaydedildi. Felaket kurtarma yeteneği (şifreli dış merkez kopya, doğrulanmış geri yükleme) bu sınırın ötesinde kalıyor. Onaylanmış ürün kararları, BR0 dokümantasyon dilimiyle depoya taşınmaya hazır hale getirildi.

### Decision

1. **BR0 yalnızca dokümantasyondur**: `docs/operations/backup-recovery/` altındaki mimari ve kontrat dosyaları; motor, migration, API, UI ve Cloudflare kaynağı eklenmedi.
2. **Backup/Restore (felaket kurtarma) ile Export/Import (veri taşınabilirliği) ayrı alanlardır**; modelleri, API'leri ve UI kavramları paylaşılmaz.
3. **Yedekleme kurulum seviyesinde (installation-level) altyapı durumudur**, organizasyon kaynağı değildir; backup tabloları `organization_id` taşımaz (gerekçeli istisna, emsal: `schema_migrations`).
4. **V1 uzak hedefi Cloudflare R2'dir** (özel bucket, en az ayrıcalıklı Object Read & Write token); Bucket Lock ve lifecycle operatör yönetiminde kalır ve Bucket Lock, AWS S3 Object Lock API uyumluluğu olarak ele alınmaz.
5. **Şifreleme yüklemeye kadar olur**, özel kripto yasaktır; onaylı yön age/X25519 genel anahtarlı şifrelemedir. Üretim sunucusu yalnızca genel recipient tutar; özel decrypt kimliği kalıcı olarak VPS'te bulunmaz.
6. **Canonical bütünlük, şifreli objenin SHA-256'sıdır** ve uzaktan akış doğrulaması ile kazanılır; ETag kanonik checksum değildir. Yükleme başarısı tek başına yedek başarısı değildir. Expected ciphertext checksum, `backup_runs`'dan bağımsız olarak R2 obje custom metadata'sında (`x-amz-meta-servora-sha256`) da taşınır; böylece metadata tabloları kaybolsa bile decrypt öncesi doğrulama yapılabilir. Metadata bir kriptografik imza değildir: gizlilik ve ciphertext bütünlüğü age'den, bozulma tespiti checksum'lardan, mevcut objelerin silinme/üzerine yazılma koruması Bucket Lock'tan gelir; **üretici otantikliği (provenance) V1'de kriptografik olarak kanıtlanmaz** — age recipient public olduğundan, R2 yazma erişimi ve public recipient'ı elinde tutan ele geçirilmiş bir runtime yeni ve söz dizimsel olarak geçerli bir arşiv enjekte edebilir. İmzalı arşiv tanımlayıcısı (ayrı güven alanından) gelecekte isteğe bağlı bir sağlamlaştırmadır, V1 kapsamı dışındadır.
7. **Yedek oluşturma asenkronudur**: HTTP istek ömrü içinde yürütülmez; ayrı worker süreci + PostgreSQL iş durumu (Redis/BullMQ yok), kurulum başına en fazla 1 etkin yedek, yedek/geri yükleme karşılıklı dışlayıcıdır.
8. **V1 geri yükleme operatör kontrollüdür** (`servora-backup` CLI): önce yeni/ayrı bir hedef veritabanına doğrular, üretim DB'sini asla ilk adımda ezmez, üretim geçişi (cutover) ayrı ve kontrollü bir işlemdir; geçiş öncesi PRE_RESTORE güvenlik yedeği zorunludur. Normal web arayüzünde geri yükleme butonu yoktur.
9. **MVP ürün sınırı ("uygulama içi yedekleme arayüzü/tablosu yok") V1 için OPS-002 ile geçersiz kılınır**; sınır, BR1 (domain) ve BR6 (admin UI) slice'ları gerçekten birleşene kadar yürürlükte kalır. BR5'e kadar mevcut betik yığını işletme sözleşmesi olarak kalır ve operatör uyarı izleyicisi `backup_runs` doğrulanmış yedek kaynağıyla uzlaştırılır (ikinci bir izleme modeli kurulmaz).
10. **Başarı ölçütü geri yükleme kanıtıdır**: temiz hedefe geri yükleme + Servora'nın geri yüklenen veriyle çalışması (16 adımlı kabul testi); yalnızca yedek dosyası oluşması V1'i tamamlamaz.

### Consequences

- `backup_runs` durum modelinde `SUCCESS` satırlarında `failure_code` her zaman NULL'dur; doğrulanmış yedek üzerindeki ölümcül olmayan operasyonel durumlar (ör. `CLEANUP_FAILED`) `warning_code` ile taşınır — BR1 migration'ı bu invariant'ı CHECK kısıtı ile korur.
- Uygulama sırası BR1–BR7 yol haritası ile sabittir (`docs/operations/backup-recovery/architecture.md` §16); slice'lar §2'deki karar kaydını yeniden açamaz, çelişki görürlerse en dar uzlaştırmayı önerirler.
- Backup yönetimi V1'de yalnızca ADMIN'dir ve bilinçli olarak Manager yeteneklerinden dardır; geri yükleme hiçbir uygulama rolüne açık değildir.
- `docs/operations/backup-restore.md` MVP yığını için geçerliliğini korur; BR0 bu sayfada yalnızca yönlendirme notu ekler.
- Backup tabloları, denetim olayları (`BACKUP_*`) ve admin API kontratları BR1'de mevcut şema/API/denetim konvansiyonlarına (CHECK kısıtlı enum'lar, AppError kodları, `audit_events`) uyumla taşınır.

### References

- Mimarî ve karar kaydı: `docs/operations/backup-recovery/architecture.md`
- Arşiv/depolama kontratı: `docs/operations/backup-recovery/archive-and-storage-contract.md`
- Platform kontratları: `docs/operations/backup-recovery/platform-contracts.md`
- MVP yığını: `docs/operations/backup-restore.md`

### Current-state reconciliation addendum — 2026-08-29

The BR0 context and decision text above preserve the state and provenance of
the accepted OPS-002 record. Since then, BR1–BR7 have been merged on canonical
`main`: the installation-scoped backup domain, execution contracts, worker,
operator restore CLI, and the capability-gated ADMIN Backup & Recovery UI/API
are implemented. The MVP product boundary in item 9 is therefore no longer a
claim that the current repository has no backup tables or UI.

The legacy `backup-postgres.sh`/timer/rehearsal stack remains an active
operator contract until a separately authorized production worker and cutover
transition. Production worker enablement, real-R2 DR acceptance, host
configuration, offsite retention, host restore rehearsal, monitoring cutover,
and production restore/cutover remain unproven or unauthorized. Export/Import
remains a separate deferred business-data domain; no `SYSTEM_OPERATOR` role is
introduced by this reconciliation.

## OPS-003: BR3 yedek şifrelemesi native age post-quantum HybridRecipient kullanır (ML-KEM-768 + X25519)

- **Date:** 2026-08-23
- **Status:** Accepted
- **Scope:** Backup & Recovery V1 şifreleme dilimi (BR3): recipient türü, araç sürümü ve anahtar custodysi

### Context

OPS-002, BR0 zamanında henüz somut uygulama seçimi yapılmadan önce şifreleme yönünü "age/X25519 genel anahtarlı şifreleme" olarak kaydetmişti ve BR3'te bu noktanın güncel upstream durumuyla yeniden değerlendirilmesini açıkça şart koşmuştu (kayıtlı reviewer notu: classic X25519 ile güncel post-quantum hibrit yöneliminin BR3'te karşılaştırılması). BR3'te bu kapı çözüldü: age 1.3.0 (Aralık 2025) native post-quantum recipient desteğini getirdi — HPKE temelli, ML-KEM-768 + X25519 hibrit KEM. Yedek arşivleri on yıllar saklanabildiğinden ("harvest now, decrypt later" tehdidi) uzun süreli gizlilik için post-quantum recipient makul maliyetsizdir ve upstream tarafından birinci sınıf desteklenir; ayrı bir eklenti/kriptografi katmanı gerektirmez.

### Decision

1. **Native age HybridRecipient (ML-KEM-768 + X25519) kullanılır.** Karar yalnızca OPS-002'nin "recipient türü" yönünü yerinden alır; OPS-002'nin geri kalanı (şifreleme yükleme öncesi olur, özel kripto yasak, üretim yalnız public recipient tutar, canonical bütünlük uzaktan doğrulanmış ciphertext SHA-256'sıdır) aynen yürürlüktedir.
2. **Encoding aileleri:** public recipient `age1pq1…` (~1.959 karakter), private identity `AGE-SECRET-KEY-PQ-1…` ile başlar. Üretimde kabul edilen tek recipient ailesi `age1pq1` native hibrit biçimidir; classic X25519 (`age1…`), SSH recipient, plugin recipient ve passphrase modu reddedilir — **classic fallback yoktur, classic+hibrit karıştırma yoktur**.
3. **Resmî age uygulaması zorunludur** (FiloSottile/age CLI); JavaScript age yeniden uygulaması, npm sarmalayıcısı veya özel zarf kriptografisi kullanılmaz. Üretim alt sınırı **age >= 1.3.0 (major=1)**; doğrulanmış hedef sürüm **1.3.1** (resmî release artifact'i yayın checksum'ıyla doğrulanarak kurulur). Daha yaşlı/major'ı farklı binary `ENCRYPTION_FAILED` ile fail-closed döner; eski binary nedeniyle classic X25519'a düşülmez.
4. **Anahtar custodisi değişmez:** üretim worker/VPS'i yalnızca PUBLIC recipient'ı (`BACKUP_ENCRYPTION_RECIPIENT`) tutar; PRIVATE identity (`AGE-SECRET-KEY-PQ-1…`) operatör elinde, VPS dışında tutulur ve uygulama için desteklenen hiçbir config yolu onu kabul etmez. Anahtar üretimi operatör eylemidir: `age-keygen -pq -o <identity>` + `age-keygen -y <identity>`; uygulama anahtar üretmez, saklamaz, döndürmez.
5. **V1'de tek hibrit recipient** kullanılır; recipient karıştırma / çoklu-recipient anahtar yönetimi eklenmez. Rotasyon elle yapılır: `BACKUP_ENCRYPTION_RECIPIENT` değişikliği yalnızca YENİ yedekleri etkiler; eski arşivler eski identity'ye şifreli kalır ve operatör, ona şifreli her arşiv retention süresi dolana kadar eski private identity'leri saklamak zorundadır (erken silme o yedekleri kurtarılamaz yapar). Özel anahtar escrow'u yoktur.
6. **Üretici otantikliği (provenance) hâlâ V1 dışındadır** (OPS-002 madde 6 garanti matrisi aynen geçerli): age gizlilik ve ciphertext bütünlüğü sağlar, imza/üretici kanıtı sağlamaz; BR3'te imza yoktur.

### Consequences

- BR3 çıktısı `<backup-id>.sbk.age` binary native age formatındadır (armor yok); plaintext `<backup-id>.sbk.tar` paketi başarılı şifrelemeden sonra da workspace'te kalır (silme yalnız BR4 REMOTE_VERIFY sonrası).
- BR3 motorunun döndürdüğü `localCiphertextSha256` YEREL BEKLENEN değerdir ve BR4 el sıkışma sözleşmesidir; `backup_runs.sha256` (kanonik, uzaktan doğrulanmış) değildir ve BR3 onu asla yazmaz.
- CI ve üretim önkoşulu: resmî age >= 1.3.0 kurulumu (VPS dağıtım dokümanında operatör adımı olarak kayıtlıdır).
- Geriye dönük uyumluluk: 1.3 öncesi age binary'si ile üretilmiş yedek yoktur (BR3'ten önce şifreleme yoktu); compat katmanı gerekmez.

### References

- Yerine aldığı yön (yalnız recipient türü): `DECISIONS.md` OPS-002 madde 5; `docs/operations/backup-recovery/architecture.md` §10 (uzlaştırma notu eklendi)
- Uygulama: `server/src/modules/backup/encryption.ts` (LocalEncryptionEngine, recipient policy)
- age 1.3.0 sürüm notları (native post-quantum recipients, `age1pq1…`, `AGE-SECRET-KEY-PQ-1…`, `age-keygen -pq`, `age-inspect`)

## OPS-004: Production backup gözlemlenebilirliğinin kaynağı atomik host-side durum artifact'idir

- **Date:** 2026-09-07
- **Status:** Accepted design; implementation is not authorized by this decision record
- **Scope:** `OPS-BACKUP-OBS-1` — aktif host-side PostgreSQL backup yolunun health ve gelecekteki operator alerting için gözlemlenebilirlik sınırı

### Context

Production'ın aktif backup yolu `servora-med-backup.timer` →
`servora-med-backup.service` → `ops/scripts/backup-postgres.sh` zinciridir.
Günlük `02:30 UTC` timer `Persistent=true` ile aktiftir. Buna karşılık
`GET /api/health` içindeki mevcut backup alanları yalnızca production'da kapalı
olan BR5 worker'ın PostgreSQL tabanlı `backup_runs` / `backup_worker_state`
durumunu okur. Bu nedenle aktif host-side backup yolu sağlıklı olsa bile public
health projection'ı `status=unavailable`, `latestRunStatus=null` dönebilir.

`backup_runs` genel yaşam döngüsü alanlarıyla BR5/R2'ye özgü remote-object,
upload, verification ve phase alanlarını birlikte taşıdığı için **mixed** bir
modeldir. `backup_worker_state` ise BR5 scheduler/lease state'idir ve
**BR5-specific** kabul edilir. Host-side script bu tablolara yazmayacaktır.

### Decision

1. Aktif host backup gözlemlenebilirliği için SSOT, atomik güncellenen ve sürümlü
   bir machine-readable state artifact olacaktır:
   `/var/lib/servora-med-backup/observation-v1.json`.
2. Writer yalnızca `backup-postgres.sh` olacaktır; yazım dar bir helper üzerinden
   temp-file + aynı filesystem üzerinde atomic rename ile yapılacaktır. Dizin
   `servora-med:servora-med` / `0700`, dosya `servora-med:servora-med` / `0600`
   olacaktır. `/var/backups/servora-med` izinleri gevşetilmeyecektir.
3. Artifact, en son deneme ile en son başarılı ve checksum doğrulanmış local
   restore point'i birbirinden ayıracaktır. Başarısız veya yarım bir deneme,
   önceki başarılı restore-point kanıtını silemez ya da başarı gibi gösteremez.
4. Public health'ın backup anlamı "aktif production provider yeterince yeni,
   checksum-doğrulanmış bir local restore point sağlıyor mu?" olacaktır. Public
   projection yalnızca güvenli status ve timestamp alanlarını taşıyacak; path,
   filename, DB adı, hostname, object key, credential veya raw error içermeyecektir.
5. Freshness kuralı, gelecekteki timestamp'leri geçersiz sayarak son başarılı ve
   checksum-doğrulanmış local artifact'in yaşının **26 saat veya daha az**
   olmasıdır. Bu eşik 24 saatlik RPO'ya günlük timer ve normal çalışma süresi
   için iki saatlik operasyon toleransı ekler. Health ve operator alerting aynı
   helper/kuralı kullanmalıdır; ikinci bir freshness tanımı eklenmeyecektir.
6. Predeploy, postdeploy ve manuel çalıştırmalar geçerli artifact + sidecar atomik
   olarak tamamlanıp checksum doğrulanmışsa local recoverability freshness'ına
   sayılır. Ancak günlük timer'ın çalıştığını kanıtlamaz.
7. Timer liveness ayrı bir schedule heartbeat boyutudur. İlk doğal scheduled slot
   kabul edildikten sonra en son scheduled denemenin başarılı olması ve son
   scheduled checksum-doğrulanmış artifact'in 26 saat içinde bulunması gerekir.
   Deploy/manual backup bu heartbeat'i karşılayamaz. Böylece sık deploy, bozuk
   timer'ı gizleyemez.
8. Gelecekteki operator alerting aynı observation artifact/helper'ı okur;
   alert kurulumu ayrı `OPS-BACKUP-ALERT-1` gate'idir. Local ve offsite durumları
   bağımsız boyutlardır; offsite eksikliği local backup'ı sahte biçimde başarısız
   yapmaz ve ayrı `OPS-BACKUP-OFFSITE-1` gate'inde görünür kılınır.
9. BR5/R2 daha sonra etkinleştirilirse provider'lar zorla tek tabloya
   dönüştürülmez. Stable health adapter `HOST_PGDUMP` ve `BR5_R2` provider
   projection'larını açıkça birleştirir; production'da etkin provider politikası
   ayrıca belirlenir.
10. İlk doğal timer zinciri ayrıca
    `OPS_BACKUP_TIMER_1_FIRST_RUN_ACCEPTANCE` gate'inde kanıtlanacaktır:
    timer trigger → service `SUCCESS` → doğrulanmış artifact + sidecar → bir
    sonraki trigger'ın yeniden planlanması. OBS uygulaması bu kabulü taklit etmek
    için manuel backup çalıştırmayacaktır.

### Consequences

- İlk implementation slice migration veya backend backup tablolarını yeniden
  kullanmayı gerektirmez; backup script writer'ı, scoped state directory/systemd
  erişimi ve health adapter'ı değişir. Public health değişikliği additive kalır.
- Directory taraması health SSOT'u değildir: filename convention, retention ve
  her request'te checksum maliyetine bağlanmaz. Artifact bütünlüğü yine backup
  çalışması sırasında doğrulanır ve state'e sonuç olarak yazılır.
- Operator alerting tek başına truth sahibi değildir; health ve alert aynı
  observation modelinden farklı güvenli projection'lar üretir.
- Ayrı program gate'leri korunur:
  `OPS-BACKUP-ALERT-1`, `OPS-BACKUP-OFFSITE-1`,
  `OPS-BACKUP-RESTORE-1`.

### References

- Ayrıntılı tasarım sözleşmesi:
  `docs/operations/backup-recovery/host-backup-observability.md`
- Aktif MVP host backup işletim sözleşmesi:
  `docs/operations/backup-restore.md`
- BR5/R2 mimarisi:
  `docs/operations/backup-recovery/architecture.md`

## Current-state reconciliation addendum — 2026-08-30

Bu ek, önceki kronolojik kararları değiştirmeden, 041 şema ve yaşam döngüsü
uzlaştırması sonrasındaki güncel durumu kaydeder.

- **Canonical source:** `main`, `origin/main` ile hizalı; exact head
  `6f387f09f8fa1a1f5ae800fbd55b73ae168e55e8`.
- **Source schema:** 41 / `041_user_lifecycle_reconciliation`.
- **Protected local `servora_med`:** schema 41 /
  `041_user_lifecycle_reconciliation`; schema compatibility `COMPATIBLE`.
- **Production schema:** `UNKNOWN`. Production readiness discovery ve
  production işlemleri bu kayıtla gerçekleştirilmiş sayılmaz; deploy-time
  karşılaştırma read-only olarak gerçek installed schema'yı ve ordered pending
  set'i belirlemelidir.
- **Migration authority:** `MigrationCatalog` canonical kaynaktır;
  `HEALTH_SCHEMA_VERSION` yalnızca catalog head için bir configuration
  assertion'dır. Uygulama başlangıcında otomatik migration yoktur. Production
  migration yalnızca açık `allow_migrations` / `--allow-migrations`
  yetkilendirmesiyle çalıştırılabilir.
- **D4 Demo lifecycle:** `create → use → purge completely → recreate`.
  Başarılı purge sonrasında DEMO domain kayıtları ve `demo_datasets` satırı
  yoktur; product-facing `PURGED` geçmişi tutulmaz. İdempotent tekrar için
  minimal teknik `COMPLETED` receipt kalabilir. BUSINESS kayıtları korunur,
  cross-link kontrolü fail-closed ve purge işlemi transaction içindedir.
- **U3 User/Staff lifecycle:** yalnızca Admin, pristine BUSINESS kullanıcıyı
  anlamlı business/operasyon geçmişi ve blocking aktif sorumluluğu yoksa
  kalıcı silebilir. Self-delete, son aktif Admin, Demo kullanıcı ve history-
  bearing kullanıcı korumaları yürürlüktedir. History-bearing Staff
  offboarding ile pasifleştirilir; sorumluluklar açıkça çözülür, oturumlar
  iptal edilir ve tarihsel attribution korunur.
- **Admin data navigation:** Ayarlar → Veri Yönetimi read-only özet/geçiş
  alanıdır; toplu silme konsolu değildir. Yıkıcı işlemler kendi domain
  ekranlarındaki yetkili akışlarda kalır.
- **Local validation artifacts:** local reconciliation için taze pre-backup
  `/private/tmp/servora-med-before-schema-041-20260830T135819Z/servora-med-20260830T135819Z.dump`
  ve post-backup
  `/private/tmp/servora-med-after-schema-041-20260830T150803Z/servora-med-20260830T150803Z.dump`
  kullanılmıştır. Post-backup SHA-256:
  `cf9860bb443d05a4d82f0b504a5f48ff8431448886cc0bb6ae48b8dd0e758bdb`.
  Bu yollar production backup'ı veya production deployment kanıtı değildir.

## 049 lifecycle intent prerequisite — 2026-09-17

Accepted contract for the isolated 049 candidate; this entry does not claim a
production migration or authorize the OVR-3 scanner.

- Lifecycle business time is `reserved_at`: PostgreSQL `clock_timestamp()`
  truncated to milliseconds, sampled after the organization-scoped JobCard
  `FOR UPDATE` lock. It replaces service-entry time for lifecycle facts,
  transition timestamps, episode activation, OVR evaluation/recovery and receipt
  `evaluatedAt`. Other request/query clocks are unchanged.
- A short reservation transaction validates version, actor/command eligibility
  and START planned interval before committing PENDING. START provider work runs
  after this commit, with no JobCard lock held. Finalization revalidates under lock.
- Identity remains `(organization_id, user_id, client_action_id, operation_key)`;
  operation namespaces and semantic request hashes are unchanged. Completed
  receipts remain authoritative in `processed_actions`, including legacy
  NULL-hash fail-closed behavior. Receipt recheck after the reservation lock wait
  precedes the new-attempt version fence.
- Default TTL is 60,000 ms (`JOB_CARD_LIFECYCLE_INTENT_TTL_MS`). The original
  reservation never renews. A live duplicate returns ACTION_IN_PROGRESS;
  expired/FAILED identities cannot execute again. A new deliberate attempt needs
  a new client action key. Expiry is checked against the DB clock before and
  after business work; expiry rolls back all transactional business effects.
- Finalization keeps claim → scheduling User locks → JobCard → intent order.
  Business changes, audit/realtime records, `processed_actions` completion and
  intent completion commit atomically. Definitive failure bookkeeping uses the
  same connection after rollback; secondary bookkeeping failure cannot replace
  the original error. An uncertain COMMIT must not blindly mark the intent FAILED.
- Migration 049 is additive and has no backfill. Demo purge deletes intent rows
  before JobCards. No SCANNER provenance, worker, timer or migration 050 is added.
- PostgreSQL fixtures use the DB arbitration baseline and persisted reservations;
  production has no test-clock bypass. Exact boundary policy tests remain
  deterministic. Historical read-path fixtures are explicitly constructed as
  historical snapshots rather than pretending the injected service clock moves
  PostgreSQL time.

## OVR-3 second activation — 2026-09-21

The OVR-3 clock-only overdue breach scanner is **enabled in production** as of
this entry. This supersedes the scanner's previous operational status
("disabled / rollout paused"). Earlier statements remain accurate as history for
the releases they describe, but they no longer describe the current state.

- Activation was bounded: one environment key
  (`OVERDUE_SCANNER_ENABLED` `UNSET → true`) plus exactly one service restart.
  No deploy, no migration, no source change, no manual scan.
- The scanner is constructed on the next start
  (`config.overdueScanner?.enabled === true`), the first tick runs immediately,
  and the loop held a stable 60 s cadence with `failed = 0` across the mandated
  observation window and well beyond it.
- During this second activation, clock-only discovery produced legitimate
  incidents — all `LATE_SUBMISSION` with `source = SCANNER` — and one was later
  recovered through the ordinary lifecycle path, so the OVR-2 recovery contract
  is now demonstrated against a scanner-produced row in production.
- The scanner remains subject to the same producer contract as the
  request-driven paths: it never writes recovery, never fabricates a user, and
  never dates a breach before its episode activation.
- Rollback was not required. Evidence, per-incident classification and residual
  follow-ups are recorded in
  [2026-09-21-ovr3-scanner-second-activation.md](./docs/operations/2026-09-21-ovr3-scanner-second-activation.md).

## Weekly Report V1 Slice 1 server foundation — 2026-09-23

Accepted persistence foundation for `WEEKLY_REPORT — Haftalık Rapor`. This
entry records domain ownership and deliberately closed scope; it does not ship
a user-facing workflow.

- **Ownership:** `JobCard` keeps assignment, lifecycle, due date, authority,
  audit and overdue. `WeeklyReport` owns report identity (Monday–Sunday
  period), draft content and immutable submission history. No second lifecycle
  engine is introduced.
- **Period:** Monday → Sunday in organization timezone SSOT;
  `period_start DATE` + `period_end DATE` with
  `period_end = period_start + 6` and ISO-Monday start, DB-enforced
  (migration 051). Default due date for future commands: the Monday after
  `period_end`; DATE-only due semantics unchanged.
- **One canonical report:** exactly one `weekly_reports` row per
  `organization_id + staff_user_id + period_start` (ordinary UNIQUE, no
  lifecycle predicate). Cancelled/invalidated replacement semantics are out
  of V1.
- **Authorship:** only the assigned STAFF user edits the draft body and
  submits. MANAGER/ADMIN request, review, request revision, approve and may
  cancel/invalidate per existing policy; they never author or submit on the
  employee's behalf.
- **Manager questions:** at most 5, prompt ≤ 500 chars, frozen at creation;
  every present question requires an answer (≤ 4000 chars) at submission.
  No generic dynamic-form engine.
- **Activity clock:** automatic weekly activity uses `staff_completed_at`
  (the employee's completion act), never `manager_approved_at` (management
  review timing). Sources: same org, assigned to the report staff,
  `type != WEEKLY_REPORT`, completion instant inside the org-local week,
  current status `WAITING_APPROVAL` or `COMPLETED`.
- **Submission lateness:** a `WEEKLY_REPORT` in `WAITING_APPROVAL` is no
  longer employee-submission-overdue; review delay stays on the existing
  24h `APPROVAL_WAIT` episode. No scanner/worker architecture change.
- **Reporting semantics:** weekly reports are administrative artifacts, not
  productive work — excluded from completion/performance/type-bucket
  aggregates; outstanding-assignment status counters still include them.
- **History:** no migration, reinterpretation or backfill of historical
  GENERAL_TASK records. Public `WEEKLY_REPORT` creation stays closed until
  Slice 2; recurrence and PDF are deferred (PDF remains a V1 requirement,
  not redefined as browser-print).

## Weekly Report V1 Slice 2 single-report workflow — 2026-09-24

Public single-report flow enabled (bulk/recurrence/PDF/profile-history still
out). No migration (051 schema proved sufficient).

- **Creation:** `POST /api/job-cards/weekly-reports` (dedicated command).
  STAFF self-creates (assignedTo omitted/self, no questions) → ACCEPTED with
  canonical accepted evidence; MANAGER/ADMIN requests one active STAFF
  (assignedTo required, 0..5 frozen questions) → NEW. Idempotent via
  processed_actions (`WEEKLY_REPORT_CREATE`) with normalized-intent hash;
  replay converges, reused key → CLIENT_ACTION_REUSED, same staff/week →
  WEEKLY_REPORT_ALREADY_EXISTS with report/job navigation metadata.
- **Title:** deterministic neutral `Haftalık Rapor (YYYY-MM-DD – YYYY-MM-DD)`;
  localized period labels render in UI only. Title is not identity.
- **Instructions:** manager request instructions reuse the JobCard
  `description` primitive (bounded 2000). No new note context, no schema.
- **Due date:** default Monday after `period_end` (+1 day); explicit ISO
  override through existing due-date semantics.
- **Customer:** WEEKLY_REPORT is never customer-scoped (`customer_id = NULL`);
  customer schedule/conflict/history logic untouched.
- **Draft:** complete-replacement PUT semantics via PATCH (never sparse
  merge); editable in ACCEPTED/IN_PROGRESS only (REVISION_REQUESTED requires
  RESUME first, matching lifecycle); WAITING_APPROVAL/COMPLETED locked.
  Owner STAFF writes; managers read-only.
- **Submission:** explicit WEEKLY_REPORT policy branch (summary +
  nextWeekPlan required, blockers optional, every frozen question answered,
  empty source-work allowed). Atomic boundary: SUBMIT transition + submit
  activity + immutable submission + source snapshot in ONE transaction; the
  activity id comes from the transition result (no client field; unknown
  submit keys rejected at the route). submittedAt = transition request clock
  (DB clock_timestamp reservation), identical to staff_completed_at evidence.
- **F2/F3/F4 closed:** deterministic 23503 mapping, constraint-specific
  duplicates (ALREADY_EXISTS vs JOB_ATTACHED), server-owned clock.
- **Reporting:** created-volume/status counters stay inclusive of weekly
  reports where they literally mean job counts; productive aggregates stay
  exclusive (unchanged from Slice 1).
- **Web:** exact parsers accept the 4-type union; productive buckets keep a
  dedicated 3-type list (server parity); dedicated create/detail UI reuses
  workflow panels and dialogs.

## Weekly Report V1 Slice 2 remediation (adversarial review F-1..F-8) — 2026-09-24

Closes the independent review findings on the single-report workflow without
touching the approved server architecture and without a migration (051 stays
the head). Server stays authoritative; the changes harden the web workflow
contract and two authority rules.

- **Dirty-draft submission (F-1):** the visible form is compared structurally
  against a persisted baseline (draft sections, manager-question answers,
  report version). While dirty, `SUBMIT_FOR_APPROVAL` is not executable and
  the workflow states `Raporu göndermeden önce değişiklikleri kaydedin.`
  A successful save moves the baseline and clears the dirty state; reverting
  an edit to the persisted value is clean again. Save is never chained
  silently into submit.
- **Realtime/refresh semantics (F-2):** server/status/history refresh is
  separated from editable-form hydration. A clean form hydrates normally; a
  dirty form keeps its local draft and answers, and a concurrent server
  version move is surfaced as a conflict instead of overwriting unsaved text.
  `VERSION_CONFLICT` never discards local edits; recovery is the explicit
  `Sunucudaki sürümü yükle` action, never a silent merge.
- **Organization timezone default week (F-3):** the create screen no longer
  derives the default Monday from device-local calendar arithmetic. The
  canonical current reporting period comes from
  `GET /api/job-cards/weekly-reports/reference` (organization timezone,
  `periodStart`, `periodEnd`, default `dueDate`). Manual Monday selection stays
  allowed; the server keeps validating the canonical ISO date and Monday rule.
- **STAFF deadline authority (F-4):** a STAFF self-create that supplies
  `dueDate` is rejected with a field error (fail-closed, never silently
  ignored) and the server always derives `periodEnd + 1`. The generic
  `EDIT_JOB_FIELDS` path rejects any STAFF change to a WEEKLY_REPORT
  `title`, `description`, `assignedTo` or `dueDate`; unchanged (no-op) values
  stay allowed, and MANAGER/ADMIN override authority is preserved. Other
  JobCard types keep their existing generic edit authority. Employee lateness
  therefore cannot be rescheduled away by the assignee.
- **Manager instructions (F-5):** instructions remain the JobCard
  `description` primitive (no new schema). The weekly report detail exposes
  them read-only as `Yönetici talimatı` to both the assigned STAFF and the
  manager, and the STAFF generic-edit guard prevents a silent rewrite.
  Modification history stays on the existing `JOB_FIELDS_UPDATED` activity
  (`oldValue`/`newValue` include `description`); no new audit subsystem.
- **Ambiguous lifecycle retry (F-6):** `WeeklyReportDetail` retains the exact
  original attempt (`clientActionId`, `expectedVersion`, payload/reason,
  `locationCapture`) and only replays it verbatim; unrelated lifecycle actions
  are disabled while the outcome is uncertain, and the attempt is released
  only on a definitive answer. This mirrors the generic JobDetail contract
  rather than introducing a WeeklyReport-only protocol.
- **Frozen review authority (F-7):** in `WAITING_APPROVAL` and `COMPLETED`
  the latest immutable `weekly_report_submission` is the primary report
  document (frozen body, frozen answers, frozen source-work, `submittedAt`,
  seq). The activity section uses the frozen list wording
  (`Gönderimde dondurulan çalışma listesi`) and never shows the false
  `Bu hafta için uygun iş bulunamadı` state merely because `liveSourceWork` is
  omitted in those statuses. History selection still allows older seq.
- **START geolocation (F-8):** capture follows
  `workflowContext.startLocationCaptureEnabled` exactly; no
  WeeklyReport-specific geolocation policy exists in web code.
- **Adjacent correctness:** the weekly detail lifecycle dispatcher now also
  handles `ACCEPT_ASSIGNMENT`, which the presentation already offered for
  manager-requested (`NEW`) reports — previously a dead control.

## Weekly Report V1 Slice 3 bulk manager request — 2026-09-24

MANAGER/ADMIN can request the same reporting week for many staff in ONE
logical command, producing N INDEPENDENT WeeklyReport JobCards. Recurrence,
PDF, personnel-profile history and production deployment remain out. No
migration (051 schema proved sufficient again).

- **Not a shared report:** one item per normalized target, each with its own
  JobCard id, report id, lifecycle, acceptance, due date, overdue
  accountability, draft, submissions, revision history and approval. No
  shared mutable JSON, no reference table; the tiny frozen question
  definitions are copied per `weekly_reports` row, so a later revision of one
  person's report can never affect another.
- **Command:** `POST /api/job-cards/weekly-reports/bulk-request`
  `{clientActionId, staffUserIds, periodStart, dueDate?, questions?,
  instructions?}` → `{periodStart, periodEnd, dueDate, items[]}` with
  `outcome: 'created' | 'existing'`. Items follow the normalized request order.
- **Authorization:** MANAGER/ADMIN only — there is no STAFF self-create path
  on this endpoint, so the guard is a role check rather than a target filter.
  Targets must be same-organization, active STAFF; inactive and
  MANAGER/ADMIN targets fail closed, unknown/cross-tenant ids stay concealed
  as `ASSIGNEE_NOT_FOUND`. The server never relies on web-side filtering.
- **Size and shape:** 1..50 targets (`MAX_BULK_TARGETS`), unique ids.
  Repeated ids are REJECTED as malformed instead of silently de-duplicated, so
  the caller's intent is never reinterpreted. Ids are lowercased on parse so
  their text order equals PostgreSQL `uuid` byte order.
- **Atomicity:** one receipt and one transaction. Validation, authorization
  and creation all happen inside it, so a real failure on any target rolls
  back every JobCard and report created so far — no partial result can commit
  and no target is written before the last target has been validated.
- **Duplicate convergence is NOT a command failure:** an already canonical
  report for (staff, period) is reported as `existing` with its own ids and
  the remaining targets still commit. Single create keeps its own semantics:
  the same situation raises `WEEKLY_REPORT_ALREADY_EXISTS` with navigation
  metadata. Both behaviours now come from ONE shared transaction-level
  primitive (`createOrResolveWeeklyReportForStaff`), so creation SQL,
  validation and activity/realtime wiring exist once.
- **Idempotency mechanism (chosen minimum):** parent receipt only — a
  `processed_actions` row with `operation_key = 'WEEKLY_REPORT_BULK_REQUEST'`
  and a hash over the sorted target set plus period/derived periodEnd/dueDate/
  questions/instructions. No nested per-item receipt rows: the parent receipt
  plus the `weekly_reports` staff/week unique constraint already prove that a
  retry cannot duplicate a child, that a race cannot create two canonical
  reports and that a replay returns the same report identities. Target order
  is not semantic (the hash sorts), so a reordered retry replays the stored
  result; changed intent → `CLIENT_ACTION_REUSED`.
- **Duplicate identity is the database's decision:** `insertWeeklyReportRow`
  now inserts with `ON CONFLICT (organization_id, staff_user_id, period_start)
  DO NOTHING` and returns `WeeklyReportRow | null`. The losing insert no longer
  aborts the caller's transaction, so the winner row can still be read and no
  raw `23505` can escape. This replaced a pre-check-only path whose 23505
  branch could not have re-read successfully inside an aborted transaction.
- **Target locking:** every selected user is locked through the existing
  `lockUsersInOrder` primitive, which sorts and de-duplicates, so concurrent
  bulks, single creates and staff self-creates all serialize on the same user
  row in the same order. Under that lock the staff/week pre-check is
  authoritative, and a losing create can never leave an orphaned JobCard
  because the JobCard is only created once the identity is free.
- **Realtime/notifications:** each newly created JobCard emits exactly the
  same `JOB_CREATED` activity and realtime event as an equivalent single
  manager request. `existing` items emit nothing — no fake creation, no new
  notification kinds.
- **Web:** one API path for MANAGER/ADMIN — the bulk endpoint is used for 1..N
  rather than branching to the single endpoint for N=1. This keeps duplicate
  and idempotency semantics identical between the single-target and
  multi-target manager flows and avoids two result shapes. STAFF self-create
  is untouched and keeps the single endpoint and its existing error UX.
  Selection uses the owned `ServoraSelect` adapter in `mode="multiple"` with
  client-side search (feature code must not import `antd` directly); no new
  visual system. The ceiling is enforced by prevention and the notice states
  that extra picks were not added. The web mirrors `MAX_BULK_TARGETS = 50`
  only for that pre-request guard; the server remains the enforcing owner.
- **Result UX:** exactly one target navigates straight to the canonical report
  (created or existing), like a single request; many targets show
  `N haftalık rapor isteği işlendi`, `K oluşturuldu`, `M zaten mevcuttu` and
  per-staff rows with `Oluşturuldu` / `Zaten mevcut` plus `Raporu aç`. A
  duplicate is never a red error state.
- **Ambiguous retry:** the hardened Slice 2 attempt-retention contract is
  reused verbatim — the frozen attempt holds `clientActionId`, the exact
  selected ids, period, due date, questions and instructions; selection and
  form are disabled while the outcome is uncertain and only the exact original
  command may be retried, with the same `clientActionId`.
- **Reporting/overdue:** no behaviour change. Productive-metric exclusion,
  the WAITING_APPROVAL employee-overdue exemption, APPROVAL_WAIT management
  accountability, due-date authority and customerless WeeklyReport semantics
  are untouched; bulk creation uses the same due date and type configuration
  as single creation.
- **Historical note:** the brief anticipated an existing "offboarding/bulk
  transaction pattern" to audit. No such pattern exists in this repository
  (`bulk` has zero matches under `server/src`); the reused primitives are
  `lockUsersInOrder` and `executeCriticalAction`.

## Weekly Report V1 Slice 4 profile history and PDF export — 2026-09-25

- **Two surfaces, two different natures.** The profile Weekly Report list is a
  bounded **read model** over canonical data; the PDF is an **on-demand
  projection** of one already-frozen submission. Neither is a new source of
  truth and neither writes anything.
- **Profile history is a read model, not a second reporting system.** One row
  per canonical `weekly_reports` record, enriched with the backing JobCard's
  lifecycle status (the lifecycle authority) and a submission aggregate derived
  from the immutable `weekly_report_submissions` rows. It deliberately carries
  no report content — no draft body, no frozen body, no frozen source work — so
  the profile list cannot become an alternate content surface. Content stays
  behind the report detail and submission endpoints.
- **Read port.** `WeeklyReportHistoryReadPort.listForStaff` is the explicit
  boundary, modelled on `JobHistoryReadPort`, so the profile read path never
  depends on the whole lifecycle implementation. Authorization is enforced in
  the service (STAFF self only; MANAGER/ADMIN same-organization, active STAFF
  target) **and** re-scoped in SQL: a STAFF actor is pinned to its own
  `staff_user_id` even if a caller resolves a different target, and the tenant
  predicate is always applied. Isolation is proven against real PostgreSQL
  (`weekly-report-history-postgres.test.ts`), not only with a port double.
- **Bounded cost.** One count statement plus one page statement, independent of
  the number of reports; the submission aggregate is folded in with a LATERAL
  subquery rather than a query per report. The two statements are intentionally
  not transactional, so `total` and `items` may be momentarily non-snapshot
  consistent under concurrent report creation. Accepted for this informational
  read model; no transaction or repeatable-read wrapper is to be added.
- **PDF is a projection, never a stored artifact.** A PDF is rendered on demand
  from **exactly one** immutable `weekly_report_submissions` row selected by an
  explicit `seq_no`. There is no PDF persistence, no PDF audit trail, no stored
  file and no generated-document table: the immutable submission already is the
  archival record, and the PDF is a view of it. Regenerating a PDF for the same
  seq re-reads the same frozen row.
- **Explicit seq, never "latest".** The download route always carries the seq
  the caller selected, so an older submitted version remains retrievable after a
  revision. The server conceals unknown seqs and foreign jobs as domain
  not-found errors rather than raw failures.
- **Frozen content only.** The document model is built from the submission
  snapshot. It must never read the live draft, the live answers or the live
  source JobCard. In particular each frozen source-work item's recorded
  `statusAtSnapshot` is projected **verbatim** and rendered as a localized
  `Durum` label; it is never re-derived from the JobCard's current status, so a
  later lifecycle transition cannot rewrite what a submitted report recorded.
  The status→label map is exhaustive over the union derived from
  `SourceWorkSnapshotItem['statusAtSnapshot']`, so widening that union fails the
  build instead of silently falling through.
- **Submitter identity vs display name.** `submittedBy` is the immutable
  submitter identity frozen with the submission and is rendered as the stable
  traceability identifier (`Gönderen kimliği`). The staff **display name** is
  resolved live from `users.name` and is presentation metadata only: it may
  legitimately change on rename, and the document is not claimed to be
  byte-for-byte reproducible across a rename. No name snapshot column was added.
- **Profile presentation.** The history row renders the server-provided calendar
  `dueDate` textually as `DD.MM.YYYY` (never re-parsed into a `Date`, so no
  timezone can shift the reported day) and renders `completedAt`, the JobCard
  approval instant, as `Tamamlandı <date>` only once the report actually reached
  that state. A null `dueDate` omits the label rather than inventing a value.
- **Runtime.** PDF rendering is server-side and pure JavaScript via
  `pdfmake`, pinned to an exact version. Fonts (Roboto) come from the package
  itself, so there is no host-font dependency, no font discovery, no network
  access and no Chromium/Puppeteer/wkhtmltopdf/LibreOffice requirement. The web
  bundle does not contain any PDF library; the browser only receives bytes.
- **Recurrence is NOT implemented.** Slice 4 adds no scheduler, no automatic
  Monday report creation and no recurrence engine. Weekly reports are still
  created explicitly by STAFF self-create or a MANAGER/ADMIN request.
- **Out of scope, recorded as follow-up.** The pre-existing generic
  `/staff/:id/jobs` paging helper in `people/handlers.ts` still lacks the
  safe-integer guard its Weekly Report sibling has. That is a separate fix and
  was deliberately not widened into this slice.

## Weekly Report V1 Slice 5 recurring weekly requests — 2026-09-25

Final feature slice of Weekly Report V1. No production deployment in this
slice; no merge performed here.

- **One rule per staff, fixed WEEKLY frequency.** A recurrence is a durable
  manager authorization ("for this STAFF member, request a new Weekly Report
  every week using this template"), keyed `(organization_id, staff_user_id)`.
  No multi-assignee recurrence row exists; bulk creation produces N independent
  rules. No cron expressions, no daily/monthly frequency, no other JobCard
  types, no per-rule due-date override in V1.
- **Organization-local Monday identity.** `next_period_start` is a DATE
  representing an organization-local Monday (CHECK `ISODOW = 1`); it is never a
  "Monday midnight UTC" instant. Due discovery compares the stored Monday
  against the current calendar date **in the organization's timezone** inside
  PostgreSQL (`AT TIME ZONE o.timezone`), reusing the canonical
  `currentWeeklyReportPeriod` semantics for start/resume validation.
- **Canonical next-Monday due date.** Every generated report uses the existing
  default deadline (period Monday→Sunday, due the following Monday). No
  repeating absolute due date is persisted and no weekday/due-offset
  configuration was introduced.
- **Start week is current or future.** `startPeriodStart` must be the current
  organization-local reporting week or a future canonical Monday; a past week
  is rejected so bulk configuration cannot accidentally backfill history.
  Creating the rule never synchronously creates the report; the worker produces
  the current week on its next iteration, and the UI must not also send a
  one-time bulk request for the same week.
- **Enabled downtime catches up; deliberate pause skips.** An ENABLED rule
  processes each missed `next_period_start` sequentially (exactly one period
  per claim, `+7 days` per committed occurrence) until caught up — never a
  silent jump to the current week. A PAUSED rule skips: resume sets
  `next_period_start = max(stored, requested/default current week)`, so paused
  weeks are never backfilled. Both behaviours are proven by dedicated tests.
- **Manual existing report converges.** If a canonical report already exists
  for `(organization, staff, periodStart)` — STAFF self-created, manually
  requested, or won by a racing worker — the occurrence succeeds as `existing`:
  no second JobCard, no rewritten questions, no fake `JOB_CREATED` activity,
  and the schedule still advances one week.
- **Canonical creation primitive is reused, not reimplemented.** The worker
  drives `JobCardService.createOrResolveWeeklyReportForStaff`, a minimal
  exposure of the same core the single create and bulk request use (Slice 3
  extraction: `createOrResolveWeeklyReportForStaffCore`). Slice 2/3 behaviour
  is unchanged — their suites pass unmodified. The standalone
  `runCriticalAction` receipt helper and `lockAssigneesInOrder` were likewise
  extracted verbatim (no behaviour change) so recurrence commands reuse the
  same `processed_actions` idempotency and the same staff-user lock contract.
- **Universal staff-user lock.** Bulk create locks every target in sorted
  order; the worker locks its staff target with `FOR NO KEY UPDATE` before
  touching the recurrence row; resume locks the target before the rule. Lock
  order (users first, then recurrence rows) is deadlock-free by construction.
  Real concurrent-PostgreSQL race tests cover recurrence-vs-recurrence,
  vs-single, vs-bulk, vs-self-create and claim-vs-pause.
- **Worker: claim/lease/SKIP LOCKED, no external cron.** A dedicated
  `weekly-reports/recurrence-worker.ts` (not Calendar, not OVR) polls bounded
  batches (`next_period_start, id` order), claims with `FOR UPDATE SKIP
  LOCKED`, holds a lease token with expiry recovery, retries transient
  failures on the SAME period with capped backoff (never abandons an enabled
  week), contains iteration errors, never overlaps a local run, and stops
  gracefully on `onClose`. It starts on `onReady` only when the schema
  compatibility gate passes; an empty table is a safe no-op and no feature
  flag was added.
- **Occurrence creation + schedule advance is ONE transaction.** Revalidated
  ACTIVE state, staff lock, eligibility, canonical resolve/create, JOB_CREATED
  projection, `last_processed_period_start`/`last_outcome`, `+7` advance and
  lease release commit atomically. Realtime is published only after commit;
  the database remains authoritative on crash.
- **Pause/resume are scheduling epochs; stale claims cannot execute.** A
  committed pause atomically clears the worker lease (`lease_token` and
  `lease_until`), so a claim issued before it is void: no report is created and
  the rule stays paused. A committed resume likewise clears any inherited
  lease — a resumed schedule never inherits a claim issued under an earlier
  scheduling state, including a lease written between pause and resume — so a
  stale pre-pause claim cannot execute after a resume and cannot create a
  future resumed week early. Defense in depth: inside the occurrence
  transaction, after the staff lock and the recurrence row lock and before the
  report resolve/create, the worker re-reads the organization timezone in
  PostgreSQL and verifies the LOCKED rule's `next_period_start` is not later
  than the organization-local calendar date; a locked-but-not-due rule is
  released and skipped with no report, no period advance and no failure count.
  Lease invalidation is therefore not the only protection against stale or
  future claims: the organization-local DATE remains the period authority.
- **Transaction-internal reads use the transaction client.** Recurrence
  configuration commands (bulk create, resume) run inside `runCriticalAction`'s
  `PoolClient`; their organization-timezone lookups execute on that same client
  instead of `pool.query()`, so a `max=1` pool — or a saturated pool where every
  client is busy — cannot self-deadlock. Dedicated `max=1` and saturated-pool
  tests pin the behaviour.
- **Attribution without re-authorization.** The rule retains a real
  `requested_by_user_id` (last manager/admin authorization) used as the
  creator/actor for generated JobCards and activities. The worker never
  re-runs HTTP role checks per tick, so a later role change of the authorizing
  manager cannot corrupt the rule; template/pause/resume record the acting
  manager as the new authorizing identity.
- **Target ineligibility auto-pauses.** A target that is no longer an
  active STAFF member disables the rule with `STAFF_INELIGIBLE` (version
  bumped, surfaced in the management list) instead of retrying forever. No
  report is created and the schedule does not advance. Re-enable requires an
  explicit resume against an active STAFF target. Staff offboarding itself is
  untouched (no cross-module coupling): offboarding a staff member with an
  active rule succeeds, and the worker converges to auto-pause on its next run.
- **Deletion policy integration.** An ENABLED rule targeting the user blocks
  permanent delete as `HAS_ACTIVE_RESPONSIBILITIES` (pause first — same
  precedent as PENDING calendar reminders); the requester identity blocks as
  `HAS_BUSINESS_HISTORY` (same precedent as JobCard creators). Once blockers
  pass, disabled rules of a deleted staff target are removed as technical
  dependencies (their generated reports remain untouched history). No
  `ON DELETE CASCADE` was added to business configuration.
- **No delete in V1.** Pause is the reversible lifecycle; template update is a
  full replacement affecting future reports only. All four commands (bulk
  create, template, pause, resume) are idempotent through `processed_actions`
  with `CLIENT_ACTION_REUSED` on changed intent, and ambiguous UI attempts are
  retried verbatim with the frozen `clientActionId`. A NEW pause command
  carrying a stale `expectedVersion` on an already-paused rule returns
  `VERSION_CONFLICT` (resume parity) instead of silently succeeding; a
  same-version pause no-op still returns the idempotent response. Exact
  lost-response replays are served from `processed_actions` before this
  business validation, so ambiguous retries are unaffected by the stricter
  check.
- **Reporting/overdue/profile/PDF contracts preserved.** Generated reports are
  ordinary manager-requested WEEKLY_REPORT JobCards (`NEW`, customerless), so
  productive-metric exclusion, employee overdue semantics, profile history and
  PDF export apply unchanged with no new event types or PDF fields.
- **Migration 052 only; 051 byte-identical.** `052_weekly_report_recurrence`
  is additive (one table + one partial due index, no backfill, no existing row
  altered). A sha256 tripwire test proves 051 unchanged. Pre-existing suites
  that pinned head 051 now pin 052 (mechanical rollover, no weakened
  assertions); synthetic `052_future` fixtures moved to `053_future`.
- **Mutation discrimination (all reverted, tree verified clean).** M1 fake
  created → 10 red · M2 advance outside the transaction → 10 red · M3 no staff
  row lock → 1 red in the worker-vs-self-create race (3/3 runs) · M4 no
  lease/SKIP LOCKED → 2 red · M5 paused rule claimable → 2 red · M6 UTC date →
  1 red · M7 three-week jump → 7 red · M8 resume LEAST → 2 red · M9 no
  auto-pause → 3 red · M10 template rewrites history → 1 red · M11 fresh action
  id on web retry → 4 red · M12 partial commit → 2 red.
- **Adversarial-review remediation (2026-09-25, same head series).** The review
  reproduced a stale pre-pause claim surviving pause+resume (F-1), a
  critical-action pool self-deadlock on the timezone read (F-2) and a stale
  pause `expectedVersion` accepted as success (F-3). Fixes: pause/resume clear
  the lease, the occurrence re-validates due-ness under the row lock, the
  timezone read uses the transaction `PoolClient`, and pause mirrors resume's
  version check. This entry and the pause/occurrence/transaction bullets above
  were updated with the fixes; the user manual needed no change because no
  user-visible behaviour changed (the fix enforces what the manual already
  documented).
  Original discriminators re-run on the grown suite: M1 → 12 red · M2 → 17 red ·
  M3 → 1 red (×2 runs) · M4 → 2 red (plus a lease-predicate-only submutation →
  1 red) · M5 → 2 red · M6 → 1 red · M7 → 9 red · M8 → 2 red · M9 → 3 red ·
  M10 → 1 red · M11 → 3 red (management surface; the author-recorded fourth
  covers the create screen) · M12 → 2 red. New discriminators: M13 pause does
  not clear the lease → 1 red · M14 resume retains the old lease → 1 red ·
  M15 occurrence due revalidation removed → 1 red · M16 timezone read back to
  `pool.query()` → 3 red (`max=1`/saturated-pool tests) · M17 pause version
  comparison removed → 1 red. All reverted; tree verified clean after each.
- **Field-test remediation (2026-09-26, pre-merge manager/STAFF field test on
  PR #333 head aae1c50).** A real local manager/STAFF walkthrough surfaced one
  blocker and several UX findings; the prior approval was invalidated and PR
  #333 was updated in place (no merge, no deploy). (1) **Detail/submission
  contract closed:** the web exact-object parsers rejected the intentional
  server DTO (`Rapor yüklenemedi / Yanıtta weeklyReport alanı geçersiz`);
  `parseWeeklyReportDetail` now accepts the server's `organizationId`,
  `createdAt`, `updatedAt` and `parseWeeklyReportSubmission` its
  `organizationId`, `createdAt` — added deliberately, no permissive fallback,
  regression-tested against the full server-shaped payloads.
  (2) **Create screen reworked:** `Tümünü seç`/`Seçimi temizle` for active
  STAFF (server per-command cap preserved; over-cap select-all refuses
  visibly instead of pretending or picking a subset); the manual `Termin`
  input was removed from one-time and recurring creation for every role —
  deadline displays use `Teslim son tarihi`. **Weekly Report teslim son
  tarihi oluşturma sırasında veya sonradan kullanıcı tarafından
  değiştirilemez; rapor dönemini izleyen Pazartesi olarak server tarafından
  belirlenir** (authority + immutability fixes, below).
  (3) **Manager questions reworked:** five preset questions (stable semantic
  keys `preset_week_highlights`, `preset_incomplete_work`,
  `preset_field_feedback`, `preset_next_week_priorities`,
  `preset_management_support`) plus free custom questions
  (`custom_<id>`, id minted once per add so ambiguous retries replay identical
  keys); order is presets in canonical order then customs in UI order;
  `MAX_MANAGER_QUESTIONS` raised 5 → 50 as a defensive API/PDF ceiling
  (questions are JSONB — no schema migration, 051/052 untouched);
  prompt ≤ 500 code points, answer-at-submission and frozen per-report copies
  unchanged. A shared `WeeklyReportQuestionEditor` serves both the create
  screen and recurrence template editing (future-only template semantics and
  one-rule-per-staff lifecycle untouched); the recurrence manager stays
  visible for managers in every create mode and one-time requests never
  touch existing rules.
  (4) **Verification:** focused web/server suites, `web` full suite (185
  files / 2326 tests), `web` build + bundle check and `server` build green.
  The full server suite reports 12 pre-existing local-environment failures
  (web-push `DATABASE_URL is required` ×4; production-recovery/deploy-automation
  `HOST_BOOTSTRAP_REQUIRED_psql` ×7; db-auth-contract wrong-password accepted
  under the host's `trust` pg_hba ×1) proven identical on the clean aae1c50
  base by stashing this work — none touch weekly reports and CI runs with the
  canonical environment.
- **Question-key stability fix (2026-09-26, post-remediation review).** The
  review found that recurrence template editing derived custom draft identity
  from array position (`id: index + 1`, counter seeded `custom.length + 1`),
  so a `preset + custom_1` template minted a colliding second `custom_2` on
  the next added row and a bare save could silently rewrite a persisted key.
  Custom drafts now own an explicit stable key: drafts are `{ key, prompt }`,
  `collectManagerQuestions` emits each draft's stored key (never
  `custom_<position>`), template editing preserves every persisted non-preset
  key verbatim (legacy keys such as `q1` included), and a new
  `nextCustomQuestionKey(ownedKeys)` helper mints the first `custom_N` not
  owned by preset keys, persisted custom keys and rows added this session —
  minted once at add-time, never renumbered. Proven by T1–T6 regression tests
  (round-trip, add-without-collision, multi-preset, legacy key, removal
  stability, verbatim ambiguous retry) and mutations A (index mapping → 5
  red), B (minting ignores owned keys → 5 red), C (renumber after delete → 1
  red); all reverted, tree restored.
- **Server-only deadline authority (2026-09-26, final product-authority
  audit).** The removed UI `Termin` capability still existed as an
  undocumented API parameter: the public create/bulk parsers accepted a
  caller `dueDate` and the services used `input.dueDate ?? canonical`, so a
  manager/admin could bypass the field-test product decision with a direct
  request. The public request shape no longer carries `dueDate` at all —
  exact parsing now rejects it with `VALIDATION_ERROR` (never silently
  ignored, so a caller cannot believe a deadline was accepted), the single
  and bulk request identities hash no dueDate dimension, and the services
  derive `dueDate = addCalendarDaysToDateKey(periodEnd, 1)` unconditionally
  for STAFF self-create, MANAGER/ADMIN single create and bulk alike —
  one-time and recurring reports now share the same server-canonical
  next-Monday authority. Response contracts are unchanged (create result,
  bulk result, detail, history, overdue logic still carry the canonical
  dueDate). Proven by S1–S4 (canonical deadlines for omitted dueDate;
  direct `dueDate` on staff and manager single create → 400 with zero
  JobCard/WeeklyReport/processed_actions mutation) and B1/B2 (identical
  canonical deadline on every bulk target; direct `dueDate` → 400 atomic
  zero mutation), plus mutations M1 (create acceptlist re-admits dueDate →
  3 red), M2 (bulk acceptlist re-admits dueDate → 1 red), M3 (derivation
  shifted to periodEnd + 2 → 6 red); all reverted, tree restored.
- **Deadline immutability on patch (2026-09-26, product-authority audit
  follow-up).** The create-time fix left one documented authority gap: the
  generic JobCard patch still accepted `dueDate` for a `WEEKLY_REPORT` when
  the actor was MANAGER/ADMIN (only STAFF was blocked by the ownership
  rule), so the canonical deadline could still be moved after creation —
  contradicting the product rule and the create-path comment. The generic
  patch now enforces a WEEKLY_REPORT-specific invariant on the locked row:
  a `dueDate` field whose value differs from the persisted canonical
  deadline is rejected with `VALIDATION_ERROR`
  (`Haftalık raporun teslim son tarihi değiştirilemez.`) for every role,
  while a same-value patch stays an accepted no-op under the existing
  change-scoped machinery. The guard lives inside the existing
  `job.type === 'WEEKLY_REPORT'` block (customerless/unscheduled + staff
  ownership rules unchanged; STAFF keeps its stricter `FORBIDDEN`), the
  global patch schema is untouched for other types, and no period is
  recomputed from titles. Proven by P1 (manager changed value → rejected,
  dueDate and version untouched), P2 (admin), P3 (staff keeps `FORBIDDEN`),
  P4 (GENERAL_TASK manager dueDate patch still succeeds — type-scoped), P5
  (recurrence-worker-created report rejected identically for manager and
  admin — no alternate authority path) and mutations M1 (guard disabled →
  P1/P2/P5 red), M2 (guard applied globally → P4 red), M3 (NEW-status
  exemption, exactly what a recurrence worker produces → P5 red); all
  reverted, tree restored.
- **Retired 2026-10-23:** automatic recurrence scheduling is retired as a product
  capability; the Slice 5 record above stays traceable and unrewritten. See the
  [recurrence retirement amendment](#weekly-report-recurrence-retirement--2026-10-23).
## Customer phone required for interactive creation — 2026-10-01

A user creating a new customer through the normal product UX must supply a name
and a valid Turkish phone. The rule applies to `/customers/new`, STAFF-created
prospects and the JobCard inline customer drawer; all use the shared
`CustomerCreateFlow` and `CrmService.createCustomer`.

- The server's `normalizeTurkishPhone` validates before any mutation and stores
  accepted values as `+90XXXXXXXXXX`. Missing or malformed values return
  `VALIDATION_ERROR` with `fieldErrors.phone`.
- The create input progressively displays `(0XXX) XXX XX XX`. National,
  formatted national, bare national, `90` and `+90` paste/autofill forms resolve
  to the same presentation. Landline and 0850 numbers remain valid.
- Foreign country claims, unsupported characters, a trunk zero after a country
  code and overlong values remain invalid; formatting never silently repairs
  them. Digit-based caret restoration also runs when deleting punctuation
  produces the same masked text.
- Existing customer edits remain permissive: null and historical free text are
  preserved, while a supplied valid Turkish number is canonicalized. Only
  canonical stored values are formatted for display.
- `customers.phone` remains nullable. This is an interactive product create
  contract, not a global database invariant or a JobCard approval requirement.
  Production onboarding import, demo datasets, auth/bootstrap fixtures, F4 seeds
  and direct test fixtures retain their separate contracts. They do not call
  `CrmService.createCustomer` and this feature does not change them.
- Dependency security maintenance, including the `jsdom → undici` lockfile
  update, belongs in a separate maintenance PR. The audit gate stays enabled.

Verification is covered by the focused server unit and real PostgreSQL phone
suites, web mask/caret and create/edit suites, and the existing delivery,
general-task and sales-meeting inline-create suites. No migration or backfill is
required.
## Customer phone optional for interactive creation — 2026-10-08

- **Status:** Accepted and verified.
- **Supersedes:** Customer phone required for interactive creation — 2026-10-01.
  The 2026-10-01 entry above is preserved verbatim as history; its
  phone-mandatory create rule no longer applies.

A user creating a new customer through the normal product UX must supply a
name; the phone is optional on CREATE for ADMIN, MANAGER and STAFF. All
interactive surfaces share the contract through `CustomerCreateFlow` and
`CrmService.createCustomer` (`/customers/new`, the embedded customer-create
drawer, and the Sales Meeting, General Task and Product Delivery inline
creation flows, including STAFF-created prospects).

- Missing, empty or whitespace-only phone input is stored as `NULL`. The
  create path checks emptiness before normalization because
  `normalizeTurkishPhone` returns `null` for both blank and malformed input.
- A supplied non-empty phone must still pass the existing canonical
  `normalizeTurkishPhone` validator, unchanged. Valid Turkish numbers remain
  stored in canonical `+90XXXXXXXXXX` format. Malformed non-empty values remain
  rejected with `VALIDATION_ERROR` and `fieldErrors.phone` before any write.
- The create form labels the field `Telefon (isteğe bağlı)` and validates a
  non-empty entry with the existing mask-completeness check; a blank entry
  submits normally. The server remains authoritative.
- STAFF-created customers remain self-assigned prospects with forced
  `status='prospect'`; only the phone requirement changes. CRM authorization is
  unchanged.
- Existing Customer EDIT compatibility behavior is unchanged (`editablePhone`
  preserves null and historical free text). Imports, demo/seed/bootstrap
  contracts keep their separate phone-optional paths and are not modified.
- `customers.phone` was already nullable; no migration, default, CHECK, unique
  index or backfill is introduced, and no existing rows are touched.
- No authorization, duplicate-policy (similar-name search, tax-number
  uniqueness, confirmations), lifecycle or Auth change is introduced.

Product reason: customer records must be creatable quickly during field
operations, even before complete contact information is known. Missing contact
details are collected later; contact/customer enrichment is a planned separate
capability and is not implemented here.

Verification is covered by the updated focused server unit phone suite
(blank accepted as null, malformed still rejected, STAFF self-assignment
preserved), the real PostgreSQL create suite (HTTP 201 with stored `NULL` for
missing/blank, 400 with `fieldErrors.phone` for malformed), the updated web
create/phone suites (blank submits with `phone: null`, malformed still
blocked, STAFF same rule, embedded drawer same rule), the full web suite, the
full server suite (only pre-existing environment failures, identical on the
pristine base), disposable-DB browser acceptance (blank create stores `NULL`,
partial input blocked inline), and exact-head CI.
## Local-first CI and production deployment — 2026-10-08

- **Status:** Accepted and verified.
- **Supersedes:** nothing. No prior decision mandates GitHub-Actions-only
  verification or deployment; this entry is additive and narrows operator
  procedure while GitHub-hosted runner capacity is unavailable.

GitHub remains the source repository and PR/review platform, but GitHub
Actions is no longer a mandatory dependency for completing verified
development or production deployment. Each mandatory gate is replaced by an
equivalent verifiable local gate; no gate is disabled to bypass billing.

- Local CI (`ops/local-ci/run.sh`) reproduces the `.github/workflows/ci.yml`
  contract in Colima Docker (Ubuntu `node:22` containers, `postgres:17`
  service, pinned `age` 1.3.1, `postgresql-client-17`, `gh`/`jq`/`zstd`).
  Colima was chosen over a second full VM because every current check runs in
  containers or VM userspace: `systemd-analyze verify` is offline-capable, and
  the docker-gated Caddy/SSE/tunnel/cloudflared validations run against the
  Colima daemon (SSE behavior inside VM userspace where node and docker share
  a net namespace). Full Ubuntu-VM-only checks: none in the current contract.
- Verification evidence is a hash-bound bundle (`manifest.json`, `report.md`,
  per-check logs) stored outside the checkout and re-verified fail-closed by
  `ops/local-ci/verify-evidence.sh` (SHA/tree binding, log hashes, required
  checks, Linux-compat assertion). Unexecuted checks are `ABSENT`/`NOT_RUN`
  and fail; reviewed exceptions need an explicit per-check reason. Local
  validation is never represented as GitHub Actions success.
- Production deploys keep the existing `ops/deploy-production.sh` safety
  chain. `--ci-mode github` (default) preserves prior behavior; `--ci-mode
  local --evidence <bundle>` is explicitly selected per invocation and
  re-verifies local evidence instead of consulting GitHub CI. There is no
  `--skip-ci`/`--force`/`--unsafe` bypass. A machine-wide fixed-path
  `mkdir`-atomic process lock fails closed on every existing lock (live, dead
  or malformed); stale locks are recovered only by supervised manual removal.
- Release artifacts must be Linux-compatible: `linux-compat` evidence asserts
  zero native (`.node`) and zero `os`/`cpu`-restricted production
  dependencies (verified: 136+ packages, all portable JavaScript), so a
  lockfile-built artifact is Linux/amd64-safe regardless of builder OS.
- Credentials move from GitHub environment secrets to a local 0600 file
  (`~/.config/servora-med/prod.env`) loaded by `ops/local-ci/load-prod-env.sh`,
  which refuses missing/unreadable/symlinked files and missing keys. Keys are
  never printed, committed, or logged. Provisioning the file is an explicit
  owner action.
- Negative gates are proven by `server/tests/local-evidence-deploy-gate.test.ts`
  (forged/stale/mismatched/incomplete evidence, wrong SHA, failed checks,
  non-Linux artifact, lock contention, unreachable transfer target) without
  touching production. If GitHub Actions capacity returns, hosted runs are
  preferred again; local evidence stays valid for its exact SHA.

Verification is covered by the new gate test suite (11 tests), an end-to-end
`run.sh` proving run on the implementation SHA (server 3884 passed / 0 failed
incl. the new gate tests, web 2545/2545, benchmark smoke, all ops checks incl.
docker-gated, linux-compat with zero native deps), and the existing
`production-deploy-automation` suite confirming unchanged default
(github) behavior.

## Local-first security review reconciliation — 2026-10-08

Supersedes the exception, lock, credential, and Linux-compat paragraphs of
the local-first entry above (additive; no domain, Auth, migration, or product
behavior changes).

- Trust model is explicit (F1): integrity + source identity are verified;
  execution provenance is NOT cryptographically established — bundles are
  `local-operator-attested` (internal consistency + reproducibility), never
  independently authenticated; forged provenance claims are refused.
  Deployment authorization stays independent of the bundle (SSH key +
  pinned known_hosts). No separate signature mechanism was introduced: with
  the available local environment no trusted identity exists outside the
  operator's machine, and weakening the gate to compensate was refused.
- Deploy lock is race-safe (F2): the lock lives at the fixed machine-wide
  path `/tmp/servora-med-production-deploy.lock` (never under a caller
  `TMPDIR`), is acquired with atomic `mkdir`, and every existing lock — live,
  dead or malformed — fails closed; there is no automatic stale recovery,
  only the supervised manual procedure in
  `docs/operations/production-deployment.md`. Release requires the owner's
  exact claim. Proven by a 12-process contended acquisition test, a
  deterministic stale-window (TOCTOU) interleaving test and a cross-`TMPDIR`
  serialization test.
- Credentials are key-file based (F3): the local credential file carries a
  path to a 0600/0400 OpenSSH key file (validated: no symlink, bounded size,
  key header, pinned known_hosts identity); inline multiline keys are
  refused; root SSH is refused in loader and deploy gate. Tested with
  synthetic `ssh-keygen` fixtures; no real credentials handled.
- Exception policy A (F4): no production exceptions — every mandatory check
  must PASS; the reason-string mechanism was removed from verifier, deploy
  gate, docs, and tests.
- Linux-compat is two signals (F6): the `.node`/`os`/`cpu` scan plus a real
  production install + import of every direct dependency on linux/amd64
  (Rosetta-emulated when the host is ARM); both are required by the
  verifier. Documented limitation: emulated execution, glibc/Ubuntu scope,
  no deploy-time fetches or kernel-specific behavior examined.
- Sweep fixes: portable log enumeration (no `ls --`), manifest log-path
  confinement, VM node probing instead of a hardcoded guest path, rerun log
  reset, fail-closed concurrent-run lock, non-empty compat log.


## CRM-S2-001 — STAFF customer enrichment is an action-scoped capability

- Generic customer PATCH and generic Contact mutation permissions remain unchanged.
  Organization-wide CRM visibility does not grant mutation permission.
- An active/prospect customer may be enriched by its current assigned STAFF user,
  or by a STAFF user currently assigned to one of that customer's canonical
  active JobCards. Both records must belong to the actor's organization.
  Creator identity, historical assignments and terminal jobs grant nothing.
- The customer-scoped enrichment action supports both ownership paths through
  one transactional resolver. It accepts only phone/email/city/district/address
  and expectedVersion; missing fields are preserved, unknown keys are rejected.
  Existing editable-phone and nullable-field normalization remain authoritative.
- Lock the customer first, then an authorizing JobCard FOR SHARE NOWAIT when
  needed. The job witness stays locked through commit. Busy witnesses return
  VERSION_CONFLICT rather than waiting in an inverse order against existing
  JobCard flows. Capabilities are projections; every mutation rechecks ownership.
- Compare normalized enrichment fields after transactional authorization and
  expectedVersion checks. No-op field enrichment returns the current record
  without UPDATE, version consumption, updated_at change or audit insertion.
- Scoped contact creation uses the same resolver and consumes the customer
  version atomically. It always creates an active, non-primary contact, including
  the first contact; it cannot change the aggregate's primary contact. Lost
  response retries with the same version conflict without creating a duplicate.
  Manager/Admin generic contact creation retains its existing primary behavior.
- Contact selection stays in existing JobCard creation/edit surfaces, under their
  existing active-contact, same-customer, ownership, status and version rules.
  Customer detail has no JobCard association context. PRODUCT_DELIVERY continues
  to reject new contact associations; no historical association endpoint is added.
- Audits include actor, subject, changed field names, action and server-selected
  JobCard context without contact/address values. No migration or dependency is
  needed. See docs/superpowers/plans/2026-10-10-crm-staff-enrichment.md.

## SALE-001 — Independent visit-origin product agreement (V1)

- **Superseded in part by:** SALE-002 (the source-visit requirement, IN_PROGRESS-only
  sources and the no-delivery statement); its other rules remain.
- A completed sale agreement is its own SALE JobCard with SALE_FROM_VISIT origin
  in sale_source_visit_id. Meeting POSITIVE, delivery SALE and follow-up origin
  source_job_card_id remain distinct concepts.
- V1 sources are BUSINESS, IN_PROGRESS SALES_MEETING jobs with CUSTOMER_VISIT,
  SALES_MEETING, PRODUCT_DEMO or FOLLOW_UP engagement. Customer and assignee come
  from the locked source; STAFF creates ACCEPTED, management creates NEW.
- PostgreSQL permits at most one active Sale per visit. COMPLETED, CANCELLED and
  INVALIDATED release the slot without removing history. A later independent
  Sale still requires an eligible source. Standalone/retrospective orders are
  future product decisions, not permanently forbidden general workflows.
- Snapshot product name/SKU/brand/model/nullable unit and exact NUMERIC(12,3)
  quantity; distinguish planned, actually-met and optional Sale contacts.
- Sale creation/correction never changes the source visit or creates delivery,
  follow-up, financial, stock or accounting operations. Existing mandatory
  manager approval and action-scoped authorization apply. STAFF CRM/catalog
  write permissions do not expand.
- PR1 implements private transactional create/correction services and additive
  migration 057. Public Sale write routes remain unregistered until complete
  readers/UI in PR3. See docs/features/visit-to-sale/README.md and adjacent
  approved design/lifecycle/implementation documents for the rollout contract.

## MOD-001 — Warehouse, Accounting and Integration Boundaries

- **Date:** 2026-10-14
- **Status:** Accepted
- **Scope:** Future Warehouse/Inventory and Accounting/Commercial-Document
  modules; Core/JobCard integration boundary

### Context

DOM-001 keeps delivery purpose free of financial tracking, DOM-004 keeps the
product catalog informational, DOM-006 keeps operational reports free of
revenue, and SALE-001 keeps the visit-origin sale free of invoice, payment,
stock and accounting operations. No accepted record yet defines where a future
Warehouse/Inventory module, a future Accounting/commercial-documents layer, or
domain integration mechanics would live. External research drafts
(`02-MODULE-AND-DATA-BOUNDARIES.md`,
`03-INTEGRATION-AND-EVENT-BOUNDARY.md`,
`04-CAPABILITY-MATURITY-MATRIX.md`,
`08-MODULE-AND-VERTICAL-OPPORTUNITY-MAP.md`, Servora Core v1.1 baseline) are
not present in this repository and are not binding; their proposals must not be
treated as accepted implementation steps. This record adds the missing boundary
on top of DOM/SALE without rewriting them.

### Decision

1. **Core / JobCard boundary.** Servora is operations-centric; the modular
   monolith direction is kept. Core/JobCard owns job identity, staff
   assignment, lifecycle, manager approval, operational records, audit and
   authorization. Core never produces stock balances, ledger entries, financial
   documents or collections. This decision authorizes no Core extraction or
   repository refactor.
2. **Warehouse / Inventory (future).** A future Warehouse module will own
   depots and vehicle stock, physical quantities, reservations where needed,
   stock in/out movements, transfers, returns and corrections, lot/serial/
   expiry, and the link between stock movements and their source operation.
   The same operational stock quantity must not be managed as independent
   authoritative state in two systems. Servora Warehouse aims to act as the
   stock authority when enabled; in integration mode where an external ERP is
   the stock authority, that ownership is defined separately. **The single
   stock source of truth is set explicitly per deployment/integration mode.**
   No Warehouse tables or stock balances are created now.
3. **Accounting / Commercial Documents (future).** A future Accounting module
   is designed as a light commercial layer for quotes/commercial documents,
   invoice references and lines, basic current-account/receivable state,
   collection records, document tax data and external accounting connections.
   No full general-ledger system is built. In particular Core never gains
   chart of accounts, journals, e-Defter, payroll, full bank reconciliation or
   a general posting engine. The official financial authority may later be
   Logo, Netsis, Mikro or another authorized ERP/accounting system. Concrete
   integration and document ownership are decided in Accounting A0.
4. **Integration boundary.** Current realtime/SSE events are not durable
   domain integration. Without a concrete producer/consumer and
   reliable-delivery requirement, no generic event bus, persistent global
   outbox, integration queue, webhook framework or Kafka/Redis-based general
   architecture is built. When real Warehouse/Accounting integration starts, a
   narrow durable integration/outbox contract under module ownership may be
   designed first. Older research examples such as `ProductConsumed` or
   `JobCard.Completed` are not accepted as finalized event names or migration
   requirements today. The existing notification-scoped durable delivery
   outbox for web-push stays unchanged; it is not domain integration.
5. **SALE compatibility.** The SALE JobCard already carries durable sale
   identity, durable line identity, product/quantity snapshots, customer and
   source-visit relation, and approval/audit history; these may later serve as
   references for Warehouse and Accounting. At this stage no `invoiceNumber`
   field, warehouse/location link, invoice/payment/stock status, price,
   discount, VAT or revenue computation is added, and no delivery/reservation
   is auto-created. Linking one future SALE to several PRODUCT_DELIVERY
   records and partial delivery stays a research topic; schema and rules are
   not finalized now.

### Consequences

- DOM-001, DOM-004, DOM-006 and SALE-001 stay unchanged and remain the binding
  product rules; MOD-001 only adds the module boundary above them.
- `invoiceNumber` on JobCard notes stays recorded domain debt; its resolution
  belongs to Accounting A0.
- Operational agreement counts and approved delivery quantities must not be
  mixed with revenue; see DOM-006.
- W0 (Warehouse) and A0 (Accounting) discovery titles are defined in
  [the reconciliation report](docs/architecture/decision-reconciliation-report.md);
  they carry no implementation authorization.

## SALE-QTY-001 — Integer product counts for Sale agreements

- **Date:** 2026-10-15
- **Status:** Accepted
- SALE quantity is the number of products sold: a JSON number that is a safe
  integer in **1–999999999**. Fractional sales are rejected, never rounded or
  truncated. Catalog units (ml, mg, litre, etc.) do not convert or qualify this count.
- This explicitly supersedes the decimal Sale quantity policy in the original
  SALE-001/PR1 design (0.001–999999999.999 and three-decimal public strings).
  SALE-001's other rules, DOM-001, DOM-004, DOM-006 and MOD-001 remain unchanged.
  Historical design and migration 057 remain traceable and are not rewritten.
- Product identity and name/SKU/brand/model/nullable-unit snapshots remain
  historical metadata. Public Sale quantities are exact integer strings (`"1"`,
  `"15"`); the UI describes them as product counts separately from unit metadata.
- Create, add-item, correction and submission readiness share the Sale validator.
  Its private v1 hash representation remains three-scale (`"1.000"`) so existing
  integer receipts replay without a changed hash or duplicate business effects.
  Durable audit payloads retain that representation; safe projections emit counts.
- Migration 058 validates historical rows under a table lock, removes the
  NUMERIC(12,3) typmod to use unrestricted NUMERIC, and adds an integer/range
  CHECK. This accepted PR #373 review refinement replaces the initial unmerged
  058 approach, whose typmod could round excess-scale SQL input before CHECK.
  Any historical fractional row stops the upgrade without data conversion.
  Data-owner remediation is a separate decision; migrations 001–057 are unchanged.
- PRODUCT_DELIVERY quantities, the catalog and future Warehouse physical
  measurement policies are independent. No delivery, stock or accounting behavior
  changes. PR3 will default Sale quantity to 1 and use integer-only selection,
  addition and correction; adapting ProductSelect for Sale belongs to that slice.
- Contract and rollout notes: [Sale integer quantity policy](docs/features/visit-to-sale/integer-quantity-policy.md).


## SALE-002 — Standalone sale, joint visit+sale approval and sale-driven delivery

- **Date:** 2026-11-23
- **Status:** Accepted by product owner in chat (2026-11-23); implemented in S1–S4
  (S1: https://github.com/emrahozcelik/servora-med/pull/492, S2: https://github.com/emrahozcelik/servora-med/pull/493,
  S3: https://github.com/emrahozcelik/servora-med/pull/494, S4: this PR); production activation is a separate gate.
- **Scope:** `SALE` origin eligibility, standalone creation, coordinated visit+sale
  lifecycle, sale-approval delivery creation.
- **Supersedes in part:** SALE-001's statements that a source visit is always required,
  that sources are only `IN_PROGRESS`, and that a sale never creates a delivery.
  SALE-001's provenance, snapshot, one-active-sale, permission and non-financial rules
  remain.

### Decision

1. **Origins.** A `SALE` may be created from an `IN_PROGRESS` visit, from a `COMPLETED`
   visit, or standalone (no visit), for example a phone order. A source, when present,
   must still be a same-organization `BUSINESS` `SALES_MEETING` with an eligible engagement
   kind and an active STAFF assignee. Migration 071 replaces the "SALE ⇔ source" CHECK with
   "only a SALE may carry a source" and relaxes the source snapshots to all-or-none.
2. **Creation and authorization.** STAFF create only for themselves; MANAGER/ADMIN may
   create for any active STAFF member. Self-created cards are `ACCEPTED`, management-created
   cards are `NEW`. A customer is required, and the standalone contact must be active and
   belong to that customer. Snapshot, quantity, one-active-sale-per-visit and non-financial
   rules are unchanged.
3. **One submission, one approval.** While a sale's source visit is live, the visit is the
   only submission and approval surface: the visit's submit also submits its active linked
   sale, the visit's approve completes both, and revision/withdraw/resume move both cards
   in one transaction. The approve dialog therefore carries both manager preludes — the
   follow-up proposal and the "Teslim işi aç" section. A single-card sale command is rejected
   with a coded redirect while the source is in the coordinating status; once the source is
   terminal the sale acts independently. Cancel and invalidate never cascade. A card that is
   not in the matching state (legacy data) is never forced into a state it never had.
4. **One owner per live pair.** While the source visit is coordinating, the sale and the visit
   share one assignee. A reassignment that would diverge is rejected; a pre-existing
   divergent pair is decoupled (independent lifecycles, no shared identifiers) rather than
   blocked or leaked. Handing the physical work to another person is the delivery assignee's
   job, not the sale's.
5. **One transaction, two intents.** A coordinated command reserves and finalizes **both**
   cards in one transaction under the documented lock order (users → customer → contacts →
   products → both JobCards sorted by id → both lifecycle intents). The visit owns the
   receipt; the sale owns a participant reservation. `expectedSaleVersion` is required on
   every pair command. Any definitive failure marks both intents `FAILED`, so a corrected
   attempt uses a new client action key.
6. **Sale approval may open one delivery.** The approval offers an optional
   "Teslim işi aç" action (visit approval for a pair; sale approval for a standalone or
   retro sale): prefilled sale items (quantity adjustable, lines removable or added), chosen
   staff (default the sale's staff, may differ), planned date/time, purpose and note. When
   requested, exactly one `PRODUCT_DELIVERY` is created atomically with the approval, linked
   by `job_cards.delivery_source_sale_id`, with planned items (`deliveredAt` NULL), whole-unit
   quantities, BUSINESS eligibility and the existing assignment-offer window. At most one
   delivery per sale; no partial deliveries, no remaining-quantity tracking. Sale creation and
   correction still never create a delivery. A sale owner whose delivery is carried by
   another staff member sees the delivery's existence and status on the sale, but not the
   delivery id (`linkedDelivery: { id: null, status }`); the delivery's provenance link to
   the sale is shown only to viewers who can read the sale.
7. **Staff friction.** Making the staff member's work easier governs these choices: the
   sale may be submitted from `ACCEPTED` without the meaningless `START` (Q1 default), the
   delivery is the default offer at approval (Q7 default), and blocked pair commands always
   return the exact next action.
8. **Attribution.** Sale and delivery counts follow REPORT-002's verified performer (the
   staff assigned at completion). Choosing a different delivery assignee therefore creates
   two independent attributions by design. No third attribution rule is introduced.

### Consequences

- Migration 071 is additive (CHECK replaced, columns added/nullable, one unique index,
  two vocabularies widened, one follow-up-exclusion CHECK); existing rows remain valid; no
  backfill. Migration 072 (S2) relaxes the started-timestamp CHECK for `SALE` only so a
  sale can be submitted from `ACCEPTED` (Q1); it is additive with no backfill.
  `HEALTH_SCHEMA_VERSION` moves to 072. 049's intent table needs no migration.
- The sale detail no longer claims that a sale never creates a delivery; the MOD-001
  no-stock/no-accounting boundary is unchanged.
- Reports keep separate meanings: approved sale agreements, approved delivery quantities.
  They are never summed.
- A cancelled sale-linked delivery is not replaced automatically; reopening the link needs a
  new decision.
- Management can no longer reassign a live-pair sale to another staff member; the delivery
  assignee covers that need.
- Calendar changes remain deferred.


## CRM-S4A-001 — Duplicate customer review design; PR1 read-only rollout

Status: Accepted Design / PR1 Rollout Pending; independent acceptance pending.

The approved D1–D6 and T1–T5 contract is recorded in the
[CRM duplicate-review owning package](docs/features/crm-duplicate-review/README.md).
Design is the domain/evidence SSOT; API, data model, tests and implementation
plan own their named contracts. Their future PR2/PR3 design does not authorize
implementation or imply shipment. PR #379 implements PR1 candidate/comparison
GETs only, with no decisions or customer mutation. Existing tax normalization,
CHECK/unique, Contact primary rules and STAFF CRM rights remain unchanged.

Production rollout remains disabled by default and requires exact-head evidence,
strict schema compatibility and separately approved secret/migration/deployment
steps. 4B, WR-01 and Issue #369 are not decided by this record.

## Weekly Report recurrence retirement — 2026-10-23

Status: Accepted product decision; code retirement implemented, independent review
pending.

Automatic weekly-report recurrence is retired permanently. Manual weekly reports
remain. This supersedes only the automation parts of the
"Weekly Report V1 Slice 5 recurring weekly requests" record; that record stays
traceable and is not rewritten.

- Removed: recurrence service/routes/worker/repository/input/types, app and
  production wiring, the worker-only creation bridge, the manager recurring create
  mode, the recurrence manager screen, recurrence API client/parsers and
  recurrence-only tests.
- Retained: STAFF manual create, MANAGER/ADMIN one-time bulk request, questions,
  draft, submission, revision, approval, manager-only cancellation, SOF-2A
  ownership and offboarding blockers, SOF-2B atomic draft, staff/week uniqueness,
  idempotency, historical submissions, frozen PDF models, personnel attribution
  and reporting integration.
- Database: migration `052_weekly_report_recurrence`, the
  `weekly_report_recurrences` table and every existing row remain untouched. This
  retirement adds no migration. 052 is applied history and must not be edited,
  renumbered or squashed.
- Staff lifecycle: `server/src/modules/people/repository.ts` retains the
  enabled-rule permanent-delete blocker, the requester business-history identity
  and the paused-rule cleanup on hard delete. These guard dormant historical rows
  and preserve foreign-key and accountability integrity; they are not a
  recurrence management surface.
- Deployment and rollback gate: production deployment is NO-GO until an
  authorized read-only inspection establishes the enabled-rule set; production
  must never be assumed to have zero enabled rules. If enabled rules exist, a
  separately approved rule-quiescence procedure must complete before the retiring
  release is deployed. An older release can restart its recurrence worker and
  process stored enabled rules on its next tick, so rollback to such a release is
  equally gated.
- Residual unknown: an enabled legacy rule that survives deployment stays dormant
  (no writer exists in this release) but keeps permanent delete blocked for that
  staff member until quiescence.
- No generic scheduler, replacement background worker, feature flag or
  compatibility fallback is introduced by this retirement.

## SOF-2 Weekly Report ownership and resolution — 2026-10-22

**Status: Accepted.** Product-owner approval of the SOF-2 RFC and PG17 evidence.
This amends Weekly Report V1 Slice 1/2 assignment policy and clarifies Slice 4
history access; scope and rollout are explicit.

- WeeklyReport is bound to its original reporting Staff. Management PATCH and
  offboarding cannot change that report's root assignee to another Staff.
  Unfinished reports linked through either assignee or report owner block
  offboarding pending explicit authorized resolution. Missing/inconsistent
  ownership fails closed; no historical repair is authorized.
- Draft, immutable submissions/PDF content and personnel attribution stay with
  the original report. A replacement Staff receives only an independent report
  through existing creation; new explicitly entered instructions/questions are
  allowed, former content/history is not copied.
- Same-organization authorized management may read inactive Staff historical
  reports through the existing history paths. This supersedes Slice 4's
  “active STAFF target” wording for historical reads only, not staff-list,
  tenant, messaging or Staff access boundaries.
- SOF-2A implements ownership containment and bounded explanatory blocker
  metadata. SOF-1 terminal-proposal priority and exact receipt replay remain.
- SOF-2B is the separately accepted follow-on policy: remove STAFF CANCEL only
  for WEEKLY_REPORT and serialize draft writes with locked lifecycle/owner
  validation. These changes are **not implemented by SOF-2A**. Current generic
  cancellation and every other JobCard type remain unchanged in this slice.
- SOF-2C owns the full actionable resolution journey. OF-02 is not CLOSED until
  all three slices and their closure gates pass. No migration, CRM4B, generic
  lifecycle framework or follow-up resolution command is authorized here.

Contract: [SOF-2 ownership](docs/features/staff-offboarding-weekly-report-ownership.md).


## SOF-2B Weekly Report atomic draft and manager-only cancellation — 2026-10-23

**Status: Accepted.** Implements the separately accepted SOF-2B policy above;
this explicitly supersedes its deferred implementation status, not SOF-2A's
ownership or SOF-1's terminal-proposal rules.

- Draft replacement uses one existing JobCard repository transaction: User
  `FOR SHARE` -> JobCard `FOR UPDATE` -> WeeklyReport `FOR UPDATE`. Current
  tenant/active STAFF role, root assignee, original report owner, editable
  status and report `expectedVersion` are validated under these locks. The
  draft UPDATE uses the same client; no lifecycle activity or receipt is made.
- `FOR SHARE` fences user role/deactivation writes while remaining compatible
  with lifecycle note-author SHARE locks. Weekly manual reminders acquire the
  same target snapshot before the root and do not upgrade it beneath that lock;
  non-weekly reminder behavior is unchanged.
- Standalone `PostgresWeeklyReportRepository.updateDraft` and pool-level JobCard
  draft UPDATE are removed. Draft SQL belongs only to the request transaction;
  the old Pool-capable shared update helper is no longer exported.
- STAFF has no new WEEKLY_REPORT CANCEL command in any unfinished status.
  Canonical capabilities, reservation preflight and locked finalize share this
  rule. MANAGER/ADMIN reasoned cancellation and other JobCard types retain their
  existing policy. Exact completed historical scoped receipts still replay;
  this does not grant permission for a new Staff cancellation.
- Frozen submission identities/content, PDF models, historical attribution,
  original Staff/week uniqueness and independent replacement creation remain.
  SOF-2C and closure verification are still required; OF-02 remains open.

Contract and verification boundaries: [SOF-2 ownership](docs/features/staff-offboarding-weekly-report-ownership.md).

## Weekly Report PDF missing-glyph metrics — 2026-10-24

Status: Accepted defect correction. Fixes a server-side rendering defect found by
the WR-PDF-1 diagnosis; no business rule, workflow or stored data changes.

Every code point the embedded Roboto font cannot render is drawn as glyph id 0
(`.notdef`, the empty box). PDFKit (0.19.1 and still 0.20.2) seeds the CIDFont
width array with the raw font-unit advance for id 0 while scaling every other
entry into 1000-unit glyph space, so the produced `/W[0]` was `908` where the
true advance is `443.359` — `.notdef` painted 2.048x too wide. pdfmake measures
with fontkit, so the reserved width was correct and the painted width was not;
a table cell holding enough missing glyphs painted across its right border and
over the next column.

- The correction rewrites only entry 0 of each embedded font's `/W` array, at
  render time, before the document is serialised. Advances for supported glyphs
  are never touched; Turkish text and normal typography keep their metrics.
- No dependency, lockfile or `node_modules` change. The release artifact is built
  with `npm ci --omit=dev`, so an install-time dependency patch would not survive;
  the correction is applied to the in-flight document instead.
- Font embedding, offline rendering and the closed URL/local access policies are
  unchanged. No network font loading is introduced.
- **Glyph coverage is not fixed and is not claimed to be.** Scripts Roboto lacks
  (emoji, CJK, Arabic, arrows, check marks) still render as `.notdef` boxes. They
  are now drawn at the width reserved for them instead of nearly twice that
  width. Rendering genuine glyphs for those scripts remains a separate decision.
- Source-work table column widths are unchanged from WR-02
  (`[164.28, 65, 80, 65, 85]`); the pre-WR-02 `auto` overflow is already fixed on
  `main` and this record adds regression protection only.
- Frozen submissions, PDF document-model identity and attribution, submission
  history, manual create/bulk, SOF-2A/SOF-2B ownership and cancellation,
  offboarding, recurrence retirement and reporting integration are unchanged.
- Verification uses painted PDF geometry, not pdfmake's layout boxes: the
  previous tests compared reserved widths only and could not see this defect.

## OPS-TT-001 — Infrastructure-owned synchronized time and boot-bound authority

- **Date:** 2026-10-26
- **Status:** Owner-authorized intent for Issue #369 TT-A; isolated infrastructure and implementation acceptance remain mandatory. Production NO-GO.
- **Scope:** Approval security only. A3 backup producer/reader remediation is deferred.

The operating system owns continuous UTC synchronization. The application reads
bounded synchronization-health evidence and persisted Linux BOOTTIME intervals;
it does not set the clock, run a time daemon, or write periodic clock rows to
PostgreSQL. Approval TTL (maximum 24 hours), the 3,600-second admission window,
consumed-attempt scopes and existing start/backup/migration/rollback budgets stay
unchanged. UTC labels, NTP flags and file timestamps alone cannot authorize work.

Choose **chrony as the sole synchronization service** for the proposed host
contract, with `time.ume.tubitak.gov.tr` (UTC(UME)) and the independently operated
`time.cloudflare.com` using NTS. UME's public NTP is not assumed authenticated.
Require both sources selectable and agreeing; loss/disagreement is UNKNOWN for
new authority, not a reason to accept a single unverified source. The isolated
configuration requires the authenticated source and does not disable NTS
certificate-time checks. No production NTP configuration change is authorized.

Health evidence must bound reference age, root distance and remaining system
correction, identify both configured sources, and verify chrony active with
systemd-timesyncd inactive. A synchronization-health threshold is a denial
threshold, never extra approval lifetime or a wall-clock rollback tolerance.
The proposed bounds are three maximum 256-second polls of reference age,
1-second root distance, and 100ms remaining correction. Their isolated behavior
and availability costs must be reported before release acceptance.

A newly issued grant binds actual host boot/namespace/time evidence. Restart
cannot re-anchor it; an unconsumed grant cannot cross reboot. A provable v2
consumption may continue only the same bounded attempt after expiry/reboot.
Unprovable legacy journals cannot be promoted. Durable initialization must be
bracketed by pre-publication and post-fsync samples, with a separately fsynced
hash-bound admission confirmation before owner publication or business effects.
Missing confirmation can finish only in the original same-boot admission
window after existing zero-progress/OLD EXACT checks; otherwise it stays denied.

Infrastructure availability is not assumed: UME reachability, independent-source
agreement, failure/recovery, process restart and actual amd64 reboot need isolated
evidence. Two disagreeing sources cannot establish which one is correct; fail
closed. This contract does not claim defense against compromised root/kernel,
whole-VM snapshot rollback or arbitrary hardware clock-rate manipulation.

Primary references: [UME](https://www.ume.tubitak.gov.tr/fizik-grubu-laboratuvarlari/zaman-frekans-ve-dalgaboyu-laboratuvari/),
[Cloudflare Time](https://www.cloudflare.com/time/),
[chrony configuration](https://chrony-project.org/doc/4.5/chrony.conf.html),
[chronyc monitoring](https://chrony-project.org/doc/4.5/chronyc.html).


## OPS-TT-002 — Host backup event time and observation v2 (TT-B)

- **Date:** 2026-10-27
- **Status:** Owner-authorized implementation scope for Issue #369 TT-B. Release acceptance and production activation remain separate. Production NO-GO.
- **Scope:** A3 host-observation only; additive extension to OPS-004 and OPS-TT-001. TT-A approval/admission behavior and the disabled BR5 provider are unchanged.

Use the existing TT-A synchronized Linux BOOTTIME primitive at backup start and
after actual artifact/sidecar verification. Persist both original samples,
attempt identity and both SHA-256 digests in strict observation schema 2 at the
existing SSOT pathname. The reader never creates an event anchor. Local and
scheduled verification proofs are independent; manual/predeploy/postdeploy
backups cannot refresh the established scheduled baseline.

The 26-hour inclusive boundary remains unchanged. A conservative upper age of
at most 26 hours plus consistent UTC permits healthy; a proven lower age over
26 hours is stale. Conflicting, missing, unsupported or cross-boot evidence is
UNKNOWN/public unavailable. Latest failure keeps its existing priority.
Consumers use the backend decision and cannot recalculate UTC age to promote it.

V1 remains history only: preserve its exact bytes and established scheduled
baseline when the writer migrates it, never manufacture current-boot evidence.
Reboot requires a new backup event for local freshness, and a new scheduled event
for an established scheduled baseline. Restore integrity and root sealed-backup
adoption do not renew freshness. Old readers cannot consume v2, so a release
rollback requires separate compatibility review; rewriting v2 to v1 is forbidden.

No database migration, new worker/time service/native dependency, BR5 enablement,
production state mutation or long observation is authorized by this scope.
Deterministic 26h transitions and the existing Local CI producers verify code;
synthetic boot/timer evidence must remain distinguished from live host acceptance.


### OPS-TT-002 security follow-up — PR #394 (2026-10-27)

Owner-authorized remediation isolates HTTP trusted-time sampling from Fastify's
event loop in one bounded, request-scoped child with a 3s whole-sample deadline,
16KiB stdout cap and process-group shutdown cleanup. Busy/failed sampling is
unavailable; there is no queued sampling or reused healthy cache. Both public
health routes share a 60/minute per-IP limit under the existing proxy policy.
The TT-A root sampler, time-quality thresholds, event proofs, 26h inclusive rule,
observation v2 migration and R4 seal/runtime contracts are unchanged.

Host alerting must explicitly configure
`SERVORA_ALERT_BACKUP_SOURCE=host-observation`. Failed/missing/malformed health
cannot change this source or recover a backup alarm through a UTC directory scan.
Legacy and verified-runs remain separately declared sources. Production activation,
configuration changes and deployment remain outside this remediation.

## OPS-R4-001 — One adopted installed OLD for the Issue #369 first cutover

- **Date:** 2026-10-28
- **Status:** Owner-authorized implementation; production installation, issuance,
  migration and deployment each remain separately gated. Production NO-GO.
- **Scope:** A narrow exception to the retained original OLD archive prerequisite
  in the R4 runbook; grants, journal formats, trusted time, backup freshness and
  activation/abort budgets are unchanged.

The original upload bytes for OLD `71ae6df6dd0659ed6390a6785d4bab29ddf5b1fa`
were not located. Preserve its original artifact marker and grant digest
`6f9dbb6a211813fd0d6d5e92396b71045d506eb959cd98d883e257663af79672`.
A newly captured installed-release archive has a distinct identity and must never
be labelled the original artifact or treated as restored-system acceptance.

One permanent root-private `installed-old-adoption.json` may bind an independently
verified recovery baseline to one exact grant digest/UUID, root profile, machine,
database, original 055 SQL catalog, installed content manifest and TARGET
SHA/tree/artifact. An administrator-only CLI, absent from deploy sudoers, shares
the stable host kernel lock with deployment. The API requires that same inherited
inode/descriptor, so an unlocked direct call cannot race admission. Exclusive
publication prevents replacement; partial state is denied and never repaired.

The exception applies only when the original retained OLD archive is absent.
Corrupt retained archives cannot fall back. Every baseline payload must hash
correctly; the adopted archive must contain exactly the installed entry set and
pass real byte/type/metadata comparison; its dump must list and contain the exact
OLD ledger. Original grant time, consumption proofs and operation scopes still
apply. Subsequent releases require their own ordinary retained artifacts.

See [the first-cutover design](ISSUE369_FIRST_CUTOVER_R4_DESIGN.md) and
[the administrator contract](docs/operations/r4-forward-recovery.md#issue-369-first-cutover-administrator-attestation).
The explicitly authorized plaintext manual Mac recovery copy does not change
OPS-003 or enable BR5. No production issuance is authorized by this decision.


## OPS-TT-003 — Authenticated two-of-three NTS quorum and versioned time evidence

- **Date:** 2026-10-30
- **Status:** Owner-authorized policy and source implementation scope for Issue #369. Source review, exact-head CI, new artifact and isolated host acceptance remain gates. No production change authorization; Production NO-GO.
- **Supersedes:** OPS-TT-001's fixed UME/Cloudflare pair, requirement that both configured sources be selectable, and the corresponding two-source live evidence contract. OPS-TT-002's nested time evidence uses this version boundary; its observation schema, event identity, 26-hour rule and scheduled/manual separation remain unchanged.

Chrony remains the sole continuous synchronization daemon. Policy `nts-quorum-v1`
is closed in source: Cloudflare `time.cloudflare.com`, BEV Austria
`bevtime1.metrologie.at`, and Canonical `1.ntp.ubuntu.com` are three independent
operators, not three addresses from one operator. UME `time.ume.tubitak.gov.tr`
is unauthenticated **monitor-only**, explicitly `noselect`, and never a quorum
vote. Require at least two authenticated, recently selectable NTS operators,
exactly one selected reference matching tracking, and agreement with the selected
source. A third unavailable source is not a veto when the other two satisfy all
checks. A single vote, foreign/duplicate/ambiguous identity, falseticker (`x`),
trusted-source disagreement (`T`), excessive jitter (`~`), or malformed evidence
denies authority. No reachable-all-three condition may contradict this rule.

The chosen configuration is `authselectmode require`, `minsources 2`,
`maxdistance 1`, `makestep 0.1 3`. **No explicit NTS `trust` or `require` flags.**
Chrony 4.5 `require` authentication mode implicitly excludes unauthenticated
sources; unlike `mix`, it does not inject `trust/require` into NTS selection.
Expected NTS COpts/EOpts are `-----`/`-----`; explicit monitor UME has
`N----`/`N----`. The retained candidate-b experiment had UME configured without
explicit `noselect`, hence `-----`/`N----`: explicit `noselect` is a deliberate
restriction, verified separately rather than called byte-identical evidence.
The previous safe-change draft's explicit NTS `trust require` is not the tested
candidate and is superseded by this decision. NTS certificate and certificate-time
checks remain enabled; no `nocerttimecheck`, custom trust bypass or weaker thresholds.

Source/selection names alone and NTS-KE cookie counts are insufficient. A voting
source must have NTS mode in `authdata`, allowed configured/effective options in
`selectdata`, and a valid authenticated NTP response in `ntpdata`. The numeric
packet address is bound to Chrony's original configured `sourcename`, never
reverse DNS or a fresh hostname lookup. Bounded read failures deny. The exact
reviewed config bytes/hash and closed source policy must match; runtime source
or selection changes during collection deny the sample. Reference age <=768s,
root distance <=1000ms, and absolute correction <=100ms remain unchanged, as do
Linux BOOTTIME, boot-ID, zero-offset time namespace and UTC veto checks.

### Persisted evidence, authority and historical replay

Time evidence **format 2** adds `sourcePolicy`, `configSha256`, configured voting
count 3, actual selectable/authenticated voting count (2 or 3), sorted unique
selectable NTS names and selected name. `sourceCount` is the actual policy-eligible selectable
voting count, excluding UME. A nonselected source with zero reach or a sample
older than 768s cannot vote even if sources temporarily retains a minus/plus
flag; selected-source loss or any x/T/~ state still denies the whole sample. `authenticatedSourceCount` counts those voting
sources, not cached cookies or unavailable operators. Existing approval/journal
format 2 and backup observation schema 2 are separate outer versions and do not
change merely because their nested time evidence version changes.

`validateTimeEvidence()` is a **structural/historical** validator: exact legacy
time format 1 keeps its original fixed `sourceCount=2` semantics. It is not new
NTS quorum proof. `validateCurrentTimeEvidence()` requires time format 2 for
issuance, unconsumed grant admission, current recovery transitions, HTTP sampler
results and new backup event samples. Legacy unconsumed grants, incomplete old
admission markers and mixed-policy admission intervals cannot create authority.
No old record is rewritten, converted, re-signed, re-sealed or given new lifetime.

Only historical replay of a previously sealed, fully confirmed same-attempt
consumption may use the private historical initial-record reconstruction. It
checks the exact original grant, initial hash and post-fsync proof in the original
boot/window. It cannot mint a new confirmation through the public publisher.
Continuation still requires the protected proof/ownership chain, fresh format-2
infrastructure evidence and the original scope/start/abort/migration budgets.
Expiry or reboot never resets budgets. An unconsumed grant still cannot cross
reboot. Existing root profile/module/config hash contracts are not bypassed: a
profile mismatch remains STOP and needs an independently reviewed transition.

Legacy nested backup proofs remain parseable historical records. They cannot
produce healthy freshness against format-2 current time; mixed versions are
UNKNOWN for positive elapsed-time authorization. Same-boot lower BOOTTIME bounds
may still prove staleness only. New backups need new format-2 event samples;
scheduled freshness still requires a real scheduled event. Existing journal,
grant, receipt and observation bytes are preserved, never retroactively upgraded.

### Privilege and acceptance boundary

Chrony 4.5 restricts `authdata`, `selectdata` and `ntpdata` to its privileged Unix
socket. Granting that socket (or a general sudo chronyc command) to app/backup
UIDs would also permit daemon mutations and is **not authorized**. Current source
fails closed if those reads are unavailable. A separately reviewed bounded
read-only access design is required before app/backup sandbox host acceptance;
this decision does not invent a root broker, shared cache, daemon, socket ACL
exception or additional deployment privilege. Root-only parsing success is not
app UID acceptance. The HTTP 3s whole-child deadline and 16KiB cap remain unchanged.

OPS-TT-001's 24h maximum grant TTL, 3600s admission window, reboot denial,
consumed same-attempt rules, fsync proof requirements, all budgets and 1800s
release observation remain unchanged. OPS-TT-002 failure priority, event proofs,
scheduled baseline separation and legacy observation byte retention remain.
Trust boundaries against compromised root/kernel/hypervisor are unchanged.

The old `67afe5a` CI/artifact remains historical evidence for that source only.
This implementation requires its own source SHA/tree, exact-head full CI, new
Linux artifact and source-bound host/reboot/sandbox/failure acceptance. None
licenses production config/service/clock changes, B3 bootstrap, issuance,
migration, restore or deployment. Issue #369 remains OPEN; PRODUCTION_GO=false.

Primary sources: [Chrony 4.5 authselectmode](https://chrony-project.org/doc/4.5/chrony.conf.html#authselectmode),
[selectdata](https://chrony-project.org/doc/4.5/chronyc.html#selectdata),
[ntpdata](https://chrony-project.org/doc/4.5/chronyc.html#ntpdata),
[4.5 command permissions](https://github.com/mlichvar/chrony/blob/4.5/cmdmon.c),
[4.5 original-name and report implementation](https://github.com/mlichvar/chrony/blob/4.5/client.c).

### Issue369 restricted evidence reader implementation amendment

The previously open read-access boundary above is addressed in this owner-authorized
source/test scope by [the restricted evidence reader](docs/operations/restricted-chrony-evidence.md).
A root-owned systemd socket starts a bounded fixed collector as the existing
Chrony UID with empty capabilities. The app/backup UID receives sanitized
request-bound TimeEvidence2, never Chrony control access, general sudo, a command
RPC, cached authority or a new issuer. The read-only transport accepts only an
internally generated nonce. No additional long-lived privileged daemon or timer
snapshot is introduced. Exact installation/effective unit contracts, new-source
CI/artifact and isolated UID/sandbox/reboot/continuation acceptance remain gates.
This amendment does not authorize production connection, config/service/clock
change, root issuance, deployment, migration, restore or backup trigger.

### Issue369 forward-only collector path amendment (2026-11-01)

Owner-authorized **source and targeted-test scope only** extends the restricted
reader to one additional fixed installed path:
`/usr/local/libexec/servora-med-forward/trusted-time.mjs`. It uses the existing
root:root 0644, single-link and protected-ancestor contract. Arbitrary
caller-selected paths/endpoints remain forbidden. The release-path contract
remains root:servora-med 0650 under its existing 0750 directories.

The forward adapter must not overwrite the sealed R4 installed module/profile.
Its manifested collector bytes must equal the exact TARGET module bytes. A
separate, exact template drop-in selects the new path only under a durable
collector intent within `ACTIVATE_INTENT`, with the admitted owner, current DB060
proof and stopped OLD. TARGET start requires that collector result and effective
unit/module/socket verification. Base units, `_chrony` UID, empty capabilities,
sandbox, nonce protocol, source policy, quality, deadlines and evidence formats
remain unchanged. Client/collector module hashes still match exactly.

The collector selection remains after accepted forward handback; old R4 files
remain read-only history. Unknown/foreign selection, interrupted publication and
module/socket drift fail closed; no weaker proof or old-collector fallback is
authorized. Issuance, installation and production changes remain separately
gated. This is not genuine NTS/1800-second acceptance or PRODUCTION_GO.

### Issue369 failed forward observation recovery (2026-11-02)

Owner-authorized source implementation and disposable targeted tests introduce
the [separate failure-recovery contract](docs/operations/forward-only-failure-recovery.md).
The deployment grant never authorizes its own failed-observation unfencing.
An exact snapshot/journal/tool/original-grant-bound, one-use root recovery grant
may restore normal policy for the same healthy TARGET, or close the attempt
fenced without starting/rolling back a release. Explicit `onFailure=CLOSE_FENCED`
may only narrow that separate recovery authority if restoration loses its
healthy process. Unknown processes are not automatically stopped or restarted.
Recovery has its own durable intents, journal, sealed NOT_ACCEPTED outcome and
owner custody/retirement rules; original deployment slots and history stay
unchanged. Any recovery intent revokes even an armed deployment start permit.

Backup503 and Trusted Time UNKNOWN remain failed/unknown. They cannot create
release acceptance or observation time. R4/emergency sealed history, TT-A
thresholds, exact060/migration-free rules and independent release evidence are
unchanged. No production issuer, installation, start, restart, stop, deployment,
clock/config change or release authorization is granted. Production NO-GO.

Before STOP_INTENT only, a separate `RELEASE_UNCHANGED_OLD` recovery grant may
seal failure and retire the failed attempt owner while the exact healthy OLD,
pointer/environment and existing on-failure policy remain unchanged. It cannot
undo a cutover or authorize any service operation. This also covers predeploy
backup failure without stranding the protected OLD behind an active owner.

## REPORT-001 — Verified activity performer and optional lateness context

- **Date:** 2026-11-04
- **Status:** Accepted product contract; implementation and runtime verification
  pending. Current task is documentation-only.
- **Amended by REPORT-002 (2026-11-23):** no separate performer declaration or
  capture is implemented; the verified performer of a completed card is its
  assignee at completion for every Staff report metric. The remaining REPORT-001
  boundaries stay as written.
- **Owner:** [Reporting contract](docs/features/reporting/README.md).
- **Supersedes:** DOM-006's universal current-assignee ownership rule only for
  new approved personal-activity/commercial-result metrics and their meeting
  outcome breakdowns. Its current-workload and existing delivery-report rules
  remain, as do timezone, quantity and non-financial boundaries. Older universal
  attribution wording in the architecture/API baseline and Slice 08 spec is
  subject to this explicit amendment; historical acceptance is not rewritten.

### Decision

1. Reports distinguish a completed customer visit, a customer visit with a
   linked approved Sale, and an independently planned sales meeting with a
   linked approved Sale. A sales meeting needs no prior customer visit. No sale
   yet is not automatically a failed activity; POSITIVE and delivery purpose
   SALE are not Sale agreements.
2. Personal activity/result attribution uses an explicitly recorded performer
   bound to the approved submission, not the current assignee, button-press
   actor or approver. Normal Staff submission fills this identity automatically.
   Management explicitly records the performer or unknown. Existing work
   approval verifies the work and performer together; no performance-approval
   stage is added. Unknown performer does not block otherwise valid work.
3. Revisions preserve prior claims; only the approved submission yields the
   completed result. Reasoned attribution corrections are append-only, visible
   to affected Staff and do not reopen/edit the approved work. Current
   assignment and historical breach accountability keep their own meanings.
4. A Sale has its own verified performer. SALE-001's inherited source assignee
   remains operational ownership, not sale credit. Prior activities show their
   own contribution; company totals count each valid approved Sale once.
   INVALIDATED results are excluded and missing historical attribution is not
   guessed. Existing delivery reports and MOD-001 future Warehouse boundaries
   remain unchanged; no delivery, stock or monetary conversion is introduced.
5. Recorded lateness may receive optional Staff explanations and visible
   management notes, including optional requests for information. No mandatory
   response, excuse acceptance/rejection, explanation deadline, reminder loop,
   penalty or missing-explanation obligation queue is created. Proven historical
   incidents may receive voluntary context without retroactive expectations.
   APPROVAL_WAIT is management delay. Notes never change the incident facts.
6. Distinct delayed-job and incident counts are separate. Comparable median and
   maximum durations may be shown; total/summed lateness duration is excluded
   from V1. No combined performance score, ranking or arbitrary sales-conversion
   time threshold is introduced.

### Implementation boundary

The owner contract defines the accepted product behavior and future acceptance
cases. Existing `staff_completed_by` and accountability facts are not performer
declarations. No source code, migration, endpoint, access rule, data backfill or
deployment changes are authorized by this documentation task. A subsequent
implementation slice must capture and approve the new evidence before reports
claim to measure the verified performer. Reports remains read-only; new writes
stay under JobCard ownership and the existing security/audit/transaction rules.

## Weekly Report Admin removal and period release — 2026-11-07

Status: Accepted for implementation by the product owner; PR/CI and production
activation remain separate gates.

An active same-organization ADMIN may remove an incorrectly created Weekly
Report with a mandatory reason while preserving its original rows, immutable
submissions/PDFs and all source work. Its root becomes/remains INVALIDATED;
explicit report removal releases the Staff/week for a new independent report.
Generic CANCEL and INVALIDATE alone retain their existing identity semantics.

This supersedes only Weekly Report V1 Slice 1's lifetime Staff/week uniqueness
and replacement exclusion for explicitly removed reports. WeeklyReport removal
metadata owns the current identity claim; JobCard remains the lifecycle owner.
No physical deletion, historical reassignment, terminal reopening or general
Admin permission expansion is authorized.

Contract: [Admin Weekly Report removal](docs/features/weekly-report-removal.md).

## OPS-B1-001 — Persistent bootstrap management fence

Status: Owner-authorized B1-01 source implementation and synthetic testing scope,
2026-11-12. Draft PR/security review and exact-head hosted CI remain gates.
Production installation, first activation and release are not authorized.

The accepted A+ direction adds a durable, root-owned, hash-bound management
fence alongside the existing stable host lock. Missing, closed or uncertain
state refuses normal management. Process death, elapsed time and reboot do not
release it. RELEASED requires separate owner authority and verified tooling,
profile and host evidence; it is only a prerequisite to existing R4/forward/
emergency authorizations. Attempt-less deployment, legacy rollback and legacy
in-place restore on an installed production host remain disabled after release.

The fence does not alter ordinary application runtime, scheduled backup, TT-A
collection, historical OPS-R4-002/003/005/006 meanings, re-seal behavior or
adoption policy. Root deliberately overriding management policy is outside its
threat model. Old tools require separately reviewed durable delegation quarantine
and quiescence before the first canonical tool write; a new marker or flock
alone does not protect that initial window. B1-01 supplies no production
record/release writer and no production sudoers/systemd change.

Contract, source inventory, first-activation prerequisites and evidence limits:
[B1-01 persistent bootstrap fence](docs/operations/b1-01-persistent-bootstrap-fence.md).

## OPS-B1-002 — Observed deployment-account sudo quarantine

Status: source implementation/review scope following the owner's 2026-11-13
authorization to retain a production backup and continue toward migration 061.
This entry authorizes no production permission change, installation or release.

Read-only host evidence shows four sudoers files grant direct application,
backup and Caddy management in addition to the helper. The single-helper
candidate in OPS-B1-001 is therefore insufficient on this host. A narrow
root-only component can replace those four exact policies with comment-only
files only after all originals pass the supported simple positive-grant grammar.
Restrictive rules, includes, aliases, Defaults and unsupported syntax refuse
before reservation; hash-bound owner authority alone cannot override that
check. This is not a general monotonicity claim for arbitrary sudoers policy.
The operation runs under independent hash-bound owner authority, retaining all
original bytes and refusing uncertain/repeated operations. Its receipt proves
sudo closure only, never all-route closure, CLOSED, RELEASED or install/deploy
authority. Existing application runtime, scheduled backup, historical recovery,
profile and adoption contracts stay in force. The full B1-02 installer/release
and adoption interruption work remain open.

Contract: [B1-02 deployment-account sudo quarantine](docs/operations/b1-02-delegation-quarantine.md).

## OPS-B1-003 — Separate CLOSED installation and RELEASED issuance

Status: owner-authorized source implementation/review scope following PR #436's
merge on 2026-11-13 and the request to continue the remaining A+ components.
Production installation, activation, delegation changes and deployment remain
unauthorized. No historical recovery or profile re-seal policy is superseded.

A separately provisioned root-only transition CLI consumes a hash-bound
installation manifest and independent owner permission. The four-policy sudo
receipt is insufficient: a separate same-boot operator authorization must bind
all-route quarantine, independently usable root access and drained management
processes. These are protected operator attestations, not automatically inferred
Linux facts or caller-supplied verification flags. The CLI never issues them.

Before canonical tools change, the writer durably retains originals and
publishes the existing B1-01 CLOSED/manifest envelopes. Partial installation
remains externally quarantined and CLOSED; uncertain state refuses replay,
repair and rollback. Content-addressed toolsets remain immutable inputs owned
by their existing factory. Runtime, scheduled backup, shared 0755 libexec,
current release, profile and historical sources are preserved.

Release uses a different owner authorization and fresh phase-specific evidence.
The private external permission and operator witnesses bind the operation phase
and a review UUID; release requires a distinct review UUID and the completed
installation receipt hash. Copying installation permission cannot grant release.
It rechecks the eight existing conditions, including all nine profile contract
hashes and the canonical TT-A v2 reader, before publishing RELEASED last.
Installation authority cannot authorize release. No sudo grant, approval,
adoption, backup, migration or deployment is issued by either operation.
Existing approval/attempt gates and disabled legacy mutation paths remain in
force after release. The B1-01 record schemas and accepted guard states are
unchanged; manifest validation and check names are shared with the producer.

Producer protocol, attestation boundaries and remaining production gates:
[B1-02 transition writer](docs/operations/b1-02-bootstrap-transition.md).

## OPS-B1-004 — Separate installed-OLD plan evidence from execution authority

Status: owner accepted the identity/plan versus time-limited approval separation
on 2026-11-14; source implementation and Draft PR review scope only. No production
installation, issuance, backup, bootstrap, migration or deployment is authorized.

For the future, unused OPS-R4-002 `67d3318` recovery path, a distinct permanent
root-only cutover attestation can bind the immutable OLD/baseline, exact TARGET/
tree/artifact/catalog/CI, host profile/database identity and scope ceilings. It
is explicitly `IDENTITY_AND_PLAN_ONLY_NOT_EXECUTION`. It neither grants execution
nor extends, rewrites or renews an approval. Existing OPS-R4-001 and grant-bound
OPS-R4-002 records keep their original same-grant-only semantics. They cannot be
converted; a legacy OPS-R4-002 record and this new attestation cannot coexist.

Before any admission footprint exists, a newly issued genuine root approval may
use that same fixed plan after expiry or reboot. Its own current TT-A evidence,
maximum 24-hour TTL and full 3600-second admission window remain mandatory.
Scope/budget ceilings may narrow, never widen. The unchanged exact historical
preservation gate proves no new attempt/initializer/proof/backup/log or pending
operation, under the same stable host lock, before initialization writes.

Confirmed admission consumes the exception even with zero starts. Only the
same UUID and unchanged approval may continue through the existing confirmed
attempt protocol; terminal/abort or missing active-owner state does not reset
the exception. Unconfirmed or torn admission refuses automatic continuation
under this exception and cannot be bypassed with another approval. No new
claim/succession journal or general renewal protocol is introduced.

This narrowly supersedes the same-grant-only requirement **only for the new
attestation kind and unused path**, not for any already sealed adoption. All
original/recovered provenance pins, historical OPS-R4-003/005/006 meanings,
bootstrap fence, re-seal and current admission budgets remain unchanged.

Contract and evidence limits:
[B1-03 cutover attestation](docs/operations/b1-03-cutover-attestation.md).

## OPS-DEPLOY-001 — Single approved production deployment workflow

Status: **superseded for ordinary releases by OPS-DEPLOY-002 (2026-11-19).**
Owner explicitly selected the single approved flow ("Tek onaylı akış")
on 2026-11-16. Source implementation, focused tests and Draft PR review only.
No production dispatch, approval, attestation, admission, migration, backup,
host helper/profile change or deployment is authorized by this record.

- `.github/workflows/deploy-production.yml` has exactly one deployment path.
  Every workflow release requires `deploy_sha`, a previously issued genuine
  root-owned approval UUID (`attempt_id`), and the exact successful exact-main
  `ci_run_id`; it always downloads the prebuilt
  `servora-med-release-<sha>` artifact and its `.sha256` sidecar before any
  transfer.
- The advertised `allow_migrations=false` workflow branch and its `inputs`
  boolean are removed. A migration denial is never translated into the route
  selector: an approval whose exact catalog has no pending SQL is the ordinary
  same-catalog release, and a pending migration without matching approval stops
  at the host migration gate. No workflow deployment omits the attempt, CI, or
  artifact scope.
- The surviving invocation always passes `--allow-migrations`, which selects
  the existing guarded attempt-bound host route. It is not an approval.
  Permitted SQL remains bounded by the genuine root approval's exact catalogs;
  an identical catalog applies zero SQL. `PREFIX_WITH_PENDING` still requires
  that approval, and divergent/ahead/duplicate/invalid catalogs still stop.
- Root issuance remains separate and per deployment, binding the exact SHA and
  tree, catalog, CI run/digest, artifact and host profile. The workflow creates
  no approval, renewal, force/skip switch or broader host privilege.
- Unchanged: TT-A/Chrony/NTS bootstrap, the 24-hour approval TTL, admission
  window and start budgets; host helper/controller/guard/lock/time modules;
  `ops/deploy-production.sh` runtime logic; migrations; systemd units; bootstrap
  manifest/profile schema; the local operator path; and the manual `production`
  environment reviewer gate.
- The OPS-R4-002 `67d3318` installed-OLD cutover attestation remains a one-time
  identity/plan record for the missing-original-artifact case. It is not a
  workflow input and does not create another deployment mode.

This supersedes only the workflow's advertised migration-false branch. Earlier
local/operator `allow_migrations`/`--allow-migrations` semantics are otherwise
unchanged. Owning runbook:
[docs/operations/production-deployment.md](docs/operations/production-deployment.md).

## OPS-DEPLOY-002 — One-action normal production deployment

Status: accepted by the owner on 2026-11-19 (issue #451: "Her normal production
deployment için ayrı root approval, `attempt_id`, UUID üretimi veya hash girişi
istemiyorum"; scope answers: keep the GitHub `production` reviewer, migrations
by an explicit workflow checkbox, short observation). **Supersedes OPS-DEPLOY-001**
for ordinary releases. Source implementation and Draft PR only; the one-time
host transition and the first one-action deployment need separate owner go-ahead.

- Operator action: Actions → **Production Deploy** → Run workflow on `main`
  (optional `allow_migrations` checkbox) → approve the `production` environment.
  The workflow binds `GITHUB_SHA`, resolves that SHA's green `push` CI run and
  downloads its `servora-med-release-<sha>` package. No `deploy_sha`,
  `attempt_id`, `ci_run_id`, root approval or hash is entered by hand.
- The runner still requires current canonical main, a clean exact source, the
  successful exact-main CI run **including `release-package`** whenever a
  prebuilt artifact is used, and the artifact SHA-256/sidecar.
- Host route: the existing attempt-less helper path — pending-attempt refusal,
  host lock, predeploy backup, migration history `EXACT` (or ordered
  `PREFIX_WITH_PENDING` only with `--allow-migrations`), data-invariant capture,
  schema check, atomic switch, health/release identity, automatic rollback only
  when zero migrations ran, browser smoke and postdeploy backup.
  `DIVERGENT`/`DATABASE_AHEAD`/duplicate/invalid catalogs still stop.
- Observation: ~2 minutes of public health/release-SHA samples on the normal
  route. The 1,800-second interval stays on the attempt-bound route.
- B1-01 fence: `deploy`, `postdeploy` and `rollback` no longer require an
  attempt UUID in `RELEASED`. `attempt-preflight`, `forward-recovery`,
  `pre-migration-abort` and `controller` still do; `legacy-deploy` and
  `legacy-restore` stay disabled. The fence remains a prerequisite, not an
  approval.
- Unchanged and still available: the R4 attempt-bound route, root
  `issueRootApproval`, forward recovery, TT-A/Chrony, historical evidence,
  narrow `servora-deploy` sudo, SSH known_hosts pinning and secrets handling.
- One-time host transition: the root-only
  `ops/recovery-tools/normal-deploy-transition` installs exactly the pinned new
  helper/fence bytes, archives every superseded record under
  `/var/lib/servora-med/deploy/transitions/ops-deploy-002/`, and re-seals the
  manifest → closed → verification → authorization → released chain plus the
  profile `helperSha256`. `--check` rehearses it read-only on the real host.
  Root deliberately changing host policy is outside the B1-01 threat model; this
  makes the change bounded and auditable. Historical R4 approvals keep their old
  profile hash and are not re-validated after the re-seal.

Owning runbook: [docs/operations/production-deployment.md](docs/operations/production-deployment.md).

### Addendum (SCH-001 §7) — no-migration automatic rollback after candidate ingress

- **Date:** 2026-11-28
- **Status:** clarification of existing accepted rules (OPS-DEPLOY-002 and
  SCH-001 §7) for the RESCUE-004/A release class. Documentation only: it adds
  no deploy-code path, no live-host capability, no automatic data action, and no
  production authority, and it makes no claim about which release production
  currently runs.

OPS-DEPLOY-002's normal route switches and restarts the candidate, checks host
health, and only then runs the runner's public browser smoke. A smoke failure
with zero applied migrations automatically switches the previous release back.
That automatic switch is not SCH-001 §7's rollback path: it happens after
candidate ingress can persist released-offer / occupancy state, while SCH-001 §7
requires effective write quiescence, an overlap inventory, and explicit
reconciliation before an older binary serves writers. The older binary counts a
`DECLINED`/`RELEASED` newest offer as occupying again, so stored overlaps
(`released+held` and `released+released`) become conflicts.

**Applicability.** Any candidate release containing the SCH-001 addendum's
released-reservation predicate (`JOB_STAFF_RESERVATION_RELEASED_SQL`,
RESCUE-004/A). Releases without it keep OPS-DEPLOY-002 exactly as written. This
correction is pre-merge: no deployment, rollback, or data change is authorized
or performed by this record, and the gate is decided manually before dispatch.

**Pre-dispatch gate.**

- **Verified write fence:** acceptable on the normal route only when an
  independently verified write fence (blocked authenticated/public/API ingress
  plus drained in-flight write paths and relevant workers) covers candidate
  activation, smoke, and any old-service restart without breaking the selected
  route. `max(...)` timestamp snapshots are supporting negative-evidence signals
  only, never sole proof.
- **Attempt-bound R4 fallback:** if writers cannot be safely fenced on the
  normal route, use a separately authorized attempt-bound R4 route
  (`ops/deploy-production.sh --attempt-id ...`), whose browser-smoke failure
  stops at `MANUAL_REQUIRED_ATTEMPT_FENCED` instead of reverting, and keep a
  forward-fix candidate ready. Any later manual rollback remains gated by
  SCH-001 §7.
- **Production HOLD:** if neither a safe verified write fence nor a separately
  authorized attempt-bound R4 path exists, the candidate stays on production
  **HOLD** and is not dispatched.

**Rollback and reconciliation sequence.** Under the write fence, run the
read-only `REPEATABLE READ` inventory **before** rollback (never passing
credential-bearing PostgreSQL URLs in `psql` process `argv`), approve and
execute each reconciliation via normal application commands using authorized
operator-only access, repeat the inventory until zero overlaps remain, maintain
the fence across return to the older binary, and optionally run a post-check
before lifting the fence. Never auto-edit job cards, offers, assignments,
customers, or calendar rows, and never change deploy code to bypass this gate.

Exact audit method, SQL, and evidence template:
[docs/operations/rescue-004a-rollback-reconciliation.md](docs/operations/rescue-004a-rollback-reconciliation.md)
and
[docs/operations/sql/rescue-004a-rollback-inventory.sql](docs/operations/sql/rescue-004a-rollback-inventory.sql).

## U3-A — Offboarded Staff cannot be reactivated

Status: accepted by the owner on 2026-11-17 ("Ayrılan personel yeniden
etkinleştirilemez"). Extends the U3 User/Staff lifecycle record; earlier
records are not rewritten.

- An inactive `STAFF` user is by construction an offboarded one: generic
  deactivation of Staff is already rejected with `OFFBOARDING_REQUIRED`, so the
  only path to an inactive Staff user is the offboarding flow.
- `activate` on an inactive `STAFF` user is rejected with
  `409 OFFBOARDED_STAFF_REACTIVATION_FORBIDDEN`. No state change and no audit
  event occur. Activating an already-active user stays an idempotent no-op.
- Activation and deactivation of `ADMIN` and `MANAGER` users are unchanged.
- No schema change and no migration: the rule is derived from `role` and
  `is_active`. Offboarding behavior is unchanged.
- User email uniqueness is unchanged, so a returning person's old email stays
  bound to the historical account; the historical account is not reused.
- UI: the Admin user detail offers deactivate/reactivate only for non-Staff
  users and shows a notice instead of a reactivate command for inactive Staff.
  The user list and the Admin staff directory filter Aktif / Pasif / Tümü.
  The backend remains the authority.

### U3-A amendment · 2026-12-17 · Accepted by the product owner

PL-D5.3 supersedes only the indefinite address reservation above for offboarded STAFF.
The old account stays inactive permanently. Preserve the reactivation error and the
rules for ADMIN and MANAGER. A returning person also receives a new user ID.

Only an authorized ADMIN may allocate the released address, and only after the
transfer and cleanup commit. Enforce the same normalized global uniqueness rule
on account creation and email changes. Concurrent claims have one winner.
Rollback leaves the old reservation intact. Never infer release from inactivity
alone or automatically release addresses of previously inactive staff.
The new identity inherits no privileges, messages, credentials, reset links,
sessions, devices or historical attribution. Resolve history and restore actions
by organization and immutable user ID, never by email.

Migration 001 still enforces global uniqueness on `lower(email)`. This decision
changes the target policy. It grants no permission to drop the index, migrate
existing accounts or change production data.

## SEC-2026-11-18 — Expiring dev-only picomatch GHSA exception

**Superseded by SEC-2026-11-20 (exception retired early).**

Status: **owner-approved 18 November 2026**, conditional, temporary, and
**automatically expires after 2 December 2026 (Europe/Istanbul)**. This
decision does not assert vulnerability remediation. It changes only the
GitHub CI security-audit acceptance gate, not production or deploy authority.

- Exception identity: the single HIGH-severity npm advisory
  `https://github.com/advisories/GHSA-fc5q-39xc-vjpf` affecting `picomatch`
  and its explicitly verified transitive-only HIGH descendants.
- Allowlisted dependency *chain* is restricted to `picomatch`, `fdir`,
  `tinyglobby`, `vite`, `vitest`, `@vitest/mocker` and
  `@vitejs/plugin-react`; no other advisory or HIGH/CRITICAL finding is
  accepted, even on one of these packages.
- Each high-severity entry MUST prove an unbroken string-`via` path to the
  exact picomatch GHSA and `dev: true` in the repository lockfile. The
  picomatch root MUST have exactly one direct advisory. Unexpected `via`
  objects, broken/missing paths, cycles, malformed audit metadata, missing
  package markers and non-dev production copies fail closed.
- **Both web and server production audits remain strict:** a separate
  `npm audit --omit=dev --json` is evaluated without any exception, with no
  HIGH/CRITICAL allowed. The existing release packaging and dependency
  smoke are not relaxed.
- The start boundary is `2026-11-18T00:00:00+03:00`; the exact
  expiry is `2026-12-03T00:00:00+03:00`. Unusable clock/expiry fails.
- The audit emits a prominent `PASS WITH TEMPORARY SECURITY EXCEPTION`
  rather than claiming an all-clean audit. The residual risk includes CI
  tooling's handling of repository-controlled glob patterns.
- On the first published upstream patch, update both lockfiles and delete the
  exception. New/high critical advisories, production exposure, or expiry
  must stop CI; a renewal requires separate explicit owner approval.
- Owner authorized **only the narrow policy change**. PR #444 remains Draft
  until exact-head CI and independent security review pass; PR #441 is separate.
  Neither PR is implicitly approved for merge or deployment.

Evidence, test matrices and implementation:
[Security maintenance / approved exception](docs/evidence/security-dependency-audit-20261117/README.md).

## JOB-007 — Staff submission releases the remaining calendar occupancy

Status: accepted by the owner on 2026-11-18 ("önerilerine katılıyorum", "biz
ilk işi yapalım"). Field feedback: Staff who finish a visit early (for example
`CONTACT_NOT_AVAILABLE`) could not open or start work at another customer
until the earlier job's planned end, unless a Manager had already approved it.
Calendar availability therefore depended on how quickly a Manager approved.
Extends JOB-006; earlier records are not rewritten.

- A JobCard occupies its assignee's calendar over `[scheduled_at, occupied end)`.
  For `WAITING_APPROVAL` the occupied end is
  `LEAST(scheduled_ends_at, staff_completed_at)`; for every other active status
  it stays `scheduled_ends_at`. Terminal statuses keep occupying nothing.
  An empty occupied interval occupies nothing.
- "Staff finished" (`SUBMIT_FOR_APPROVAL`) releases the assignee; "Manager
  approved" (`APPROVE`) closes the work. Approval, revision, cancellation and
  reporting rules are unchanged.
- The planned interval is never rewritten. `scheduled_at`/`scheduled_ends_at`,
  the 60/30-minute canonical durations, lateness measurement, reports, history
  and the calendar display keep their current meaning.
- One server-side SQL expression (`JOB_CALENDAR_OCCUPIED_ENDS_AT_SQL`) is used
  by every assignee occupancy reader: JobCard create/reschedule conflicts, the
  available-slot search, manual calendar event conflicts, and offboarding
  replacement checks. A job-backed conflict reports its occupied end.
- `WITHDRAW_FROM_APPROVAL` and `REQUEST_REVISION` restore the full planned
  interval. They do not re-check calendar conflicts, so an overlap with work
  created after the submission is tolerated and never auto-resolved; the
  planned interval has usually already passed by then.
- Out of scope here: showing Staff the conflicting interval or earliest free
  time, and a "move to now and start" shortcut for a planned visit.

## JOB-008 — Continuous Customer Visit follow-up loop

- **Date:** 2026-11-18
- **Status:** Accepted (owner decision in the follow-up cycle review, 2026-11-18)
- **Scope:** mandatory follow-up proposal predicate, automatic target and slot
  selection, approval-created follow-up chain depth
- **Supersedes in part:**
  - DOM-007 sentence "No automatic follow-up JobCard … scheduler … is created by
    this decision" for the outcomes below. The already implemented
    submit-proposal / approve-child mechanics, which had no decision record, are
    hereby recorded as accepted.
  - Linked follow-up design D5 / §7.4 depth cap **only** for children created by
    the approval command; manual `createFollowUp` keeps the cap.

### Context

Field review showed the visit cycle stopped silently. Only a Customer Visit with
`FOLLOW_UP_REQUIRED` produced a follow-up; the generated child carries
`engagementKind = FOLLOW_UP`, so it never produced the next one. `POSITIVE`
visits left the cycle, Staff's optional `nextFollowUpAt` was ignored, and the
automatic slot search scanned all 24 hours, so a busy target or a late approval
could place a visit in the evening or at night.

### Decision

1. **Mandatory predicate.** A `SALES_MEETING` whose `engagementKind` is
   `CUSTOMER_VISIT` or `FOLLOW_UP` requires a follow-up proposal at submission
   when its outcome is `POSITIVE`, or `FOLLOW_UP_REQUIRED` with a structured
   unsuccessful reason. A completed follow-up therefore produces the next one,
   keeping the customer in a continuous visit cycle with the responsible Staff.
   `NO_DECISION`, `NOT_INTERESTED` and other engagement kinds are unchanged and
   deferred to a later decision.
2. **Mechanics unchanged.** The proposal is computed and persisted at
   `SUBMIT_FOR_APPROVAL`; the child is created only inside `APPROVE`. Revision
   and withdrawal do not create a child; resubmission recomputes the proposal.
   The child stays `SALES_MEETING` / `FOLLOW_UP`, same customer, accepted when
   the proposer is the assignee. Server and web share one predicate meaning.
3. **Target instant.** Organization-local evaluation date plus **7** calendar
   days for `FOLLOW_UP_REQUIRED` and **14** calendar days for `POSITIVE`,
   preserving the source clock time; Sunday advances as today. When the meeting
   result has a valid `nextFollowUpAt`, that instant is the target instead. The
   target never precedes the 15-minute lead floor.
4. **Working-hours window for automatic slots.** Automatically selected
   (`SYSTEM`) follow-up slots start at or after **08:00** and end at or before
   **19:00** organization-local time, on the existing 15-minute grid, never on
   Sunday. A target outside the window, or one already in the past at a late
   approval, moves to the first free in-window slot. Human-chosen schedules
   (Staff no-slot fallback, Manager override, reschedule) are not restricted,
   matching the Sunday human-choice rule.
5. **Search horizon.** The 30-day horizon stays anchored at the lead floor; a
   target beyond that envelope (for example a distant `nextFollowUpAt`) gets its
   own 30-day envelope anchored at the target. No free slot inside the envelope
   still returns the existing manual-selection error.
6. **Approval is never blocked by chain length.** The approval-created child
   skips the 10-level ancestor cap so a long-running customer cycle cannot make
   an otherwise valid approval fail. Manual post-hoc `createFollowUp` keeps the
   cap and its `FOLLOW_UP_MAX_DEPTH_REACHED` error.

### Consequences

- More approvals create a follow-up; managers can still change the date, type,
  assignee or instructions at approval exactly as before.
- Cancelled follow-ups, a manager view of customers without an active plan and
  a "move to now and start" shortcut are separate follow-up PRs.
- No migration, vocabulary, report or calendar-display change.

### 2026-12-25 · JOB-008 addendum for controlled ENG-B.1 V2

The [accepted D03-1 decision](docs/backlog/2026-12-01-flow-001a-eng-a/ENG-B-D03-karar-paketi.md)
extends points 1–3 above for the controlled server workflow in [#830](https://github.com/emrahozcelik/servora-med/pull/830).
A legacy `NO_DECISION` alone still creates no mandatory proposal. This exception
requires server evidence of a routine root or active member, a typed `HELD`
visit with `DECISION_PENDING`, an explicit `REQUEST_FOLLOW_UP` or
`CONFIRM_ROUTINE_PLAN`, and valid confirmation of the current effect.

- A blank intent can show the routine effect. It cannot select an intent,
  obtain a slot or authorize submission. An explicit flexible intent can
  preview a slot before confirmation without reserving it.
- G7 targets seven organization-local calendar days under the existing JOB-008
  grid, working hours, Sunday and availability rules. A customer-confirmed
  time stays fixed. A preference alone never establishes customer confirmation.
- Single and sale-linked SUBMIT persist the 027 proposal and immutable
  submission. Only APPROVE creates one follow-up and starts or advances the
  same visit cycle. Repeating either command preserves its original identities.
- V1 cannot submit this typed decision. PHONE, non-routine visits, additional
  follow-up opt-out and cycle-end decisions remain outside this exception.
  The existing web predicate, UI and production activation remain unchanged.

[API contract](SERVORA_MED_API_DRAFT.md#eng-b1-controlled-pending-decision) ·
[Draft and legacy policy tests](server/tests/eng-draft.test.ts) ·
[HTTP, time zone and replay scenarios](server/tests/helpers/eng-acceptance.ts) ·
[PostgreSQL restore acceptance](server/tests/platform-db-access-postgres.test.ts)

### JOB-008 · Controlled ENG-B.1 D03-2 interest preview

Under [D03-2](docs/backlog/2026-12-01-flow-001a-eng-a/ENG-B-D03-karar-paketi.md),
interest alone does not establish a follow-up appointment. When only the intent
is missing on a verified routine V2 visit, show the effect of continuing the
routine. The default is 14 local calendar days. Preserve a valid customer-confirmed
time. The preview leaves the intent empty and cannot project `POSITIVE`, obtain a
slot or authorize SUBMIT. Accepting it requires an explicit routine choice and
matching confirmation. The legacy JOB-008 obligation for `POSITIVE` is unchanged.
Opt-out and cycle termination remain separate decisions.

### JOB-008 · Controlled ENG-B.1 D03-3/4 manager decision

The [D03 decisions](docs/backlog/2026-12-01-flow-001a-eng-a/ENG-B-D03-karar-paketi.md)
and K3 footnote 4 apply to verified roots and active members in the controlled V2 ledger.
A declaration of no additional follow-up and a reasoned termination request
both enter manager review (GY). SUBMIT freezes the declaration without a staff
proposal. Only explicit acceptance of the latter request ends the cycle.
Revision leaves the cycle unchanged. Every continuation requires one valid successor.

A confirmed routine plan for HELD/OTHER or NOT_INTERESTED uses G7. OTHER
requires an explanation and never projects a fabricated commercial outcome.
Legacy rules, JOB-009 cancellation and production activation are unchanged.

### JOB-008 · Controlled ENG-B.1 independent routine start (D03-5)

> See the [2026-12-27 amendment](#opnex-decisions-and-user-effort) for the two superseded input requirements. The original contract below remains relevant to existing clients and historical evidence.

The [two owner decisions](docs/backlog/2026-12-01-flow-001a-eng-a/ENG-B.1-dongu-ve-karar.md)
allow MANAGER and ADMIN to start a separate routine after reviewing open
plans and legacy uncertainty. Require a distinct purpose, assignee, future
appointment, reason and explicit confirmation that existing work remains
independent. A customer can have multiple routines. Compare the normalized
purpose against each open plan, using the original root purpose for successors
and the displayed title when no structured purpose exists. The reviewer must
resolve semantic overlap that wording alone cannot establish.

This command creates a source-free CUSTOMER_VISIT. The controlled ledger
also recognizes explicitly marked independent FOLLOW_UP roots in existing
evidence. Neither an engagement kind nor an earlier demo, one-off appointment
or legacy link grants membership. Only the first routine effect allocates
the UUID. Preserve the original cards, snapshots, sales and chains.

Independent roots keep their creation identity before the first cycle effect.
Enforce this in the controlled database for all writers, including during
application rollback. Verify the initial schedule and assignment against the
creation command on restore and customer review. A later move or reassignment
is a separate history entry and leaves the original receipt unchanged.

JOB-009 still owns cancellation and replacement. A replacement must preserve
its own lineage and cannot use this command to start a new chain. The pending
ledger supports approval children and manager termination. Typed JOB-009
replacement and one-off cancellation remain separate work. No production
activation or historical backfill is authorized.

## SEC-2026-11-20 — picomatch GHSA exception retired

Status: accepted by the owner on 2026-11-20 ("picomatch istisnasını kaldır").
Supersedes SEC-2026-11-18; that record stays as history.

- GitHub withdrew advisory `GHSA-fc5q-39xc-vjpf` at
  `2026-11-18T15:38:56Z`, so `npm audit` no longer reports it and the
  exception no longer applies to any finding. It is removed before its
  2 December expiry instead of being left as dormant code.
- Web and server security audits return to the strict gate: any HIGH or
  CRITICAL advisory, malformed report or unusable npm output fails. There
  are no advisory allowlists, package exceptions or expiry windows.
- `web/scripts/audit-picomatch-exception.mjs` and the separate
  `npm audit --omit=dev` pass that existed only for the exception are
  removed. The full `npm audit --json` evaluation covers production and
  development dependencies. The stricter metadata validation (every
  severity counter and the total) and the shared script used by both
  workspaces stay.
- A future exception for any advisory again requires a separate explicit
  owner decision.

## JOB-009 — Cancelling a follow-up visit keeps or explicitly ends the cycle

- **Date:** 2026-11-18
- **Status:** Accepted (owner decisions in the follow-up cycle review, 2026-11-18:
  scope "Sadece takip ziyaretleri", "İptal + yeni ziyaret", "Personel ve
  yönetici", "Standart liste + açıklama")
- **Scope:** `CANCEL` command for follow-up visits only
- **Extends:** JOB-008; earlier records are not rewritten.

### Context

JOB-008 keeps a customer in a continuous visit cycle through completed visits.
Cancelling the planned follow-up visit still ended the cycle silently: the
cancel reason is free text and nothing records whether the customer should
still be visited.

### Decision

1. **Scope.** The rule applies to cancelling a JobCard with `type =
   SALES_MEETING` and `engagementKind = FOLLOW_UP`, from any active status
   (including `WAITING_APPROVAL`). Other JobCards cancel exactly as before and
   must not send a continuity choice.
2. **Mandatory choice.** Cancelling a follow-up visit requires exactly one
   continuity decision in the same request, in addition to the existing
   mandatory cancel reason:
   - `RESCHEDULE` with a new future `scheduledAt`: the cancel and the creation
     of a replacement follow-up visit commit atomically and idempotently. The
     replacement keeps the customer, contact, assignee, title, priority, the
     data class and demo dataset (a DEMO visit's replacement stays DEMO;
     superseded by DATA-001 slice B, which removes data classes), the
     source link to the completed visit it follows up (a follow-up source is
     always an approved JobCard, never the cancelled one) and the follow-up
     instructions, stays `SALES_MEETING` / `FOLLOW_UP`, is accepted when the actor is the
     assignee, and passes the normal calendar availability and customer
     frequency checks. The human-chosen time is not limited to the JOB-008
     automatic working window.
   - `END_CYCLE` with a structured end reason: `NOT_INTERESTED`,
     `WORKS_WITH_COMPETITOR`, `CUSTOMER_INACTIVE`, `DUPLICATE_RECORD` or
     `OTHER`. The cancel reason text is the explanation (always required). The
     end reason is persisted on the cancelled JobCard.
3. **Authorization unchanged.** Whoever may cancel the JobCard today (assigned
   Staff and managers) may choose either decision. Managers see ended cycles
   through the planned "customers outside the cycle" view.
4. **Audit.** The `JOB_CANCELLED` activity records the decision and end reason
   or replacement time; the replacement's `JOB_CREATED` activity records which
   visit it replaces (`replacesJobCardId`). The decision is part of the idempotent request identity.

### Consequences

- Migration `062` adds the nullable, vocabulary-checked end-reason column; it is
  only set by this command on a cancelled follow-up visit.
- No change to approval, revision, invalidation, reports or calendar display.

### Controlled ENG-B.1 routine cancellation · 2026-12-29

This implements [the JOB-009 extension](docs/backlog/2026-12-01-flow-001a-eng-a/ENG-B.1-dongu-ve-karar.md#4-atomik-devam-veya-sonlandırma)
and supersedes the JOB-008 implementation note that routine replacement is pending.
JOB-010 still determines who may cancel. No additional manager confirmation applies.

- On a verified FOLLOW_UP root, the first cancellation creates membership at
  position zero. An ordinary CUSTOMER_VISIT cancelled before membership receives
  no cycle. Only the current member may advance an existing cycle.
- RESCHEDULE preserves the operational source, including null. The replacement
  references the cancelled predecessor and the same cycle. END_CYCLE records the
  reason and removes the current member pointer. Each command advances exactly
  one version. Direct invalidation of an active tip remains forbidden.
- The completed JOB-009 intent, receipt and cancellation activity prove the
  transition. Close any pending submission in the same transaction. The paired
  sale, other routines and past membership stay intact. Replay uses the original
  request identity. See the [HTTP contract](SERVORA_MED_API_DRAFT.md#eng-b1-controlled-routine-cancellation).
- Only the isolated candidate ledger supports this extension. Preserve unmarked
  legacy JOB-009 behavior. One-off follow-ups remain outside this routine path.
  No activation, historical backfill or production migration is included.

### Controlled ENG-B.1 one-off visits · D03-5

The [D03-5 decision](docs/backlog/2026-12-01-flow-001a-eng-a/ENG-B-D03-karar-paketi.md)
supersedes the earlier pending-work note for the isolated ledger. Training
and product demos may finish without a visit, including after a positive
observation. An explicit on-site request with a confirmed proposal and
management approval creates one visit. Use a promised time when present,
otherwise target 14 days for interest and 7 days for a return visit.

A one-off visit, including an explicitly created side visit, keeps its
non-routine origin even after a positive outcome. A replacement retains
the source and class. A reasoned cancellation closes only this job. Neither
decision starts or terminates a routine. A new routine still needs its own
authorized independent start. Phone intent remains draft-only.
[Controlled contract](SERVORA_MED_API_DRAFT.md#eng-b1-controlled-one-off-visits)

### Controlled ENG-B.1 customer history and continuity · 2026-12-29

[Customer visit history](SERVORA_MED_API_DRAFT.md#eng-b1-controlled-customer-visit-history)
groups authorized cards by verified membership. A staff transfer changes visibility
on the next read. It preserves historical membership and the original declaration.
No inferred membership, manual takeover or extra confirmation is introduced.

JOB-008 advances the selected current visit once. Moving it earlier keeps the card
and cycle identities and supersedes the old slot. JOB-009 replacement preserves
the original source and continuity class. A lost cancellation response can be
checked explicitly with the same target, action ID and request content.
A later cancelled card can still expose this check to the original authorized
manager. Receiving the updated card does not prove which request succeeded.
Changing the actor, organization or card clears the local attempt. An explicit
retry may complete a still-valid original command if it never reached the server.
A 401 during recovery masks the record and requests session revalidation.
The same open job session may retain its unresolved cancellation in memory.
Restoring access requires a matching active identity and a fresh authorized
card read. Restoring access never sends the command. Sign-out or a change
of identity discards the attempt. Management checks the replacement receipt
before confirming success. The original plan time may have changed since then.
JOB-010 continues to govern assignment and timing. A history row grants no
permission to move or start a visit. The reader and writer remain opt-in.

## JOB-010 — Assignment acceptance window and delivery rescue

- **Date:** 2026-11-20
- **Status:** Accepted product contract (owner: "Evet, kayda taşı", 2026-11-20;
  Q1–Q9 answered with the draft defaults; pre-merge decisions P1-A, P1-B,
  P1-C, early START and outcome rules added in the PR #470 review).
  D1 decided the same day: cancellation is a management power. Release 1
  shipped in PR #470; release 2a (change/termination request, management
  decision path, not-held visit) shipped in PR #471; release 2b (offers,
  deadline, decline/release, re-offer, expiry worker, flag-gated Staff
  `CANCEL` removal) shipped behind `JOB_ASSIGNMENT_WINDOW_ENABLED=false` in PR
  #472; 2c was activated in production on 2026-11-21 with the owner's approval
  (one environment line, one restart; see
  [the activation record](./docs/operations/2026-11-21-job010-assignment-window-activation.md)).
  The docs ship with the code (release plan below).
- **Owner:** [Assignment acceptance window contract](docs/features/assignment-acceptance-sla.md).
  The contract holds the full rules, producers, edge cases, acceptance
  scenarios and slice order.
- **Extends:** JOB-006, JOB-008, JOB-009 and the Staff offboarding transfer.
- **Amends:** for jobs in the acceptance window while `NEW` or `ACCEPTED`, the
  `PRODUCT_REQUIREMENTS.md` Staff-cancellation invariant and JOB-006 §5 Staff
  schedule edits. Replaces the unrecorded not-before `scheduledAt` `START` gate
  for `PRODUCT_DELIVERY` and `SALES_MEETING`. Earlier records are not
  rewritten.

### Controlled ENG-B.1 exception to Staff scheduling limits

The [bring-forward command](SERVORA_MED_API_DRAFT.md#eng-b1-controlled-bring-forward)
allows the assigned Staff member to move their own future, unstarted
`SALES_MEETING / FOLLOW_UP` earlier, keeping the assignee, purpose and duration.
This exception applies only to the explicitly enabled command. General PATCH,
cancellation, transfer, due date and START rules remain unchanged.

A Staff move retains an existing acceptance. For a valid open offer, the move
withdraws the prior offer and records a new `RESCHEDULE` offer to the same
person with the actual mover as actor and the normal deadline calculation.
It never accepts on their behalf. A self-move outside the window creates no
offer. Expired, urgent open, declined, released, withdrawn or mismatched offers
and open change requests require resolution first. Management moves retain
the ordinary acceptance reset and offer rules.

### Context

Staff could not accept an assigned job before its planned start: the
not-before `scheduledAt` filter on `ACCEPT_ASSIGNMENT` and `START`
(`policy.ts`) came from commit `87074ab` without a decision record and
contradicts JOB-006's intent that acceptance is a commitment made before work.
There was no acceptance deadline, no decline path, no management signal when
nobody answered, and a Staff member could cancel a customer's job instead of
handing it back.

### Decision

1. **Acceptance and start are separate.** `ACCEPT_ASSIGNMENT` is not gated by
   `scheduledAt` for any JobCard type. The acceptance deadline and the
   early-start tolerance are independent.
2. **Early START.** For `PRODUCT_DELIVERY` and `SALES_MEETING`, the accepted
   assignee may `START` from `scheduledAt − 30 min`. Earlier needs a valid
   reschedule or a durable early-start authorization (management, `NEW` or
   `ACCEPTED`, versioned and audited), valid while the assignee and planned
   interval are unchanged. Early `START` never changes the planned
   times, keeps the START location-evidence policy and creates no lateness
   incident. No separate arrival command or state.
3. **Acceptance window.** A `PRODUCT_DELIVERY` or `SALES_MEETING` with a
   `scheduledAt` enters the window when a management producer (create,
   reassignment, reschedule, re-offer, JOB-008 approval, JOB-009 replacement,
   offboarding transfer) records an **assignment offer**. Jobs outside the
   window, including pre-rollout jobs, keep today's acceptance and cancel
   rules.
4. **Deadline.** `acceptance_due_at = max(scheduledAt − 60 min, opened_at +
   10 min)`; a later deadline marks the offer `SHORT_NOTICE`. An offer opens
   only if `opened_at + 10 min < scheduled_ends_at`; otherwise direct
   management actions are rejected and compound producers close the offer at
   once as `WITHDRAWN` (`PLANNED_WINDOW_PASSED`). If the planned start already
   passed, the offer is marked `START_PASSED`, and direct management actions
   also need a coded acknowledgement with text or a reschedule. Offboarding
   opens offers only for `NEW` and `ACCEPTED` jobs. On-time
   acceptance never creates OVR-2 `LATE_START`.
5. **Server-enforced deadline.** Accept and decline compare the canonical 049
   reservation instant with `acceptance_due_at`; at or after it they are
   rejected and write nothing, whether or not the expiry worker has run.
   Management re-offers to let the same Staff member accept again; an overdue
   `OPEN` offer is closed as `EXPIRED` in that same transaction.
6. **Staff answers and limits.** Accept; `DECLINE_ASSIGNMENT` from `NEW`;
   `RELEASE_ASSIGNMENT` from `ACCEPTED` before `START` (materializes
   `LATE_START` before clearing acceptance). Both need a structured reason and
   text. For jobs in the window in `NEW` and `ACCEPTED`, Staff can no longer
   `CANCEL`, and `scheduledAt`, `scheduledEndsAt` and `dueDate` are
   management-only.
7. **Expiry.** An opt-in clock-only worker marks overdue offers `EXPIRED` and
   sends the expiry notifications. The JobCard is never cancelled
   automatically.
8. **Notifications.** The assignee gets the assignment notification (now also
   on offboarding transfer) and one reminder halfway to the deadline; all active
   MANAGER/ADMIN users are notified on decline, release and expiry. No
   notification on acceptance.
9. **Recovery.** Management reassigns, re-offers to the same Staff member,
   reschedules or cancels with a reason, from a "needs action" list.
10. **Evidence and reports.** Offer changes and their activity commit together;
    expiry is "not answered in time", never Staff fault. Offer outcomes are not
    added to Staff performance metrics; any future report follows REPORT-001.
11. **Truthful outcomes.** A started visit or delivery that did not happen
    never gets a fabricated `meetingAt` or `deliveredAt`. Today's submission
    rules require them, so a truthful not-held / not-delivered outcome is a
    separate slice (5).

### Decision D1 — cancellation is a management power

STAFF never execute `CANCEL` on any JobCard type; MANAGER/ADMIN keep reasoned
cancellation (this supersedes the `PRODUCT_REQUIREMENTS.md` Staff-cancellation
invariant, and the JOB-009 Staff continuity choice passes to management).
Before `START` Staff decline or release (jobs in the window) or send a
change/termination request; after `START` they send that request. A request
never changes the status or deletes history; management corrects,
reschedules where the lifecycle allows, creates a linked new job, cancels with
a reason or rejects. A started job keeps `startedAt` and responsibility facts.
A visit that did not happen is submitted with an empty `meetingAt`
(`FOLLOW_UP_REQUIRED` + `unsuccessfulReason`). While a request is open,
automatic OVR-4 Staff reminders stop and the wait until the decision is
management time. Management-approved operational reasons are never Staff
fault in performance metrics; recorded lateness evidence is kept. Staff
`CANCEL` is removed only in the activation that ships the request path and the
management decision list.

### Consequences

- Migrations: early-start authorization table and its activity event type
  (slice 1); offer table, widened 049 lifecycle-intent command CHECK, further
  activity event types and notification kinds (slices 2–4). `JobCardStatus` is
  unchanged. The permission subject used for `allowedCommands` gains the
  early-start authorization fact.
- Releases: (1) accept before start and early START; (2a) change/termination
  request, management decision list, notifications, empty `meetingAt` for a
  visit that did not happen; (2b) offers, deadline, decline/release, re-offer,
  urgency, management-only customer time and expiry worker, behind an
  activation flag; (2c) owner-approved activation that removes Staff `CANCEL`
  and enforces the window. Each release ships PostgreSQL and UI regression tests; the
  contract lists the acceptance scenarios. `SERVORA_MED_API_DRAFT.md` gains
  the new endpoints in the release that adds them.
- JOB-006 §6 Staff `ADD_NOTE` in `NEW`, the drift reported when this record was
  accepted, is resolved: `getAllowedJobActions` grants the assigned Staff member
  `ADD_NOTE` in `NEW` (and `ACCEPTED`) for every type, matching JOB-006 §6.

> Addendum (RESCUE-003/B): `ACKNOWLEDGED_ONLY` neutral change-request closure,
> atomic `PATCH` `CORRECTED` closure, and the unified Job Detail recovery drawer
> are specified in [JOB-014](#job-014--neutral-change-request-acknowledgement-atomic-correction-closure-and-unified-manager-recovery-surface-rescue-003b).
>
> Addendum (RESCUE-004/A, 2026-11-28, owner-approved "DECLINED + RELEASED
> ONLY"): a recorded `DECLINED` or `RELEASED` answer releases the Staff
> reservation of the job's planned interval, without cancelling the job or
> erasing its customer plan. Occupancy, its single SQL predicate, the Calendar
> projection and the rollback/reconciliation rule are owned by
> [SCH-001](#sch-001--staff-occupancy-is-a-core-rule-the-calendar-module-contributes)
> ("Addendum (RESCUE-004/A)"). JOB-010 §5's deadline, answers, history and
> notifications are unchanged; only the occupancy consequence is amended.
> Re-offer keeps `ASSIGNMENT_OFFER_ALREADY_OPEN` precedence for a live, on-time
> `OPEN` offer before the occupancy check, and the new-offer `opened_at`
> monotonic bump (with the deadline computed from that effective instant) is
> owned by the SCH-001 addendum item 8.

## OVR-5 — Revision correction deadline and authorized deadline extension

- **Date:** 2026-11-21
- **Status:** Accepted product contract (owner: lateness direction 2026-11-20,
  items 1 "A + B" and 2 "A"; Q1–Q4 answered 2026-11-21; design review the same
  day, "Kabul, 5a başla"). Ships in two releases: OVR-5a (readers, migration
  066, shipped in PR #473) and OVR-5b (writers and UI, migration 067, the
  following PR); production deploys 5a before 5b. Contract:
  [overdue-correction-deadline-and-extension.md](./docs/features/overdue-correction-deadline-and-extension.md).

### Decision

1. `REQUEST_REVISION` carries a correction deadline (default 24 h, management
   may choose 1 h–14 d). The revision episode's submission deadline is the
   later of the original deadline and the correction deadline. A job without
   any deadline gets none. `WITHDRAW_FROM_APPROVAL` keeps today's deadline.
2. Lateness evidence and the current obligation are separate. A MANAGER/ADMIN
   deadline move that makes an open `LATE_START` / `LATE_SUBMISSION` no longer
   late **ends** it with a mandatory reason (`ended_at`, actor, reason,
   revision). Evidence is never erased, rewritten or recovered;
   an ended incident is never on time or successful. `APPROVAL_WAIT` is never
   ended this way. This amends the OVR-2 rule that only a lifecycle recovery
   closes an incident.
3. Staff cannot change deadline fields of a job with open lateness; they use
   the JOB-010 change request. Management may resolve that request as
   `RESCHEDULED` in the same patch, explicitly and atomically.
4. OVR-4 sends a new reminder cycle only after an ending; delivery identity is
   per incident.
5. The patch business instant is sampled after the JobCard lock.
6. A started job whose submission deadline is its planned interval cannot be
   extended by this decision; a separate submission-obligation deadline is a
   later decision.

### Consequences

- Migration 066 is additive; 067 drops the 053 per-episode delivery key.
- The previous release `b0d3341` is a safe repoint target only while OVR-5a is
  live and 067 is not applied; after OVR-5b, fixes go forward.
- Reports are unchanged (stage 3 of the lateness plan).


## WR-WEEK — Weekly Report working week (Monday–Saturday) and Monday deadline

- **Date:** 2026-11-21
- **Status:** Accepted product contract (owner, 2026-11-21: proposed defaults
  accepted with "evet hazırla"; late-request rule option (a) chosen with
  "önerinle a ile devam edelim"; period and deadline revised the same day,
  before any release: "raporlar pazartesiden cumartesiye olacakmış. haftalık
  rapor istendiğinde cumartesi gününü kapsayacak. rapor pazar ve pazartesiye
  kadar gönderilebilecek."; clarified and approved the same day: overdue at the
  end of Monday, submission allowed any time before, a late request due on its
  creation day); implemented and verified locally, hosted CI pending. Ships with the code in one
  PR. Contract: [weekly-report-workweek.md](./docs/features/weekly-report-workweek.md).

### Decision

1. A new Weekly Report covers the organization-local working week: ISO Monday
   `period_start`, `period_end = period_start + 5` (Saturday).
2. The deadline is the Monday after the period (`due_date = period_end + 2`),
   still server-only and immutable; Staff may submit any time before it,
   including Sunday and Monday. Overdue starts Tuesday 00:00
   organization-local under the unchanged overdue contract.
3. The automatic work list covers Monday 00:00 → Sunday 00:00; Sunday
   completions belong to no weekly report. The create screen defaults to the
   current ISO week (on Sunday the week that just ended).
4. The Staff form has three sections (Bu hafta, Sorunlar ve destek ihtiyacı,
   Gelecek hafta planı); the five preset manager questions are removed and
   custom questions remain.
5. Existing reports, drafts, submissions, frozen questions/answers, source-work
   snapshots and PDFs are never rewritten and keep rendering all stored fields
   with their original labels.
6. A manager request that resolves to an existing report never navigates as if
   one was created; bulk results state created and existing counts separately.
7. A request created after the deadline of its week is never born overdue:
   `due_date = max(period_end + 2, organization-local creation date)`.
8. Weekly-report screens get the accepted UI changes: week choice, period and
   deadline preview, Turkish calendar dates, and mobile-reachable Staff actions.

### Consequences

- Supersedes only these parts of earlier records: the Monday–Sunday period of
  "Weekly Report V1 Slice 1", the "day after `period_end`" due-date formula and
  six body sections of "Slice 2", the deadline formula of the field-test
  server-only deadline rule, and the five preset questions of the V1 field-test
  remediation. Identity/uniqueness, Admin removal, CANCEL/INVALIDATE week
  reservation and the recurrence retirement are unchanged.
- Migration 068 widens the period constraints so that old 7-day rows stay valid
  and binds each submission's period to its report; applied migrations are not
  edited.
- The weekly-report reference read gains an additive `today` field.
- Reports open at deploy time keep their 7-day period and deadline.
- Historical production labels are one week ahead of the work they describe.
  Right after the release, old-convention reports labelled with the release
  week or later are removed with the Admin removal command (history kept);
  older reports are untouched. Release order: 066 → 067 → 068.

## OVR-6 — Lateness notifications: quiet hours, start reminder and management alerts

- **Date:** 2026-11-22
- **Status:** Accepted product contract (owner: stage-2 direction 2026-11-20,
  Q1–Q4 answered 2026-11-21, owner review revisions and "evet başlayalım"
  2026-11-22). Contract:
  [lateness-notifications-quiet-hours.md](./docs/features/lateness-notifications-quiet-hours.md).
  Amends OVR-4 send timing. Shipped in PR #477 and activated in production on
  2026-11-22 without the staged §9.3 procedure, by owner decision
  ([activation record](./docs/operations/2026-11-22-ovr6-lateness-alerts-activation.md)).

### Decision

1. Lateness-related automatic operational alerts (OVR-4 reminder and
   escalation, start reminder, approval-wait alert, unaccepted-job alert) are
   sent only Monday–Saturday 08:00–21:00 organization time; Sunday is closed.
   Deferral changes sending time only, never incidents, deadlines or
   thresholds. JOB-010 acceptance, calendar and request-driven notifications
   are not deferred.
2. Staff get one start reminder 15 minutes after the planned start of an
   accepted, unstarted job (per planned start and recipient); it is not
   lateness and `LATE_START` is unchanged.
3. Management gets one alert per open `APPROVAL_WAIT` incident, not while a
   change request is open.
4. Unaccepted past-start jobs that JOB-010 does not own (ownership matrix in
   the contract) get a management list and one alert per planned start, not
   while a change request is open; never Staff lateness.
5. Delivery state, activity, realtime, in-app notifications and Web Push queue
   rows are written atomically; identity per planned start / incident.

### Consequences

- Migration 069 (delivery table, incident composite key, widened notification
  and activity CHECKs). New worker behind `LATENESS_ALERTS_ENABLED`; activation
  and rollback require the read-only evidence in the contract §9.


## OVR-7 — Lateness reports

- **Date:** 2026-11-22
- **Status:** Accepted product contract (owner: stage-3 direction 2026-11-20,
  Q1–Q4 answered 2026-11-22, owner review revisions and "Kabul, başla"
  2026-11-22). Contract:
  [lateness-reports.md](./docs/features/reporting/lateness-reports.md).
  Implements REPORT-001 §6 and JOB-010 D1 §7 for OVR-2 incidents; REPORT-001
  performer attribution and optional lateness explanations stay separate.

### Decision

1. Reports read `job_card_overdue_incidents` read-only. An incident belongs to
   the organization-local period of its `breached_at`; incidents on
   `INVALIDATED` jobs are excluded.
2. Attribution is the incident's own accountability at the breach instant.
   Proven Staff incidents appear in that Staff member's report (management view
   and the Staff self view); unknown accountability and `APPROVAL_WAIT`
   (management delay) appear only on the organization card. No per-Staff
   comparison, rate, score, ranking or summed duration.
3. Each incident is `RECOVERED`, `EXTENDED` (OVR-5, never on time) or `OPEN`;
   medians and maxima are per type and outcome.
4. A proven Staff incident overlapped by the same Staff member's own change
   request that management provably resolved (corrected, rescheduled, linked
   new job, or cancelled by someone other than the assignee) is shown in a
   separate group "Yönetimce sonuçlandırılan değişiklik talebiyle ilişkili
   gecikmeler" and is not added to Staff responsibility. The group states a
   relationship, not a proven cause.

> Addendum (RESCUE-003/B): `ACKNOWLEDGED_ONLY` (migration `077`) is excluded from
> the OVR-7 operational allowlist (`cr.resolution IN ('CORRECTED', 'RESCHEDULED',
> 'LINKED_JOB_CREATED')`, plus non-assignee `CANCELLED`), keeping the incident
> and its attribution unchanged; see [JOB-014](#job-014--neutral-change-request-acknowledgement-atomic-correction-closure-and-unified-manager-recovery-surface-rescue-003b).

### Consequences

- No migration, column, index or write path. New reads:
  `GET /api/reports/lateness`, `GET /api/reports/staff/:userId/lateness-incidents`,
  `GET /api/reports/staff/me/lateness-incidents`, and `lateness` on the Staff
  report. Existing on-time and "Gecikmiş" measures are unchanged.

## DELIVERY-QTY-001 — Whole-unit delivery quantities

- **Date:** 2026-11-20
- **Status:** Accepted by product owner in chat (owner decision, 2026-11-20)
- **Scope:** Product Delivery item quantity input and persistence writes
- Product Delivery quantity is the number of countable products delivered: a
  JSON number that is a whole integer in **1–999999999**. Fractional deliveries
  (including 0.5 and 1.5), nonnumbers, nonfinite numbers, zero, negatives and
  overflow are rejected, never rounded or truncated. Catalog units (`adet`,
  `kutu`, ml, etc.) remain metadata and do not convert or qualify this count.
- Create, initial-item batch, add-item and a supplied patched quantity share one
  server-side validator; the browser mirrors `min=1`, `max=999999999`, `step=1`
  and `inputMode=numeric`.
- Historical delivery rows are preserved: no backfill, rounding or alteration,
  and no new database constraint or migration now. A patch that does not supply
  a new quantity keeps working on a legacy fractional row; only a supplied
  replacement quantity is validated. A future integer CHECK migration is
  authorized only after the data owner inspects production rows; it must not
  silently convert or delete historical values.
- (Superseded by DATA-001 slice B: no data class.) Delivery product eligibility follows the demo data-class boundary: a BUSINESS
  delivery references only BUSINESS products, while a DEMO delivery may keep a
  BUSINESS product or a DEMO product from its own dataset. Ineligible products
  share the existing inactive/cross-organization concealment.
- Delivery reports keep their existing three-decimal-scale presentation of
  persisted quantities (DOM-006); this record changes input acceptance only.
- **Supersedes:** the "Delivery fractions must remain supported" statement in
  [`integer-quantity-policy.md`](docs/features/visit-to-sale/integer-quantity-policy.md)
  (SALE-QTY-001 PR3 handoff) for new delivery quantity input.
- SALE-QTY-001, DOM-001, DOM-004, DOM-006, MOD-001 and the existing product and
  physical-measurement policy are unchanged. A future measured-goods sector
  (ml, mg, litre) needs a new accepted decision; it is not inferred from
  catalog units.

## OVR-2 — Invalidation ends open overdue obligations — 2026-11-20

- **Date:** 2026-11-20 (owner decision).
- **Status:** Accepted product-owner decision. This addendum amends the OVR-2
  rule that only a lifecycle recovery closes an incident and extends the OVR-5
  ending family with one administrative reason. It supersedes the earlier
  `invalidated_at`/`invalidated_by_user_id` proposal, which was never accepted
  or migrated. Contract:
  [overdue-correction-deadline-and-extension.md](./docs/features/overdue-correction-deadline-and-extension.md)
  §10.
- **Scope:** `INVALIDATE` (and a Weekly Report removal that invalidates its
  root) and `job_card_overdue_incidents`. Earlier OVR-2/OVR-5 records stay as
  history; this record adds the missing administrative closure and rewrites
  none of them.

### Decision

1. **All open obligations end with the card.** An authorized `INVALIDATE` ends
   every still-open overdue incident of that JobCard, across all delay types
   (`LATE_START`, `LATE_SUBMISSION`, `APPROVAL_WAIT`), episodes and schedule
   revisions. No open obligation may outlive the card.
2. **History is immutable.** `deadline_at`, `breached_at`, accountable
   user/role/source, episode number, schedule revision, producer source and
   evidence are never changed or deleted by invalidation.
3. **Same transaction and canonical command identity.** Closure commits in the
   same transaction as `invalidate()`, under the same JobCard lock, using that
   command's canonical request time and actor. A rolled-back invalidation closes
   nothing; a replayed `clientActionId` returns the stored receipt without
   double-ending or moving timestamps.
4. **Invalidation is neither completion nor recovery.** It never populates
   `recovered_at` / `recovery_actor_user_id`: those mean the delay was made good
   and feed `totalDelaySeconds` and recovery metrics. The model reuses the
   OVR-5 ending (`ended_at`, `ended_by_user_id`, `end_reason`, `end_note`,
   `ended_by_schedule_revision_no`) with the new reason `CARD_INVALIDATED`.
   Migration `070_overdue_incident_invalidation_closure` widens the
   `end_reason` CHECK and redefines the all-or-none ending shape: a
   `DEADLINE_EXTENDED` row keeps note and appended revision, a
   `CARD_INVALIDATED` row requires the instant, actor and reason and must leave
   `ended_by_schedule_revision_no` NULL (no revision proves a new boundary).
   No DML, no backfill.
5. **Operational reads already exclude closed incidents.** An incident is open
   only when `recovered_at IS NULL AND ended_at IS NULL`; every list, reminder,
   snapshot and duration read uses that pair today, so no reader query changes.
   The history DTO keeps `endedAt` / `endReason` / `endedBy` /
   `endedDurationSeconds` and now also carries `endReason = 'CARD_INVALIDATED'`;
   `recoveredAt`/`recoveryActor` and `totalDelaySeconds` stay NULL. The web
   history label is "Geçersiz kılındı" and shows the actual ended duration.
6. **No new incident and no backfill.** Invalidation never materializes an
   incident. Already recovered or already ended incidents are untouched.
   Cards invalidated before this rule keep their existing open rows exactly as
   they are: the owner explicitly rejects evidence-less historical backfill.
7. **Other lifecycle commands are unchanged.** `CANCEL`, `START`,
   `SUBMIT_FOR_APPROVAL`, `APPROVE`, revision/withdraw and their recovery or
   materialization behavior stay as accepted; invalidation is a separate
   administrative closure, not a lifecycle recovery substitute. A Weekly
   Report removal closes rows only when that removal itself invalidates the
   root; an already invalidated root is unchanged history.
8. **Verification.** PostgreSQL regressions prove per-delay-type closure from
   every applicable source status, immutable history, idempotent replay,
   recovered/ended-row preservation, stale scanner and reminder candidates,
   exclusion from active lists and the snapshot, the `INVALIDATED` history
   state, the Weekly Report removal path, and OVR-7 reports never classifying
   `CARD_INVALIDATED` as `EXTENDED` (`EXTENDED` stays the OVR-5 extension).
   The existing `JOB_INVALIDATED` / `WEEKLY_REPORT_REMOVED` activity metadata
   carries `closedOverdueIncidents`; no new activity event type is added.

### Consequences

- Migration 070 is additive (two CHECKs redefined, no DML). `HEALTH_SCHEMA_VERSION`
  moves to `070_overdue_incident_invalidation_closure`.
- There is no safe rollback to a release that treats `recovered_at IS NULL`
  alone as open: it would resume reminders for closed rows. The OVR-5 §8
  rollback floor applies unchanged.

## REPORT-002 — Staff attribution follows the assignee at completion

- **Date:** 2026-11-23 (product-owner decision in chat).
- **Status:** Accepted by the product owner; implemented and verified in the
  same change.
- **Owner:** [Reporting contract](docs/features/reporting/README.md).
- **Amends:** REPORT-001 (2026-11-04) by removing the separate performer
  declaration/capture requirement for Staff report metrics. Confirms DOM-006
  for every Staff report metric; does not supersede its workload, delivery,
  timezone, quantity or non-financial rules.
- **Resolves drift:** commit `6285d72` switched Staff completion metrics to
  `staff_completed_by`; this record returns them to `assigned_to`.

### Decision

1. Completed work belongs to the Staff member the JobCard is assigned to at
   completion. A manager or admin submitting or completing another member's
   job never moves that work to the manager. A job reassigned before completion
   belongs to the assignee at completion. Assignment cannot change after a job
   is completed, so the completed row's `assigned_to` is stable.
2. The rule covers every Staff report metric: completed-in-period count,
   completion days and work-type distribution, Staff execution, on-time
   performance, correction-request events, the daily completion trend, delivery
   purpose quantities, delivery report Staff grouping and Staff filtering, and
   the meeting outcome breakdown.
3. `staff_completed_by` remains recorded submission-actor evidence only; it
   feeds the separately labelled "Onaya gönderme kaydı" metric together with
   its `staff_completed_at` time basis and never decides work ownership.
   Authored operational notes remain attributed through `author_id`. Reporting
   time-basis columns are unchanged.
4. No separate performer declaration or capture is added. The verified
   performer of a completed card is its assignee at completion; reports do not
   claim an independently verified performer beyond that identity. REPORT-001's
   unknown-performer and attribution-correction machinery is not implemented
   and is not required for these Staff metrics.
5. Historical rows are not rewritten, backfilled or reinterpreted. Reports
   recompute from persisted assignment. OVR-7 lateness accountability cohorts
   keep their own historical meaning and are not changed by this record.

### Consequences

- A management submission on behalf of the assigned Staff member stays in that
  member's Staff report, while the submission record still shows who submitted.
- Staff deliveries and meeting outcomes follow the assignee even when the
  meeting was submitted by management.
- The Staff summary and completion-performance aggregate remain paired under
  the Reports service invariant; both use the same assignment rule.

## JOB-011 — Same-day suggestions in the available-slot search

- **Date:** 2026-11-24
- **Status:** Accepted by the owner in the PR #500 review ("önerilerini
  onaylıyorum", 2026-11-24). Extends the joint available-slot search; JOB-008's
  automatic follow-up window is unchanged.

### Context

The advisory available-slot search only offered the same wall-clock time on the
following days. Field feedback: when the chosen time is busy, the first useful
alternative is usually later the same day.

### Decision

1. The search first offers same-day candidates on a 30-minute grid inside
   organization-local **08:00–19:00** (start at or after 08:00, end at or
   before 19:00), then the existing same-wall-clock candidates for the
   following days. A candidate that touches the organization-local Sunday is
   never offered (WORKING-DAY V1).
2. No candidate may start at or before the server request time, for the same
   day or any later day, even when the requested start is already in the past.
3. Suggestions stay advisory. Booking validation, conflicts, past-start
   acknowledgement and human-chosen times outside the window are unchanged;
   only the suggestion list is bounded.

### Consequences

- The slot list can be longer; the web keeps showing the first six with an
  expand control.
- Implemented in `server/src/modules/job-cards/available-slots.ts`
  (`generateAvailableSlotCandidates`, `notBefore` from the service clock).

## JOB-012 — Staff time proposal on a declined or released assignment

- **Date:** 2026-11-24
- **Status:** Accepted by the owner ("Faz 2'ye başlayalım. personel alternatif
  zaman önersin… yönetici yine de tarihi değiştirebilir", 2026-11-24; Q1–Q4
  answered with the recommended defaults). Extends JOB-010; does not amend its
  rule that customer time is management-only.

### Decision

1. When a Staff member declines or releases an assignment for
   `SCHEDULE_CONFLICT`, they must propose an alternative start; no other reason
   carries a proposal.
2. The proposal must be in the future and must not conflict with that Staff
   member's calendar. Sunday and outside-hours remain advisory (human choice).
3. Management confirms the proposal with one action: the job moves to the
   proposed interval (duration kept) and is accepted for the proposing Staff
   member in the same transaction, without a second Staff acceptance.
4. Management may ignore the proposal and set any time, reassign, re-offer or
   cancel exactly as before.
5. The proposal is shown to management and to the proposing Staff member only.

Contract, data, API and acceptance scenarios:
[docs/features/assignment-time-proposal.md](docs/features/assignment-time-proposal.md).

> Item 1 is amended by JOB-013: the proposal follows the Staff member's typed
> suggestion (`RESCHEDULE_SELF`), not the reason. Items 2–5 are unchanged.

## JOB-013 — Typed suggestion on a declined or released assignment (RESCUE-002)

- **Date:** 2026-11-27
- **Status:** Accepted by the owner (connected-workflows planning package,
  PR #522 06 §3 / D13: "ret/geri bırakma ve yönetici müdahalesi önerileri
  kabul edildi", 2026-11-26; slice choices confirmed 2026-11-27: all three
  reason codes, five mandatory suggestions, time tied to "kendim yaparım").
  Amends JOB-010 Q5 (reason codes) and JOB-012 item 1. Does not change the
  offer state machine, JobCard statuses, occupancy (SCH-001), change-request
  vocabulary or the management confirmation command.

### Context

A Staff member who cannot do an assigned job could only give one of five
reasons, and could propose another time only for `SCHEDULE_CONFLICT`. A Staff
member out of town or on leave who could do the job another day had no way to
say so, and management had to infer what the Staff member suggested from free
text.

### Decision

1. The decline/release reason vocabulary gains `OUT_OF_TOWN`,
   `CUSTOMER_POSTPONED` and `WRONG_PRODUCT` (additive). The last two are the
   same literals and labels as the change-request codes; the two vocabularies
   and their CHECKs stay separate.
2. A decline or release carries a typed **suggested solution**, separate from
   the reason: `RESCHEDULE_SELF`, `REASSIGN`, `CORRECT_DETAILS`,
   `CANCEL_REQUEST`, `MANAGEMENT_DECIDES`. It is mandatory for the current
   client and never authorizes a mutation: management still decides, and Staff
   still never cancel (JOB-010 D1).
3. The JOB-012 time proposal is **required** with `RESCHEDULE_SELF` and
   **forbidden** with every other suggestion, whatever the reason. JOB-012
   items 2–5 apply unchanged.
4. Compatibility: a request without a suggestion follows the JOB-012 rules
   exactly (only the five original reasons; time required with
   `SCHEDULE_CONFLICT`, forbidden otherwise) and stores no suggestion. A new
   reason without a suggestion is rejected. Existing rows are unchanged and
   no suggestion is inferred for them.
5. The suggestion is shown to management and to the answering Staff member
   only, like the reason.

Contract, data and API: [docs/features/assignment-time-proposal.md](docs/features/assignment-time-proposal.md)
§ JOB-013.

### Consequences

- Migration 076 widens the offer close-reason CHECKs, adds
  `suggested_solution` and ties `proposed_scheduled_at` to it.
- Management sees what the Staff member proposes. A single recovery form and
  suggestion-based action ordering remain RESCUE-003.

## JOB-014 — Neutral change-request acknowledgement, atomic correction closure and unified manager recovery surface (RESCUE-003/B)

- **Date:** 2026-11-28
- **Status:** Accepted product direction
  ([09-manager-recovery-form-ui-spec.md](docs/backlog/2026-11-28-rescue-003b/09-manager-recovery-form-ui-spec.md),
  owner-approved handoff following PR #541 RESCUE-003/A). Extends JOB-010 D1,
  JOB-013 and OVR-5b §4.11; keeps OVR-7 operational classification unchanged.
  Implemented and merged in [PR #543](https://github.com/emrahozcelik/servora-med/pull/543)
  on 2026-11-28 (merge `c5213c00a2489fc770f82ad9b02080267d41a6ac`), with
  PostgreSQL and UI acceptance evidence bound to the reviewed source. This status
  correction does not change the decision, assert current runtime verification,
  or authorize separate production activation.

### Context

RESCUE-003/A grouped recovery panels under Job Detail and added atomic
reassignment + rescheduling, but managers still faced scattered action buttons
and disclosure rows, could not close an open Staff change request atomically on
a non-schedule field correction, and had no truthful neutral closure when a
request needed acknowledgement without mutating the JobCard or hiding lateness.

### Decision

1. **Neutral acknowledgement (`ACKNOWLEDGED_ONLY`).**
   `job_card_change_requests` accepts `ACKNOWLEDGED_ONLY` (migration
   `077_change_request_acknowledged_only.sql`), requiring a trimmed 1–2000
   character `note` (enforced by API validation and
   `job_card_change_requests_closure_check`) and forbidding `linkedJobCardId`.
   - Zero mutation to the JobCard row, `version`, assignee, schedule, deadline,
     assignment offer, overdue incidents, or accountability attribution.
   - Commits inside the existing `resolveChangeRequest` transaction with
     idempotent `clientActionId` replay/payload-hash conflict checks and
     single-winner `FOR UPDATE` locking, appending
     `JOB_CHANGE_REQUEST_RESOLVED` (projected as
     `{ kind: 'CHANGE_REQUEST_RESOLVED', resolution }`), realtime
     `job.updated`, and one `job.change_request_resolved` requester notification
     while the requester is active.
   - Excluded from the OVR-7 operational allowlist (`cr.resolution IN
     ('CORRECTED', 'RESCHEDULED', 'LINKED_JOB_CREATED')` plus non-assignee
     `CANCELLED` in `server/src/modules/reports/repository.ts`), preserving the
     incident in its existing classification while allowing a separate later
     qualifying resolution on the same job to regroup under normal OVR-7 rules.
   - Clears `open.changeRequestOpenSince` and resumes eligible undelivered
     OVR-4 (`STAFF_REMINDER`, `MANAGEMENT_ESCALATION`) and OVR-6 (`START_REMINDER`,
     `APPROVAL_WAIT_ALERT`, `PENDING_ACCEPTANCE_ALERT`) automatic alerts under
     their original due times and organization quiet hours, while preserving
     suppression for already-delivered alert kinds/identities.
2. **Evidence-bound atomic `PATCH` `CORRECTED` closure.** `PATCH /api/job-cards/:id`
   accepts `changeRequestResolution: { changeRequestId, resolution: 'CORRECTED',
   note }` alongside `'RESCHEDULED'` (OVR-5b §4.11). Only `MANAGER`/`ADMIN` may send
   it. `'CORRECTED'` requires the named request to be `OPEN` on that job with
   reason code `OTHER`, a trimmed 1–2000 character `note` that attests how the
   correction addressed the request, and at least one supported actual persisted
   field change: a real `description` change, or a permitted `SALES_MEETING`
   `customerId` or `engagementKind` change. Title, priority, schedule, assignee
   and contact-only edits are never sufficient evidence. `WRONG_PRODUCT` and
   every other reason have no supported correction in this command: leave the
   request open or close it neutrally with `ACKNOWLEDGED_ONLY`. The legacy `POST`
   endpoint's compatibility is recorded separately in item 5 and is not an
   alternative route around this evidence rule. An unsupported reason or edit, a
   no-op, a missing, blank or oversized note and a `STAFF` call fail with
   `400 VALIDATION_ERROR` (`fieldErrors.changeRequestResolution`) and roll back
   the field edit, request closure, activity and requester notification
   together.
3. **Relationship and replacement boundary.** The `PATCH` correction closure
   accepts no linked-job or replacement relation. The existing contract does not
   prove an explicit authorized replacement relation for this command: a same
   tenant/customer job, a generic follow-up (`source_job_card_id`) or an
   operator-selected row is not replacement evidence. The RESCUE-003/B decision
   surface therefore offers no relationship/replacement decision in this slice.
   `LINKED_JOB_CREATED` remains the legacy `POST` decision and historical
   records stay valid; JOB-009 cancellation replacement and SALE-002/003
   delivery replacement keep their own contracts.
4. **Unified RESCUE-003/B manager recovery decision surface.** Job Detail
   replaces scattered recovery buttons for `MANAGER`/`ADMIN` with one
   `Müdahale gereken durum` region (`ManagerRecoverySection`) and a single
   **Görevi çözüme ulaştır** trigger opening `ManagerRecoveryDrawer`
   (`ResponsiveFormDrawer`):
   - Single-select native radio decision list (`Kararınız`) ordered by JOB-013
     suggestion, offer state, and change-request reason, with no pre-selected
     destructive `CANCEL`.
   - Conditional fields only for the selected decision, action-specific
     `İşlem sonucu` preview (`Değişmeyenler`, offer outcome, request disposition),
     and non-stacked `ReasonDialog` / `PastStartAcknowledgementDrawer` overlays.
   - Informational non-green feedback (`detail-feedback-info`) for neutral
     acknowledgement and rejection receipts.
5. **Backward compatibility and scope boundaries.**
   `POST /api/job-cards/:id/change-requests/:requestId/resolve` remains
   backward-compatible for `CORRECTED`, `RESCHEDULED`, `LINKED_JOB_CREATED`,
   `REJECTED`, and `ACKNOWLEDGED_ONLY`. Rich candidate ranking/occupancy
   policy, intervention queue routing, and broader workflow surfaces remain
   separate in RESCUE-004, RESCUE-005, and RESCUE-006.

### Consequences

- Migration `077_change_request_acknowledged_only.sql` is additive-only (widens
  two CHECK constraints on `job_card_change_requests` with fail-closed 064
  precondition checks and zero backfill).
- Contracts and acceptance gates:
  [docs/features/assignment-acceptance-sla.md](docs/features/assignment-acceptance-sla.md),
  [docs/features/connected-workflows-ui-acceptance.md](docs/features/connected-workflows-ui-acceptance.md),
  [docs/features/reporting/lateness-reports.md](docs/features/reporting/lateness-reports.md),
  [SERVORA_MED_API_DRAFT.md](SERVORA_MED_API_DRAFT.md), and
  [SERVORA_MED_SCHEMA_DRAFT.md](SERVORA_MED_SCHEMA_DRAFT.md).

## SCH-001 — Staff occupancy is a core rule; the Calendar module contributes

- **Date:** 2026-11-25
- **Status:** Accepted by the owner ("evet önerine katılıyorum", 2026-11-25,
  core planning + Calendar module split; the four follow-up questions answered
  in the Takvim 2.0 design session the same day; "düzeltmeyi yapalım",
  2026-11-25). Clarifies JOB-007, JOB-010, JOB-011 and JOB-012; does not change
  their rules.

### Context

Every staff double-booking check (`409 CALENDAR_CONFLICT`) ran only while
`CALENDAR_ENABLED=true`. With the Calendar module off, a job could be created,
rescheduled, transferred or approved into an interval the same Staff member
already occupied, contradicting JOB-012 item 2. The occupancy query also
existed in four copies with small differences (job-cards conflict check,
follow-up auto-scheduler, offboarding transfer, calendar manual events), and
the follow-up auto-scheduler counted manual calendar entries even while the
module was off. The owner is moving modules to an in-app module panel, so
turning a module off must not weaken a core workflow rule.

### Decision

1. **Planning and staff occupancy are core.** A Staff member is occupied by
   their active on-site jobs (`SALES_MEETING`, `PRODUCT_DELIVERY` in `NEW`,
   `ACCEPTED`, `IN_PROGRESS`, `WAITING_APPROVAL`, `REVISION_REQUESTED`, with a
   planned interval and the JOB-007 occupied end). Create, sale-approval
   delivery, follow-up create, management reschedule, assignment-time proposal
   and its approval (JOB-012), and offboarding transfer always reject a
   conflicting interval, whatever the Calendar module state. The assignee
   locks that make this check race-free are core as well.
2. **The Calendar module contributes.** While the module is enabled, a Staff
   member's `ACTIVE` manual calendar entries also count as occupancy. While it
   is disabled, they do not count and are never deleted.
3. **One definition.** Occupancy has a single server-side definition
   (`server/src/modules/job-cards/occupancy.ts`) used by every check above,
   by the available-slot search and by the follow-up auto-scheduler.
4. **Available-slot search is core.** `POST /api/job-cards/available-slots`
   works in every install, and the web offers its suggestions whether or not
   the Calendar module is enabled. JOB-011's candidate rules are unchanged.
5. The API contract is unchanged: `409 CALENDAR_CONFLICT` with the existing
   message and `details.conflicts[]`; `MANUAL` rows appear only while the
   module is enabled.
6. Unchanged module behaviour: the calendar screen, manual entries, the
   reminder worker and job-reminder synchronization, Overview `upcomingWork`
   and `calendar.*` notifications remain part of the Calendar module.

### Consequences

- **Deploy-visible behaviour change:** an install with the Calendar module off
  starts rejecting a new job, reschedule, approval or transfer that overlaps
  another active on-site job of the same Staff member. Read the production
  `CALENDAR_ENABLED` value before deploying and state the change in the
  release note.
- Conflicts that already exist in stored data are not resolved or reported by
  this change; re-enable marking is a separate Takvim 2.0 slice.
- Deferred to separate decisions/slices (Takvim 2.0 design): organization
  working hours as core data, the earliest free slot in a conflict response,
  the "to be planned" query, General Task time blocks, absence blocks
  (remain a module feature), re-enable conflict marking.
- Research and owner answers:
  [docs/backlog/2026-11-25-core-modules-architecture-research.md](docs/backlog/2026-11-25-core-modules-architecture-research.md)
  §2 V10/V10+, §5a and §5b.

### Addendum (RESCUE-004/A) — a recorded refusal releases the Staff reservation

- **Date:** 2026-11-28
- **Status:** Accepted by the owner ("DECLINED + RELEASED ONLY"). Clarifies
  SCH-001 §1–§3, JOB-010 §5 and JOB-012 item 5; it does not change the offer
  state machine, JobCard statuses, change-request rules, OVR-7 attribution or
  notifications.

#### Decision

1. **Released means free.** A planned on-site job (`SALES_MEETING`,
   `PRODUCT_DELIVERY`) in `NEW` does not occupy its assignee's time when the
   **newest** assignment offer for that job belongs to the job's current
   assignee and its state is `DECLINED` or `RELEASED`. The newest offer is
   selected by canonical order (`opened_at DESC, id DESC`) **before** any
   assignee/state filter. Older rows never color or release newer work. Only a
   **positive persisted interval** can be released (`scheduled_at IS NOT NULL`,
   `scheduled_ends_at IS NOT NULL`, `scheduled_ends_at > scheduled_at`): a
   legacy START_ONLY row is projected in the Calendar with a start and no end
   but never held a Staff interval, so it is never reported as released and
   keeps its pre-existing lifecycle (including the START interval validation).
2. **Everything else keeps SCH-001.** `OPEN`, `ACCEPTED`, `EXPIRED`,
   `WITHDRAWN`, no offer, only a change request, another assignee's newest
   offer, and every other status (`ACCEPTED`, `IN_PROGRESS`,
   `WAITING_APPROVAL`, `REVISION_REQUESTED`) still occupy exactly as before.
   Urgent `OPEN` offers still occupy.
3. **One definition.** `server/src/modules/job-cards/occupancy.ts` owns the
   reusable predicate; the shared reader uses it for conflict checks and busy
   intervals, and the Calendar job projection reuses the same SQL for the
   additive `staffReservationReleased` boolean. Every actual occupancy
   consumer (create, product delivery, follow-up, sale-approval delivery,
   management patch, JOB-012 proposal approval, available slots,
   follow-up auto-scheduler, Staff offboarding transfer and manual Calendar
   writes) continues through the shared reader.
4. **The job is not deleted or moved.** Decline/release keeps the job, status
   `NEW`, assignee, customer plan, history, assignment/OVR-7 evidence and
   notifications. The Calendar keeps projecting the authorized event at its
   original interval and marks it `staffReservationReleased: true`; the
   optional Calendar module being off does not change the core rule.
5. **Re-acquiring a slot is checked.** `REOFFER`, reassignment/reschedule,
   JOB-012 proposal acceptance and every other allowed path that can make a
   released job occupy again acquire the existing users-first lock and check
   the interval with the same reader, excluding the job. A conflict is the
   existing `409 CALENDAR_CONFLICT` envelope and writes nothing. A live,
   on-time `OPEN` offer keeps the established `409 ASSIGNMENT_OFFER_ALREADY_OPEN`
   precedence, even when stale/historical overlapping rows exist; otherwise the
   occupancy check runs under that lock **before** an overdue-offer close or
   any offer write, so a conflict rolls back the close too. Because the
   assignment-window flag is optional, a legacy (window-off) `ACCEPT_ASSIGNMENT`
   or `START` of a job whose newest offer is `DECLINED`/`RELEASED` performs the
   same lock and check, so toggling the flag cannot blindly reclaim a slot.
   Like the release predicate, that legacy branch and the re-offer occupancy
   check apply only to a positive persisted interval; a START_ONLY row has no
   interval to acquire and keeps its old behavior.
6. **No new flag or migration.** The latest-offer history already carries the
   fact; there is no backfill. Realtime refresh reuses the existing
   `job.updated` event and its `calendar` resource key; no new notification
   kind is introduced.
7. **Rollback is operational, not automatic.** An older binary would count the
   released rows again. Before reverting, pause writers that could create
   conflicting reservations, enumerate the overlapping active Staff intervals
   and reconcile them explicitly (for example reassign, reschedule or cancel
   through normal authorized commands). Never auto-edit customer appointments,
   the job, its assignee or history. Turning the optional Calendar or the
   assignment window off does not erase the recorded refusal or restore
   ownership of the released slot.
8. **Monotonic offer order.** Every producer that opens an answerable offer
   through `openAssignmentOffer` (create, sale approval, follow-up, reassign,
   reschedule, re-offer) records the new offer at
   `max(requestTime, canonical latest opened_at + 1 ms)` and computes the
   opening policy (deadline, urgency, past-start acknowledgement) from that
   effective instant. This is at most a 1 ms logical bump and affects only
   a request clock that ties or regresses behind the latest persisted offer; it
   guarantees a successful re-acquisition inserts an `OPEN` offer that canonical
   `opened_at DESC, id DESC` reads see as newest instead of the `DECLINED` /
   `RELEASED` answer it replaces. Existing rows are never updated; the
   alternative would be a retriable atomic conflict on a truly regressed
   clock, which is not needed for this bounded guarantee. `acceptance_due_at`,
   urgency and the response therefore agree with the stored `opened_at`, and
   SLA behavior is otherwise unchanged. A START_ONLY row still has no interval
   to acquire.

#### Consequences

- R03 in the RESCUE-001 audit is reclassified from "keeps occupying" to the
  accepted RESCUE-004/A behavior; its PostgreSQL expectation is updated in the
  same change.
- Read-only Calendar consumers must treat an absent
  `staffReservationReleased` as `false` (legacy payloads).
- Extended verification: exact latest-offer matrix (supersession, different
  assignee, active use, module toggles), shared-reader bookings/slots,
  released-slot reuse, re-offer success/conflict rollback and concurrency,
  JOB-012 proposal and offboarding transfer coverage, and the Calendar
  projection/authorization.

## MOD-002 — Installation operator and runtime module state (Overview pilot)

> The [MOD-012 amendment](#permanent-overview-amendment) retires Overview as
> an optional product surface in the target design. This pilot remains the
> implementation baseline until its controls are safely transitioned.

- **Date:** 2026-11-26
- **Status:** Accepted by the owner ("ayrı hesap + oturum seçeneği mantıklı",
  2026-11-25; "Onaylıyorum, başla", 2026-11-26, with the proposed defaults: 2-hour
  absolute operator session, fresh installs take the env value). Extends UI-002 with
  a typed installation module state; does not change MOD-001 or ARC-002.

### Context

Product modules are switched with `*_ENABLED` env keys read once at startup. The
owner, who installs and operates Servora-Med for each customer, needs to switch
modules from inside the application, and later to hold operations that the
customer's own ADMIN should not perform. Customer roles live in `users` with
organization scope; `audit_events` requires an organization and a user actor.

### Decision

1. **Installation operator.** A separate, installation-level identity
   (`operator_accounts`, `operator_sessions`, `operator_account_capabilities`) with
   its own login, cookie and session under `/api/operator`. It is never a customer
   user and never grants or receives customer roles. Customer ADMIN cannot see,
   grant or reach it. Accounts are granted, reset and revoked only through a host
   CLI. Capabilities are a fixed in-code list; this decision introduces only
   `MODULE_MANAGEMENT`. Each further capability (e.g. customer delete) needs its own
   decision, including how it is recorded in the owning module's audit.
2. **Session security.** Two-hour absolute sessions, `SameSite=Strict`, path-scoped
   cookie, exact-`Origin` enforcement on operator writes in every environment,
   uniform `401` with fixed KDF work, per-IP and per-email login limits, and
   in-transaction re-validation of session and capability on mutations.
3. **Module registry and state.** Modules switchable by the operator are fixed
   registry entries in code. Their state is one typed row per module in
   `installation_module_state` (not a generic settings bag; UI-002 still forbids
   that). Every change is version-checked and recorded in `operator_audit_events` in
   the same transaction.
4. **Env takeover.** On the first start with this release, a module's current legacy
   env value is taken over once into the database; afterwards the database is the
   only source and the env key is legacy. Env acts as a ceiling only for modules
   whose secrets or infrastructure live in env (future slices), not for Overview.
5. **Fail closed.** When module state cannot be read, the module's API answers
   `503` and its capability is reported as off; there is no env fallback.
6. **Restore.** A database restore revokes all operator sessions and deactivates all
   operator accounts before traffic is opened; the host re-grants access.
7. **Pilot scope.** Only Overview moves in this decision. Every other module keeps
   its env key until its own slice and contract.

### Consequences

- Contract, API and acceptance scenarios:
  [docs/features/operator-module-pilot.md](docs/features/operator-module-pilot.md).
- Migration 074 adds the operator and module-state tables; deploy needs
  `allow_migrations`. The first production operator is granted over the root channel
  with explicit owner approval.
- `OVERVIEW_DASHBOARD_ENABLED` becomes a legacy takeover input.

## MOD-003 — Shared installation module registry widening (R0)

- **Date:** 2026-11-26
- **Status:** Accepted by the owner ("Ortak registry genişletmesini tek seferde
  yapmayı, izin verilen modül anahtarlarının kodda sabit ve doğrulanabilir kalmasını
  öneriyorum", review of the Messaging research, PR #518; "tamam r0 yeni pr da olsun",
  2026-11-26). Extends MOD-002 §3–§4; does not add a module and does not change
  Overview behaviour.

### Context

MOD-002 introduced the registry with exactly one module. Its types, takeover signature
and database CHECKs are locked to `OVERVIEW`, so every further module (Messaging,
Calendar, Warehouse, Maintenance, Accounting) would need its own key migration, and
the research for three of them proposed the same migration number.

### Decision

1. **Keys are fixed in code, the database checks their shape.** The registry array in
   `installation-modules/registry.ts` is the single list of module keys; key and
   capability types are derived from it. `module_key` columns carry a shape CHECK
   (`^[A-Z][A-Z0-9_]{1,31}$`) instead of an enumeration. Startup fails closed when
   `installation_module_state` holds a key that is not in the registry.
2. **Modules without a legacy env key.** A descriptor may have `legacyEnvKey: null`.
   Its first row is created off with `source = FRESH_INSTALL` and a
   `MODULE_STATE_INITIALIZED` audit event in the takeover transaction. A missing row
   with an earlier takeover or initialize event still stops startup.
3. **Operator-facing descriptor copy.** Each descriptor carries a Turkish
   `description` and short `whenDisabled` / `preserved` lists. The operator panel shows
   them, and the switch confirmation states "Veriler silinmez." This is operator copy,
   not menu metadata; MOD-002's exclusions (prerequisites, dependency graph, worker
   hooks, menu metadata, dynamic loading) still apply.
4. **Capability projection is per registry module.** `/api/auth/login` and
   `/api/auth/me` read every registry module once per request; read failure reports
   that capability off and logs, with no env fallback (MOD-002 §5).
5. **One migration.** Migration 075 owns this widening. Later module slices add a
   registry entry and their own tables, never another key migration.

### Consequences

- Migration 075 requires `allow_migrations` on deploy; it only replaces CHECKs and adds
  one index (no data change).
- Messaging, Calendar, Warehouse, Maintenance and Accounting slices build on this
  record; each still needs its own decision and contract before its registry entry.

## MOD-004 — Messaging is a runtime installation module

- **Date:** 2026-11-26
- **Status:** Accepted by the owner (review of the Messaging research, PR #518,
  `RESEARCH_ACCEPTABLE — CONTRACT_REVISION_REQUIRED`, with the revisions applied;
  "r0 tamamlandı. sıradaki işlere geçebiliriz. Önerin mantıklı böyle devam edelim.",
  2026-11-26). Builds on MOD-002 and MOD-003.

### Context

Messaging is switched by `MESSAGING_ENABLED`, read once at startup. Customers buy
modules separately, so the installation operator must switch Messaging without a
restart, and a customer ADMIN must not be able to switch it.

### Decision

1. **Registry module.** `MESSAGING` is an installation module. Its env key is taken
   over once and then is legacy. There is no env ceiling: Messaging has no secret or
   infrastructure in env; Web Push stays its own channel.
2. **Off means absent, data kept.** When off, customers experience the installation as
   if Messaging did not exist. Messaging API answers `404`, unreadable state `503`.
   Conversations, messages, participants, read state, notifications, push rows,
   realtime events, idempotency receipts and audit are never deleted or rewritten by
   the switch.
3. **One visibility decision.** While off or unreadable: conversation notifications
   are hidden from lists, counts and bulk actions; pending message pushes are
   abandoned with `MODULE_DISABLED` and never revived; messaging realtime events are
   skipped in live delivery and replay; Overview omits the unread summary.
4. **Core keeps working.** Staff offboarding, demo-data and backup/restore stay
   independent of the module state.
5. **Participant lifecycle (MSG-002).** Job reassignment stays independent of
   Messaging and membership sync stays explicit (#131), but a pending assignee sync
   can be performed later, by any same-organization ADMIN/MANAGER who can read the
   conversation. Offboarding replacements start with unread 0; inactive users get no
   new message notifications.

### Consequences

- Contract: [docs/features/messaging-module-registry.md](docs/features/messaging-module-registry.md).
- No migration. Delivered as MSG-001 (runtime module) and MSG-002 (participant
  lifecycle), then MSG-003 acceptance on the real app run locally (no staging exists).

## JOB-015 — Derived assignment recovery risk (RESCUE-004/D3A)

- Date: 2026-11-29. Owner approved the revised risk policy and implementation direction.
- Contract: [assignment-recovery-risk.md](docs/features/assignment-recovery-risk.md).

Management-only, read-only, deterministic risk reasons use the same request instant as
recoveryTiming. Applies only to NEW/ACCEPTED PRODUCT_DELIVERY and SALES_MEETING.
Reuse JOB-010 60/10 minute thresholds and OVR-2 LATE_START boundary; no 24-hour
threshold, score, persistence, worker, notifications, availability query or new status.
Risk and recorded priority remain separate; quiet hours do not alter risk.
UNKNOWN never masks verified WATCH/HIGH/CRITICAL. Source identities and the next
strictly future reason transition are retained. STAFF receives no recoveryRisk key.
Future RESCUE-005 SQL ordering: risk, relevant verified boundary (past clamped to now,
unknown last), priority, decision wait age, stable ID. Shared TS/SQL rule predicates
and PostgreSQL equivalence tests; current queue ownership/order remain unchanged until
an explicit RESCUE-005 amendment. D3B owns presentation and canonical refresh.
No amendment of SCH-001, OVR-6/7, REPORT-002 or existing action admission.

## JOB-016 — Read-only active intervention queue (RESCUE-005/A)

- Date: 2026-11-30. Owner accepted design `3953509` in #553 and released 005/A.
- Contract: [Intervention Center](docs/features/intervention-center.md).

`GET /api/job-cards/interventions` is a core ADMIN/MANAGER read. It folds
existing JOB-010 actionable offer, open change-request and OVR-6 unaccepted
past-start membership into one row per job while preserving each source ID.
The existing lists keep their membership and order. A risk level by itself
does not admit a row.

This queue alone admits jobs outside JOB-015 and ranks `NOT_APPLICABLE` with
`NORMAL`. It keeps the original risk value, no invented risk bound and no
change to the detail policy. Sort by risk rank, highest-level verified
boundary (past clamped to evaluation, null last), stored priority, oldest
source decision instant (null last) and stable job ID. The Randevu riski
filter includes only WATCH/HIGH/CRITICAL members.

One response uses one PostgreSQL read snapshot for rows, source counts and
refresh hints. The integrity-protected keyset cursor keeps the original
server evaluation for up to 15 minutes. New writes can move rows between
pages. A client refresh starts a new evaluation. No command, migration,
worker, reminder, lifecycle state, UI route or deployment is introduced by A.

## JOB-017 — Intervention recovery evidence in offer activity (RESCUE-005/C2)

- Date: 2026-12-01. Owner decisions K-01…K-10 on the RESCUE-005/C design
  package (#562, main `4943784`).
- Contract: [02 data](docs/backlog/2026-12-01-rescue-005c/02-c2-storage-architecture.md),
  [03 transaction](docs/backlog/2026-12-01-rescue-005c/03-c2-transaction-contract.md),
  [Intervention Center §5](docs/features/intervention-center.md#5-tracking-and-history-evidence-gate-005c).

Causal evidence that a new assignment offer came from an Intervention Center
decision is stored as a versioned `recovery` object in the metadata of the
offer's existing `JOB_ASSIGNMENT_OFFER_OPENED` activity (storage B, V1). Only
management PATCH reassignment/reschedule and REOFFER write it, and only when
the job was in the active queue at the lock-time decision instant or the
replaced offer carried verified evidence (one-hop chain). Routine first offers,
offboarding, JOB-012 confirmations and cancel replacements never write it.

Sources carry a server-derived role: `INTERVENED` (the offer or past-start
case the command handled), `RESOLVED` (a request closed in the same
transaction) and `CONTEXT` (a request open at the decision but not resolved).
Context alone writes no evidence and is never a causal claim. Readers validate
schema, roles, references, uniqueness and the one-hop predecessor in SQL;
anything else is UNKNOWN. The write path validates a predecessor fully before
chaining; reads do not recurse.

B is not a general relationship store for Connected Workflows. A wider
relationship query (for example RESCUE-006) needs its own decision. No
migration, worker, notification, lifecycle state or UI is introduced by C2.

Amendment 2026-12-02 (Hardening A, [11](docs/backlog/2026-12-01-rescue-005c/11-hardening-a.md)):
an `OFFER` source must also be the canonical predecessor (unchained) and its
recorded state must match the source row's persisted state and close facts; a
chain predecessor must be the new offer's canonical predecessor. The offer's
effective state at the decision instant, and REOFFER's on-time rejection, come
from the lock-time SQL snapshot, never from a millisecond JS comparison. The
JOB-012 offer-ordering instant is never earlier than the staff answer it
confirms. No migration or new surface.

## JOB-018 — Intervention operations report (RESCUE-006/A)

- Date: 2026-12-02. V1 design accepted through PR #576. The owner released
  implementation of 006/A on 2026-12-02.
- Contract: [Intervention operations report](docs/features/intervention-operations-report.md).

This core, read-only ADMIN/MANAGER report measures the organization's
intervention process. It uses C1 episodes, the shared JOB-017 validator,
verified JOB-012 associations, recorded request resolutions and live
JOB-016/C3 membership. Scope and PostgreSQL snapshot are shared by each
summary and its detail page. Case, job, decision and offer remain distinct
units. No staff score, ranking, blame, private text, migration, relationship
store or worker is added.

(Superseded by DATA-001 slice B: one data universe, no `dataScope`.)
The queue, C1 history, C3 tracking and report accept `ALL` (default),
`BUSINESS` or `DEMO`. Each read remains tenant-scoped and the selection binds
its cursor. Invalidated jobs stay marked in historical case volume and are
excluded from the decision, acceptance, repeat and continuity metrics.
Continuity covers verified actions and completed meeting results. Original
time kept, hours saved and appointment loss prevented remain deferred.
Historical priority stays outside V1. REPORT-002, OVR-6/7, JOB-015 risk
and existing list order keep their owning rules.

006/B owns the Reports UI and shared selector. Production requires its own
release decision.

## PROD-001 — OPNEX product name

- **Date:** 2026-12-01
- **Status:** Accepted by the product owner
- **Scope:** Product and platform name in documentation; vision reference

### Decision

The product formerly called Servora-Med is named **OPNEX**.

- OPNEX is the platform and product name. End users keep seeing the
  installation's white-label identity (today **Dünya Dental**) in the
  interface, document titles and PWA. This decision changes no UI text.
- Current owner documents (AGENTS.md, PRODUCT.md, DESIGN.md) use the new name.
  Historical plans, evidence and decision records keep the name they were
  written with; Servora-Med and OPNEX refer to the same product.
- Technical identifiers that contain `servora` (repository, npm packages,
  databases such as `servora_med_*`, `SERVORA_*` environment variables, ops and
  systemd paths, `Servora*` component and `servora-` CSS names) are unchanged.
  Renaming them affects the production deployment chain and needs a separate
  migration plan and approval.
- The [OPNEX vision reference](docs/product/opnex-vision.md) (2026-12-01)
  records the long-term positioning as connected operations across CRM, ERP
  capabilities, workforce and workflows. It is strategy context, not scope:
  PRODUCT_REQUIREMENTS.md, AGENTS.md §0 and §13 and MOD-001 still own the
  product scope and module boundaries. Widening the scope beyond medical and
  dental B2B operations needs its own decision.

### Consequences

- New documents use OPNEX. Agents do not bulk-rename historical documents or
  technical identifiers.

## PROD-002 — OPNEX product constitution

**2026-12-27 · Product owner decision.** Use the [12 product principles](docs/product/opnex-constitution.md) to guide OPNEX workflows, the [PHIL register](docs/product/opnex-principles.md) to locate the applicable rule and the [agent guide and roadmap](docs/product/opnex-agent-guide.md) to plan and verify changes. Preserve [document authority](AGENTS.md#15-document-authority-and-reading-map), applicable feature contracts and the existing UI-009 review fields.

Keep real work moving within authorization and evidence boundaries. Restrict the affected action when a prerequisite is missing. Explain the safe next step. Never manufacture completion, consent, evidence or a reason. Reduce repeated input without hiding consequences or weakening an independent approval.

The 76 entries retain their different evidence classes. Product direction, synthesis and research candidates do not create new mandatory controls. [The D03-5 amendment](#opnex-decisions-and-user-effort) governs the two changed inputs. No other domain requirement, technical contract, pricing term, release or implementation scope changes here.

## SALE-003 — Late delivery and delivery attempts for an approved sale

- **Date:** 2026-12-03
- **Status:** Implemented in SALE-003.1C behind `SALE_DELIVERY_ATTEMPTS_ENABLED` (default `false`).
  Product rules accepted in [#582](https://github.com/emrahozcelik/servora-med/pull/582) (C-1…C-8),
  architecture in [#586](https://github.com/emrahozcelik/servora-med/pull/586), slices A (#590) and B (#593)
  merged. Turning the flag on needs a separate owner approval and the SALE-003.1 §7 activation gate.
- **Scope:** the approved sale's delivery attempts. Amends SALE-002 §6 and Q4 only on "at most one
  delivery per sale".

### Decision

1. **Attempts.** A sale may have a linear chain of delivery attempts: one root, no fork, each attempt
   linked to the sale through `delivery_source_sale_id` forever and to the attempt it replaces through
   `delivery_predecessor_id`. At most one live attempt and at most one completed attempt per sale.
   Migration 079 replaces 071's `job_cards_one_delivery_per_sale_idx` with
   `job_cards_one_open_or_completed_delivery_per_sale_idx`. Once a second attempt exists, 071's index
   cannot come back (see consequences).
2. **Late delivery (C-1).** A manager may open the first delivery of an approved sale that has none.
   Opening a delivery at approval stays optional.
3. **Replacement (C-2).** After a cancelled or invalidated attempt a manager may open a new attempt
   with a mandatory reason. The old attempt is never deleted, reopened or changed. Cancelling never
   opens a new attempt by itself; invalidating a sale does not cancel its delivery.
4. **Evidence classes (C-3, C-4).** Over all attempts of the sale, from history, never from the final
   item state: 1 no delivery evidence (reason); 2 started without any delivery declaration (reason and
   the confirmation "Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit ediyorum.");
   3 a physical delivery declaration (blocked); 4 unverifiable history (blocked, fail-closed). An
   invalidated attempt without evidence counts like a cancelled one. The command re-reads history in
   its own transaction in addition to the write-once marker.
5. **Reconciliation (C-5).** "Mutabakat gerekiyor" is a warning computed on every read, never a status
   or stored flag. An unlinked delivery is not offered as a way around it and cannot be linked later.
6. **Authority (C-6).** MANAGER/ADMIN only, checked from the current actor before any stored receipt
   is returned. STAFF have no request form, queue or notification in this slice.
7. **Marker meaning.** The evidence marker is a one-way physical delivery declaration. It is not a stock
   movement, stock deduction right or accounting record. On unlinked deliveries created before
   SALE-003.1A a NULL marker means "not evaluated".
8. **Activity.** `SALE_DELIVERY_CREATED` carries `origin` (`APPROVAL` | `LATE` | `REPLACEMENT`); rows
   written before this slice have no `origin` and read as `APPROVAL`. The confirmation is recorded on
   that row with its actor and time; no separate audit table.
9. **Module boundary (MOD-001, #517).** No stock, return, remaining quantity, physical stock
   reconciliation or finance writes. Route, fleet and dispatch belong to a separate logistics contract
   if ever needed.

### Consequences

- `HEALTH_SCHEMA_VERSION` moves to `079_sale_delivery_attempts_writer`.
- With the flag off the command is rejected and the read surface stays as in slice B.
- Rollback: the flag can be turned off. After a second attempt exists, a release older than slice B
  and migration 071's index cannot be restored.
- Reports keep counting only completed delivery items; a sale with several attempts counts once.

## SALE-003A — Delivery evidence marker foundation (SALE-003.1A)

- **Date:** 2026-12-03
- **Status:** Implemented in SALE-003.1A (migration 078). Product rules were accepted in
  [#582](https://github.com/emrahozcelik/servora-med/pull/582) (C-1…C-8) and the architecture in
  [#586](https://github.com/emrahozcelik/servora-med/pull/586). This record covers only slice A; the full
  `SALE-003` record that amends SALE-002 §6/Q4 ships with slice C.
- **Scope:** storage foundation and evidence writers. No reader, endpoint, UI or delivery-attempt command.

### Decision

1. Migration 078 adds the delivery predecessor link (no fork, one root per sale) and a write-once
   delivery evidence marker on `PRODUCT_DELIVERY` cards. 071 and `job_cards_one_delivery_per_sale_idx`
   stay unchanged until slice C (M2).
2. The marker is a recorded **physical delivery declaration**. It is not a stock movement, stock
   deduction right or accounting record; those belong to the Warehouse/Stock contract (#517) under MOD-001.
3. Live writers, in the same transaction as the mutation, on linked and unlinked deliveries:
   an item delivery time written by `addDeliveryItem`/`patchDeliveryItem` (`ITEM_DELIVERED`) and a
   successful delivery submission (`SUBMITTED`). Cancel, withdraw, revision, resume, invalidate and item
   removal never change it. One repository statement writes the four columns, only while the marker is
   NULL; it does not bump the card version or append activity.
4. Legacy sale-linked deliveries are filled only by the re-runnable `sale-delivery-evidence:verify` job
   (dry run by default, `--apply` fills NULL markers, fails closed when a sale has more than one linked
   delivery). It reads item rows and item/submission activity, including `old_value.deliveredAt`;
   `INVALIDATED` alone is not evidence. An unknown source time stays NULL; the run time is only
   `recorded_at`. History it cannot verify (invalid delivery time, update or add without the
   matching item trail, mismatched item ids) is `UNVERIFIABLE`, never "no evidence".
6. The job checks every sale-linked delivery, marked or not, from one consistent view: a dry run
   reads in a single read-only snapshot; `--apply` locks all linked delivery cards in id order before
   reading their history. It never changes an existing marker. A stored `DECLARED` marker without
   supporting history is a blocking conflict; a stored `UNVERIFIABLE` marker whose history now proves
   delivery is reported as strengthened and does not block, because both classes block a new attempt.
   Chain integrity (predecessor in the same sale, terminal and replaceable, one root, no fork, no
   cycle) is validated by the shared pure function slice C reuses; until slice C any predecessor link
   is invalid. Preflight, chain or conflict errors write nothing and exit non-zero. The summary's
   `activationReady` is true only with zero preflight, chain and conflict errors and zero pending
   NULL markers.
5. A NULL marker on an unlinked delivery created before this slice means "not evaluated", never
   "no evidence". Later Warehouse/Stock work must not read it as proof that nothing was delivered.

### Consequences

- `HEALTH_SCHEMA_VERSION` moves to `078_sale_delivery_attempt_foundation`.
- Slice C activation requires the verification job to run after the last (re)activation of this slice
  (SALE-003.1 §7).

## DATA-001 — Managed demo data retirement (DEMO-RETIRE)

- Date: 2026-12-03. Owner decision. Research and dependency inventory:
  [`docs/backlog/2026-12-03-demo-retire/`](docs/backlog/2026-12-03-demo-retire/README.md)
  (drafted in #591, reconciled and shipped with slice A).
- Status (2026-12-05): slice A merged in #598 and slice B in #606
  (resulting main `8d7392c`, CI and exact-SHA release package verified); closed in
  [`closeout.md`](docs/backlog/2026-12-03-demo-retire/closeout.md). Production HOLD.
  Open release prerequisite: replace the root-installed `deployment-db-guard.mjs`
  with the slice B guard and re-seal the host profile (`dbGuardModuleSha256`).
- Status (2026-12-10): the guard was replaced and the profile re-sealed on
  2026-12-09 (#651, #654). Migration 080 shipped to production in R1 (`a273411`,
  [R1 release record](docs/backlog/2026-12-09-opnex-roadmap/r1-release-record.md)).
- Supersedes, once each slice lands: the D0–D4 managed demo dataset lifecycle
  (R1 #196, R2A/B #197/#198, D1 #211, D2 #220, D4 #226), the development demo
  CLI (#467) and, in slice B, the `DEMO` data scope of JOB-018.

### Context

Managed demo datasets (`data_class = DEMO`, `demo_datasets`, create/preview/purge,
the Admin "Demo verileri" screen, the `demo:dev` CLI) were built so pilots could
see realistic data. The owner retires the feature: synthetic scenarios are
created through the ordinary application in isolated test environments.
Production holds no demo data, and no real job was ever opened on demo data.
Ordinary-workflow test records in production (for example a test staff account
and its jobs that were later deactivated, cancelled or invalidated) are
`BUSINESS` history and are out of scope.

### Decision

1. One operational data universe. The product no longer creates, lists,
   previews or purges demo data, and no screen, filter, DTO field or URL
   distinguishes demo from business data.
2. Retirement is fail-closed and never deletes business data. There is no
   production purge. The schema slice drops demo structures only after a
   migration-time check proves zero demo roots, zero `demo_datasets` rows and
   zero purge receipts; any other state aborts the migration without change.
3. Historical migrations, audit rows and their event vocabulary
   (`DEMO_DATASET*`), actor snapshots, user deletion and offboarding rules,
   the `PRODUCT_DEMO` engagement kind, backups and automated test fixtures stay.
4. Delivery in two slices:
   - **Slice A — product surface and write closure (this record's first
     implementation):** remove the demo-data API module and its route
     registration, `DEMO_DATA_CREATION_ENABLED` and the `demoDatasetCreation`
     capability, the `demo:dev` CLI, the demo classification of
     `db:seed:dev` (its rows are ordinary `BUSINESS` rows), the Data
     Management demo summary, and the Settings demo card, route and screen.
     The old `/settings/data-management/demo-data` link falls through to the
     ordinary not-found handling. Schema, `data_class` predicates, the
     `DEMO_USER` deletion blocker and the JOB-018 data scope are unchanged in
     slice A.
     Slice A guarantees that no **new managed demo dataset** can be created.
     It does not change derivation from legacy demo rows: while a `DEMO` job
     exists, a manual or automatic follow-up and a cancelled-visit replacement
     still inherit its class and dataset (`job-cards/service.ts`), and a
     legacy `DEMO` user still cannot be permanently deleted. That behaviour is
     removed in slice B together with the schema; production has no `DEMO`
     source rows, so it creates nothing there.
   - **Slice B — schema and consumers:** a forward-only migration with the
     zero check in point 2 drops `data_class`, `demo_dataset_id`, their
     constraints and indexes, `demo_datasets` and
     `demo_dataset_purge_operations`; the 057 SALE check keeps every predicate
     except the classification one. Job, sale, product, CRM duplicate, People
     and data-management code lose the class logic; the JOB-018 queue,
     history, tracking and report read one universe and reject a stale
     `dataScope` request or cursor rather than reinterpret it. Deployment
     invariant probes stop counting demo rows in a way that works on both
     schema sides.
5. A local development database that still holds seed or CLI demo rows fails
   the slice B migration; it is recreated with `db:seed:dev`, never cleaned by
   a product tool.

### Consequences

- Slice A has no migration and does not change `HEALTH_SCHEMA_VERSION`.
- A host env file that still sets `DEMO_DATA_CREATION_ENABLED` keeps starting;
  the variable is ignored.
- Historical documents and evidence about demo data (D1 contract, R2B
  evidence, demo visual reviews) stay as history and are marked superseded.
- Production rollout of each slice needs its own release decision.

### Addendum — slice B decisions (2026-12-03)

Owner-approved technical decisions for the schema and consumer slice:

- **B-D1 Deployment invariant.** The `demo_data` key of the deployment
  business invariants stays for compatibility with recorded attempts and the
  three key lists. Its query works on both schema sides: it counts legacy demo
  rows only while `demo_datasets` exists and returns 0 otherwise.
- **B-D2 Retired filters.** `dataScope` (intervention queue, history, tracking,
  report) and `dataClass` (product list) are no longer accepted query keys and
  are rejected with the ordinary `400 VALIDATION_ERROR`. No alias: `ALL` is not
  silently accepted either.
- **B-D3 Cursors.** Intervention cursors drop the scope element and move to
  `CURSOR_VERSION = 2`. A cursor is never reinterpreted. Each process signs
  cursors with its own random key, so across the slice B release a cursor
  minted by the previous process fails the signature check first and answers
  `400 VALIDATION_ERROR` with a `cursor` field error; the signature is never
  relaxed. Only a version 1 payload signed by the current process would reach
  the `409 CURSOR_RESTART_REQUIRED` version gate. The queue, history, tracking
  and report web reads treat both answers alike: the list snapshot is stale and
  the user restarts from the first page (the report reloads it automatically).
  Evidence: `server/tests/intervention-cursor-release-boundary.test.ts` (old and
  new process keys) and the web hook tests.
- **B-D4 CRM duplicate scope.** `scope.dataClass` is removed from the duplicate
  candidate response; server, web parser and contract change together.
- **B-D5 Migration.** `080_demo_data_retirement` locks the affected tables,
  aborts unless demo roots, `demo_datasets` rows and purge receipts are all
  zero, recreates `job_cards_sale_fields_check` without the class predicate,
  drops `customers_duplicate_source_idx` (its unpredicated form equals
  `customers_organization_id_id_key`) and then drops every demo index, FK,
  check, column and both demo tables by name. No `CASCADE`, no DML.
- **B-D6 Development seed names.** `db:seed:dev` display names lose the "Demo"
  wording; emails, roles and the seed flow stay.

Behavioural consequences, accepted with this addendum:

- Follow-ups and cancelled-visit replacements no longer carry a class.
  Delivery and sale product/customer eligibility keep every rule except the
  class one; the class-only `SALE_REFERENCE_NOT_ELIGIBLE` branches go away.
- People deletion loses the `DEMO_USER` blocker and stops writing `dataClass`
  into new `USER_DELETED` audit values. Existing audit rows are unchanged.
- Data Management counts and CRM duplicate scans cover all rows; this equals
  the previous BUSINESS-only result because the migration proves zero demo rows.
- This addendum supersedes: the class inheritance in JOB-009
  ("a DEMO visit's replacement stays DEMO"), the delivery product eligibility
  data-class boundary, and the `ALL`/`BUSINESS`/`DEMO` selection in JOB-018.
- `HEALTH_SCHEMA_VERSION` moves to `080_demo_data_retirement`. The migration is
  forward-only: a release older than slice B cannot run after it.

## PEOPLE-001 — User profile photos (narrow upload exception)

- **Date:** 2026-12-08
- **Status:** Accepted by the product owner. Released to production in R1 on
  2026-12-10 (`a273411`, migration 081) after the owner lifted the production HOLD
  ([R1 release record](docs/backlog/2026-12-09-opnex-roadmap/r1-release-record.md)).
- **Scope:** One profile photo per user; storage, image security,
  visibility, audit and offboarding. Contract:
  [docs/features/staff-avatar.md](docs/features/staff-avatar.md).

### Context

`PRODUCT_REQUIREMENTS.md` and `SERVORA_MED_ARCHITECTURE_PLAN.md` §16 keep
attachment and file upload out of the pilot core, and `DESIGN.md` gates avatar
images on storage and image-security requirements. The owner asked for staff
photos on 2026-12-08 and accepted the recommended answers to D1–D6.

### Decision

- **D1** A narrow exception allows one profile photo per user (any role).
  General attachment upload stays out of scope.
- **D2** Photos are stored in PostgreSQL (`user_avatars`, `BYTEA`, ≤ 200 KB,
  256 × 256 WebP or JPEG), inside the existing backup/restore chain. No native
  image library; the server validates headers in TypeScript and rejects
  EXIF/XMP and other metadata chunks.
- **D3** Any authenticated user of the same organization may read a photo.
- **D4** Only the user uploads their own photo; the user or an ADMIN may
  remove it. Backend enforced.
- **D5** Offboarding deletes the photo; permanent user deletion removes it.
- **D6** The UI shows a short notice before the first upload; the owner may
  refine the wording with legal advice.
- Set and remove write `USER_AVATAR_SET` / `USER_AVATAR_REMOVED` audit events
  in the same transaction, without image bytes. Commands are idempotent by
  content hash.

### Consequences

- Migration `081_user_avatars` adds the table and widens the audit event
  vocabulary; `HEALTH_SCHEMA_VERSION` moves to it when slice B ships.
- Delivery follows the contract's slices B (backend), C (web and DTOs) and
  D (offboarding and restore), each with its own PR and Hosted CI.
  Production stays HOLD until the normal deployment gates.

## MOD-005 — Runtime product switches and outcome review

Accepted by the owner on 2026-12-12. Extends MOD-002–004 and supersedes the
outcome-review rollout §§4–5 for routine V3 switching on the runtime release.
It grants no deployment, host change, restore or production activation.

- Product switches belong to the application. Use the existing installation
  operator, versioned state and transactional audit. Routine changes must not
  require SSH, root, service interruption, deploy, or rewriting host identity.
  Secrets, migration, deployment, backup and disaster recovery remain under
  their existing controls. No env baseline exclusions. No per-feature root CLI.
- Start with JOB_OUTCOME_REVIEW. Keep the current JobCard permissions, policy,
  assignment-window dependency, and the existing PM and lateness prerequisites
  for activation. The operator controls admission, never customer authority.
  Keep action discovery on the scoped JobCard endpoints. A disabled module
  preserves reads, returns, withdrawals, held-slot resolution, receipt replay
  and downstream work. A switch cannot cross an unfinished V3 write.
- Ship a compatible rollback target before creating the first module row.
  Then take the old setting over once and use the database thereafter.
  Run one compatible writer generation during rollout. Never downgrade the
  schema or remove module or audit rows to force rollback. Verify isolated
  recovery and operator access before reopening a restored installation.
- PM and other candidates stay on their existing contracts until their own
  dependency, transition and disabled-state behavior have been verified.

## MOD-006 — Product activation belongs to the application

Accepted on 2026-12-13. Extends MOD-002 through MOD-005. Applies to future
product capabilities and to existing ones as they migrate.

- Use the installation operator, the shared registry, versioned PostgreSQL
  state and atomic operator audit for routine activation and deactivation.
  R4 has no authority over product state. A switch requires no SSH, root,
  service restart, deployment, host reseal or regeneration of recovery evidence.
  Reversing a decision is a new audited change with the current version.
- Keep version compatibility, dependencies, authorization and data invariants
  in the backend. A capability can be inseparable from another workflow.
  Never add a per-feature host activation tool. An actual infrastructure
  change follows the existing infrastructure review.
- Deployment owns package verification, migrations, backups and health.
  R4 retains infrastructure configuration, database identity, exclusion of
  concurrent host operations and disaster recovery. Preserve the entire
  environment baseline. A legacy value seeds a migrated module only once.
- PM (PAST_MEETING_RECOVERY) follows V3. Stop new retrospective meeting
  records and MEETING_HELD decisions when off, preserving history, exact
  replay, submission and approval. Reject shutdown while V3 is enabled or
  a PM reservation is live. Require PM before enabling V3. Never cascade
  switches silently. Keep all existing job and role checks.
- Calendar needs reminder scheduling and delivery reconciliation, JOB-010
  needs offer continuity, and OVR-6 needs incident and notification continuity.
  Keep their existing contracts until those transitions are safe. See
  [PM rollout](docs/operations/pm-runtime.md).

## MOD-007 — JobCard ownership and R4 boundaries

Accepted on 2026-12-13. Applies MOD-001 and SCH-001 to PM and V3 and
clarifies MOD-005/006. OPS-DEPLOY-002 governs normal releases.

### Product ownership

Past meeting recovery (PM) records work that took place. Outcome review
(V3) resolves exceptions and returns the work to the usual result and
approval flow. Both belong to the Core JobCard lifecycle. Keep eligibility,
roles, evidence, transaction boundaries, replay and approval rules with
their existing domain owners. Neither capability is a separate customer
package. A technical registry entry alone implies no product entitlement
or permanent on/off option.

Use the existing installation operator for genuinely optional modules.
Each module owns its disabled behavior and continuity requirements.
Core rules still apply when a module is off, including staff occupancy
when Calendar is off. This decision introduces no new engine or worker
framework. ENG follows its own domain and safety requirements and can
proceed independently of R4 separation and the PM/V3 control review.

### Choose the operation

| Change | Owner and path |
| --- | --- |
| Existing runtime control | The authorized operator changes versioned PostgreSQL state and audit in one transaction. No host edit, SSH, restart, deployment or reseal. |
| Application code, including PM/V3 | Test the change, review the PR and verify exact main CI and package. Use [Production Deploy](docs/operations/production-deployment.md#controlled-production-automation-r1r2) with its environment review, backup, migration policy, service transition, health and smoke checks. No per-feature host approval. |
| Installed helper, Node, service unit or critical configuration | Review the actual host changes separately and update the affected infrastructure records when required. Preserve the full environment baseline, including legacy settings. |
| Interrupted host operation or disaster recovery | Follow the owning [R4](docs/operations/r4-forward-recovery.md) or [BR7](docs/operations/backup-recovery/br7-restore-cli.md) procedure. Preserve host identity, DB identity, mutual exclusion and recovery evidence. Host tools must not decide product state. |

### Current controls and future changes

The [PM](docs/operations/pm-runtime.md) and
[V3](docs/backlog/2026-12-12-outcome-review-v3/runtime.md) controls remain
in force. After one-time takeover the database is authoritative. Preserve
the audit trail and reject missing previously initialized state or unknown
keys. Do not infer rollback safety from a zero migration count. Check that
the supported previous binary can start and behave correctly with the
resulting state, audit and data. Use a compatibility release when needed.

Review each control's purpose and lifetime before retirement. Preserve
reservations, retries, history, returns, withdrawals, results and approvals.
Retain an operational restriction only for a demonstrated need. Hiding a
control, deleting rows or restoring env authority cannot implement retirement.
This decision changes no running system.

## MOD-008 — Host readiness before normal deployment

Accepted on 2026-12-13. Extends MOD-007 and OPS-DEPLOY-002. A mismatch
in a protected host file must stop every normal deployment, including
releases with no pending migrations. Report the affected contract before
stopping the service or starting a migration. Keep the existing recovery,
rollback and postdeploy paths available under their own checks.

Use the read-only bootstrap guard at both existing deploy checkpoints.
Never update the host profile from a measurement or make product state a
preflight input. The [one-time infrastructure transition](docs/operations/mod-008-host-readiness.md#one-time-infrastructure-transition)
requires a separate host operation. Merging or deploying application code
does not install it. Until verified, follow the existing maintenance checks.

## MOD-009 — Lifetime of PM and V3 admission controls

Accepted on 2026-12-13. Applies [MOD-007](#mod-007--jobcard-ownership-and-r4-boundaries)
to the two existing JobCard controls. Keep their distinct, versioned
decisions during compatibility rollout. PM can admit a retrospective meeting
while V3 is closed. V3 also needs assignment windows and lateness alerts.
Forcing both on would override recorded decisions. Combining them would
lose the PM-only state and the version used by V3 finalizers.

The target is ordinary Core eligibility for both paths. No permanent
customer option or separate incident switch has been justified. Retire
operator writes once existing decisions, first-start defaults, unfinished
work and the supported rollback release satisfy the
[transition criteria](docs/operations/mod-009-core-admission.md).
Until then keep the existing checks and operator audit. This review
authorizes no automatic activation, cascade or change to approvals.

For every registry key, any module audit event proves previous use.
If the state row is missing, even a surviving operator change alone must
stop startup before the API listens. Keep first initialization atomic and
reject unknown state keys. Preserve the full environment baseline and
leave host tooling independent of application state.

## MOD-011 — Retiring PM and V3 operator controls

Product target accepted on 2026-12-13. PM and V3 are permanent Core
JobCard operations. After a verified transition, JobCard eligibility
governs new work without operator activation. Preserve assignment and
timing rules, evidence, transaction boundaries, replay and manager approval.
Keep Overview and Messaging independently manageable.

> Amendment 2026-12-21: the [MOD-012 Overview decision](#permanent-overview-amendment)
> supersedes this direction for Overview only. Messaging stays optional.

The [transition contract](docs/operations/mod-011-core-admission.md)
applies [MOD-009](#mod-009--lifetime-of-pm-and-v3-admission-controls).
Keep both controls in force pending compatibility verification. Never
interpret a closed decision, missing history or restore as consent.
Retire both panel actions and server mutations together. Preserve both
keys, versions and audit for recovery. No replacement switch or host change.

## PEOPLE-002 — Personnel profiles, sign-in and historical attribution

Accepted by the product owner on 2026-12-16.
[Roadmap and acceptance tests](docs/backlog/2026-12-16-people-login-avatar-roadmap.md). These decisions define the target behavior. Existing runtime controls remain in force until the corresponding implementation ships.

- PL-D1. Filter the authorized staff directory locally before pagination. Profile counters must open the same records under the same role, period and business rules.
- PL-D2. Amend PEOPLE-001 D4 to allow ADMIN uploads for active users in the same organization. All users retain self-upload. MANAGER gains no upload authority over others. Preserve removal rights, actor/subject audit, authenticated revalidation and offboarding deletion.
- PL-D3. Extend SEC-001 with an unchecked opt-in for an absolute seven-day session (604800 seconds) for STAFF, MANAGER and ADMIN. Without the opt-in, keep the configured `SESSION_TTL_SECONDS` (default eight hours), which must not exceed seven days; reject a larger value at server startup. Keep the separate two-hour operator limit, existing login and password controls, revocation and cookie protections. Show active session count and allow revoking other sessions while retaining the current one.
- PL-D4. Remembering an account is a separate opt-in, off by default. Store only the email for this preview. Derive initials locally. Require authentication and server revalidation for actual photos. No pre-login account lookup or persistent preview copy of photo, password or token. The remembered email survives logout, expiry, authentication or network failure and a standalone 401. Clear it on explicit removal, account switch, successful sign-in without the opt-in or successful password change on this device. Remote actions cannot guarantee local erasure.
- PL-D5. Remove personal profile data on staff offboarding while permanently retaining stable historical work references. Keep U3-A non-reactivation and prevent historical account reuse. The target supersedes retention of the original readable email on the historical account. Resolve the U3-A uniqueness dependency explicitly before rollout, without implicitly allowing email reuse. Document retention exceptions and restore handling. This record authorizes no bulk erasure or production change.

### PEOPLE-002 amendment · 2026-12-17 · Accepted by the product owner

The [six owner decisions](https://chatgpt.com/space/page_d63f439f799c81918960bbe28e57eabb)
supersede the open PL-D5 questions above about identity retention and address
reuse. PL-01 through PL-05 have merged. The departure flow and the local
read-only impact report have merged through #747 and #748. Institutional
retention decisions and any one-time cleanup remain open.

1. **PL-D5.1 — Historical identity.** Remove departed staff from active lists and
   assignment choices. Show a stable code such as “Ayrılan personel · 042” by
   default, including to managers and ordinary admins. Preserve immutable work
   links. A restricted name archive requires a documented purpose, a valid finite
   term and a separately authorized ADMIN. Disable access and remove the identity
   link when either the purpose or term ends. Without both, keep no name mapping.
2. **PL-D5.2 — Automatic cleanup.** In the successful offboarding transaction,
   transfer only open responsibilities, remove photo, phone, readable email,
   last login, current title, region and unnecessary profile data. Disable
   credentials, revoke sessions, unlink devices and stop pending push sends.
   Failure rolls everything back. No second deletion command is required.
3. **PL-D5.3 — Controlled reassignment.** Apply the dated U3-A amendment above.
   Only the address can be reassigned. Never reopen or transfer the old account.
4. **PL-D5.4 — Operational history.** Keep customer meeting notes, jobs, sales,
   deliveries, calendars, approvals, weekly reports and performance totals under
   existing role boundaries. Apply retention policy to work messages, limit
   access and duration for confidential manager notes, delete locations when
   no longer needed and discard unnecessary notifications. Review free text and
   evidence separately. A name match alone cannot justify deletion.
5. **PL-D5.5 — Earlier departures.** Start with a read-only, non-identifying
   impact report and dry run. Count inactive STAFF, residual data by category,
   linked records, exceptions and expected report deltas. One-time cleanup
   requires review of the result and separate execution approval.
6. **PL-D5.6 — Responsibility.** An authorized ADMIN starts offboarding. Enforce
   separate archive authorization on the server. Record actor, time and reason
   for access without copying the archived identity. The institution designates
   the retention and exceptions owner. The system operator handles backup and
   restore. Use existing administration flows without a new module or toggle.

[Retention and acceptance matrix](docs/backlog/2026-12-16-pl-d5-data-inventory.md).
Historical links remain identifiable through other records. No claim of full
anonymity or remote erasure applies. Production queries, deployment, bulk
cleanup and merge each require separate authorization.

### PL-D6 — Retention authority and archive access

18 December 2026 · Product owner approved the authority model.

- The institution explicitly designates an ADMIN to decide retention and
  exceptions for that organization. Holding the ADMIN role alone does not
  confer this responsibility. The system operator handles backup and restore.
- Keep the real-name mapping disabled and grant archive access to nobody,
  including the designated ADMIN and operator. Show the stable departure code
  in historical staff references. Any future name exception requires a new
  decision and the PL-D5.1 and PL-D5.6 safeguards.
- Use existing roles and screens. This decision assigns no individual or
  account. The [S1–S7 periods](docs/backlog/2026-12-18-pl-d6-retention.md)
  remain proposals. Automated disposal stays disabled pending institutional
  approval, legal review and separate implementation authorization.

## MOD-012 — Installation profiles and module dependencies

**2026-12-21 · Product owner accepted the product direction and planning order.**
[Delivery plan, area matrix and agent instructions](docs/features/mod-012-installation-profiles.md).
Extends MOD-001–007, MOD-011 and SCH-001. Existing runtime contracts and
rollout gates remain in force. This record authorizes documentation only.

1. **One subscription.** OPNEX does not charge per module. The business chooses
   the processes it uses. Neither a registry entry nor an enabled area
   implies a pricing tier. Rates, seat terms and offers remain separate decisions.
2. **Core continuity.** Keep identity, organization and staff identity, roles,
   JobCard lifecycle, assignment, occupancy, approval, completion, PM/V3,
   concurrency, replay, audit and installation controls in Core. Domain owners
   retain customer and product identity, references and historical snapshots
   even if advanced CRM or catalog screens are unavailable. An existing job
   must still have a safe, authorized path to completion.
3. **Process ownership.** Distinguish unused, managed by OPNEX and externally
   managed processes where supported. Assign exactly one authority for each
   stock quantity or financial record. External management can use an explicit
   manual reference. It does not enable a connector. Separate business data
   authority, installation availability and individual permission.
4. **Eligibility.** Before suggesting or creating linked work, check the
   installation, the individual product or service line and the actual
   transaction. Respect existing equivalent work. Recheck current state,
   scope, authorization and version at the server-side effect boundary.
   Block only the dependent action when a genuine prerequisite is absent.
   Explain the remedy and never enable a dependency silently.
5. **Absence has consequences.** An unused process creates no new requirement,
   background work, reminders, intervention or performance deficit. Apply the
   same policy to direct requests, workers, UI, counts and exports. Distinguish
   inapplicability, missing evidence, unreadable state and measured zero.
   Retain protected history, audit, backup coverage and live obligations.
   Reopening must not replay inactive periods or create historical debt.
6. **Change control.** Use the existing installation operator and versioned,
   audited changes. Show affected work and preserved data first. Reject a
   transition without a safe continuity path. Reversals are new audited changes.
   R4 owns infrastructure and recovery. PM/V3 remain permanent Core operations.
   No new per-feature switches, general workflow engine, physical Core split,
   schema change or automatic module conversion follows from this decision.

Run the first two design steps alongside ENG and settle them before implementing
Warehouse, Maintenance or Preliminary Accounting. This adds no global hold on
ENG, UI or independent fixes and grants no implementation, merge, deployment,
migration, integration or live configuration authority.

### Permanent Overview amendment

**2026-12-21 · Product owner decision.** Overview (Genel Bakış) is the
permanent signed-in home of OPNEX. This replaces the optional Overview
product choice in MOD-002, MOD-011 and the original MOD-012 matrix.
Retain the 14 evidence rows, with one permanent home and 13 profile areas.
This is not a grant of new data access or a new operator switch.

Keep the shell available for every role. Show the employee's next work or
the manager's pending decisions using only authorized, applicable sources.
Hide unavailable module actions and restricted counts. Keep accessible direct
work and approval routes. No optional source may block the entire home.
Contextual help remains a platform capability. Personal card ordering or hiding
is a later option and cannot disable the home or remove required work.

The current operator and server behavior remains in force until a separately
authorized transition. Preserve registry identity, audit, restore and rollback.
Keep Messaging optional and PM/V3 in Core. See the
[transition and acceptance plan](docs/features/mod-012-installation-profiles.md#permanent-overview-transition).

## JOB-019 — Historical approval using the approver’s own CRM contact

Accepted by the product owner on 2026-12-26 under MOD-007. This supersedes
only the separate creator requirement for post-recording contacts in
[PR #671](https://github.com/emrahozcelik/servora-med/pull/671). A sole
manager must be able to complete an independently sourced customer callback.
The same rule applies to every authorized MANAGER and ADMIN, regardless of
how many managers are active. The declarant still cannot approve.

### Decision

Evaluate at approval against the original PM recording or V3 application
time, including visits, follow-ups and deliveries already waiting at rollout.
Use neither the meeting time nor the latest submission or deployment date.
A revision stays in its current state until it reaches approval normally.
Do not withdraw, resubmit, edit, backfill or reopen cards to gain eligibility.
Keep previous approvals, evidence and receipts intact. Ordinary approvals
without historical verification are unchanged.

- Require an active contact on the same customer and organization, a valid
  Turkish phone and a matching, attributable CONTACT_CREATED audit. Exclude
  staff enrichment, the declarant's contacts and unknown provenance.
- Preserve standard callbacks when contact and audit already existed and
  the contact was unchanged since recording. A contact added later by
  another eligible creator still requires version 1.
- A later version-1 contact added by the approver requires both a
  post-recording creation audit and a description of how the manager
  independently obtained the number. Record the source kind (official
  website, switchboard, organization document or other independent source)
  and a trimmed description of 1–200 code points. This is a manager
  declaration, not independent system verification of the call.
- Keep the actual callback time and findings, in-person confirmation for
  meetings, delivery checks and all existing lifecycle restrictions.
  Derive creator and approver from trusted records and make their match
  visible in approval history. An old request without source evidence must
  never authorize the new path.

### Delivery and acceptance

1. Policy and regression tests only. The new classification is internal.
   The current reader, approval API and PostgreSQL guard retain the old
   contract. The already-submitted visit test must preserve job version,
   follow-up proposal and pending status on a missing-source attempt.
2. Activate the server path only with versioned evidence, scoped reads,
   locked revalidation, replay identity, both approval paths, a forward
   migration, commit and restore guards and access catalog verification.
   Upgrade 087 and 088 fixtures without rewriting history. Prove missing
   source rejection and successful approval on the same open job with
   exactly one linked follow-up, including after retry and restore.
3. Add in-context CRM creation, explicit source capture and a concise
   next action in the approval form. Keep the follow-up editable and the
   customer's callback distinct from saving a contact. Preserve valid
   drafts and require a fresh review after relevant changes.

### JOB-019 server contract at 089

The management field-verification GET returns `callbackAction`. A pending
review can direct the manager to `ADD_CONTACT`, `SELECT_CONTACT` or
`OTHER_APPROVER` for a self-declaration. Outside `WAITING_APPROVAL`,
`callbackAction` is null and `contacts` is empty. The list contains
selectable contacts only. Read the saved contact name and any source
declaration from `approval` even if the CRM contact has since changed.
Only a contact with `sourceRequired: true` needs `fieldVerification.source`
on APPROVE. Send exactly `kind` and `description`. The kinds are
`OFFICIAL_WEBSITE`, `SWITCHBOARD`, `ORGANIZATION_DOCUMENT` and
`OTHER_INDEPENDENT`. Refresh the review after a CRM write.

Missing source or stale proof returns 409 `FIELD_VERIFICATION_REQUIRED`.
Malformed or unexpected source data returns 400. The server includes
the normalized source in replay identity. For this path only, the existing
verification evidence stores `callbackSource` with version 1, kind,
description and the audited creator ID in `createdBy`. The approval summary
exposes it alongside `manager`. Keep the description out of general logs.
The commit guard checks current contact eligibility on insert. Restore
checks the saved version and original creation event independently of later
phone, version and active-state changes.

### JOB-019 R4 · Binding a restored source to its approval

For new approvals with a source, save the intermediate request hash immediately
before the existing `FIELD_VERIFICATION` step as `evidence.callbackBaseHash`.
It covers the single or paired command and any meeting and cycle decisions.
It stays internal. The request hash, client payload and approval summary keep
their existing formats. Standard approvals carry neither source nor base hash.

After the 089 structural guard, restore rebuilds the normalized verification
and any held-slot release using the persisted release reason. The resulting
request hash must match both the completed APPROVE intent and its completed
processed action. Reject missing, substituted or inconsistent evidence, including
a source from an earlier 089 writer without the intermediate hash. Never backfill
that hash from the declaration under review. This check detects changes against
the recorded approval and assumes the archive's independent integrity controls
protect against coordinated replacement of the records.
