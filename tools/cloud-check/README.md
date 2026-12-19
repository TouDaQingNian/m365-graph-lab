# Microsoft 公有云端点检查

在调试 Microsoft 365 登录前，先确认本机可以读取 Azure 和 Microsoft Entra 的配置，并检查授权端点是否属于预期的公有云与租户范围。需要 Node.js 22 或更新版本，无需安装依赖。

## 使用

在仓库根目录执行。

```powershell
node tools/cloud-check/check.mjs
```

默认按工作或学校账户范围 `organizations` 检查。调试特定公有云租户时可在 PowerShell 中运行以下命令，按提示粘贴租户 GUID。

```powershell
node tools/cloud-check/check.mjs --tenant (Read-Host '输入租户 GUID')
```

指定的 GUID 仅用于构造微软登录配置请求和核对响应。工具不输出 GUID、原始响应或错误详情，不写文件。命令行参数可能对本机的进程监视工具可见。请勿输入密码或令牌。

## 检查内容与结果

每次运行并行发送两个公开 GET 请求，各超时 12 秒，不跟随重定向。

- 从 [Azure Resource Manager 云环境元数据](https://management.azure.com/metadata/endpoints?api-version=2019-05-01) 选取 `AzureCloud`，核对管理端点、令牌受众和登录主机。该地址也见 [Azure CLI 官方文档](https://github.com/Azure/azure-cli/blob/dev/doc/use_cli_in_airgapped_clouds.md)。
- 读取 [Microsoft Entra 的 OpenID Connect 配置](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc)，核对签发者、OAuth 2.0 授权与令牌端点、授权码及 `openid` 支持。Microsoft Graph 地址取自 `msgraph_host` 和 `userinfo_endpoint`。ARM 的 `graph` 字段指向旧版 Azure AD Graph。

退出码 `0` 表示检查通过，`1` 表示获取失败或配置不匹配，`2` 表示参数错误。若只有指定租户检查失败，先核对租户 GUID 及其云环境。本工具仅适用于全球公有云。

本工具不登录、不申请令牌、不调用 UserInfo 或 Graph 业务接口。通过检查只说明元数据符合预期，无法判断应用权限、E5 订阅状态或续期资格。

## 离线测试

```powershell
node --test tools/cloud-check/check.test.mjs
```
