# OPNEX · In-app learning and contextual help

**21 Aralık 2026 · Ürün sahibi kararı.** Eğitim ve yardım her işletmede
erişilebilir. Kullanıcı bulunduğu ekrandan ilgili görevin anlatımını açar,
adımları izler ve yazdıklarını kaybetmeden işine döner. Genel Bakış ilk
kullanımın başlangıç noktasıdır. İçerik, kişinin rolüne ve işletmede gerçekten
kullanılan süreçlere göre değişir.

**Scope.** DOC-001–005 describe the accepted direction, proposed delivery
order and acceptance checks. This document does not add UI, record media or
authorize publication. No subscription tier, operator switch or training
requirement. Preserve the [installation boundaries](mod-012-installation-profiles.md),
including access to help when optional sources are unavailable.

## DOC-001 · Audit the current paths

Baseline `003f575`. The [content source](../../web/src/content/workspace-content.ts)
contains five product guides and four help articles. [Documentation](../../web/src/content/DocumentationPage.tsx)
and [Help Center](../../web/src/content/HelpCenterPage.tsx) already filter by
role and offer search. Their section content is text. The [Turkish manual](../user-manual/servora-med-user-manual.md)
is another entry point to review. Use these existing surfaces and stable
identifiers. Avoid three separate versions of each answer.

| Existing ID | First review task |
|---|---|
| calendar-planning | Distinguish a job from a personal plan. Show a conflict and recovery. |
| job-flow | Show acceptance, result, review, correction and the final decision. |
| records | Create or select a customer, distinguish contact from product and avoid a duplicate. |
| notifications | Explain in-app status versus device delivery. |
| reports | Identify the selected period, person, permitted data and source jobs. |
| calendar-help | Explain a missing entry without exposing another user's plan. |
| login-refresh | Show safe recovery and explain which changes were saved. |
| push-help | Check device permission and the relevant channel. |
| permissions-network | Separate missing access, disabled scope, offline state and an uncertain save. |

For each reference, walk the current route as an eligible and ineligible user.
Compare labels, ordering, permissions, common mistakes and the successful end
state. Mark **verified**, **stale**, **missing** or **blocked** with the reviewed
SHA and evidence. Inventory these additional tasks even if an article mentions
them only indirectly: creating a job, recording a visit, making a sale, moving
an eligible follow-up, partial delivery, manager review, weekly reporting and
correcting a returned result. Keep unpublished workflows out of current instructions.

## DOC-002 · Open help at the decision

Use one shared question-mark button beside a confusing choice or action.
Prioritize visit type, sample delivery, suggested date, bring-forward and
submission readiness. Avoid repeating an icon beside every label.

- Give the small icon at least a 44 × 44 CSS pixel target, an accessible name
  such as “Takip tarihi hakkında yardım”, keyboard access and visible focus.
  Do not rely on hover. Keep required labels, errors and primary actions visible.
- Open a short panel in context. Show the answer first, then numbered steps,
  expected result, recovery and optional media with a direct link to the full
  section. On mobile respect the keyboard and safe areas. Closing returns focus,
  scroll position and unsaved form state, including inside a dialog. Escape
  closes help before the underlying form. Help never submits a command.
- Link a stable topic and section to the screen and decision. Keep customer
  identifiers and form values out of links. Recheck role, enabled process and
  action eligibility on search, direct access, refresh and role change. A disabled
  or missing topic offers a safe general answer without restricted details.
  Keep troubleshooting available when a feature or its media cannot load.

### Pilot copy · current job review

**İşimi nasıl kontrole gönderirim?**

1. İşler’den size atanmış işin ayrıntısını açın.
2. Gerçekleşen sonucu ve ekranda istenen bilgileri doldurun.
3. **Kontrole gönder** seçeneğini kullanın. Düğme etkin değilse ekrandaki
   eksik bilgi veya kayıt uyarısını kontrol edin.
4. İşin yönetici incelemesini beklediğini doğrulayın. Gönderim sonucu
   belirsizse yeni iş açmadan önce aynı kartın güncel durumunu kontrol edin.

Göndermek işi tamamlamaz. Yönetici düzeltme isterse aynı karttaki gerekçeyi
okuyun, ilgili alanı düzeltin ve tekrar gönderin.

### Future example · keep unpublished until implemented

**Takibi öne alırsam ne olur?** 25 Aralık’taki görüşmeyi 20 Aralık’a
aldığınızda yalnızca 20 Aralık planı kalır. Tarihi değiştirmek görüşmeyi
başlatmaz. Görüşme sonucunda takip gerekiyorsa yeni zamanı belirtin.
Yönetici onayından sonra sıradaki takip bir kez oluşur.

