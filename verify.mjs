import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { run as fields } from './tools/graph-schema-check/check.mjs';
import { run as cloud } from './tools/cloud-check/check.mjs';

const cwd = fileURLToPath(new URL('.',import.meta.url));
const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== '--signed-in')) {
  console.error('用法  node verify.mjs [--signed-in]');
  process.exit(2);
}
function node(...argv) {
  return spawnSync(process.execPath, argv, { cwd, stdio:'inherit', timeout:120000, windowsHide:true }).status === 0;
}
if (!node('--test')) {
  console.error('离线测试失败，暂停联网检查。');
  process.exit(1);
}
let tenant = [];
if (args.length) {
  try {
    const config = JSON.parse((await readFile(new URL('./config.local.json',import.meta.url),'utf8')).replace(/^\uFEFF/,''));
    tenant = ['--tenant',config.tenantId];
  } catch {
    console.error('未找到有效的 config.local.json。');
    process.exit(2);
  }
}
const [schemaResult,cloudResult] = await Promise.all([
  fields([
    'user:id,userPrincipalName,assignedLicenses,assignedPlans',
    'driveItem:id,name,size,lastModifiedDateTime,file,folder,remoteItem,package,deleted,parentReference,root',
    'assignedPlan:service,capabilityStatus',
    'itemReference:id'
  ]),
  cloud(tenant)
]);
if (schemaResult || cloudResult) {
  console.error('公开接口检查未通过，暂停账号测试。');
  process.exitCode = 1;
} else if (args.length && !node('index.mjs','--check')) {
  console.error('当前账号的集成测试未通过。');
  process.exitCode = 1;
} else {
  console.log(args.length ? '离线、公开接口与沙盒账号检查全部通过。' : '离线与公开接口检查通过，未请求账号数据。');
}
