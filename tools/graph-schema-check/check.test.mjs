import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSchema, resolveFields, run } from './check.mjs';

const xml = `<?xml version="1.0"?>
<edmx:Edmx xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
  <edmx:DataServices>
    <Schema Namespace="microsoft.graph.security" xmlns="http://docs.oasis-open.org/odata/ns/edm">
      <EntityType Name="user"><Property Name="secret" /></EntityType>
    </Schema>
    <edm:Schema Alias='graph' Namespace='microsoft.graph' xmlns:edm="http://docs.oasis-open.org/odata/ns/edm">
      <edm:EntityType Name="user" BaseType="graph.directoryObject">
        <edm:Property Name="userPrincipalName" />
        <edm:Property Name="assignedPlans" />
        <edm:Property Name="assignedLicenses" />
        <edm:NavigationProperty Name="manager" />
        <!-- <edm:Property Name="comment" /> -->
        <edm:Key><edm:PropertyRef Name="refOnly" /></edm:Key>
      </edm:EntityType>
      <edm:EntityType BaseType="microsoft.graph.entity" Name="directoryObject" />
      <edm:EntityType Name="entity"><edm:Property Name="id" /></edm:EntityType>
      <edm:EntityType Name="driveItem" BaseType="graph.baseItem">
        <edm:Property Name="size" /><edm:Property Name="file" /><edm:Property Name="folder" />
        <edm:Property Name="remoteItem" /><edm:Property Name="package" />
      </edm:EntityType>
      <edm:EntityType Name="baseItem" BaseType="graph.entity">
        <edm:Property Name="name" /><edm:Property Name="lastModifiedDateTime" />
      </edm:EntityType>
      <edm:ComplexType Name="assignedPlan">
        <edm:Property Name="service" /><edm:Property Name="capabilityStatus" />
      </edm:ComplexType>
    </edm:Schema>
  </edmx:DataServices>
</edmx:Edmx>`;

test('识别别名、命名空间、多级继承和导航属性，忽略注释及其他命名空间', () => {
  const types = parseSchema(xml);
  const user = resolveFields(types, 'user');
  assert.equal(user.get('id'), 'entity');
  assert.equal(user.get('manager'), 'user');
  assert.equal(resolveFields(types, 'driveItem').get('name'), 'baseItem');
  assert.equal(resolveFields(types, 'assignedPlan').get('service'), 'assignedPlan');
  for (const key of ['secret', 'comment', 'refOnly', 'ID']) assert.ok(!user.has(key));
  assert.equal(resolveFields(types, 'User'), null);
});

test('默认的 14 个字段只请求一次公开元数据，不带登录凭据', async () => {
  const calls = [];
  const lines = [];
  const status = await run([], async (url, options) => {
    calls.push({ url, options });
    return new Response(xml);
  }, line => lines.push(line));
  assert.equal(status, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://graph.microsoft.com/v1.0/$metadata');
  assert.deepEqual(calls[0].options.headers, { Accept: 'application/xml' });
  assert.match(lines.join(' '), /user  4\/4.*driveItem  8\/8.*assignedPlan  2\/2/);
});

test('合并重复参数，缺失属性或类型返回 1 并给出名称', async () => {
  const lines = [];
  const status = await run(['user:id,missing', 'user:id,manager', 'absent:id'],
    async () => new Response(xml), line => lines.push(line));
  assert.equal(status, 1);
  assert.match(lines[1], /user  2\/3  缺少 missing/);
  assert.match(lines[2], /absent  0\/1  未找到类型/);
});

test('帮助和参数拼写错误不发请求', async () => {
  let calls = 0;
  const request = async () => { calls++; };
  for (const arg of ['user', 'user:id,', 'user:id:size', 'user:', '']) {
    assert.equal(await run([arg], request, () => {}), 2);
  }
  assert.equal(await run(['--help'], request, () => {}), 0);
  assert.equal(calls, 0);
});

test('继承循环、未知基类、截断和不支持的 XML 明确报错', () => {
  const cyclic = parseSchema(xml.replace('microsoft.graph.entity', 'graph.user'));
  assert.throws(() => resolveFields(cyclic, 'user'), /循环/);
  const missing = parseSchema(xml.replace('graph.directoryObject', 'graph.other'));
  assert.throws(() => resolveFields(missing, 'user'), /基类型/);
  assert.throws(() => parseSchema(xml.slice(0, -12)), /完整/);
  assert.throws(() => parseSchema('<!DOCTYPE test>' + xml), /DTD/);
  assert.throws(() => parseSchema('<a></b>'), /标签/);
});

test('网络或解析失败返回 2，与字段缺失区分', async () => {
  for (const request of [
    async () => new Response(null, { status: 429 }),
    async () => { throw new Error('network'); },
    async () => new Response('<html></html>'),
  ]) {
    assert.equal(await run([], request, () => {}), 2);
  }
});
