/* CodeSpare diff 引擎测试：node tools/test-diff.js */
'use strict';

const assert = require('assert');
const D = require('../js/diff.js');

let passed = 0;

function test(name, fn) {
  fn();
  passed++;
  console.log('  ✓ ' + name);
}

function applyOps(ops, a, b) {
  const rebuilt = [];
  let ai = 0;
  let bi = 0;
  for (const op of ops) {
    if (op.type === 'equal') {
      assert.strictEqual(op.a, ai, 'equal op must advance a in order');
      assert.strictEqual(op.b, bi, 'equal op must advance b in order');
      rebuilt.push(b[op.b]);
      ai++;
      bi++;
    } else if (op.type === 'delete') {
      assert.strictEqual(op.a, ai, 'delete op must advance a in order');
      ai++;
    } else if (op.type === 'insert') {
      assert.strictEqual(op.b, bi, 'insert op must advance b in order');
      rebuilt.push(b[op.b]);
      bi++;
    } else {
      throw new Error('unknown op type: ' + op.type);
    }
  }
  assert.strictEqual(ai, a.length, 'all a elements consumed');
  assert.strictEqual(bi, b.length, 'all b elements consumed');
  return rebuilt;
}

function lcsLength(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1] + 1
        : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

function equalCount(ops) {
  return ops.filter((op) => op.type === 'equal').length;
}

function typesOf(ops) {
  return ops.map((op) => op.type[0]).join('');
}

/* ------------------------------------------------------------------ */

console.log('diff core tests');

test('identical sequences produce only equal ops', () => {
  const a = ['a', 'b', 'c'];
  const ops = D.diff(a, a.slice());
  assert.strictEqual(typesOf(ops), 'eee');
  assert.strictEqual(equalCount(ops), 3);
});

test('single replacement is delete + insert', () => {
  const a = ['a', 'b', 'c'];
  const b = ['a', 'x', 'c'];
  const ops = D.diff(a, b);
  assert.strictEqual(typesOf(ops), 'edie');
  assert.deepStrictEqual(applyOps(ops, a, b), b);
});

test('pure insertion at the end', () => {
  const a = ['a', 'b'];
  const b = ['a', 'b', 'c', 'd'];
  const ops = D.diff(a, b);
  assert.strictEqual(typesOf(ops), 'eeii');
  assert.deepStrictEqual(applyOps(ops, a, b), b);
});

test('pure deletion at the start', () => {
  const a = ['a', 'b', 'c'];
  const b = ['b', 'c'];
  const ops = D.diff(a, b);
  assert.strictEqual(typesOf(ops), 'dee');
  assert.deepStrictEqual(applyOps(ops, a, b), b);
});

test('empty left side', () => {
  const ops = D.diff([], ['x', 'y']);
  assert.strictEqual(typesOf(ops), 'ii');
  assert.deepStrictEqual(applyOps(ops, [], ['x', 'y']), ['x', 'y']);
});

test('empty right side', () => {
  const ops = D.diff(['x', 'y'], []);
  assert.strictEqual(typesOf(ops), 'dd');
  assert.deepStrictEqual(applyOps(ops, ['x', 'y'], []), ['x', 'y'].slice(0, 0));
});

test('custom equality (case-insensitive)', () => {
  const ops = D.diff(['Hello', 'World'], ['hello', 'world'], (x, y) => x.toLowerCase() === y.toLowerCase());
  assert.strictEqual(typesOf(ops), 'ee');
});

test('random sequences: valid script and minimal edit distance', () => {
  const alphabet = ['a', 'b', 'c'];
  const pick = () => alphabet[Math.floor(Math.random() * alphabet.length)];
  const make = (n) => Array.from({ length: n }, pick);

  for (let round = 0; round < 600; round++) {
    const a = make(Math.floor(Math.random() * 13));
    const b = make(Math.floor(Math.random() * 13));
    const ops = D.diff(a, b);

    assert.deepStrictEqual(applyOps(ops, a, b), b, 'reconstruction failed for ' + JSON.stringify([a, b]));

    const expected = lcsLength(a, b);
    assert.strictEqual(
      equalCount(ops),
      expected,
      'not minimal for ' + JSON.stringify({ a, b, got: equalCount(ops), expected })
    );
  }
});

