// Executes the built page's script against a minimal DOM stub.
//
// The engine tests prove the statutory arithmetic. This proves the page runs:
// every id it reaches for exists, render() completes, and the cells are filled.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const builtPath = join(root, 'docs/index.html');

// Rebuild every run so this can never pass against a stale bundle.
execFileSync(process.execPath, [join(root, 'build.js')], { cwd: root });
assert.ok(existsSync(builtPath), 'build did not produce docs/index.html');

const html = readFileSync(builtPath, 'utf8');

/* ---------- a DOM just large enough ---------- */

function makeNode(id = '') {
  return {
    id,
    tagName: '',
    children: [],
    style: {},
    _text: '',
    _html: '',
    className: '',
    value: '',
    checked: false,
    listeners: {},
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); if (v === '') this.children = []; },
    appendChild(child) { this.children.push(child); return child; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
  };
}

/** Seed from the real markup, so the defaults under test are the page's own. */
function buildDom(source) {
  const nodes = new Map();
  for (const [, id] of source.matchAll(/\sid="([^"]+)"/g)) {
    if (!nodes.has(id)) nodes.set(id, makeNode(id));
  }
  for (const [, attrs] of source.matchAll(/<input\b([^>]*)>/g)) {
    const id = /\sid="([^"]+)"/.exec(attrs)?.[1];
    if (!id) continue;
    const node = nodes.get(id);
    node.value = /\svalue="([^"]*)"/.exec(attrs)?.[1] ?? '';
    node.checked = /\schecked/.test(attrs);
  }
  for (const [, attrs, body] of source.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
    const id = /\sid="([^"]+)"/.exec(attrs)?.[1];
    if (!id) continue;
    const options = [...body.matchAll(/<option\s+value="([^"]*)"([^>]*)>/g)];
    const chosen = options.find((o) => /\bselected\b/.test(o[2])) ?? options[0];
    nodes.get(id).value = chosen ? chosen[1] : '';
  }
  return {
    nodes,
    document: {
      getElementById: (id) => nodes.get(id) ?? null,
      createElement: (tag) => {
        const n = makeNode();
        n.tagName = tag.toUpperCase();
        return n;
      },
    },
  };
}

function runPage() {
  const script = /<script>([\s\S]*)<\/script>/.exec(html);
  assert.ok(script, 'no <script> block found in the built page');
  const dom = buildDom(html);
  new Function('document', script[1])(dom.document);
  return dom;
}

/* ---------- the page as an artefact ---------- */

test('the built page is self-contained', () => {
  assert.ok(!/<script[^>]+\ssrc=/.test(html), 'external script tag found');
  assert.ok(!/<link[^>]+stylesheet/.test(html), 'external stylesheet found');
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(html), 'external URL found');
  assert.ok(!/^\s*(import|export)\s/m.test(html), 'module syntax survived the build');
});

