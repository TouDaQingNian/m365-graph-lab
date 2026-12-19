import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewAccount, analyze, demoReview, summarizePlans } from '../lib/review.mjs';
import { render, size } from '../lib/report.mjs';
import { loginLink, validateConfig } from '../lib/auth.mjs';
import { randomUUID } from 'node:crypto';

test('真实扫描前检查配置和 UPN，错误账号不能进入文件列表', async () => {
  const config = {tenantId:randomUUID(), clientId:randomUUID(), user:'a@example.invalid'};
  assert.doesNotThrow(() => validateConfig(config));
  assert.throws(() => validateConfig({...config, tenantId:'common'}), /invalid_config/);
  const calls = [];
  let persisted = false;
  await assert.rejects(() => reviewAccount(async path => {
    calls.push(path);
    return { id:'u', userPrincipalName:'b@example.invalid' };
  }, config.user, {onVerified:()=>{persisted=true;}}), /account_mismatch/);
  assert.equal(persisted,false);
  assert.deepEqual(calls, ['/me?$select=id,userPrincipalName,assignedLicenses,assignedPlans']);
});

test('服务计划按服务名聚合，未返回与空数组分开处理', () => {
  assert.equal(summarizePlans(undefined), null);
  assert.deepEqual(summarizePlans([]), []);
  const plans = ['Warning','Enabled','Deleted'].map(capabilityStatus=>({service:'Teams',capabilityStatus}));
  assert.deepEqual(summarizePlans(plans), [{service:'Teams',enabled:1,warning:1,other:1}]);
});

test('OneDrive 权限不足时仍可看到服务状态，不能把失败当作空盘', async () => {
  const get = async path => {
    if (path.startsWith('/me?')) return {id:'u',userPrincipalName:'A@example.invalid',assignedLicenses:[]};
    throw Object.assign(new Error('private'), {status:403});
  };
  const result = await reviewAccount(get,'a@example.invalid');
  assert.equal(result.drive,null);
  assert.equal(result.licenses,0);
  const page = render(result);
  assert.match(page,/HTTP 403/);
  assert.doesNotMatch(page,/example.invalid|private|本次未读到普通文件/);
});

test('大文件排序、空文件、大小写、日期边界和缺失修改时间', () => {
  const end = '2026-12-01T00:00:00Z';
  const old = new Date(Date.parse(end) - 180 * 86400000).toISOString();
  const input = [
    {path:'/root.txt',size:0,modified:''},
    {path:'/A/root.TXT',size:0,modified:old},
    {path:'/B/root.txt',size:1024,modified:end}
  ];
  const {rows,bytes,groups} = analyze(input,end);
  assert.equal(bytes,1024);
  assert.equal(size(bytes),'1 KiB');
  assert.equal(size(0),'0 B');
  assert.deepEqual(groups[0],['/B',1024]);
  assert.equal(rows[0].duplicate,false);
  assert.equal(rows.filter(r=>r.duplicate).length,2);
  assert.deepEqual(rows.filter(r=>r.old).map(r=>r.path),['/A/root.TXT']);
  assert.equal(input[0].size,0);
});

test('报告区分示例数据，路径与服务名不能插入 HTML 或脚本', async () => {
  const review = await demoReview();
  assert.equal(review.drive.files.length,6);
  review.drive.files[0].path = '/<img src=x onerror=alert(1)>';
  review.plans[0].service = '</td><script>bad()</script>';
  const output = render(review);
  assert.match(output, /示例数据/);
  assert.match(output,/&lt;img/);
  assert.doesNotMatch(output,/<img|<script>bad|example.invalid|https?:\/\//);
  const nonce = output.match(/script-src 'nonce-([^']+)'/)[1];
  assert.ok(output.includes('<script nonce="' + nonce + '">'));
});

test('临时登录入口仅在本机监听，只重定向到微软登录域名', async t => {
  await assert.rejects(()=>loginLink('https://login.microsoftonline.com.example.invalid/'),/invalid_authority/);
  let url;
  const stop = await loginLink('https://login.microsoftonline.com/organizations/',u=>{url=u});
  t.after(stop);
  assert.equal(new URL(url).hostname,'127.0.0.1');
  assert.equal((await fetch(url+'-invalid')).status,404);
  const response = await fetch(url,{redirect:'manual'});
  assert.equal(response.status,302);
  assert.equal(response.headers.get('location'),'https://login.microsoftonline.com/organizations/');
  assert.equal(response.headers.get('cache-control'),'no-store');
});
