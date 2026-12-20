import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');
const meetingDetailsCss = readFileSync(resolve(__dirname, '../src/jobs/meeting-details.css'), 'utf8');
const saleDeliveryAttemptCss = readFileSync(resolve(__dirname, '../src/jobs/sale-delivery-attempt.css'), 'utf8');

describe('button CSS contract', () => {
  it('makes full width opt-in via btn-full or form footer scopes', () => {
    expect(css).toMatch(/\.primary-button\s*\{[^}]*width:\s*auto/s);
    expect(css).toContain('.primary-button.btn-full');
    expect(css).toMatch(/\.login-form-wrap \.primary-button/);
    expect(css).toMatch(/\.people-form form > \.primary-button/);
    // T4A repair: operational forms use .form-actions — primary is content-width, not stretched.
    expect(css).not.toMatch(/\.task-form .form-actions .primary-button/);
    expect(css).not.toMatch(/\.delivery-form .form-actions .primary-button/);
  });

  it('stacks shared confirmation actions in DOM order on mobile', () => {
    expect(css).toMatch(/\.product-dialog-actions\s*\{[^}]*flex-direction:\s*column;/);
    expect(css).not.toMatch(/\.product-dialog-actions\s*\{[^}]*flex-direction:\s*column-reverse/);
  });

  it('maps compact-button to small size without forcing full width', () => {
    expect(css).toMatch(/\.btn-sm,\s*\.compact-button\s*\{[^}]*width:\s*auto/s);
  });

  it('defines surface hierarchy classes without side-stripe accents', () => {
    expect(css).toContain('.surface {');
    expect(css).toContain('.surface-raised');
    expect(css).toContain('.surface-flat');
    expect(css).not.toMatch(/\.surface[^{]*\{[^}]*border-left:\s*[2-9]px/s);
  });

  it('keeps list/board open-for-action controls at least 44 CSS px tall', () => {
    expect(css).toMatch(/\.job-row-mobile-primary\s+(?:\.primary-button|\.secondary-button)[^,{]*[,{][^}]*min-height:\s*var\(--control-height\)/s);
    expect(css).toMatch(/\.job-row-commands\s+(?:\.primary-button|\.secondary-button)[^,{]*[,{][^}]*min-height:\s*var\(--control-height\)/s);
    expect(css).toMatch(/\.job-row-mobile-primary\s*\{[^}]*display:\s*none/s);
    expect(css).toMatch(/@media\s*\(\s*max-width:\s*56rem\s*\)[\s\S]*\.job-row-mobile-primary\s*\{[^}]*display:\s*block/s);
  });

  it('keeps past-start acknowledgement drawer footer buttons at least control-height', () => {
    expect(css).toMatch(/\.past-start-acknowledgement-form\s+\.review-buttons\s+button[^,{]*[,{][^}]*min-height:\s*var\(--control-height\)/s);
  });

  it('uses global 720px column default without column-reverse and preserves rem thresholds', () => {
    const jobCreateCss = readFileSync(resolve(__dirname, '../src/jobs/job-create.css'), 'utf8');
    expect(css).toMatch(/@media\s*\(\s*max-width:\s*720px\s*\)[\s\S]*\.form-actions\s*\{\s*align-items:\s*stretch;\s*flex-direction:\s*column;\s*\}/s);
    expect(css).not.toMatch(/column-reverse/);
    expect(meetingDetailsCss).not.toMatch(/column-reverse/);
    expect(meetingDetailsCss).not.toMatch(/@media\s*\(\s*max-width:\s*720px\s*\)/);
    expect(saleDeliveryAttemptCss).not.toMatch(/column-reverse/);
    expect(saleDeliveryAttemptCss).not.toMatch(/max-width:\s*720px/);
    expect(saleDeliveryAttemptCss).toMatch(/@media\s*\(\s*max-width:\s*30rem\s*\)[\s\S]*\.sale-delivery-attempt-form\s+\.form-actions\s*\{[^}]*flex-direction:\s*column;/s);
    expect(saleDeliveryAttemptCss).toMatch(/\.sale-delivery-attempt-form\s+\.form-actions\s*\{[^}]*margin-top:\s*0;\s*flex-wrap:\s*wrap;/s);
    expect(jobCreateCss).not.toMatch(/column-reverse/);
    expect(jobCreateCss).toMatch(/@media\s*\(\s*max-width:\s*40rem\s*\)[\s\S]*\.job-create-form\s+\.form-actions\s*\{\s*flex-direction:\s*column;\s*\}/s);
  });

  it('uses the global control-height token for compact and destructive compact actions (P-01 D3-G)', () => {
    const compact = css.match(/\.btn-sm, \.compact-button\s*\{([^}]*)\}/s);
    const destructive = css.match(/\.destructive-button\.compact-button\s*\{([^}]*)\}/s);
    for (const rule of [compact, destructive]) {
      expect(rule?.[1]).toMatch(/min-height:\s*var\(--control-height\);/);
    }
  });

  it('keeps every mobile authenticated route clear of the sticky top bar and fixed bottom nav (P-01 Option A)', () => {
    const shellRule = css.match(/html:has\(\.authenticated-shell--mobile\)\s*\{([^}]*)\}/s);
    expect(shellRule).not.toBeNull();
    expect(shellRule?.[1]).toMatch(/scroll-padding-top:\s*calc\(4\.5em\s*\+\s*env\(safe-area-inset-top,\s*0px\)\)/);
    expect(shellRule?.[1]).toMatch(/scroll-padding-bottom:\s*calc\(6\.5em\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\)/);
    // The shell rule precedes the per-surface blocks so their more specific selectors keep applying.
    expect(css.indexOf(shellRule?.[0] ?? '')).toBeLessThan(css.indexOf('html:has(.authenticated-shell--mobile .weekly-report-removal)'));
  });

  it('keeps F31 mobile weekly-report-removal controls clear of the fixed bottom nav', () => {
    expect(css).toMatch(/html:has\(\.authenticated-shell--mobile\s+\.weekly-report-removal\)\s*\{[^}]*scroll-padding-bottom:\s*calc\([^)]*env\(safe-area-inset-bottom/s);
    expect(css).toMatch(/\.authenticated-shell--mobile\s+\.weekly-report-removal\s+:is\(textarea,\s*button,\s*a\)[^}]*scroll-margin-bottom:\s*calc\([^)]*env\(safe-area-inset-bottom/s);
  });
});