test('random sequences with custom equality stay minimal', () => {
  const pick = () => ['A', 'a', 'B', 'b', ' C ', 'c'][Math.floor(Math.random() * 6)];
  const make = (n) => Array.from({ length: n }, pick);
  const eq = (x, y) => x.trim().toLowerCase() === y.trim().toLowerCase();

  for (let round = 0; round < 300; round++) {
    const a = make(Math.floor(Math.random() * 11));
    const b = make(Math.floor(Math.random() * 11));
    const ops = D.diff(a, b, eq);
    const norm = (arr) => arr.map((s) => s.trim().toLowerCase());
    const expected = lcsLength(norm(a), norm(b));
    assert.strictEqual(equalCount(ops), expected, 'custom equality not minimal');
    assert.deepStrictEqual(applyOps(ops, a, b), b);
  }
});

test('word diff marks changed tokens', () => {
  const result = D.diffWords('const total = price * count;', 'const total = price * quantity;');
  assert.ok(result.marked, 'should be marked');
  assert.ok(result.aHtml.includes('<span class="w-del">count</span>'), result.aHtml);
  assert.ok(result.bHtml.includes('<span class="w-ins">quantity</span>'), result.bHtml);
  assert.ok(result.aHtml.includes('const') && result.bHtml.includes('const'));
});

test('word diff escapes html', () => {
  const result = D.diffWords('<script>alert(1)</script>', '<script>alert(2)</script>');
  assert.ok(!result.aHtml.includes('<script>'), 'raw tag must be escaped');
  assert.ok(result.aHtml.includes('&lt;'));
});

test('word diff falls back to plain html for very different lines', () => {
  const a = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const b = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const result = D.diffWords(a, b);
  assert.strictEqual(result.marked, false);
  assert.strictEqual(result.aHtml, a);
});

test('blocks group changes and pairing data', () => {
  const a = ['a', 'b', 'c'];
  const b = ['a', 'x', 'y', 'c'];
  const blocks = D.buildBlocks(D.diff(a, b));
  assert.strictEqual(blocks.length, 3);
  assert.strictEqual(blocks[0].kind, 'equal');
  assert.strictEqual(blocks[1].kind, 'change');
  assert.strictEqual(blocks[1].dels.length, 1);
  assert.strictEqual(blocks[1].inss.length, 2);
});

test('unified patch output matches expected diff', () => {
  const a = ['alpha', 'beta', 'gamma'];
  const b = ['alpha', 'delta', 'gamma', 'omega'];
  const patch = D.toUnifiedPatch(D.diff(a, b), a, b, 'old.txt', 'new.txt', 3);
  const expected = [
    '--- a/old.txt',
    '+++ b/old.txt',
    '@@ -1,3 +1,4 @@',
    ' alpha',
    '-beta',
    '+delta',
    ' gamma',
    '+omega',
    ''
  ].join('\n');
  assert.strictEqual(patch, expected);
});

test('patch header path is sanitized and identical on both sides', () => {
  const patch = D.toUnifiedPatch(D.diff(['a'], ['b']), ['a'], ['b'], 'C:\\work dir\\old file.js', 'new file.js');
  assert.ok(patch.startsWith('--- a/old-file.js\n+++ b/old-file.js\n'), patch);
});

test('unified patch uses zero-length hunk bounds correctly', () => {
  const a = [];
  const b = ['one', 'two'];
  const patch = D.toUnifiedPatch(D.diff(a, b), a, b, 'a.txt', 'b.txt');
  assert.ok(patch.includes('@@ -0,0 +1,2 @@'), patch);
});

test('patch marks a missing trailing newline', () => {
  const a = ['one', 'two'];
  const b = ['one', 'three'];
  const patch = D.toUnifiedPatch(D.diff(a, b), a, b, 'f.txt', 'f.txt', 3, false, false);
  assert.ok(patch.includes('-two\n\\ No newline at end of file\n'), patch);
  assert.ok(patch.includes('+three\n\\ No newline at end of file\n'), patch);
});

test('large input remains fast and valid', () => {
  const base = Array.from({ length: 3000 }, (_, i) => 'line ' + i);
  const changed = base.slice();
  for (let i = 0; i < 3000; i += 37) changed[i] = 'changed ' + i;
  changed.splice(1500, 0, 'inserted line');

  const started = Date.now();
  const ops = D.diff(base, changed);
  const elapsed = Date.now() - started;

  assert.strictEqual(applyOps(ops, base, changed).length, changed.length);
  assert.ok(elapsed < 2000, 'took ' + elapsed + 'ms');
});

test('extreme input falls back but stays consistent', () => {
  const a = Array.from({ length: 3000 }, (_, i) => 'a' + i);
  const b = Array.from({ length: 3000 }, (_, i) => 'b' + i);
  const ops = D.diff(a, b);
  assert.deepStrictEqual(applyOps(ops, a, b), b);
  assert.strictEqual(equalCount(ops), 0);
});

console.log('\n' + passed + ' tests passed.');
