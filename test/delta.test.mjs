import test from 'node:test';
import assert from 'node:assert/strict';
import { scanDelta } from '../lib/delta.mjs';

const root = { id: 'r', name: 'root', root: {}, folder: {} };
const folder = (id, parent = 'r') => ({ id, parentReference: { id: parent }, name: id, folder: {} });
const file = (id, parent = 'r') => ({ id, parentReference: { id: parent }, name: id + '.txt', file: {}, size: 0 });
const next = 'https://graph.microsoft.com/v1.0/drives/abc/root/delta?$skiptoken=A%2BZ';
const last = value => ({ value, '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/me/drive/root/delta?token=secret' });

test('跨页、乱序、移动、重命名、删除和恢复均以 ID 的最后版本为准', async () => {
  const modified = '2026-12-01T00:00:00Z';
  const pages = [
    {
      value: [file('任务'), folder('旧目录'), file('删除'), { id: '恢复', deleted: {} }],
      '@odata.nextLink': next,
    },
    last([
      { ...file('任务', '子目录'), size: 42, lastModifiedDateTime: modified, '@microsoft.graph.downloadUrl': 'private' },
      folder('子目录', '旧目录'), { ...folder('旧目录'), name: '新目录' },
      { id: '删除', deleted: {} }, file('恢复'), root,
    ]),
  ];
  const calls = [];
  const result = await scanDelta(async url => { calls.push(url); return pages.shift(); });
  assert.deepEqual(calls, [
    '/me/drive/root/delta?$select=id,name,parentReference,size,lastModifiedDateTime,file,folder,remoteItem,package,deleted,root',
    next,
  ]);
  assert.deepEqual(result, {
    files: [
      { path: '/恢复.txt', size: 0, modified: '' },
      { path: '/新目录/子目录/任务.txt', size: 42, modified },
    ],
    pages: 2, folders: 2, skipped: 0, complete: true, reason: '',
  });
});

test('不收录远程、包、失去父目录、父项循环或缺少元数据的项目及其后代', async () => {
  const ignored = [
    { ...folder('共享'), remoteItem: {} }, file('共享文件', '共享'),
    { ...folder('笔记'), package: {} }, file('附属', '笔记'),
    folder('A', 'B'), folder('B', 'A'), file('循环', 'A'),
    file('孤立', '消失'), file('错误', '正常'), file('../路径'), {}, null,
    { ...file('异常'), size: -1 }, { ...file('无父'), parentReference: {} },
  ];
  const result = await scanDelta(async () => last([root, file('正常'), folder('消失'), ...ignored,
    { id: '消失', deleted: {} }]));
  assert.deepEqual(result.files, [{ path: '/正常.txt', size: 0, modified: '' }]);
  assert.equal(result.folders, 0);
  assert.equal(result.skipped, ignored.length);
  assert.equal(result.complete, false);
  assert.match(result.reason, /跳过/);
});

test('缺少根目录时不猜测路径，后一个无效版本也会取代旧文件', async () => {
  const missing = await scanDelta(async () => last([file('无根')]));
  assert.equal(missing.skipped, 1);
  assert.equal(missing.complete, false);
  const replaced = await scanDelta(async () => last([root, file('旧'), { id: '旧', remoteItem: {} }]));
  assert.equal(replaced.files.length, 0);
  assert.equal(replaced.skipped, 1);
});

test('仅在截断时标记超限，重复 ID 不占用额外项目配额', async () => {
  const get = async () => last([root, file('甲'), file('甲'), file('乙')]);
  assert.equal((await scanDelta(get, { maxItems: 3, maxPages: 1 })).complete, true);
  const limited = await scanDelta(get, { maxItems: 2 });
  assert.equal(limited.files.length, 1);
  assert.match(limited.reason, /2 个项目/);
  const page = await scanDelta(async () => ({ value: [root], '@odata.nextLink': next }), { maxPages: 1 });
  assert.equal(page.pages, 1);
  assert.match(page.reason, /1 页/);
  await assert.rejects(scanDelta(get, { maxItems: -1 }), RangeError);
  await assert.rejects(scanDelta(get, { maxPages: 0 }), RangeError);
});

test('拒绝异常或重复的分页链接，未取得结束标记时不宣称完整', async () => {
  for (const link of [next.replace('.com/', '.com.example.org/'), next.replace('https:', 'http:'), '坏链接']) {
    const result = await scanDelta(async () => ({ value: [root], '@odata.nextLink': link }));
    assert.equal(result.pages, 1);
    assert.match(result.reason, /链接无效/);
  }
  const loop = await scanDelta(async () => ({ value: [], '@odata.nextLink': next }));
  assert.equal(loop.pages, 2);
  assert.match(loop.reason, /重复/);
  assert.equal((await scanDelta(async () => ({ value: [root] }))).complete, false);
});

test('第一页失败抛出原异常，后续异常保留已获清单且不暴露分页令牌', async () => {
  const error = new Error('secret');
  const fail = async () => { throw error; };
  await assert.rejects(scanDelta(fail), caught => caught === error);
  await assert.rejects(scanDelta(async () => ({})), /有效的增量列表/);
  const partial = await scanDelta(async url => url === next ? fail()
    : { value: [root, file('一')], '@odata.nextLink': next });
  assert.equal(partial.complete, false);
  assert.equal(partial.pages, 1);
  assert.equal(partial.files.length, 1);
  assert.doesNotMatch(partial.reason, /secret/);
});
