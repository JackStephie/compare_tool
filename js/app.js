/*! CodeSpare · UI 逻辑 */
(function () {
  'use strict';

  var D = window.DiffCore;
  var SAMPLE = window.CodeSpareSample || { a: '', b: '', nameA: '原始文本', nameB: '对比文本' };

  var LINE_LIMIT = 4000;     // 单侧最多参与对比的行数，保证渲染流畅
  var COMPARE_DELAY = 180;   // 输入防抖
  var DEFAULT_NAMES = { a: '原始文本', b: '对比文本' };

  function byId(id) { return document.getElementById(id); }

  var els = {
    inputA: byId('inputA'),
    inputB: byId('inputB'),
    gutterA: byId('gutterA'),
    gutterB: byId('gutterB'),
    nameA: byId('nameA'),
    nameB: byId('nameB'),
    countA: byId('countA'),
    countB: byId('countB'),
    fileA: byId('fileA'),
    fileB: byId('fileB'),
    diffView: byId('diffView'),
    statAdd: byId('statAdd'),
    statDel: byId('statDel'),
    statSame: byId('statSame'),
    statNote: byId('statNote'),
    optWhitespace: byId('optWhitespace'),
    optCase: byId('optCase'),
    optHideEqual: byId('optHideEqual'),
    viewToggle: byId('viewToggle'),
    toast: byId('toast'),
    btnSample: byId('btnSample'),
    btnSwap: byId('btnSwap'),
    btnCopy: byId('btnCopy'),
    btnPatch: byId('btnPatch')
  };

  var state = {
    view: 'split',
    hideEqual: false,
    nameA: DEFAULT_NAMES.a,
    nameB: DEFAULT_NAMES.b,
    ops: [],
    blocks: [],
    aLines: [],
    bLines: [],
    aEol: true,
    bEol: true,
    ready: false
  };

  var compareTimer = null;
  var toastTimer = null;

  /* ------------------------------ 工具函数 ------------------------------ */

  function splitLines(text) {
    if (text === '') return [];
    return text.replace(/\r\n?/g, '\n').split('\n');
  }

  function normalizer() {
    var ignoreWs = els.optWhitespace.checked;
    var ignoreCase = els.optCase.checked;
    return function (line) {
      var s = line;
      if (ignoreWs) s = s.replace(/\s+/g, ' ').trim();
      if (ignoreCase) s = s.toLowerCase();
      return s;
    };
  }

  function setStats(added, removed, same, note) {
    els.statAdd.textContent = '+' + added;
    els.statDel.textContent = '−' + removed;
    els.statSame.textContent = same + ' 行相同';
    els.statNote.textContent = note || '';
    els.statNote.style.display = note ? '' : 'none';
  }

  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove('show'); }, 2000);
  }

  function setFileName(side, name) {
    if (side === 'a') state.nameA = name;
    else state.nameB = name;
    var el = side === 'a' ? els.nameA : els.nameB;
    el.textContent = name;
    el.title = name;
  }

  function sideEls(side) {
    return side === 'a'
      ? { ta: els.inputA, gutter: els.gutterA, count: els.countA, input: els.fileA }
      : { ta: els.inputB, gutter: els.gutterB, count: els.countB, input: els.fileB };
  }

  /* ------------------------------ 编辑器行号 ------------------------------ */

  function paintGutter(side) {
    var refs = sideEls(side);
    var value = refs.ta.value;
    var total = value === '' ? 0 : value.split('\n').length;
    refs.count.textContent = total + ' 行';

    if (total === 0) {
      refs.gutter.innerHTML = '';
      return;
    }

    var html = [];
    for (var i = 1; i <= total; i++) html.push('<div>' + i + '</div>');
    refs.gutter.innerHTML = html.join('');
    refs.gutter.style.transform = 'translateY(' + (-refs.ta.scrollTop) + 'px)';
  }

  /* ------------------------------ 对比主流程 ------------------------------ */

  function scheduleCompare() {
    clearTimeout(compareTimer);
    compareTimer = setTimeout(compare, COMPARE_DELAY);
  }

  function compare() {
    clearTimeout(compareTimer);

    var aText = els.inputA.value;
    var bText = els.inputB.value;
    var aLines = splitLines(aText);
    var bLines = splitLines(bText);
    var note = '';
    var aTruncated = false;
    var bTruncated = false;

    if (aLines.length > LINE_LIMIT) {
      aLines = aLines.slice(0, LINE_LIMIT);
      aTruncated = true;
      note = '左侧过长，仅对比前 ' + LINE_LIMIT + ' 行';
    }
    if (bLines.length > LINE_LIMIT) {
      bLines = bLines.slice(0, LINE_LIMIT);
      bTruncated = true;
      note = (note ? note + '；' : '') + '右侧过长，仅对比前 ' + LINE_LIMIT + ' 行';
    }

    if (!aText && !bText) {
      state.ready = false;
      state.ops = [];
      state.blocks = [];
      state.aLines = [];
      state.bLines = [];
      setStats(0, 0, 0, '');
      els.diffView.innerHTML = idleHtml();
      return;
    }

    var key = normalizer();
    var ops = D.diff(aLines, bLines, function (x, y) { return key(x) === key(y); });
    var blocks = D.buildBlocks(ops);

    state.ready = true;
    state.ops = ops;
    state.blocks = blocks;
    state.aLines = aLines;
    state.bLines = bLines;
    state.aEol = aTruncated || aText === '' || aText.charAt(aText.length - 1) === '\n';
    state.bEol = bTruncated || bText === '' || bText.charAt(bText.length - 1) === '\n';

    var added = 0;
    var removed = 0;
    var same = 0;
    for (var i = 0; i < ops.length; i++) {
      if (ops[i].type === 'insert') added++;
      else if (ops[i].type === 'delete') removed++;
      else same++;
    }
    setStats(added, removed, same, note);

    render();
  }

  /* ------------------------------ 渲染 ------------------------------ */

  function render() {
    if (!state.ready) {
      els.diffView.innerHTML = idleHtml();
      return;
    }

    var onlyEqual = true;
    for (var i = 0; i < state.ops.length; i++) {
      if (state.ops[i].type !== 'equal') { onlyEqual = false; break; }
    }

    var scrollTop = els.diffView.scrollTop;

    if (onlyEqual) {
      els.diffView.innerHTML = sameHtml();
      els.diffView.scrollTop = 0;
      return;
    }

    els.diffView.innerHTML = state.view === 'split'
      ? '<div class="diff-table split">' + splitRowsHtml() + '</div>'
      : '<div class="diff-table unified">' + unifiedRowsHtml() + '</div>';

    els.diffView.scrollTop = scrollTop;
  }

  function collapsedRow(count) {
    return '<div class="drow collapsed"><span class="collapsed-label">⋯ 已隐藏 ' + count + ' 行相同内容</span></div>';
  }

  /* ---------------- 变更块内的行配对（按相似度而非下标） ---------------- */

  function bigramProfile(line) {
    var text = line.trim();
    var counts = Object.create(null);
    var total = 0;
    for (var i = 0; i < text.length - 1; i++) {
      var gram = text.substr(i, 2);
      counts[gram] = (counts[gram] || 0) + 1;
      total++;
    }
    return { counts: counts, size: total };
  }

  function profileSimilarity(a, b) {
    if (a.size === 0 || b.size === 0) return a.size === b.size ? 1 : 0;
    var small = a.size <= b.size ? a : b;
    var large = small === a ? b : a;
    var hits = 0;
    for (var gram in small.counts) {
      var other = large.counts[gram];
      if (other) hits += Math.min(small.counts[gram], other);
    }
    return (2 * hits) / (a.size + b.size);
  }

  /**
   * 在「删除行集合」和「新增行集合」之间做保序最优配对：
   * 只有相似度超过阈值的行才配成修改行，其余保留为纯删除 / 纯新增，
   * 并排视图因此不会把无关的两行硬生生摆在一起。
   */
  function alignChangeBlock(dels, inss, aLines, bLines) {
    var n = dels.length;
    var m = inss.length;
    var rows = [];
    var i;
    var j;

    if (!n || !m || n * m > 40000) {
      var count = Math.max(n, m);
      for (i = 0; i < count; i++) {
        rows.push({ del: dels[i] || null, ins: inss[i] || null, paired: !!(dels[i] && inss[i]) });
      }
      return rows;
    }

    var THRESHOLD = 0.42;
    var delProfiles = dels.map(function (op) { return bigramProfile(aLines[op.a]); });
    var insProfiles = inss.map(function (op) { return bigramProfile(bLines[op.b]); });

    var cols = m + 1;
    var score = new Float32Array((n + 1) * cols);
    var move = new Uint8Array((n + 1) * cols); // 1=配对 2=删除 3=新增

    for (i = 1; i <= n; i++) {
      for (j = 1; j <= m; j++) {
        var best = score[(i - 1) * cols + j];
        var dir = 2;
        var left = score[i * cols + j - 1];
        if (left > best) { best = left; dir = 3; }

        var sim = profileSimilarity(delProfiles[i - 1], insProfiles[j - 1]);
        if (sim > THRESHOLD) {
          var diagonal = score[(i - 1) * cols + j - 1] + (sim - THRESHOLD);
          if (diagonal > best) { best = diagonal; dir = 1; }
        }
        score[i * cols + j] = best;
        move[i * cols + j] = dir;
      }
    }

    i = n;
    j = m;
    while (i > 0 || j > 0) {
      if (i === 0) {
        rows.push({ del: null, ins: inss[j - 1], paired: false });
        j--;
      } else if (j === 0) {
        rows.push({ del: dels[i - 1], ins: null, paired: false });
        i--;
      } else {
        var d = move[i * cols + j];
        if (d === 1) {
          rows.push({ del: dels[i - 1], ins: inss[j - 1], paired: true });
          i--;
          j--;
        } else if (d === 2) {
          rows.push({ del: dels[i - 1], ins: null, paired: false });
          i--;
        } else {
          rows.push({ del: null, ins: inss[j - 1], paired: false });
          j--;
        }
      }
    }
    rows.reverse();
    return rows;
  }

  function splitRowsHtml() {
    var out = [];
    var hidden = 0;
    var aLines = state.aLines;
    var bLines = state.bLines;
    var hide = state.hideEqual;

    function flushHidden() {
      if (hidden > 0) {
        out.push(collapsedRow(hidden));
        hidden = 0;
      }
    }

    for (var i = 0; i < state.blocks.length; i++) {
      var block = state.blocks[i];

      if (block.kind === 'equal') {
        if (hide) {
          hidden += block.items.length;
          continue;
        }
        for (var j = 0; j < block.items.length; j++) {
          var op = block.items[j];
          out.push(splitRow(op.a, op.b, D.escapeHtml(aLines[op.a]), D.escapeHtml(bLines[op.b]), 'equal'));
        }
        continue;
      }

      flushHidden();
      var pairs = alignChangeBlock(block.dels, block.inss, aLines, bLines);

      for (var k = 0; k < pairs.length; k++) {
        var pair = pairs[k];
        var del = pair.del;
        var ins = pair.ins;
        var aHtml = null;
        var bHtml = null;

        if (del && ins) {
          var words = D.diffWords(aLines[del.a], bLines[ins.b]);
          aHtml = words.aHtml;
          bHtml = words.bHtml;
        }
        if (del && aHtml == null) aHtml = D.escapeHtml(aLines[del.a]);
        if (ins && bHtml == null) bHtml = D.escapeHtml(bLines[ins.b]);

        out.push(splitRow(
          del ? del.a : null,
          ins ? ins.b : null,
          aHtml == null ? '' : aHtml,
          bHtml == null ? '' : bHtml,
          del && ins ? 'mod' : (del ? 'del' : 'ins')
        ));
      }
    }

    flushHidden();
    return out.join('');
  }

  function splitRow(aIdx, bIdx, aHtml, bHtml, kind) {
    var hasA = aIdx !== null && aIdx !== undefined;
    var hasB = bIdx !== null && bIdx !== undefined;
    if (!kind) kind = hasA ? (hasB ? 'mod' : 'del') : 'ins';

    var aNumCls = 'ln' + (hasA && (kind === 'mod' || kind === 'del') ? ' ln-del' : '');
    var bNumCls = 'ln' + (hasB && (kind === 'mod' || kind === 'ins') ? ' ln-ins' : '');
    var aCls = 'code' + (hasA ? (kind === 'mod' || kind === 'del' ? ' del' : '') : ' blank');
    var bCls = 'code' + (hasB ? (kind === 'mod' || kind === 'ins' ? ' ins' : '') : ' blank');

    return '<div class="drow ' + kind + '">' +
      '<div class="' + aNumCls + '">' + (hasA ? aIdx + 1 : '') + '</div>' +
      '<div class="' + aCls + '">' + aHtml + '</div>' +
      '<div class="' + bNumCls + '">' + (hasB ? bIdx + 1 : '') + '</div>' +
      '<div class="' + bCls + '">' + bHtml + '</div>' +
      '</div>';
  }

  function unifiedRowsHtml() {
    var out = [];
    var hidden = 0;
    var aLines = state.aLines;
    var bLines = state.bLines;
    var hide = state.hideEqual;

    function flushHidden() {
      if (hidden > 0) {
        out.push(collapsedRow(hidden));
        hidden = 0;
      }
    }

    for (var i = 0; i < state.blocks.length; i++) {
      var block = state.blocks[i];

      if (block.kind === 'equal') {
        if (hide) {
          hidden += block.items.length;
          continue;
        }
        for (var j = 0; j < block.items.length; j++) {
          var op = block.items[j];
          out.push(unifiedRow(op.a, op.b, D.escapeHtml(aLines[op.a]), 'equal'));
        }
        continue;
      }

      flushHidden();
      var pairs = alignChangeBlock(block.dels, block.inss, aLines, bLines);
      var wordPairs = new Map();
      for (var p = 0; p < pairs.length; p++) {
        var pair = pairs[p];
        if (pair.del && pair.ins) {
          var words = D.diffWords(aLines[pair.del.a], bLines[pair.ins.b]);
          wordPairs.set(pair.del, words);
          wordPairs.set(pair.ins, words);
        }
      }

      // 统一视图保持「先全部删除、再全部新增」的标准顺序
      for (var d = 0; d < block.dels.length; d++) {
        var delOp = block.dels[d];
        var delWords = wordPairs.get(delOp);
        out.push(unifiedRow(delOp.a, null,
          delWords ? delWords.aHtml : D.escapeHtml(aLines[delOp.a]), 'del'));
      }
      for (var s = 0; s < block.inss.length; s++) {
        var insOp = block.inss[s];
        var insWords = wordPairs.get(insOp);
        out.push(unifiedRow(null, insOp.b,
          insWords ? insWords.bHtml : D.escapeHtml(bLines[insOp.b]), 'ins'));
      }
    }

    flushHidden();
    return out.join('');
  }

  function unifiedRow(aIdx, bIdx, html, kind) {
    var sign = kind === 'del' ? '−' : (kind === 'ins' ? '+' : '');
    var codeCls = 'code' + (kind === 'del' ? ' del' : (kind === 'ins' ? ' ins' : ''));
    return '<div class="drow uni ' + kind + '">' +
      '<div class="ln' + (kind === 'del' ? ' ln-del' : '') + '">' + (aIdx == null ? '' : aIdx + 1) + '</div>' +
      '<div class="ln' + (kind === 'ins' ? ' ln-ins' : '') + '">' + (bIdx == null ? '' : bIdx + 1) + '</div>' +
      '<div class="sign ' + kind + '">' + sign + '</div>' +
      '<div class="' + codeCls + '">' + html + '</div>' +
      '</div>';
  }

  function idleHtml() {
    return '<div class="empty-state">' +
      '<div class="empty-icon" aria-hidden="true">⇄</div>' +
      '<h2>粘贴或拖入两段代码开始对比</h2>' +
      '<p>支持任意文本文件 · 所有内容只在本机浏览器中处理</p>' +
      '</div>';
  }

  function sameHtml() {
    return '<div class="empty-state same">' +
      '<div class="empty-icon ok" aria-hidden="true">✓</div>' +
      '<h2>两侧内容完全一致</h2>' +
      '<p>当前对比选项下没有检测到任何差异</p>' +
      '</div>';
  }

  /* ------------------------------ 文件与内容操作 ------------------------------ */

  function loadFile(side, file) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      toast('文件超过 8MB，暂不支持加载');
      return;
    }
    var reader = new FileReader();

    reader.onload = function () {
      var text = String(reader.result || '');
      if (text.indexOf('\u0000') !== -1) {
        toast('检测到二进制内容，已取消加载');
        return;
      }
      sideEls(side).ta.value = text;
      setFileName(side, file.name);
      paintGutter(side);
      compare();
      toast('已载入 ' + file.name);
    };

    reader.onerror = function () { toast('文件读取失败'); };
    reader.readAsText(file, 'utf-8');
  }

  function clearSide(side) {
    sideEls(side).ta.value = '';
    setFileName(side, stepDefaultName(side));
    paintGutter(side);
    compare();
  }

  function stepDefaultName(side) {
    return side === 'a' ? DEFAULT_NAMES.a : DEFAULT_NAMES.b;
  }

  function swapSides() {
    var a = els.inputA.value;
    var b = els.inputB.value;
    els.inputA.value = b;
    els.inputB.value = a;

    var na = state.nameA;
    setFileName('a', state.nameB);
    setFileName('b', na);

    paintGutter('a');
    paintGutter('b');
    compare();
    toast('已交换两侧内容');
  }

  function loadSample() {
    els.inputA.value = SAMPLE.a;
    els.inputB.value = SAMPLE.b;
    setFileName('a', SAMPLE.nameA);
    setFileName('b', SAMPLE.nameB);
    paintGutter('a');
    paintGutter('b');
    compare();
  }

  /* ------------------------------ 补丁导出 ------------------------------ */

  function currentPatch() {
    if (!state.ready || !state.ops.length) return '';
    return D.toUnifiedPatch(
      state.ops, state.aLines, state.bLines,
      state.nameA, state.nameB, 3,
      state.aEol, state.bEol
    );
  }

  function timestamp() {
    return new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  }

  function download(filename, text) {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function exportPatch() {
    var patch = currentPatch();
    if (!patch) {
      toast('当前没有可导出的差异');
      return;
    }
    var name = 'codespare-' + timestamp() + '.patch';
    download(name, patch);
    toast('已导出 ' + name);
  }

  function fallbackCopy(text) {
    var helper = document.createElement('textarea');
    helper.value = text;
    helper.style.position = 'fixed';
    helper.style.top = '-1000px';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    helper.remove();
    toast(ok ? '补丁已复制到剪贴板' : '复制失败，请改用「导出 .patch」');
  }

  function copyPatch() {
    var patch = currentPatch();
    if (!patch) {
      toast('当前没有可复制的差异');
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(patch).then(function () {
        toast('补丁已复制到剪贴板');
      }, function () {
        fallbackCopy(patch);
      });
    } else {
      fallbackCopy(patch);
    }
  }

  /* ------------------------------ 事件绑定 ------------------------------ */

  function onInput(side) {
    paintGutter(side);
    scheduleCompare();
  }

  function bind() {
    els.inputA.addEventListener('input', function () { onInput('a'); });
    els.inputB.addEventListener('input', function () { onInput('b'); });

    els.inputA.addEventListener('scroll', function () {
      els.gutterA.style.transform = 'translateY(' + (-els.inputA.scrollTop) + 'px)';
    });
    els.inputB.addEventListener('scroll', function () {
      els.gutterB.style.transform = 'translateY(' + (-els.inputB.scrollTop) + 'px)';
    });

    [els.inputA, els.inputB].forEach(function (ta) {
      ta.addEventListener('keydown', function (event) {
        if (event.key !== 'Tab') return;
        event.preventDefault();
        var ok = false;
        try { ok = document.execCommand('insertText', false, '  '); } catch (err) { ok = false; }
        if (!ok) {
          var start = ta.selectionStart;
          var end = ta.selectionEnd;
          ta.value = ta.value.slice(0, start) + '  ' + ta.value.slice(end);
          ta.selectionStart = ta.selectionEnd = start + 2;
          onInput(ta === els.inputA ? 'a' : 'b');
        }
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-action="open"]'), function (btn) {
      btn.addEventListener('click', function () {
        (btn.dataset.side === 'a' ? els.fileA : els.fileB).click();
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-action="clear"]'), function (btn) {
      btn.addEventListener('click', function () { clearSide(btn.dataset.side); });
    });

    els.fileA.addEventListener('change', function () {
      loadFile('a', this.files && this.files[0]);
      this.value = '';
    });
    els.fileB.addEventListener('change', function () {
      loadFile('b', this.files && this.files[0]);
      this.value = '';
    });

    Array.prototype.forEach.call(document.querySelectorAll('.pane'), function (pane) {
      var side = pane.dataset.side;

      ['dragenter', 'dragover'].forEach(function (type) {
        pane.addEventListener(type, function (event) {
          event.preventDefault();
          event.stopPropagation();
          pane.classList.add('dragover');
        });
      });

      pane.addEventListener('dragleave', function (event) {
        event.preventDefault();
        if (!pane.contains(event.relatedTarget)) pane.classList.remove('dragover');
      });

      pane.addEventListener('drop', function (event) {
        event.preventDefault();
        event.stopPropagation();
        pane.classList.remove('dragover');
        var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
        if (file) loadFile(side, file);
      });
    });

    els.optWhitespace.addEventListener('change', compare);
    els.optCase.addEventListener('change', compare);
    els.optHideEqual.addEventListener('change', function () {
      state.hideEqual = els.optHideEqual.checked;
      render();
    });

    els.viewToggle.addEventListener('click', function (event) {
      var btn = event.target.closest('button[data-view]');
      if (!btn) return;
      state.view = btn.dataset.view;
      Array.prototype.forEach.call(els.viewToggle.children, function (child) {
        child.classList.toggle('active', child === btn);
      });
      render();
    });

    els.btnSample.addEventListener('click', loadSample);
    els.btnSwap.addEventListener('click', swapSides);
    els.btnPatch.addEventListener('click', exportPatch);
    els.btnCopy.addEventListener('click', copyPatch);

    document.addEventListener('keydown', function (event) {
      var mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        compare();
        toast('已重新对比');
      } else if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        exportPatch();
      }
    });
  }

  /* ------------------------------ 启动 ------------------------------ */

  function applyUrlState() {
    var params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'unified') {
      state.view = 'unified';
      Array.prototype.forEach.call(els.viewToggle.children, function (child) {
        child.classList.toggle('active', child.dataset.view === 'unified');
      });
    }
    if (params.get('hide') === '1') {
      state.hideEqual = true;
      els.optHideEqual.checked = true;
    }
  }

  function init() {
    applyUrlState();
    bind();
    loadSample();
    paintGutter('a');
    paintGutter('b');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
