import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRows, summarize } from './validate.mjs';
test('校验表格必填列并返回行号', () => {
  const result = validateRows([{name:'A',amount:10},{name:'B',amount:''}], ['name','amount']);
  assert.deepEqual(result, [{row:1,valid:true,missing:[]},{row:2,valid:false,missing:['amount']}]);
  assert.deepEqual(summarize(result), {total:2,valid:1,invalid:1});
});
test('拒绝异常输入并允许零值', () => {
  assert.equal(validateRows([{amount:0}], ['amount'])[0].valid, true);
  assert.throws(() => validateRows(null), /at most/);
  assert.throws(() => validateRows([{a:1}], ['']), /names/);
});
