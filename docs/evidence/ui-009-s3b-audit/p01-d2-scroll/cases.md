# P-01 D2 scroll-clearance reproduction — cases and measurements

Evidence only. No product code, harness code, fixture or style was changed.

- Checkout: `/Users/emrah/Documents/Servora-Med/.worktrees/p01-d2-scroll-review`
- Branch: `docs/ui-009-p01-d2-scroll-review`, base main `56f2896`
- Loader: `docs/evidence/ui-009-s3b-audit/p01-d2-scroll/capture-d2-scroll.mjs`
- Raw output: `web/.ui-evidence/p01-d2-scroll/`
- Run: 2026-12-09, Node v22.23.3, Playwright 1.55.1, Chromium 140.0.7339.186
- Frozen harness SHA-256 at run time: audit `64fe28dfc842da5eb60548fdb59c44073704988da21a0243938368d0a0b08754`, fixtures `0ce91ecd969c0516f24c27054d97fb3c377248e4d9133a2ff8cf7cc730776b59`

```bash
cd web
PATH=/opt/homebrew/opt/node@22/bin:$PATH \
S3B_OUT=/Users/emrah/Documents/Servora-Med/.worktrees/p01-d2-scroll-review/web/.ui-evidence/p01-d2-scroll \
node --import /Users/emrah/Documents/Servora-Med/.worktrees/p01-d2-scroll-review/docs/evidence/ui-009-s3b-audit/p01-d2-scroll/capture-d2-scroll.mjs \
  scripts/ui-009-s3b-audit.mjs --rows D2-F13,D2-F22,D2-R07,D2-F32,D2-F05
```

Result: `S3-B capture complete: 34 CAPTURED, 0 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED`.
The one NOT_APPLICABLE case below is a loader-level skip (not harness-level); it is written as
`captureStatus: NOT_APPLICABLE` in its own JSON.

## Method

The frozen harness was extended only through `node:module registerHooks` load-time marker
replacement. Each case loads the real React screen with the deterministic synthetic API and
production CSS. For every visible action button in the surface footer, three reach paths were
measured separately:

- **(a) KEYBOARD** — set the case's initial scroll, focus the first field of the form with
  `preventScroll`, then press Tab until each footer button receives focus. Position is recorded
  immediately on arrival, before any further key. After the last button, Tab once past the
  footer, then Shift+Tab back and record each button again on reverse arrival. The browser's own
  focus scrolling is the only scroll source during this path.