Verify this example against [ENG-B #692](https://github.com/emrahozcelik/servora-med/pull/692)
and actual running behavior before exposing it. Demonstrate the old slot clearing,
no duplicate reminder, the new approved follow-up and an unrelated appointment
remaining in place.

## DOC-003 · Capture real screens safely

1. Follow the [visual review workflow](../ui/visual-review-workflow.md).
   Use the actual application in an isolated test environment with synthetic
   business, account and transaction records. No production sessions, customer
   data, genuine messages, credentials, tokens or private notifications. Stop
   and discard a capture if it exposes any of them.
2. Reuse Playwright interactions and assertions. Record separate mobile and
   desktop examples, initially 390 × 844 and 1440 × 960. Verify the start state,
   every consequential step and the final result before accepting a take.
   Never substitute a mock-up for an actual product screen.
3. Prefer a short, user-started MP4 or WebM for motion and annotated stills
   for inspection. Aim for 15–30 seconds per task and split longer tasks.
   GIF is optional for simple motion only with a static alternative. Provide
   pause, replay, seek, enlargement, reduced-motion support, captions for
   speech and equivalent text. Keep steps readable without downloading media.
4. Record topic, section, role, process, locale, layout, source SHA, fixture,
   reviewed date, owner, poster and text fallback. Keep raw traces private.
   Publish only sanitized, reviewed assets through an approved delivery path.

## DOC-004 · Offer optional first-use paths

Start in Overview. Let users skip, resume or reopen guidance from Help.
Do not use live customer mutations as training steps. No compulsory tour,
automatic work creation, tracking for performance or invented completion.

| Audience | Suggested learning path |
|---|---|
| Staff | Find today's work → find or add an eligible customer → plan a visit → record the outcome → follow up → submit the weekly report if in scope. |
| Manager | Review pending decisions → check evidence → approve or request correction → resolve a conflict → trace a report to its source. |
| Administrator | Review access and staff setup within existing permissions. Keep installation operator actions separate. |

Remove an inapplicable step without blocking the next one. For the first pilot,
ask a newcomer to find a task, correct a missing result, submit it and explain
what happens next without coaching. Record completion, errors and requests
for help. Do not assume success before observation.

## DOC-005 · Keep guidance current

Map each topic to its route, key labels, related components and capture test.
Changes to those inputs, workflow rules or permissions should identify affected
topics in review. Validate topic links, eligibility, missing media and fallback
text. Regenerate candidate evidence in isolation, compare it with the reviewed
version and require a human content and privacy check before publication.
Never auto-publish CI artifacts. If an asset becomes misleading, remove or
replace it and keep verified text available. Start with a review report.
A mandatory CI gate requires a separate decision after measuring false alarms.

## Acceptance plan

All scenarios are pending implementation and evidence.

| ID | Test | Expected result |
|---|---|---|
| H01 | Search for a task and open help from its control. | Both resolve to the correct role-specific section. |
| H02 | Open help from an edited form in a dialog and close it by keyboard. | No save, lost draft, navigation reset or focus leak. |
| H03 | Open a restricted article directly after a role or profile change. | No hidden action, media or sensitive detail leaks. Safe guidance remains available. |
| H04 | Block media, use reduced motion and test touch and keyboard. | Text remains sufficient, no autoplay and a reachable 44 px target. |
| H05 | Capture the same flow on phone and desktop. | The true result is visible and synthetic data, revision and human review are documented. |
| H06 | Skip, resume and reopen learning with optional modules off. | No phantom step, real business mutation or penalty. |
| H07 | Change a label, remove an asset or break a section link in a fixture. | Review identifies the affected guide without publishing it. |
| H08 | Observe a first-time staff member and a manager on the pilot. | Record independent completion, mistakes, blockers and proposed corrections for each role. |

## Agent instructions

1. Read [AGENTS.md](../../AGENTS.md), [DESIGN.md](../../DESIGN.md),
   [PRODUCT.md](../../PRODUCT.md), UI-009 and the current feature contract.
   Recheck main, open PRs, actual role and installation rules. Preserve
   white-label wording. Never teach a proposed control as shipped.
2. First return the DOC-001 gap table, existing and proposed topic links,
   owners, reviewed revision and two pilot scripts. Start with submitting a
   visit for review and the manager's correction path. Check existing
   [content tests](../../web/tests/workspace-content.test.tsx). Add the
   bring-forward capture only after its own implementation is available.
3. Work in order DOC-001 → DOC-002 → DOC-003 → DOC-004 → DOC-005. Review
   each deliverable before expanding coverage. This plan authorizes no code,
   workflow changes, media distribution, production access or rollout.
4. For each authorized step, report date, exact SHA, commands, PR, affected
   guides, expected and observed results, H01–H08 coverage, unrun checks,
   privacy review, unresolved decisions and next task. Update the repo plan
   and corresponding Space page. Keep asset storage, retention, progress
   persistence and CI enforcement explicit open decisions until approved.
