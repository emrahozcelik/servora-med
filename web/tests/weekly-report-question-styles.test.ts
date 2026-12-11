import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Returns the declaration block whose selector list STARTS with `selector`.
 */
function ruleFor(selector: string): string {
  const pattern = new RegExp(`^\\s*${escapeRegExp(selector)}\\s*[,{]`, 'm');
  const match = pattern.exec(css);
  if (!match) throw new Error(`CSS rule not found: ${selector}`);
  const open = css.indexOf('{', match.index);
  const end = css.indexOf('}', open);
  return css.slice(match.index, end + 1);
}

describe('weekly report manager-question editor and WR-WEEK styles contract', () => {
  it('removes the unused preset checkbox rules (WR-WEEK D6)', () => {
    expect(css).not.toContain('.weekly-question-presets');
    expect(css).not.toContain('.weekly-question-preset');
  });

  it('leaves the global text-control rule untouched', () => {
    const generic = ruleFor('.field-group input, .field-group select, .field-group textarea');
    expect(generic).toContain('width: 100%');
    expect(generic).toContain('min-height: var(--control-height)');
    expect(css).not.toMatch(/\.field-group input:not\(/);
  });

  it('gives the add-custom action a left-aligned, content-width container', () => {
    const actions = ruleFor('.weekly-question-actions');
    expect(actions).toContain('display: flex');
    expect(actions).toContain('justify-content: flex-start');
    expect(actions).toContain('flex-wrap: wrap');
    expect(actions).not.toContain('width: 100%');
  });

  it('separates the staff bulk actions with a visible, wrapping gap', () => {
    const bulk = ruleFor('.weekly-staff-bulk-actions');
    expect(bulk).toContain('display: flex');
    expect(bulk).toContain('flex-wrap: wrap');
    expect(bulk).toMatch(/gap:\s*[\d.]+rem/);
    expect(bulk).not.toContain('justify-content: space-between');
    expect(ruleFor('.weekly-staff-bulk-actions .field-status')).toContain('margin-top: 0');
  });

  it('keeps week-choice radio targets at 44px without stretching the radio input', () => {
    const choice = ruleFor('.weekly-period-choice');
    expect(choice).toContain('min-height: var(--control-height)');
    const radio = ruleFor('.weekly-period-choice input[type="radio"]');
    expect(radio).toContain('width: 1.25rem');
    expect(radio).toContain('height: 1.25rem');
    expect(radio).not.toContain('!important');
  });

  it('keeps mobile/tablet sticky editor actions and readiness summary scoped below 64rem with DESIGN tokens, AppShell geometry and tight-height fallback', () => {
    expect(css).toMatch(/@media\s*\(min-width:\s*64rem\)\s*\{[\s\S]*?\.weekly-mobile-readiness[\s\S]*?display:\s*none/s);
    const mobileBlock = css.slice(css.indexOf('@media (max-width: 63.9375rem)'));
    expect(mobileBlock).toContain('.weekly-editor-actions.form-actions');
    expect(mobileBlock).toContain('position: sticky');
    expect(mobileBlock).toContain('scroll-margin-bottom');
    expect(mobileBlock).toContain('scroll-padding-bottom');
    expect(mobileBlock).toContain('--shell-mobile-top-height');
    expect(mobileBlock).toContain('--shell-mobile-bottom-height');
    expect(mobileBlock).toContain('--weekly-editor-actions-height');
    expect(mobileBlock).toContain('[data-sticky-layout="static"]');
    // No bare hardcoded 13.5rem or 3.75rem+safe-area sticky offset outside var() fallback.
    expect(mobileBlock).not.toContain('13.5rem');
    expect(mobileBlock).toContain('bottom: var(--shell-mobile-bottom-height, calc(3.75rem + env(safe-area-inset-bottom, 0px)))');
    expect(mobileBlock).toContain('z-index: 9;');
    expect(mobileBlock).toContain('var(--paper)');
    expect(mobileBlock).toContain('var(--rule)');
    expect(mobileBlock).toContain('var(--shadow-raised)');
    expect(mobileBlock).toContain('var(--control-height)');
    expect(mobileBlock).toContain('max-height: 540px');
    expect(mobileBlock).toContain('max-width: 359px');
    expect(mobileBlock).toContain('position: static');
    expect(mobileBlock).not.toContain('backdrop-filter');
    expect(ruleFor('.weekly-report-editor fieldset')).toContain('border: 0');
    expect(ruleFor('.weekly-mobile-readiness-item')).toContain('display: grid');
    expect(ruleFor('.weekly-bulk-result-list')).toContain('list-style: none');
    expect(css).toMatch(/@media\s*\(max-width:\s*479px\)[\s\S]*?\[data-weekly-report-detail="true"\]\s*\.servora-ant-descriptions/s);
    // Option A global shell clearance for other mobile routes remains intact.
    expect(css).toMatch(/html:has\(\.authenticated-shell--mobile\)\s*\{[^}]*scroll-padding-top:\s*calc\(4\.5em \+ env\(safe-area-inset-top, 0px\)\)[^}]*scroll-padding-bottom:\s*calc\(6\.5em \+ env\(safe-area-inset-bottom, 0px\)\)/s);
  });

  it('does not introduce a global .field-row rule', () => {
    expect(css).not.toMatch(/^\.field-row\s*\{/m);
  });
});
