/* 生成示例补丁与对应文件，供 git apply 冒烟测试使用 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const D = require('../js/diff.js');

const sandbox = { self: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'sample.js'), 'utf8'), sandbox);
const sample = sandbox.self.CodeSpareSample;

const beforeLines = sample.a.split('\n');
const afterLines = sample.b.split('\n');
const ops = D.diff(beforeLines, afterLines);
const patch = D.toUnifiedPatch(
  ops, beforeLines, afterLines,
  sample.nameA, sample.nameB, 3,
  sample.a.endsWith('\n'), sample.b.endsWith('\n')
);

const dir = path.join(__dirname, '..', '.tmp-patch-test');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, sample.nameA), sample.a);
fs.writeFileSync(path.join(dir, sample.nameB), sample.b);
fs.writeFileSync(path.join(dir, 'change.patch'), patch);

console.log('patch written to ' + path.join(dir, 'change.patch'));
console.log(patch.split('\n').slice(0, 8).join('\n'));
