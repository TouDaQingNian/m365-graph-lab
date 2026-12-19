const firstPage = '/me/drive/root/delta?$select=id,name,parentReference,size,lastModifiedDateTime,file,folder,remoteItem,package,deleted,root';

function validNext(link) {
  if (typeof link !== 'string') return false;
  try {
    const url = new URL(link);
    return url.origin === 'https://graph.microsoft.com' && url.pathname.startsWith('/v1.0/') &&
      !url.username && !url.password && !url.hash;
  } catch {
    return false;
  }
}

// Preserve only the last version of an item. Never retain whole Graph objects or download URLs.
function project(item) {
  const { id, name, size, lastModifiedDateTime } = item;
  if (item.remoteItem || item.package) return null;
  if (item.root) return { id, root: true };
  const parent = item.parentReference?.id;
  if (!parent || typeof name !== 'string' || !name || ['.', '..'].includes(name) ||
      /[\\/\x00-\x1f]/.test(name)) return null;
  if (item.folder) return { id, parent, name, folder: true };
  if (!item.file || !Number.isSafeInteger(size) || size < 0) return null;
  return { id, parent, name, size, modified: typeof lastModifiedDateTime === 'string' ? lastModifiedDateTime : '' };
}

function buildPaths(items, result) {
  const children = new Map();
  const queue = [];
  for (const item of items.values()) {
    if (!item) continue;
    if (item.root) {
      queue.push({ id: item.id, path: '' });
    } else {
      if (!children.has(item.parent)) children.set(item.parent, []);
      children.get(item.parent).push(item);
    }
  }
  // Each ID has just one parent. Cycles and missing/unsupported ancestors cannot
  // be reached from the root, so their children never get misleading paths.
  let unresolved = items.size - queue.length;
  for (const parent of queue) {
    for (const child of children.get(parent.id) ?? []) {
      unresolved--;
      const path = parent.path + '/' + child.name;
      if (child.folder) {
        result.folders++;
        queue.push({ id: child.id, path });
      } else {
        result.files.push({ path, size: child.size, modified: child.modified });
      }
    }
  }
  result.skipped += unresolved;
}

export async function scanDelta(get, { maxPages = 100, maxItems = 50000 } = {}) {
  if (![maxPages, maxItems].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError('扫描上限必须为正整数。');
  }
  const result = { files: [], folders: 0, pages: 0, skipped: 0, complete: true, reason: '' };
  const items = new Map();
  const visited = new Set();
  let url = firstPage;
  scan: while (true) {
    if (visited.has(url)) {
      result.reason = '检测到重复的分页链接，已停止扫描。';
      break;
    }
    visited.add(url);
    let page;
    try {
      page = await get(url);
      if (!Array.isArray(page?.value)) throw new Error('OneDrive 未返回有效的增量列表。');
    } catch (error) {
      if (!result.pages) throw error;
      result.reason = '后续分页读取失败，仅保留已取得的清单，可能缺少最新更改。';
      break;
    }
    result.pages++;
    for (const item of page.value) {
      if (typeof item?.id !== 'string' || !item.id) {
        result.skipped++;
      } else if (item.deleted) {
        items.delete(item.id);
      } else {
        if (items.size >= maxItems && !items.has(item.id)) {
          result.reason = '已达到 ' + maxItems + ' 个项目的扫描上限。';
          break scan;
        }
        items.set(item.id, project(item));
      }
    }
    url = page['@odata.nextLink'];
    if (url == null) {
      if (!page['@odata.deltaLink']) result.reason = '缺少最终增量标记，无法确认枚举完整。';
      break;
    }
    if (!validNext(url)) {
      result.reason = '分页链接无效，已停止扫描。';
      break;
    }
    if (result.pages >= maxPages) {
      result.reason = '已达到 ' + maxPages + ' 页的扫描上限。';
      break;
    }
  }
  buildPaths(items, result);
  if (result.skipped && !result.reason) {
    result.reason = '已跳过远程共享项、包、元数据不完整或无法确定目录层级的项目。';
  }
  result.complete = !result.reason;
  return result;
}
