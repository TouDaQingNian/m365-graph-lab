import test from 'node:test';
import assert from 'node:assert/strict';
import { makeOutline } from './outline.mjs';
test('生成 Word 报告大纲文本', () => {
  assert.equal(makeOutline('周报', ['进展', '风险']), '周报\n1. 进展\n2. 风险');
});
test('拒绝空标题和空章节', () => {
  assert.throws(() => makeOutline('', ['x']), /required/);
  assert.throws(() => makeOutline('x', ['']), /text/);
});
