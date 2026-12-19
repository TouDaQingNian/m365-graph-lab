import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createGraphGet, GraphError } from './lib/graph.mjs';
import { demoReview, driveError, reviewAccount, readProfile } from './lib/review.mjs';
import { render } from './lib/report.mjs';

async function liveReview(mode) {
  const { signIn, validateConfig } = await import('./lib/auth.mjs');
  let config;
  try {
    config = validateConfig(JSON.parse((await readFile(new URL('./config.local.json', import.meta.url),'utf8')).replace(/^\uFEFF/,'')));
  } catch {
    throw new Error('invalid_config');
  }
  const timer = setTimeout(() => {
    console.error('登录超过 10 分钟，本次请求已取消。');
    process.exit(1);
  }, 600000);
  const {accessToken, onVerified} = await signIn(config, {
    remember:mode==='--connect', silent:mode==='--check' || mode==='--report'
  }).finally(() => clearTimeout(timer));
  const get = createGraphGet(accessToken);
  if (mode === '--check') {
    await readProfile(get, config.user);
    console.log('Graph /me 账号匹配。');
    const listing = await get('/me/drive/root/children?$select=id,size&$top=1');
    if (!Array.isArray(listing?.value)) throw new Error('invalid_response');
    console.log('OneDrive 根目录查询成功，未保存文件信息。');
    return;
  }
  console.log('正在核对当前账号并读取 OneDrive 文件元数据…');
  const { scanDelta } = await import('./lib/delta.mjs');
  return reviewAccount(get, config.user, { scan:scanDelta, onVerified });
}

async function main() {
  const mode = process.argv[2];
  if (process.argv.length !== 3 || !['--demo', '--live','--connect','--check','--report'].includes(mode)) {
    console.error('用法  node index.mjs --demo | --live | --connect | --check | --report');
    process.exitCode = 1;
    return;
  }
  const result = mode === '--demo' ? await demoReview() : await liveReview(mode);
  if (!result) return;
  const folder = result.demo
    ? fileURLToPath(new URL('./reports/',import.meta.url))
    : join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'M365DriveInsights');
  await mkdir(folder, {recursive:true, mode:0o700});
  const filename = result.demo ? 'demo.html' : 'drive-' + result.created.replace(/[:.]/g,'-') + '.html';
  const out = join(folder, filename);
  await writeFile(out, render(result), { mode:0o600, flag:result.demo ? 'w' : 'wx' });
  console.log(result.demo ? '离线示例' : '已核对 Microsoft Graph /me。');
  if (result.drive) {
    console.log('已读文件数',result.drive.files.length,'目录数',result.drive.folders,'请求成功页数',result.drive.pages);
  }
  if (!result.drive?.complete) {
    console.warn(result.error || result.drive.reason);
    process.exitCode = 2;
  }
  console.log('报告',out);
}

main().catch(error => {
  const messages = {
    invalid_config: '请按 README.md 配置本机 config.local.json。',
    login_required: '本机无匹配的登录授权，需运行 --connect 重新登录。',
    cache_unavailable: 'Windows 加密缓存不可用，已停止。可使用 --live 单次登录。',
    invalid_response: 'Graph 响应缺少预期字段。',
    account_mismatch: '账号或租户不匹配，已停止。请检查本机配置和登录账号。',
    ERR_MODULE_NOT_FOUND: '请先安装依赖。',
    EACCES: '无法访问本地文件，请检查文件权限。',
    ENOSPC: '本机可用磁盘空间不足。'
  };
  if (error instanceof GraphError) console.error('Graph 请求未完成。' + driveError(error));
  else {
    const code = String(error.errorCode || error.code || '');
    const aad = String(error.message).match(/AADSTS\d+/)?.[0];
    console.error(messages[error.message] || messages[code] || '运行失败，请检查微软登录授权、网络和本机环境。', aad || (/^[a-zA-Z_]+$/.test(code) ? code : ''));
  }
  process.exitCode = 1;
});