test('every colour token is defined on bare :root', () => {
  const rootBlock = /:root\s*\{([\s\S]*?)\}/.exec(html)[1];
  const declared = new Set([...rootBlock.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set([...html.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]));
  const missing = [...used].filter((v) => !declared.has(v));
  assert.deepEqual(missing, [], `tokens used but never defined on :root: ${missing.join(', ')}`);
});

test('the explicit dark theme redefines the full colour set', () => {
  const bare = /:root\s*\{([\s\S]*?)\}/.exec(html)[1];
  const dark = /:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/.exec(html)[1];
  const colourTokens = (block) =>
    new Set([...block.matchAll(/(--[\w-]+)\s*:\s*(#|rgba)/g)].map((m) => m[1]));
  const missing = [...colourTokens(bare)].filter((t) => !colourTokens(dark).has(t));
  assert.deepEqual(missing, [], `dark theme never redefines: ${missing.join(', ')}`);
});

/* ---------- the page in motion ---------- */

test('the page renders without throwing', () => {
  const dom = runPage();
  assert.ok(dom.nodes.size > 25);
  assert.equal(dom.nodes.get('errorBox').innerHTML, '', 'defaults must not trip validation');
});

test('the clock reports the position from the page defaults', () => {
  const { nodes } = runPage();
  // ₹10L accepted 2026-04-10 on "Net 90", read on 2026-08-17.
  // s.15 caps the term at 45 days, so it fell due 2026-05-25 — 84 days ago.
  assert.equal(nodes.get('fDays').textContent, '84');
  assert.equal(nodes.get('tDue').textContent, '2026-05-25');
  assert.equal(nodes.get('tDueSub').textContent, 'day 45, not day 90');
  assert.equal(nodes.get('tierPill').textContent, 'micro enterprise');
  assert.equal(nodes.get('tRate').textContent, '16.50%');
  assert.match(nodes.get('fInterest').textContent, /^₹3[89],\d{3}$/);
});

test('the clock draws the voided part of the agreed term', () => {
  const { nodes } = runPage();
  const svg = nodes.get('clock').innerHTML;
  assert.match(svg, /<svg[^>]+viewBox=/);
  assert.match(svg, /aria-label=/);
  assert.match(svg, /45d void under s\.15/);
  assert.ok(svg.includes('var(--alarm)'), 'overdue segment should use the theme token');
  assert.ok(!/#[0-9a-fA-F]{6}/.test(svg), 'clock contains a hard-coded colour');
});

test('THE SEASONAL VERDICT: no 43B(h) leverage on an April invoice, and it explains why', () => {
  const { nodes } = runPage();
  // Payment expected 2026-11-30 — late, but before the 31 March year end.
  assert.equal(nodes.get('leverageVerdict').className, 'verdict is-warn');
  assert.match(nodes.get('leverageHeadline').innerHTML, /no s\.43B\(h\) leverage/);
  assert.match(nodes.get('leverageDetail').textContent, /matter of timing, not of terms/);
});

test('the calendar shows all twelve months and marks the ones that bite', () => {
  const { nodes } = runPage();
  const cells = nodes.get('calendar').children;
  assert.equal(cells.length, 12);
  const withLeverage = cells.filter((c) => c.className.includes('has-leverage'));
  // With this buyer's lateness held constant, August onwards crosses year end.
  assert.equal(withLeverage.length, 8);
  assert.match(nodes.get('calendarNote').textContent, /8 of 12 months/);
});

test('options and the interest schedule are populated', () => {
  const { nodes } = runPage();
  assert.ok(nodes.get('optionRows').children.length >= 3);
  const picks = nodes.get('optionRows').children.filter((r) => r.className === 'pick');
  assert.equal(picks.length, 1, 'exactly one option should be marked best');
  // 84 days overdue = two whole months plus a 24-day stub.
  assert.equal(nodes.get('scheduleRows').children.length, 3);
});

test('the draft letter is generated with no unresolved values', () => {
  const { nodes } = runPage();
  const letter = nodes.get('letter').textContent;
  assert.match(letter, /section 16, MSMED Act 2006/);
  assert.match(letter, /16\.50% per annum/);
  assert.match(letter, /Samadhaan/);
  assert.ok(!letter.includes('undefined'), 'letter contains undefined');
  assert.ok(!letter.includes('NaN'), 'letter contains NaN');
});

/* ---------- interaction ---------- */

test('a medium enterprise loses the statutory position, and the page says so', () => {
  const { nodes } = runPage();
  nodes.get('turnoverCr').value = '300';
  nodes.get('investmentCr').value = '60';
  nodes.get('controls').listeners.input[0]();

  assert.equal(nodes.get('tierPill').textContent, 'medium enterprise');
  assert.equal(nodes.get('leverageVerdict').className, 'verdict is-alarm');
  assert.match(nodes.get('leverageHeadline').innerHTML, /no statutory position/);
  assert.match(nodes.get('letter').textContent, /No statutory demand is available/);
  assert.equal(nodes.get('scheduleRows').children.length, 1);
});

test('dragging payment past year end turns the leverage on', () => {
  const { nodes } = runPage();
  nodes.get('expectedPaymentDate').value = '2027-06-30';
  nodes.get('controls').listeners.input[0]();

  assert.equal(nodes.get('leverageVerdict').className, 'verdict is-good');
  assert.match(nodes.get('leverageHeadline').innerHTML, /more painful for them than for you/);
  assert.match(nodes.get('leverageHeadline').innerHTML, /Stalling costs your buyer/);
  assert.match(nodes.get('leverageDetail').textContent, /2027-03-31/);
});

test('bad dates produce a clear message rather than nonsense', () => {
  const { nodes } = runPage();
  nodes.get('asOfDate').value = '2026-01-01'; // before acceptance
  nodes.get('controls').listeners.input[0]();
  assert.match(nodes.get('errorBox').innerHTML, /cannot fall before the goods were accepted/);
});

test('the copy control is wired', () => {
  const { nodes } = runPage();
  assert.ok(nodes.get('copyBtn').listeners.click?.length, 'copy button has no handler');
});
