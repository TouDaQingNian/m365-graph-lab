import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { api } from './server.mjs';

test('HTTP 服务健康检查、分类汇总和错误处理',async t=>{
  const server=api().listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const url=base+'/v1/storage/summary';
  const post=(body,type='application/json')=>fetch(url,{method:'POST',body,headers:{'Content-Type':type}});
  assert.deepEqual(await (await fetch(base+'/health')).json(),{status:'ok',version:1});
  const sample={files:[{extension:'PDF',size:70},{extension:'pdf',size:30},{extension:'csv',size:50}]};
  assert.deepEqual(await (await post(JSON.stringify(sample))).json(),
    {count:3,totalBytes:150,largestBytes:70,byType:{pdf:{count:2,bytes:100},csv:{count:1,bytes:50}}});
  assert.equal((await fetch(base+'/unknown')).status,404);
  assert.equal((await fetch(url)).status,405);
  assert.equal((await post('x','text/plain')).status,415);
  assert.equal((await post('{')).status,400);
  assert.equal((await post('a'.repeat(65537))).status,413);
  for (const files of [null,[{size:-1,extension:'txt'}],Array(501).fill(sample.files[0]),
    [{size:Number.MAX_SAFE_INTEGER,extension:'pdf'},sample.files[0]]]){
    assert.equal((await post(JSON.stringify({files}))).status,422);
  }
});
