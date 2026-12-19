import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unlink,readFile } from 'node:fs/promises';
import { windowsCache } from '../lib/cache.mjs';

test('Windows 缓存使用当前用户 DPAPI，加密回读合成数据', {skip:process.platform !== 'win32'}, async t => {
  const id = randomUUID();
  const cache = windowsCache(tmpdir(),id);
  const path = join(tmpdir(),id+'.dpapi');
  const example = '仅用于本地单元测试 '+randomUUID();
  const tokenCache = {serialize:()=>example,deserialize:value=>assert.equal(value,example)};
  await cache.afterCacheAccess({cacheHasChanged:false,tokenCache});
  await assert.rejects(readFile(path),{code:'ENOENT'});
  await cache.afterCacheAccess({cacheHasChanged:true,tokenCache});
  t.after(()=>unlink(path));
  assert.equal((await readFile(path)).includes(example),false);
  await cache.beforeCacheAccess({tokenCache});
});
