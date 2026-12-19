import { scanDrive } from './inventory.mjs';

export function summarizePlans(plans) {
  if (!Array.isArray(plans)) return null;
  const byService = new Map();
  for (const { service, capabilityStatus } of plans) {
    if (typeof service !== 'string' || !service) continue;
    const row = byService.get(service) || { service, enabled: 0, warning: 0, other: 0 };
    if (capabilityStatus === 'Enabled') row.enabled++;
    else if (capabilityStatus === 'Warning') row.warning++;
    else row.other++;
    byService.set(service, row);
  }
  return [...byService.values()].sort((a,b) => b.warning - a.warning || a.service.localeCompare(b.service));
}

// Name and size are hints, never proof that two files have equal contents.
export function analyze(files, asOf) {
  const counts = new Map();
  const key = f => JSON.stringify([f.path.split('/').at(-1).normalize('NFC').toLowerCase(), f.size]);
  const cutoff = Date.parse(asOf) - 180 * 86400000;
  const groups = new Map();
  let bytes = 0;
  for (const file of files) {
    bytes += file.size;
    counts.set(key(file), (counts.get(key(file)) || 0) + 1);
    const path = file.path.split('/');
    const folder = path.length > 2 ? '/' + path[1] : '根目录文件';
    groups.set(folder, (groups.get(folder) || 0) + file.size);
  }
  return {
    bytes,
    groups: [...groups.entries()].sort((a,b) => b[1] - a[1]),
    rows: files.map(f => ({
      ...f,
      old: Date.parse(f.modified) <= cutoff,
      duplicate: counts.get(key(f)) > 1
    })).sort((a,b) => b.size - a.size || a.path.localeCompare(b.path))
  };
}

export function driveError(error) {
  const hints = {
    401: '授权已失效，请重新登录。',
    403: '没有读取权限，请检查 Files.Read 授权和沙盒的服务状态。',
    404: '未找到当前账号的 OneDrive，请检查账号是否已开通该服务。',
    429: 'Microsoft Graph 正在限流，请稍后重试。',
    503: 'Microsoft Graph 暂时不可用，请稍后重试。'
  };
  const status = Number.isInteger(error?.status) && error.status > 0 ? error.status : 0;
  return (status ? 'HTTP ' + status + ' · ' : '') + (hints[status] || '读取失败，请检查网络和服务状态。');
}

export async function readProfile(get, expectedUser, onVerified) {
  const user = await get('/me?$select=id,userPrincipalName,assignedLicenses,assignedPlans');
  if (!expectedUser || expectedUser.toLowerCase() !== user.userPrincipalName?.toLowerCase() || !user.id) {
    throw new Error('account_mismatch');
  }
  await onVerified?.();
  return user;
}

export async function reviewAccount(get, expectedUser, { scan = scanDrive, onVerified } = {}) {
  const user = await readProfile(get, expectedUser, onVerified);
  const result = {
    created: new Date().toISOString(),
    demo: false,
    licenses: Array.isArray(user.assignedLicenses) ? user.assignedLicenses.length : null,
    plans: summarizePlans(user.assignedPlans),
    drive: null,
    error: '',
  };
  try {
    result.drive = await scan(get);
  } catch (error) {
    result.error = driveError(error);
  }
  return result;
}

export async function demoReview() {
  const sample = [
    { name: '开发文档', id: 'docs', folder: { childCount: 2 } },
    { name: '测试数据', id: 'data', folder: { childCount: 2 } },
    { name: '演示素材', id: 'art', folder: { childCount: 2 } }
  ];
  const file = (name, size, day) => ({
    id: name, name, size, lastModifiedDateTime: '2026-11-' + day + 'T05:30:00Z', file: {}
  });
  const entries = {
    root: sample,
    docs: [file('接口变更记录.docx', 322730, 28), file('部署说明.md', 3244, 15)],
    data: [file('沙盒样例.zip', 183022592, 20), file('匿名用户列表.csv', 20980, 17)],
    art: [file('功能走查.mp4', 53253960, 23), {
      ...file('部署说明.md', 3244, 15), id: 'copy', lastModifiedDateTime: '2025-01-01T05:30:00Z'
    }]
  };
  async function fixture(url) {
    if (url.startsWith('/me?')) return {
      userPrincipalName: 'demo@example.invalid', id: 'demo', assignedLicenses: [{}],
      assignedPlans: ['SharePoint', 'Exchange', 'Teams', 'OfficeOnline'].map((service, i) =>
        ({ service, capabilityStatus: i === 0 ? 'Warning' : 'Enabled' }))
    };
    return { value: entries[url.split('/').at(-2)] };
  }
  return { ...await reviewAccount(fixture, 'demo@example.invalid'), demo: true };
}
