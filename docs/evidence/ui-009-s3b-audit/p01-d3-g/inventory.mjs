import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [worktree, ...revisions] = process.argv.slice(2);
const require = createRequire(resolve(worktree, 'web/package.json'));
const { parseSync } = await import(require.resolve('rolldown/experimental'));
const git = (...args) => execFileSync('git', ['-C', worktree, ...args], { encoding: 'utf8' });
const inventories = revisions.map(revision => {
  const commit = git('rev-parse', revision).trim();
  const files = git('ls-tree', '-r', '--name-only', commit, '--', 'web/src').trim().split('\n')
    .filter(path => path.endsWith('.tsx'));
  const sources = [];
  for (const path of files) {
    const content = git('show', commit + ':' + path);
    const matches = [...content.matchAll(/\bcompact-button\b/g)].length;
    if (!matches) continue;
    const parsed = parseSync(path, content, { lang: 'tsx' });
    if (parsed.errors.length) throw new Error('Could not parse ' + path);
    const sites = [];
    function visit(node) {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'JSXOpeningElement') {
        const attribute = node.attributes.find(x => x.type === 'JSXAttribute' && x.name.name === 'className'
          && /\bcompact-button\b/.test(content.slice(x.start, x.end)));
        if (attribute) sites.push({
          line: content.slice(0, node.start).split('\n').length,
          tag: content.slice(node.name.start, node.name.end),
          className: content.slice(attribute.start, attribute.end).replace(/\s+/g, ' '),
        });
      }
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(visit);
        else if (value && typeof value === 'object') visit(value);
      }
    }
    visit(parsed.program);
    sources.push({ path, mentions: matches, sites });
  }
  return { commit, files: sources.length, mentions: sources.reduce((n, x) => n + x.mentions, 0),
    uniqueJsxSites: sources.reduce((n, x) => n + x.sites.length, 0), sources };
});
console.log(JSON.stringify(inventories, null, 2));
