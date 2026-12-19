# Microsoft Graph 字段兼容检查

在修改查询或发布前，用一条命令核对项目依赖的字段是否仍在 Microsoft Graph v1.0 类型定义中。需要 Node.js 22 或更高版本，无需安装依赖、登录或注册应用。

每次检查只向 [Microsoft Graph v1.0 公开元数据](https://graph.microsoft.com/v1.0/$metadata) 发出一次 GET 请求。字段名留在本机，工具不携带令牌，也不读取租户、用户或文件数据。

## 使用

在本目录运行默认检查。

```sh
node check.mjs
```

默认检查以下 14 个字段。

| 类型 | 属性 |
| --- | --- |
| user | id、userPrincipalName、assignedLicenses、assignedPlans |
| driveItem | id、name、size、lastModifiedDateTime、file、folder、remoteItem、package |
| assignedPlan | service、capabilityStatus |

自定义检查时，每个参数按 `类型:属性,属性` 书写，区分大小写，类型之间用空格分隔。指定参数会替换默认清单。

```sh
node check.mjs user:id,displayName driveItem:id,size
node check.mjs --help
```

## 结果含义

输出中 `driveItem  8/8  通过` 表示所列 8 个属性都有声明。工具读取 CSDL XML 中 `microsoft.graph` 命名空间的实体和复杂类型，检查结构属性、导航属性及其基类声明。例如 `driveItem.name` 来自 `baseItem`，`driveItem.id` 来自 `entity`。

| 退出码 | 含义 |
| --- | --- |
| 0 | 字段全部存在，或已显示帮助 |
| 1 | 至少一个类型或字段不存在，报告列出缺项 |
| 2 | 参数、网络、HTTP 响应或元数据解析出错，无法完成检查 |

检查范围限于字段名称。它不校验数据类型、权限、许可证、特定端点的 `$select` 支持或实际返回值，不能证明租户已获授权或服务在生产环境可用。需要验证这些条件时，仍需在目标环境进行授权测试。

## 离线测试

测试使用本地构造的 XML 和模拟请求，不会联网。

```sh
node --test check.test.mjs
```
