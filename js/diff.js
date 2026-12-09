/*!
 * CodeSpare · diff core
 * 纯前端差异引擎：Myers O(ND) 行级 diff、词级行内 diff、块划分、统一补丁生成。
 * 既可作为普通 <script> 加载（window.DiffCore），也可在 Node 中 require() 使用。
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DiffCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 编辑距离上限：超过后降级为「整块删除 + 整块新增」，避免极端输入吃满内存。
  var MAX_EDIT_DISTANCE = 2500;

  var HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return HTML_ESCAPES[ch];
    });
  }

  /**
   * Myers 差分（带 trace 回溯）。返回相对下标的操作序列：
   *   { type: 'equal',  a, b }
   *   { type: 'delete', a }
   *   { type: 'insert', b }
   */
  function myers(a, b, eq) {
    var n = a.length;
    var m = b.length;
    var i;

    if (n === 0 && m === 0) return [];
    if (n === 0) {
      var onlyIns = [];
      for (i = 0; i < m; i++) onlyIns.push({ type: 'insert', b: i });
      return onlyIns;
    }
    if (m === 0) {
      var onlyDel = [];
      for (i = 0; i < n; i++) onlyDel.push({ type: 'delete', a: i });
      return onlyDel;
    }

    var max = n + m;
    var offset = max + 2;
    var v = new Int32Array(2 * max + 5);
    var trace = [];
    var limit = Math.min(max, MAX_EDIT_DISTANCE);
    var found = -1;
    var d;
    var k;

    for (d = 0; d <= limit; d++) {
      // 保存第 d 步开始前的 V（含两侧填充，回溯时可直接按对角线取用）。
      trace.push(v.slice(offset - d - 2, offset + d + 3));
      for (k = -d; k <= d; k += 2) {
        var x;
        if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
          x = v[offset + k + 1];
        } else {
          x = v[offset + k - 1] + 1;
        }
        var y = x - k;
        while (x < n && y < m && eq(a[x], b[y])) {
          x++;
          y++;
        }
        v[offset + k] = x;
        if (x >= n && y >= m) {
          found = d;
          break;
        }
      }
      if (found >= 0) break;
    }

    // 降级路径：仍然给出合法（但非最优）的差异结果。
    if (found < 0) {
      var fallback = [];
      for (i = 0; i < n; i++) fallback.push({ type: 'delete', a: i });
      for (i = 0; i < m; i++) fallback.push({ type: 'insert', b: i });
      return fallback;
    }

    var rev = [];
    var bx = n;
    var by = m;
    for (var step = found; step >= 0; step--) {
      var snap = trace[step];
      var base = step + 2;
      var get = function (diag) { return snap[diag + base]; };

      var curK = bx - by;
      var prevK;
      if (curK === -step || (curK !== step && get(curK - 1) < get(curK + 1))) {
        prevK = curK + 1;
      } else {
        prevK = curK - 1;
      }
      var prevX = get(prevK);
      var prevY = prevX - prevK;

      while (bx > prevX && by > prevY) {
        rev.push({ type: 'equal', a: bx - 1, b: by - 1 });
        bx--;
        by--;
      }
      if (step > 0) {
        if (bx === prevX) rev.push({ type: 'insert', b: by - 1 });
        else rev.push({ type: 'delete', a: bx - 1 });
      }
      bx = prevX;
      by = prevY;
    }
    rev.reverse();
    return rev;
  }

  /**
   * 序列差分入口：先剥离公共前后缀，再对中段做 Myers。
   * @param {Array} a
   * @param {Array} b
   * @param {Function} [eq] 自定义相等判断
   */
  function diff(a, b, eq) {
    if (typeof eq !== 'function') {
      eq = function (x, y) { return x === y; };
    }

    var n = a.length;
    var m = b.length;
    var ops = [];
    var i;

    var start = 0;
    while (start < n && start < m && eq(a[start], b[start])) start++;

    var endA = n;
    var endB = m;
    while (endA > start && endB > start && eq(a[endA - 1], b[endB - 1])) {
      endA--;
      endB--;
    }

    for (i = 0; i < start; i++) ops.push({ type: 'equal', a: i, b: i });

    var middle = myers(a.slice(start, endA), b.slice(start, endB), eq);
    for (i = 0; i < middle.length; i++) {
      var op = middle[i];
      ops.push({
        type: op.type,
        a: op.a === undefined ? null : op.a + start,
        b: op.b === undefined ? null : op.b + start
      });
    }

    for (i = 0; i < m - endB; i++) {
      ops.push({ type: 'equal', a: endA + i, b: endB + i });
    }
    return ops;
  }

  /**
   * 行内分词：空白、单个汉字、连续字母/数字/下划线、连续标点。
   * 汉字单独成词，保证中文注释也能做字符级高亮。
   */
  function tokenize(line) {
    return line.match(/\s+|[\u3400-\u9fff]|[\p{L}\p{N}_$]+|[^\p{L}\p{N}_$\s]+/gu) || [];
  }

  /**
   * 行内词差分，返回两边可直接插入 DOM 的 HTML 片段。
   * @returns {{aHtml: string, bHtml: string, marked: boolean}}
   */
  function diffWords(aLine, bLine) {
    var plain = {
      aHtml: escapeHtml(aLine),
      bHtml: escapeHtml(bLine),
      marked: false
    };

    if (aLine.length > 800 || bLine.length > 800) return plain;

    var a = tokenize(aLine);
    var b = tokenize(bLine);
    if (!a.length || !b.length) return plain;

    var ops = diff(a, b);
    var changed = 0;
    var i;
    for (i = 0; i < ops.length; i++) {
      if (ops[i].type !== 'equal') changed++;
    }
    // 两行几乎完全不同时，行内高亮只会变成噪音，直接整行高亮。
    if (changed / Math.max(1, ops.length) > 0.75) return plain;

    var outA = [];
    var outB = [];
    for (i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (op.type === 'equal') {
        outA.push(escapeHtml(a[op.a]));
        outB.push(escapeHtml(b[op.b]));
      } else if (op.type === 'delete') {
        outA.push('<span class="w-del">' + escapeHtml(a[op.a]) + '</span>');
      } else {
        outB.push('<span class="w-ins">' + escapeHtml(b[op.b]) + '</span>');
      }
    }
    return { aHtml: outA.join(''), bHtml: outB.join(''), marked: true };
  }

  /**
   * 把线性操作序列整理为「相同块 / 变更块」。
   * 变更块内删除行与新增行分别聚合，便于并排视图逐行配对。
   */
  function buildBlocks(ops) {
    var blocks = [];
    var i = 0;
    while (i < ops.length) {
      if (ops[i].type === 'equal') {
        var same = [];
        while (i < ops.length && ops[i].type === 'equal') same.push(ops[i++]);
        blocks.push({ kind: 'equal', items: same });
      } else {
        var dels = [];
        var inss = [];
        while (i < ops.length && ops[i].type !== 'equal') {
          if (ops[i].type === 'delete') dels.push(ops[i]);
          else inss.push(ops[i]);
          i++;
        }
        blocks.push({ kind: 'change', dels: dels, inss: inss });
      }
    }
    return blocks;
  }

  function padCount(start, count) {
    // 统一 diff 规范：块长为 0 时，行号指向前一行（可为 0）。
    return count === 0 ? start - 1 : start;
  }

  // 补丁头里的路径必须是干净的 basename，且两侧同名，
  // 否则 git 会把不同的名字当成「重命名」而拒绝应用。
  function patchPath(name) {
    var base = String(name || '').split(/[\\/]/).pop();
    base = base.replace(/[\s"'`]+/g, '-').replace(/^[-.]+/, '');
    return base || 'file.txt';
  }

  /**
   * 生成统一 diff 补丁文本（git apply / patch 可识别）。
   * aFinalNewline / bFinalNewline 用于补上「文件末尾无换行」标记。
   */
  function toUnifiedPatch(ops, aLines, bLines, nameA, nameB, context, aFinalNewline, bFinalNewline) {
    if (context == null) context = 3;
    if (aFinalNewline == null) aFinalNewline = true;
    if (bFinalNewline == null) bFinalNewline = true;
    if (!ops || !ops.length) return '';

    var n = ops.length;
    var path = patchPath(nameA || nameB);
    var prefixA = new Int32Array(n + 1);
    var prefixB = new Int32Array(n + 1);
    var i;

    for (i = 0; i < n; i++) {
      var op = ops[i];
      prefixA[i + 1] = prefixA[i] + (op.type !== 'insert' ? 1 : 0);
      prefixB[i + 1] = prefixB[i] + (op.type !== 'delete' ? 1 : 0);
    }

    var changedIndexes = [];
    for (i = 0; i < n; i++) {
      if (ops[i].type !== 'equal') changedIndexes.push(i);
    }
    if (!changedIndexes.length) return '';

    var ranges = [];
    var start = Math.max(0, changedIndexes[0] - context);
    var end = Math.min(n - 1, changedIndexes[0] + context);
    var c;
    for (c = 1; c < changedIndexes.length; c++) {
      var cs = Math.max(0, changedIndexes[c] - context);
      var ce = Math.min(n - 1, changedIndexes[c] + context);
      if (cs <= end + 1) {
        if (ce > end) end = ce;
      } else {
        ranges.push([start, end]);
        start = cs;
        end = ce;
      }
    }
    ranges.push([start, end]);

    var lines = [];
    lines.push('--- a/' + path);
    lines.push('+++ b/' + path);

    for (c = 0; c < ranges.length; c++) {
      var range = ranges[c];
      var aStart = padCount(prefixA[range[0]] + 1, prefixA[range[1] + 1] - prefixA[range[0]]);
      var bStart = padCount(prefixB[range[0]] + 1, prefixB[range[1] + 1] - prefixB[range[0]]);
      var aCount = prefixA[range[1] + 1] - prefixA[range[0]];
      var bCount = prefixB[range[1] + 1] - prefixB[range[0]];

      lines.push('@@ -' + aStart + ',' + aCount + ' +' + bStart + ',' + bCount + ' @@');
      for (i = range[0]; i <= range[1]; i++) {
        var cur = ops[i];
        var aLast = cur.a === aLines.length - 1;
        var bLast = cur.b === bLines.length - 1;

        if (cur.type === 'equal') {
          lines.push(' ' + (aLines[cur.a] == null ? '' : aLines[cur.a]));
          if (aLast && bLast && !aFinalNewline && !bFinalNewline) {
            lines.push('\\ No newline at end of file');
          }
        } else if (cur.type === 'delete') {
          lines.push('-' + (aLines[cur.a] == null ? '' : aLines[cur.a]));
          if (aLast && !aFinalNewline) lines.push('\\ No newline at end of file');
        } else {
          lines.push('+' + (bLines[cur.b] == null ? '' : bLines[cur.b]));
          if (bLast && !bFinalNewline) lines.push('\\ No newline at end of file');
        }
      }
    }

    return lines.join('\n') + '\n';
  }

  return {
    diff: diff,
    diffWords: diffWords,
    buildBlocks: buildBlocks,
    toUnifiedPatch: toUnifiedPatch,
    tokenize: tokenize,
    escapeHtml: escapeHtml,
    MAX_EDIT_DISTANCE: MAX_EDIT_DISTANCE
  };
});