- **(b) PROGRAMMATIC** — `window.scrollTo(0,0)` (or the inner scroller's `scrollTop = 0`) then
  `element.scrollIntoView({block:'nearest'})`, measured immediately. This is the Final D probe.
- **(c) USER SCROLL** — mouse wheel over the scroll container to its maximum scroll position,
  then measure. This answers "can the user bring it clear at all at the bottom end of the page?".

Per button: viewport rect, overlap with `.mobile-bottom-nav` (`nav`), overlap with
`.mobile-top-bar` (`top`), overlap/containment with the sticky `.weekly-editor-actions` (F32),
5-point `elementFromPoint` hit test (center/top/bottom/left/right, 6 px inset; each point also
records the element that was actually hit), `document.activeElement === button` and
`button.matches(':focus-visible')`. "under" is a rectangle intersection with a visible bar; it is
not a claim about paint order or z-index.

Per screen: the scroll container (document vs inner element with `overflow-y: auto|scroll`) and
the computed `scroll-padding-top/right/bottom/left` of `html`.

## Scroll container and scroll-padding per screen

Every case on every screen scrolled the **document** (`document.documentElement`); no inner
overflow scroller was found for these surfaces. `scroll-padding` on `html` is `auto` on all
screens except the weekly report editor, which already owns a bottom-only clearance rule
(`web/src/styles.css:7223-7228`): 216 px at 16 px root, 432 px at 32 px root. Top padding is
`auto` everywhere, including F32.

| case | viewport | root font | scroller | scroll-padding (html) | nav top / height | topbar height |
|---|---|---|---|---|---|---|
| D2-F05-staff-open-720x844 | 720x844 | 16px | document | top=auto bottom=auto | 782.3 / 61.7 | 61 |
| D2-F13-admin-open-320x800 | 320x800 | 16px | document | top=auto bottom=auto | 738.3 / 61.7 | 61 |
| D2-F13-admin-open-390x844 | 390x844 | 16px | document | top=auto bottom=auto | 782.3 / 61.7 | 61 |
| D2-F13-admin-open-720x844 | 720x844 | 16px | document | top=auto bottom=auto | 782.3 / 61.7 | 61 |
| D2-F13-admin-open-text200-390x844 | 390x844 | 32px | document | top=auto bottom=auto | 692.9 / 151.1 | 121 |
| D2-F13-admin-open-text200-720x844 | 720x844 | 32px | document | top=auto bottom=auto | 721.6 / 122.4 | 121 |
| D2-F13-manager-open-390x844 | 390x844 | 16px | document | top=auto bottom=auto | 782.3 / 61.7 | 61 |
| D2-F22 (all 15 cases) | 320/390/720 | 16/32px | document | top=auto bottom=auto | 738.3 / 782.3 / 692.9 / 721.6 | 61 / 121 |
| D2-F32-staff-open-390x844 | 390x844 | 16px | document | top=auto bottom=216px | 782.3 / 61.7 | 61 |
| D2-F32-staff-open-720x844 | 720x844 | 16px | document | top=auto bottom=216px | 782.3 / 61.7 | 61 |
| D2-F32-staff-open-800x844 | 800x844 | 16px | document | top=auto bottom=216px | 782.3 / 61.7 | 61 |
| D2-F32-staff-open-text200-390x844 | 390x844 | 32px | document | top=auto bottom=432px | 692.9 / 151.1 | 121 |
| D2-F32-staff-open-text200-720x844 | 720x844 | 32px | document | top=auto bottom=432px | 721.6 / 122.4 | 121 |
| D2-F32-staff-open-fs32-800x844 | 800x844 | 32px | document | top=auto bottom=432px | 721.6 / 122.4 | 121 |
| D2-R07 (all 5 cases) | 320/390/720 | 16/32px | document | top=auto bottom=auto | 738.3 / 782.3 / 692.9 / 721.6 | 61 / 121 |

## Measurement table

`nav` = overlaps `.mobile-bottom-nav`; `top` = overlaps `.mobile-top-bar`; `hit` = all five
`elementFromPoint` points hit the button; `fv` = `:focus-visible` at that moment (`n/a` where the
path does not focus the button). Rows are one case; each cell lists the buttons in arrival order.
F32 sticky-bar geometry is reported separately under the F32 finding.

| case | a-fwd (keyboard) | a-rev (Shift+Tab) | b (programmatic) | c (wheel to max) |
|---|---|---|---|---|
| D2-F05-staff-open-720x844 | Vazgeç: nav=T top=F hit=F fv=T<br>Görevi oluştur: nav=F top=F hit=T fv=T | Görevi oluştur: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>Görevi oluştur: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>Görevi oluştur: nav=F top=F hit=T fv=n/a |
| D2-F13-admin-open-320x800 | Vazgeç: nav=F top=F hit=T fv=T<br>Bilgileri kaydet: nav=T top=F hit=F fv=T | Bilgileri kaydet: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=F top=F hit=T fv=n/a<br>Bilgileri kaydet: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>Bilgileri kaydet: nav=F top=F hit=T fv=n/a |
| D2-F13-admin-open-390x844 | Vazgeç: nav=F top=F hit=T fv=T<br>Bilgileri kaydet: nav=T top=F hit=T fv=T | Bilgileri kaydet: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=F top=F hit=T fv=n/a<br>Bilgileri kaydet: nav=T top=F hit=T fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>Bilgileri kaydet: nav=F top=F hit=T fv=n/a |
| D2-F13-admin-open-720x844 | Vazgeç: nav=F top=F hit=T fv=T<br>Bilgileri kaydet: nav=T top=F hit=T fv=T | Bilgileri kaydet: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=F top=F hit=T fv=n/a<br>Bilgileri kaydet: nav=T top=F hit=T fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>Bilgileri kaydet: nav=F top=F hit=T fv=n/a |
| D2-F13-admin-open-text200-390x844 | Vazgeç: nav=T top=F hit=F fv=T<br>Bilgileri kaydet: nav=F top=F hit=T fv=T | Bilgileri kaydet: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>Bilgileri kaydet: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=F fv=n/a<br>Bilgileri kaydet: nav=F top=F hit=F fv=n/a |
| D2-F13-admin-open-text200-720x844 | Vazgeç: nav=T top=F hit=F fv=T<br>Bilgileri kaydet: nav=F top=F hit=T fv=T | Bilgileri kaydet: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>Bilgileri kaydet: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=F fv=n/a<br>Bilgileri kaydet: nav=F top=F hit=F fv=n/a |
| D2-F13-manager-open-390x844 | Vazgeç: nav=F top=F hit=T fv=T<br>Bilgileri kaydet: nav=T top=F hit=T fv=T | Bilgileri kaydet: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=F top=F hit=T fv=n/a<br>Bilgileri kaydet: nav=T top=F hit=T fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>Bilgileri kaydet: nav=F top=F hit=T fv=n/a |
| D2-F13-staff-open-staff-no-form-390x844 | NOT_APPLICABLE: STAFF has canManage=false (AppRouter.tsx:318), so ContactDetailView renders the read-only dl.record-facts instead of form.record-form/.form-actions (ContactManagement.tsx:116-123); there is no action button to measure. | — | — | — |
| D2-F22-admin-open-bottom-320x800 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=T | İlgili kişiyi ekle: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-bottom-390x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=T | İlgili kişiyi ekle: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-bottom-720x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=T | İlgili kişiyi ekle: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-middle-320x800 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=T | İlgili kişiyi ekle: nav=T top=F hit=F fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-middle-390x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=T | İlgili kişiyi ekle: nav=T top=F hit=F fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-middle-720x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=T | İlgili kişiyi ekle: nav=T top=F hit=F fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-text200-bottom-390x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=T | İlgili kişiyi ekle: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-text200-bottom-720x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=T | İlgili kişiyi ekle: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-text200-middle-390x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=T | İlgili kişiyi ekle: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-text200-middle-720x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=T | İlgili kişiyi ekle: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-text200-top-390x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=T | İlgili kişiyi ekle: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-text200-top-720x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=T | İlgili kişiyi ekle: nav=F top=F hit=T fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-top-320x800 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=T | İlgili kişiyi ekle: nav=T top=F hit=F fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-top-390x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=T | İlgili kişiyi ekle: nav=T top=F hit=F fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F22-admin-open-top-720x844 | Vazgeç: nav=F top=F hit=T fv=T<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=T | İlgili kişiyi ekle: nav=T top=F hit=F fv=T<br>Vazgeç: nav=F top=F hit=T fv=T | Vazgeç: nav=T top=F hit=F fv=n/a<br>İlgili kişiyi ekle: nav=T top=F hit=F fv=n/a | Vazgeç: nav=F top=F hit=T fv=n/a<br>İlgili kişiyi ekle: nav=F top=F hit=T fv=n/a |
| D2-F32-staff-open-390x844 | Taslağı kaydet: nav=F top=F hit=T fv=T<br>Kontrole gönder: nav=F top=F hit=T fv=T | Kontrole gönder: nav=F top=F hit=T fv=T<br>Taslağı kaydet: nav=F top=F hit=T fv=T | Taslağı kaydet: nav=F top=F hit=T fv=n/a<br>Kontrole gönder: nav=F top=F hit=T fv=n/a | Taslağı kaydet: nav=F top=F hit=F fv=n/a<br>Kontrole gönder: nav=F top=F hit=F fv=n/a |
| D2-F32-staff-open-720x844 | Taslağı kaydet: nav=F top=F hit=T fv=T<br>Kontrole gönder: nav=F top=F hit=T fv=T | Kontrole gönder: nav=F top=F hit=T fv=T<br>Taslağı kaydet: nav=F top=F hit=T fv=T | Taslağı kaydet: nav=F top=F hit=T fv=n/a<br>Kontrole gönder: nav=F top=F hit=T fv=n/a | Taslağı kaydet: nav=F top=F hit=F fv=n/a<br>Kontrole gönder: nav=F top=F hit=F fv=n/a |
| D2-F32-staff-open-800x844 | Taslağı kaydet: nav=F top=F hit=T fv=T<br>Kontrole gönder: nav=F top=F hit=T fv=T | Kontrole gönder: nav=F top=F hit=T fv=T<br>Taslağı kaydet: nav=F top=F hit=T fv=T | Taslağı kaydet: nav=F top=F hit=T fv=n/a<br>Kontrole gönder: nav=F top=F hit=T fv=n/a | Taslağı kaydet: nav=F top=F hit=F fv=n/a<br>Kontrole gönder: nav=F top=F hit=F fv=n/a |
| D2-F32-staff-open-fs32-800x844 | Taslağı kaydet: nav=F top=T hit=T fv=T<br>Kontrole gönder: nav=F top=T hit=T fv=T | Kontrole gönder: nav=F top=T hit=T fv=T<br>Taslağı kaydet: nav=F top=T hit=T fv=T | Taslağı kaydet: nav=F top=F hit=T fv=n/a<br>Kontrole gönder: nav=F top=F hit=T fv=n/a | Taslağı kaydet: nav=F top=F hit=F fv=n/a<br>Kontrole gönder: nav=F top=F hit=F fv=n/a |
| D2-F32-staff-open-text200-390x844 | Taslağı kaydet: nav=F top=T hit=T fv=T<br>Kontrole gönder: nav=F top=T hit=T fv=T | Kontrole gönder: nav=F top=T hit=T fv=T<br>Taslağı kaydet: nav=F top=T hit=T fv=T | Taslağı kaydet: nav=F top=F hit=T fv=n/a<br>Kontrole gönder: nav=T top=F hit=F fv=n/a | Taslağı kaydet: nav=F top=F hit=F fv=n/a<br>Kontrole gönder: nav=F top=F hit=F fv=n/a |
| D2-F32-staff-open-text200-720x844 | Taslağı kaydet: nav=F top=T hit=T fv=T<br>Kontrole gönder: nav=F top=T hit=T fv=T | Kontrole gönder: nav=F top=T hit=T fv=T<br>Taslağı kaydet: nav=F top=T hit=T fv=T | Taslağı kaydet: nav=F top=F hit=T fv=n/a<br>Kontrole gönder: nav=F top=F hit=T fv=n/a | Taslağı kaydet: nav=F top=F hit=F fv=n/a<br>Kontrole gönder: nav=F top=F hit=F fv=n/a |
| D2-R07-admin-open-320x800 | Fotoğraf yükle: nav=F top=F hit=T fv=T | Fotoğraf yükle: nav=F top=F hit=T fv=T | Fotoğraf yükle: nav=F top=F hit=T fv=n/a | Fotoğraf yükle: nav=F top=F hit=T fv=n/a |
| D2-R07-admin-open-390x844 | Fotoğraf yükle: nav=F top=F hit=T fv=T | Fotoğraf yükle: nav=F top=F hit=T fv=T | Fotoğraf yükle: nav=F top=F hit=T fv=n/a | Fotoğraf yükle: nav=F top=F hit=T fv=n/a |
| D2-R07-admin-open-720x844 | Fotoğraf yükle: nav=F top=F hit=T fv=T | Fotoğraf yükle: nav=F top=F hit=T fv=T | Fotoğraf yükle: nav=F top=F hit=T fv=n/a | Fotoğraf yükle: nav=F top=F hit=T fv=n/a |
| D2-R07-admin-open-text200-390x844 | Fotoğraf yükle: nav=F top=F hit=T fv=T | Fotoğraf yükle: nav=F top=F hit=T fv=T | Fotoğraf yükle: nav=T top=F hit=F fv=n/a | Fotoğraf yükle: nav=F top=T hit=F fv=n/a |
| D2-R07-admin-open-text200-720x844 | Fotoğraf yükle: nav=T top=F hit=F fv=T | Fotoğraf yükle: nav=T top=F hit=F fv=T | Fotoğraf yükle: nav=T top=F hit=F fv=n/a | Fotoğraf yükle: nav=F top=T hit=F fv=n/a |

## Findings

### F13 / R42 — ContactDetailView

Source: `web/src/ContactManagement.tsx:116-121` renders the form and its `.form-actions`
(`Vazgeç`, `Bilgileri kaydet`) only inside `{canManage ? ...}`. `web/src/AppRouter.tsx:318` sets
`canManage={user.role !== 'STAFF'}`. The footer is therefore **not** role-invariant: ADMIN and
MANAGER get the same form; STAFF gets the read-only `dl.record-facts` (`ContactManagement.tsx:122-123`)
and has no action buttons. ADMIN and MANAGER measurements at 390x844 are identical
(`nav=T top=F hit=T` on forward for the submit; same reverse), which supports treating the footer
geometry as role-invariant for the two roles that render it.

Keyboard path:
- **320x800 reproduces.** `Bilgileri kaydet` receives focus at y=743.0 while the nav starts at
  738.3; nav overlap true, all five hit points land on nav items/links, `hit=F`, `focus-visible=T`.
  Reverse arrival (page scrolled to 564) is clear.
- **390x844 and 720x844 partially reproduce.** The submit receives focus at y=743.0 with height
  43.6, so its bottom is 786.6 while the nav starts at 782.3; 4.3 px of its bottom edge is under
  the nav, nav overlap true, but the 5-point sample is inset 6 px and its lowest point is 780.6
  (above the nav), so `hit=T`. The button is still visually clipped by the nav; the boolean does
  not see it.
- **200% text 390/720 reproduces.** `Vazgeç` receives focus at y=756.4 while the nav starts at
  692.9 (390) / 721.6 (720); nav overlap true, `hit=F`, `focus-visible=T`. The submit arrives at
  y=382.4 and is clear.
- Reverse (Shift+Tab) is clear in every F13 case because the browser scrolls to the page maximum
  before the first button arrives.

Programmatic path (b) leaves the submit under the nav at every width; at 320 and at 200% text the
hit test also fails. At 390/720 100% it is the same marginal 4.3 px overlap with `hit=T`.
Wheel-to-max (c) is clear at 100%; at 200% text the max-scroll endpoint puts both buttons above
the viewport (y=-324/-212 at 390, -275/-163 at 720), so `nav=F` but the buttons are not visible —
path (c) as specified overshoots the form on this page and does not prove the user cannot see it
at an intermediate scroll.

Conclusion: **F13 reproduces on the keyboard path at 320x800 and at 200% text 390/720**; at
390/720 100% the keyboard path leaves the submit partially (4.3 px) under the nav but the 5-point
hit test still passes.

### F22 / R41 — ContactCreateForm

Source: `web/src/ContactManagement.tsx:80-88`; the `.form-actions` (`Vazgeç`,
`İlgili kişiyi ekle`) has no role conditional.

Initial scrolls per width (path a start): top = 0; middle = 1166/1073/1051 at 320/390/720;
bottom = 2332/2146/2102. The first field `#new-contact-name` is focused with `preventScroll` so
the page stays at that initial scroll until the first Tab.

Keyboard path:
- **top and middle presets reproduce at all three widths.** `İlgili kişiyi ekle` receives focus
  at y=731.0/752.5/752.2 (320/390/720) while the nav starts at 738.3/782.3/782.3; nav overlap
  true, `hit=F`, `focus-visible=T`. `Vazgeç` is clear.
- **bottom preset does not reproduce on the keyboard path.** At max scroll both buttons arrive at
  y=475.3/519.7/519.4 and are clear.
- **200% text 390/720: keyboard path is clear at every preset.** Both buttons arrive at
  y=378.3/490.3 (390) and 377.8/489.8 (720), well above the nav (692.9/721.6).
- Reverse is the same as forward at top/middle: `İlgili kişiyi ekle` is still under the nav when
  reached from below; at bottom it is clear.

Programmatic path (b) reproduces at **every** preset and width, including 200% text: both buttons
land at y≈752 (100%) or y≈756 (200%) with `nav=T hit=F`.
Wheel-to-max (c) is clear in every F22 case.

Conclusion: **F22 reproduces on the keyboard path when the path starts above the footer (top and
middle presets, 100% text)**; it does not reproduce from the bottom preset, and the 200% text
keyboard path is clear. The programmatic probe reproduces everywhere. The closeout phrase "only
with a non-zero initial scroll" is refined by these measurements: at 100% the failure is also
present when the initial scroll is 0, because the first field is off-screen and the browser's
focus scrolling lands the first action button under the nav; at the maximum-scroll start it does
not appear.

### R07 / settings profile photo actions

The fixture has no avatar (`effectiveAvatarVersion` empty), so the region renders the single
`Fotoğraf yükle` button (`web/src/settings/SettingsPages.tsx:256-272`). There is no form field in
this region; the keyboard path starts from the first tabbable control of `main.settings-workspace`
(`Ayarlar'a dön` link), then Tabs into the region. This is the documented deviation from "first
field of the form" for this screen.

- **100% 320/390/720: clear on all three paths.**
- **200% text 720x844 reproduces on the keyboard path.** `Fotoğraf yükle` receives focus at
  y=723.4, height 88, while the nav starts at 721.6; nav overlap true, all five hit points land on
  nav links/icons, `hit=F`, `focus-visible=T`. Reverse arrival is identical (the page is already
  at the bottom).
- **200% text 390x844: keyboard path is clear** (y=378.4, page scrolled to 597). Programmatic (b)
  lands under the nav (y=756.4, `nav=T hit=F`); wheel-to-max (c) puts it at y=-76.6 under the top
  bar (`top=T hit=F`) because max scroll overshoots the button above the viewport.

Conclusion: **R07 reproduces on the keyboard path at 200% text 720x844** (the C2 case); the
390x844 200% case only fails on the programmatic/max-scroll probes.

### F32 / R22.5 — WeeklyReportDetail editor

The sticky `.weekly-editor-actions` bar is `position: sticky; bottom: 0` at ≤63.9375rem, with
`z-index: 15`; inside the mobile shell its `bottom` is `calc(3.75rem + safe-area)`
(`web/src/styles.css:7239-7257`). The `.mobile-top-bar` is `position: sticky; top: 0; z-index: 10`
(`web/src/styles.css:961-970`). The bar therefore paints above the top bar when their rectangles
intersect, which is why the 5-point hit test can pass while the bar visually covers the top bar.

Measured sticky-bar geometry at the keyboard arrival:

| case | keyboard arrival y | sticky bar top..bottom | bar overlaps topbar | bar overlaps nav | hit test |
|---|---|---|---|---|---|
| 390x844, 100% | 364.4 | 351.4..424.2 | F | F | T |
| 720x844, 100% | 419.1 | 406.1..478.9 | F | F | T |
| 800x844, 100% | 419.1 | 406.1..478.9 | F | F | T |
| 200% text 390x844 | 0.1 / 104.1 | -24.9..216.1 | **T** | F | T |
| 200% text 720x844 | 0.0 / 0.0 | -25.5..111.5 | **T** | F | T |
| 32 px browser font 800x844 | -0.2 / -0.2 | -25.2..111.8 | **T** | F | T |

- **200% text 390/720 and 32 px browser font 800x844 reproduce on the keyboard path.** Both
  buttons arrive with their top at or above the viewport top (y=0.1/104.1, 0.0/0.0, -0.2/-0.2)
  and `top=T`; the sticky bar's top is negative and its bottom is inside the top-bar band, so the
  bar overlaps the top bar. `hit=T` in all three because the bar (z-index 15) paints above the top
  bar (z-index 10); the hit points return the button itself.
- **100% controls do not reproduce** at 390/720/800: both buttons arrive at y=364-419 and the bar
  is at 351-479, clear of the top bar.
- Programmatic (b): at 200% text 390 the second button `Kontrole gönder` lands at y=612 with
  `nav=T hit=F` (the bar sits at 483..724 and overlaps the nav); the first button is clear. At
  720/800 and at 100% the programmatic path is clear of the nav, though the bar's bottom edge
  overlaps the nav by ~2 px.
- Wheel-to-max (c): the buttons are far above the viewport at max scroll on this long page
  (y=-368/-295/-256 at 100%, -1656/-1293/-1167 at 200%/32 px), so path (c) overshoots and cannot
  answer the "clear at all" question for F32. The keyboard and programmatic paths are the
  meaningful evidence here.

Conclusion: **F32 reproduces on the keyboard path at 200% text 390/720 and at 32 px browser font
800x844**: the sticky action bar overlaps the sticky top bar (bar top negative, bar bottom inside
the top-bar band) and, because the bar is above the top bar in paint order, the 5-point hit test
still passes. At 100% there is no overlap.

### FD-1 / F05 — `/jobs/new-task` STAFF 720x844

- **Keyboard (a) reproduces for the first action button.** `Vazgeç` receives focus at y=795.8
  (height 47.75) while the nav starts at 782.3; nav overlap true, `hit=F`,
  `focus-visible=T`. The next Tab to `Görevi oluştur` scrolls the page to 277 and that button
  arrives at y=620.6, clear. Reverse from below is clear for both.
- **Programmatic (b) reproduces for both buttons.** `scrollTo(0,0)` + `scrollIntoView({block:'nearest'})`
  leaves `Vazgeç` at y=795.8 (scroll 42) and `Görevi oluştur` at y=796.6 (scroll 101); both
  `nav=T hit=F`. This is the Final D D-F05 failure mechanism.
- **User scroll (c) clears both.** Wheel to max scroll (277) puts `Vazgeç` at y=560.8 and
  `Görevi oluştur` at y=620.6; `nav=F hit=T`.

Conclusion: **FD-1 reproduces on the keyboard path for the first button and on the programmatic
path for both buttons; the user can clear both by scrolling to the bottom.**

## Limits and notes

- The harness's `page.screenshot({fullPage:true})` resets CDP `Page.setFontSizes` from 32 px back
  to 16 px (verified directly). The loader re-applies the font size after the harness screenshots
  and before measuring; the F32 32 px case reports `htmlRootFontSize=32px`, `scroll-padding-bottom=432px`,
  a 121 px top bar and an 88 px button, so the 32 px measurement is real.
- "under nav/top bar" is rectangle intersection, not a paint-order or occlusion claim. F13
  390/720 100% is the clearest example: nav overlap true, but the 6 px-inset hit points all land
  on the button.
- Path (c) is defined as "wheel to the maximum scrollY". On pages whose content continues below
  the form (F13 at 200%, R07 at 200%, F32 at all sizes) the maximum endpoint can put the buttons
  above the viewport. That is reported as `nav=F top=F hit=F` and does not mean the user can
  never see the button at an intermediate scroll; it means the max endpoint overshoots.
- F22 path (a) uses `focus({preventScroll:true})` on the first field so the requested initial
  scroll is preserved until the first Tab. At the top preset the field is off-screen at scroll 0;
  the first Tab scrolls the form into view. This is the literal "initial scroll 0 before the
  keyboard path" requested by the task.
- F13 STAFF is recorded from source, not measured: the role renders no form actions. The ADMIN
  and MANAGER 390x844 measurements are identical.
- No product code, frozen harness file, fixture, CSS or test was modified. Only the loader and
  this file were added under `docs/evidence/ui-009-s3b-audit/p01-d2-scroll/`; all raw output is
  under `web/.ui-evidence/p01-d2-scroll/`.

## Evidence files

Per-case raw JSON: `web/.ui-evidence/p01-d2-scroll/<row>/<role>-<state>-<viewport>-d2.json`
(34 files; each contains `screen`, `paths.a/b/c`, every button measurement and the hit-point
element names). The harness also wrote `-probe.json`, `-viewport.png`, `-full.png` and the
per-path `-d2-*.png` screenshots in the same row directories; `manifest.json` records the run
metadata and SHA-256 of every file.

Key screenshots (relative to `web/.ui-evidence/p01-d2-scroll/`):

- F13: `D2-F13/admin-open-320x800-d2-a-fwd-2.png` (submit under nav),
  `D2-F13/admin-open-text200-390x844-d2-a-fwd-1.png` (Vazgeç under nav),
  `D2-F13/admin-open-390x844-d2-a-fwd-2.png` (4.3 px marginal overlap).
- F22: `D2-F22/admin-open-top-390x844-d2-a-fwd-2.png`,
  `D2-F22/admin-open-middle-390x844-d2-a-fwd-2.png`,
  `D2-F22/admin-open-bottom-390x844-d2-a-fwd-2.png`,
  `D2-F22/admin-open-top-390x844-d2-b-2.png`.
- R07: `D2-R07/admin-open-text200-720x844-d2-a-fwd-1.png` (under nav),
  `D2-R07/admin-open-text200-720x844-d2-b-1.png`.
- F32: `D2-F32/staff-open-text200-390x844-d2-a-fwd-1.png`,
  `D2-F32/staff-open-text200-720x844-d2-a-fwd-1.png`,
  `D2-F32/staff-open-fs32-800x844-d2-a-fwd-1.png`,
  `D2-F32/staff-open-text200-390x844-d2-b-2.png`.
- FD-1: `D2-F05/staff-open-720x844-d2-a-fwd-1.png`,
  `D2-F05/staff-open-720x844-d2-b-1.png`, `D2-F05/staff-open-720x844-d2-c.png`.

## Addendum — probe runs (lead, 2026-12-09)

After the baseline run above, an evidence-only hook was added to the loader:
when `D2_PROBE_CSS=<file>` is set, the stylesheet is injected with
`page.addStyleTag` before the D2 measurement block; when unset the loader
behaves exactly as for the baseline. Three probe runs used it (`probes/`), and
`D2-F05` was re-run once without a probe to confirm `FD-1`. Results and the
owner-facing conclusions are in
[`2026-12-09-ui-009-p01-d2-d3-shared-fix-review.md`](../../../backlog/2026-12-09-ui-009-p01-d2-d3-shared-fix-review.md);
where this file's per-finding notes differ (for example `FD-1`), that document
is the reconciled record.
