# UI-009 P-02.3 — Routed AppShell Acceptance Evidence

- **Packet:** UI-009 P-02.3 (CRM Contact Edit + Staff Change Request Drawer form anatomy, frozen Turkish copy, isolated validation, and first-invalid focus)
- **Date:** 2026-12-13
- **Runner:** [web/scripts/ui-009-p02-3-acceptance.mjs](../../../web/scripts/ui-009-p02-3-acceptance.mjs)
- **Measurements:** [measurements.json](./measurements.json)
- **Engine / Environment:** Playwright Chromium, `tr-TR`, `Europe/Istanbul`, real routed `AppShell` served from built `web/dist`, deterministic synthetic API fixtures (`0` console errors, `0` page errors, `0` unexpected requests).

## Reproduction

```bash
cd web && npm run build && node scripts/ui-009-p02-3-acceptance.mjs
```

The frozen S3-B regression harness (`web/scripts/ui-009-s3b-audit.mjs`) and its historical captures are intentionally preserved untouched.

## Summary of Measured Runs (14 / 14 PASS)

| Surface | Mode | Viewport / Scale | Overflow (doc / form / drawer) | Control Heights (min–max px) | Bottom Action (5-pt hit / occluded) | First-Invalid Focus & Checks |
| --- | --- | --- | --- | --- | --- | --- |
| CRM Contact Edit | `phone-320` | 320×800 · 100% | 0 / 0 / n/a | 44.00–49.03 | 5/5 · No | `#contact-name` → `#contact-email`, 0 PATCH |
| CRM Contact Edit | `phone-390` | 390×844 · 100% | 0 / 0 / n/a | 44.00–49.03 | 5/5 · No | `#contact-name` → `#contact-email`, 0 PATCH |
| CRM Contact Edit | `tablet-768` | 768×1024 · 100% | 0 / 0 / n/a | 47.75–49.03 | 5/5 · No | `#contact-name` → `#contact-email`, 0 PATCH |
| CRM Contact Edit | `desktop-1440` | 1440×900 · 100% | 0 / 0 / n/a | 47.75–49.03 | 5/5 · No | `#contact-name` → `#contact-email`, paired row top delta `0 px` |
| CRM Contact Edit | `text-200` | 390×844 · 200% | 0 / 0 / n/a | 88.00–88.00 | 5/5 · No | `#contact-name` → `#contact-email`, 0 PATCH |
| CRM Contact Edit | `reflow-400` | 320×225 · 100% | 0 / 0 / n/a | 44.00–49.03 | 5/5 · No | `#contact-name` → `#contact-email`, 0 PATCH |
| CRM Contact Edit | `reduced-motion` | 390×844 · reduced | 0 / 0 / n/a | 44.00–49.03 | 5/5 · No | `#contact-name` → `#contact-email`, 0 PATCH |
| Staff Change Request | `phone-320` | 320×800 · 100% | 0 / 0 / 0 | 44.00–121.03 | 5/5 · No | `#change-request-reason`, textarea valid & kept, `Escape` returns focus |
| Staff Change Request | `phone-390` | 390×844 · 100% | 0 / 0 / 0 | 44.00–121.03 | 5/5 · No | `#change-request-reason`, overnight `Paz 13 Ara · 23:30–Pzt 14 Ara · 01:30` |
| Staff Change Request | `tablet-768` | 768×1024 · 100% | 0 / 0 / 0 | 44.00–121.03 | 5/5 · No | `#change-request-reason`, per-reason hint updates without clearing text |
| Staff Change Request | `desktop-1440` | 1440×900 · 100% | 0 / 0 / 0 | 44.00–121.03 | 5/5 · No | `#change-request-reason`, overnight range verified, `Escape` returns focus |
| Staff Change Request | `text-200` | 390×844 · 200% | 0 / 0 / 0 | 88.00–144.06 | 5/5 · No | `#change-request-reason`, all scaled controls `>= 88 px` |
| Staff Change Request | `reflow-400` | 320×225 · 100% | 0 / 0 / 0 | 44.00–121.03 | 5/5 · No | `#change-request-reason`, bottom submit reachable (5/5 hit) |
| Staff Change Request | `reduced-motion` | 390×844 · reduced | 0 / 0 / 0 | 44.00–121.03 | 5/5 · No | `#change-request-reason`, `Escape` returns focus to trigger |

## Captured Screenshots

- CRM Contact Edit: [crm-phone-390-invalid.png](./crm-phone-390-invalid.png), [crm-text-200-invalid.png](./crm-text-200-invalid.png), [crm-reflow-400-invalid.png](./crm-reflow-400-invalid.png), [crm-desktop-1440-invalid.png](./crm-desktop-1440-invalid.png)
- Staff Change Request: [staff-phone-390-invalid.png](./staff-phone-390-invalid.png), [staff-text-200-invalid.png](./staff-text-200-invalid.png), [staff-reflow-400-invalid.png](./staff-reflow-400-invalid.png), [staff-desktop-1440-invalid.png](./staff-desktop-1440-invalid.png)

## Scope & Honest `NOT_RUN` Limits

- P-02.4 behaviors (CRM 3-way conflict reconciliation, write-lock banner, Staff unknown-outcome post-check/retry, and F36 pending-Save focus-escape) are out of scope for this packet.
- Native physical mobile devices, installed Safari, real browser zoom (vs CSS `html { font-size: 200% }` and `320×225` reflow equivalent), live assistive technology / screen readers (VoiceOver/NVDA), and live backend services remain `NOT_RUN`.
