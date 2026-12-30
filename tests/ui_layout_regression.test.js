const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function lum(hex) {
  let clean = hex.replace('#', '');
  if (clean.length === 3) clean = clean.split('').map((c) => c + c).join('');
  const rgb = [0, 2, 4]
    .map((i) => parseInt(clean.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrast(a, b) {
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test('retro, midnight, and daylight themes maintain WCAG contrast for type-text and borders', () => {
  const themesCss = read('src/styles/themes.css');
  const typeCss = read('src/styles/type-colors.css');
  const typeNames = [...typeCss.matchAll(/--type-([a-z]+)-text:\s*#[0-9a-fA-F]{6}/g)].map((m) => m[1]);
  assert.equal(typeNames.length, 18);

  for (const theme of ['retro', 'midnight', 'daylight']) {
    const marker = `html[data-theme="${theme}"]`;
    const start = themesCss.indexOf(marker);
    assert.ok(start >= 0, `Missing theme block: ${theme}`);
    const blockStart = themesCss.indexOf('{', start);
    const blockEnd = themesCss.indexOf('}', blockStart);
    const block = themesCss.slice(blockStart, blockEnd);
    const tokens = Object.fromEntries(
      [...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]])
    );

    for (const bg of ['bg', 'panel', 'panel2']) {
      assert.ok(
        contrast(tokens.line2, tokens[bg]) >= 3,
        `${theme} --line2 contrast on --${bg} must be >= 3:1`
      );
      for (const ty of typeNames) {
        const key = `type-${ty}-text`;
        assert.ok(tokens[key], `${theme} must define --${key}`);
        assert.ok(
          contrast(tokens[key], tokens[bg]) >= 4.5,
          `${theme} --${key} (${tokens[key]}) on --${bg} (${tokens[bg]}) must be >= 4.5:1`
        );
      }
    }
  }
});

test('Inspector keeps primary draft action, stats, and typing ahead of scouting roles and evidence', () => {
  const src = read('src/components/Inspector.svelte');
  const order = [
    'id="draftSelected"',
    'class="score-strip"',
    'class="takeaway-box"',
    'Stats, speed &amp; abilities',
    '<TypingCoverage',
    'class="detail-grid"',
    'aria-label="Scouting roles"',
    'data-evidence-panel',
  ].map((needle) => src.indexOf(needle));

  order.forEach((idx, i) => assert.ok(idx >= 0, `Missing Inspector section #${i}`));
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i - 1] < order[i], `Inspector section #${i - 1} must precede #${i}`);
  }
  assert.doesNotMatch(src, /<div class="k">Points<\/div>/, 'Avoid duplicate Points cell in detail-grid');
});

test('Header makes coach scouting collapsible and auto-collapsed when draft completes', () => {
  const src = read('src/components/Header.svelte');
  assert.match(src, /const scoutingExpanded = \$derived\(scoutingOpenOverride \?\? !done\);/);
  assert.match(src, /aria-expanded=\{scoutingExpanded\}/);
  assert.match(src, /aria-controls="scoutingGrid"/);
  assert.match(src, /class:scouting-collapsed=\{!scoutingExpanded\}/);
});

test('PoolTable gives Pts and Score adequate tabular column widths and hides redundant species repeats', () => {
  const table = read('src/components/PoolTable.svelte');
  const css = read('src/styles/app.css');
  assert.match(table, /cols\.cost && '58px'/);
  assert.match(table, /cols\.score && '58px'/);
  assert.match(table, /class="num-col-head"/);
  assert.match(table, /\{#if r\.n !== r\.s\}/);
  assert.match(css, /\.cost\s*\{[^}]*text-align:\s*right;/);
  assert.match(css, /\.score\s*\{[^}]*text-align:\s*right;/);
  assert.match(css, /\.draft-header:not\(\.in-draft\) \.metric:nth-child\(3\)/);
});
