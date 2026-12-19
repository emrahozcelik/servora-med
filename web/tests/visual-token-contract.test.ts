import { globSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

import { theme } from 'antd';
import { parse } from 'postcss';
import { describe, expect, it } from 'vitest';

import { servoraAntTheme } from '../src/ui/antd/servora-ant-theme';
import {
  SERVORA_REQUIRED_CSS_VARIABLES,
  SERVORA_SEMANTIC_STATES,
  servoraSemanticColorPairs,
  servoraVisualTokens,
} from '../src/ui/servora-visual-tokens';

const stylesPath = resolve(process.cwd(), 'src/styles.css');
const stylesCss = readFileSync(stylesPath, 'utf8');

// Strip block comments so commented tokens are not counted as declarations.
function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Count real `:root {` rule openings (no CSS parser dependency).
 * Matches `:root{` / `:root {` only — not class names containing "root".
 */
function countRootRuleOpenings(css: string): number {
  return [...stripCssComments(css).matchAll(/(?:^|[^:\w-]):root\s*\{/g)].length;
}

/**
 * Collect custom-property *declarations* (`--token: value;`) across the full sheet.
 * Does not match `var(--token)` usages (no colon after the variable name).
 */
function declarationsForVariable(css: string, variable: string): string[] {
  const escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Boundary: not a longer custom property name (e.g. --ink vs --ink-soft).
  const pattern = new RegExp(`(?:^|[^\\w-])${escaped}\\s*:\\s*([^;]+);`, 'gm');
  const values: string[] = [];
  for (const match of stripCssComments(css).matchAll(pattern)) {
    values.push(match[1]!.trim());
  }
  return values;
}

function channelToLinear(channel: number) {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string) {
  const channels = hex
    .replace('#', '')
    .match(/.{2}/g)
    ?.map((channel) => Number.parseInt(channel, 16));
  if (!channels || channels.length !== 3) {
    throw new Error(`Expected a six-digit hexadecimal color, received ${hex}`);
  }
  const [red, green, blue] = channels.map(channelToLinear);
  return (0.2126 * red) + (0.7152 * green) + (0.0722 * blue);
}

function contrastRatio(foreground: string, background: string) {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Servora visual token contract', () => {
  it('keeps exactly one :root rule in styles.css', () => {
    expect(countRootRuleOpenings(stylesCss)).toBe(1);
  });

  it('declares each required CSS custom property in the full stylesheet', () => {
    const colorVariables = new Set(Object.values(servoraVisualTokens.color).map((t) => t.cssVariable));
    for (const variable of SERVORA_REQUIRED_CSS_VARIABLES) {
      const values = declarationsForVariable(stylesCss, variable);
      if (colorVariables.has(variable)) {
        expect(values, variable).toHaveLength(1);
        expect(values[0], variable).toBeTruthy();
      } else {
        expect(values, variable).toHaveLength(1);
        expect(values[0], variable).toBeTruthy();
      }
    }
  });

  it('does not treat var(--token) usages as custom-property declarations', () => {
    // Foundation uses var(--ink) / var(--paper) / var(--focus) etc.; those must not
    // inflate declaration counts (only `--token: value;` counts).
    expect(stylesCss).toMatch(/var\(--ink\)/);
    expect(stylesCss).toMatch(/var\(--paper\)/);
    expect(stylesCss).toMatch(/var\(--focus\)/);
    expect(declarationsForVariable(stylesCss, '--ink')).toHaveLength(1);
    expect(declarationsForVariable(stylesCss, '--paper')).toHaveLength(1);
    expect(declarationsForVariable(stylesCss, '--focus')).toHaveLength(1);
    const varInkCount = (stylesCss.match(/var\(--ink\)/g) ?? []).length;
    expect(varInkCount).toBeGreaterThan(1);
  });

  it('keeps CSS :root block values aligned with the TypeScript token contract', () => {
    const { color, control, elevation } = servoraVisualTokens;
    const expected: Array<[string, string]> = [
      // Every color token must be declared once with its canonical value.
      ...Object.values(color).map((token): [string, string] => [token.cssVariable, token.cssValue]),
      ['--control-height', control.heightCss],
      ['--focus-width', control.focusWidthCss],
      ['--radius-control', control.radiusControlCss],
      ['--radius-button', control.radiusButtonCss],
      ['--radius-raised', control.radiusRaisedCss],
      ['--radius-chip', control.radiusChipCss],
      ['--shadow-card', elevation.card],
      ['--shadow-raised', elevation.raised],
      ['--shadow-overlay', elevation.overlay],
      ['--shadow-drawer', elevation.drawer],
    ];

    for (const [variable, value] of expected) {
      const allValues = declarationsForVariable(stylesCss, variable);
      expect(allValues, variable).toHaveLength(1);
      expect(allValues[0], variable).toBe(value);
    }
  });

  it('wires foundation body and focus contracts to semantic tokens', () => {
    expect(stylesCss).toMatch(/body\s*\{[^}]*color:\s*var\(--ink\)/s);
    expect(stylesCss).toMatch(/body\s*\{[^}]*background:\s*var\(--paper\)/s);
    expect(stylesCss).toMatch(
      /button,\s*input\s*\{[^}]*min-height:\s*var\(--control-height\)/s,
    );
    expect(stylesCss).toMatch(
      /:focus-visible\s*\{[^}]*outline:\s*var\(--focus-width\)\s+solid\s+var\(--focus\)/s,
    );
    expect(stylesCss).toMatch(
      /:focus-visible\s*\{[^}]*outline-offset:\s*3px/s,
    );
  });

  it('bridges Ant theme tokens from the shared contract without hardcodes in theme source', () => {
    const themeSource = readFileSync(
      resolve(process.cwd(), 'src/ui/antd/servora-ant-theme.ts'),
      'utf8',
    );
    expect(themeSource).toContain("from '../servora-visual-tokens'");
    expect(themeSource).not.toMatch(/#[0-9A-Fa-f]{6}/);

    const { color, control, elevation, typography } = servoraVisualTokens;
    const token = servoraAntTheme.token!;

    expect(token.colorPrimary).toBe(color.accent.antValue);
    expect(token.colorText).toBe(color.ink.antValue);
    expect(token.colorTextSecondary).toBe(color.muted.antValue);
    expect(token.colorBgContainer).toBe(color.paper.antValue);
    expect(token.colorBgBase).toBe(color.paper.antValue);
    expect(token.colorBgLayout).toBe(color.canvas.antValue);
    expect(token.colorBorder).toBe(color.rule.antValue);
    expect(token.colorError).toBe(color.error.antValue);
    expect(token.colorWarning).toBe(color.warning.antValue);
    expect(token.colorSuccess).toBe(color.success.antValue);
    expect(token.colorInfo).toBe(color.information.antValue);
    expect(token.controlOutline).toBe(color.focus.antValue);
    expect(token.controlHeight).toBe(control.heightPx);
    expect(token.borderRadius).toBe(control.radiusPx);
    expect(token.controlOutlineWidth).toBe(control.focusWidthPx);
    expect(token.boxShadow).toBe(elevation.raised);
    expect(token.fontFamily).toBe(typography.fontFamily);
    expect(token.fontSize).toBe(typography.bodySizePx);
    expect(token.motion).toBe(true);
    // ActivityTimeline's tone marker fills the Ant dot node (24px).
    expect(servoraAntTheme.components?.Timeline?.dotSize).toBe(24);

    const resolved = theme.getDesignToken(servoraAntTheme);
    expect(resolved.colorPrimary.toUpperCase()).toBe(color.accent.antValue);
    expect(resolved.controlHeight).toBe(44);
    expect(resolved.borderRadius).toBe(10);
  });

  it('keeps semantic state vocabulary closed', () => {
    expect([...SERVORA_SEMANTIC_STATES].sort()).toEqual(
      ['error', 'information', 'success', 'warning'].sort(),
    );
    for (const state of SERVORA_SEMANTIC_STATES) {
      expect(servoraSemanticColorPairs[state].foreground.antValue).toMatch(/^#[0-9A-F]{6}$/i);
      expect(servoraSemanticColorPairs[state].soft.antValue).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });

  it.each([
    ['ink/paper', servoraVisualTokens.color.ink.antValue, servoraVisualTokens.color.paper.antValue, 4.5],
    ['muted/paper', servoraVisualTokens.color.muted.antValue, servoraVisualTokens.color.paper.antValue, 4.5],
    ['accent/paper', servoraVisualTokens.color.accent.antValue, servoraVisualTokens.color.paper.antValue, 4.5],
    ['error/paper', servoraVisualTokens.color.error.antValue, servoraVisualTokens.color.paper.antValue, 4.5],
    ['warning pair', servoraVisualTokens.color.warning.antValue, servoraVisualTokens.color.warningSoft.antValue, 4.5],
    ['success pair', servoraVisualTokens.color.success.antValue, servoraVisualTokens.color.successSoft.antValue, 4.5],
    ['information pair', servoraVisualTokens.color.information.antValue, servoraVisualTokens.color.informationSoft.antValue, 4.5],
    ['paper/accent', servoraVisualTokens.color.paper.antValue, servoraVisualTokens.color.accent.antValue, 4.5],
    ['focus/paper', servoraVisualTokens.color.focus.antValue, servoraVisualTokens.color.paper.antValue, 3.0],
    ['focus/canvas', servoraVisualTokens.color.focus.antValue, servoraVisualTokens.color.canvas.antValue, 3.0],
  ] as const)('contrast %s meets WCAG threshold', (_label, foreground, background, minimum) => {
    expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(minimum);
  });
});

// Inherited locals cross sibling CSS rules. Keep the known DOM relationships
// explicit so a declaration on one component cannot mask another's typo.
const inheritedFrom = new Map([
  ['.staff-columns', '.staff-results'],
  ['.staff-results .people-list-card', '.staff-results'],
  ['.conversation-row', '.messaging-sidebar'],
  ['.conversation-actions', '.messaging-sidebar'],
  ['.wheel-column', '.wheel-sheet'],
  ['.wheel-column-item', '.wheel-sheet'],
  ['.wheel-column-scroller', '.wheel-sheet'],
  ['.wheel-column-highlight', '.wheel-sheet'],
  ['.wheel-column-fade', '.wheel-sheet'],
  ['.wheel-sheet[data-text-scaled=\'true\']', '.wheel-sheet'],
]);

function unresolvedVariables(files: Map<string, string>): string[] {
  const globals = new Set<string>();
  const issues: string[] = [];
  const sheets = [...files].map(([from, css]) => parse(css, { from }));

  for (const sheet of sheets) {
    sheet.walkDecls(/^--/, decl => {
      if (decl.parent?.type === 'rule' && decl.parent.selector === ':root' && decl.parent.parent === sheet) {
        globals.add(decl.prop);
      }
    });
  }
  for (const sheet of sheets) {
    const locals = new Map<string, Set<string>>();
    sheet.walkDecls(/^--/, decl => {
      // A breakpoint-only override cannot supply a default outside that rule.
      if (decl.parent?.type !== 'rule' || decl.parent.parent !== sheet) return;
      for (const selector of decl.parent.selectors) {
        if (!locals.has(selector)) locals.set(selector, new Set());
        locals.get(selector)!.add(decl.prop);
      }
    });
    sheet.walkDecls(decl => {
      // Runtime values (chart ratios, measured shell/editor heights) have
      // fallbacks. Skip only the outer reference, still check nested var().
      const value = decl.value.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');
      for (const [, name] of value.matchAll(/\bvar\(\s*(--[\w-]+)\s*\)/gi)) {
        if (globals.has(name)) continue;
        if (decl.parent?.type === 'rule' && decl.parent.nodes.some(node =>
          node.type === 'decl' && node.prop === name && node !== decl
        )) continue;
        if (decl.parent?.type === 'rule' && decl.parent.selectors.every(selector =>
          locals.get(selector)?.has(name) || locals.get(inheritedFrom.get(selector) ?? '')?.has(name)
        )) continue;
        issues.push(relative(process.cwd(), decl.source!.input.file!) + ':' + decl.source!.start!.line + ' ' + name);
      }
    });
  }
  return issues;
}

describe('CSS variable usage', () => {
  it('resolves fallback-free references in every source stylesheet', () => {
    const files = globSync('src/**/*.css').sort();
    expect(files).toContain('src/styles.css');
    expect(unresolvedVariables(new Map(files.map(file => [file, readFileSync(file, 'utf8')])))).toEqual([]);
  });

  it('distinguishes global, local and runtime values from unbound references', () => {
    const files = new Map([
      ['base.css', ':root { --ink: black; } .other { --local: 1px; }'],
      ['sample.css', [
        '.a { --local: red; color: var(--local); width: var(--ratio, 0); }',
        '.b { color: var(--optional, var(--ink)); content: "var(--literal)"; /* var(--ignored) */ }',
        '.c { color: var(--optional, var( --typo )); }',
        '.d { color: var(--local); }',
        '.e { width: var(--ratio); }',
        '@media (width > 40rem) { .f { --wide: 2rem; gap: var(--wide); } }',
        '.f { padding: var(--wide); }',
      ].join('\n')],
    ]);
    expect(unresolvedVariables(files)).toEqual([
      'sample.css:3 --typo', 'sample.css:4 --local', 'sample.css:5 --ratio', 'sample.css:7 --wide',
    ]);
  });
});
