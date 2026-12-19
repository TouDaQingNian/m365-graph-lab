const fields = 'id,name,size,lastModifiedDateTime,file,folder,remoteItem,package';
const children = item => `/me/drive/${item}/children?$select=${fields}&$top=200`;

function validPageLink(link) {
  if (typeof link !== 'string') return false;
  try {
    const url = new URL(link);
    return url.origin === 'https://graph.microsoft.com' &&
      !url.username && !url.password && !url.hash &&
      url.pathname.startsWith('/v1.0/') && /\/children\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

function validEntry(item) {
  return typeof item?.id === 'string' && item.id.length > 0 &&
    typeof item.name === 'string' && item.name.length > 0 &&
    !['.', '..'].includes(item.name) && !/[\\/\x00-\x1f]/.test(item.name);
}

// Scan the signed-in user's drive, without opening files or following shared shortcuts.
export async function scanDrive(get, { maxFiles = 5000, maxPages = 100 } = {}) {
  if (![maxFiles, maxPages].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError('扫描上限必须为正整数。');
  }
  const result = { files: [], folders: 0, pages: 0, skipped: 0, complete: true, reason: '' };
  const partial = reason => ({ ...result, complete: false, reason });
  const seenItems = new Set();
  const seenPages = new Set();
  const queue = [{ path: '', url: children('root') }];
  for (const folder of queue) {
    let url = folder.url;
    while (url) {
      if (result.files.length >= maxFiles) return partial(`已达到 ${maxFiles} 个文件的扫描上限。`);
      if (result.pages >= maxPages) return partial(`已达到 ${maxPages} 页的扫描上限。`);
      if (seenPages.has(url)) return partial('检测到重复的分页链接，已停止扫描。');
      seenPages.add(url);

      let page;
      try {
        page = await get(url);
        if (!Array.isArray(page?.value)) throw new Error('OneDrive 未返回有效的文件列表。');
      } catch (error) {
        if (!result.pages) throw error;
        return partial('读取后续目录或分页失败，仅保留已取得的清单。');
      }
      result.pages++;
      for (const item of page.value) {
        if (!validEntry(item) || item.remoteItem || item.package || seenItems.has(item.id)) {
          result.skipped++;
          continue;
        }
        seenItems.add(item.id);
        const path = `${folder.path}/${item.name}`;
        if (item.folder) {
          result.folders++;
          if (item.folder.childCount !== 0) {
            queue.push({ path, url: children(`items/${encodeURIComponent(item.id)}`) });
          }
        } else if (item.file && Number.isSafeInteger(item.size) && item.size >= 0) {
          if (result.files.length >= maxFiles) return partial(`已达到 ${maxFiles} 个文件的扫描上限。`);
          result.files.push({ path, size: item.size, modified: item.lastModifiedDateTime ?? '' });
        } else {
          result.skipped++;
        }
      }
      url = page['@odata.nextLink'];
      if (url != null && !validPageLink(url)) return partial('分页链接无效，已停止扫描。');
    }
  }
  return result.skipped
    ? partial('已跳过远程共享项、包、重复项或元数据不完整的项目。')
    : result;
}
