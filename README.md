# M365 Graph Lab

一组用 Node.js 开发的 Microsoft 365 和 Azure 小工具。可以先在本机生成示例报告，再按需连接自己的开发租户。

| 工具 | 解决的问题 | 需要登录 |
| --- | --- | --- |
| OneDrive 空间分析 | 看哪些目录占空间，按大小、修改时间或同名同大小查找文件 | 真实报告需要 |
| [Graph 字段检查](tools/graph-schema-check/README.md) | 发布前检查代码使用的属性是否仍在 v1.0 类型定义中 | 否 |
| [公有云端点诊断](tools/cloud-check/README.md) | 排查 Azure Resource Manager 与 Entra 登录地址是否匹配 | 否 |

## 快速体验

需要 Node.js 22 或更新版本。以下命令都从仓库根目录运行。示例与两个独立检查工具使用 Node 内置模块，首次体验可以跳过依赖安装。

```sh
node index.mjs --demo
node tools/graph-schema-check/check.mjs
node tools/cloud-check/check.mjs
```

打开 `reports/demo.html`，可以按一级目录查看体积、搜索文件路径、切换排序或筛选半年未修改的文件。示例中的两个同名文件可用于验证筛选功能。报告自身不联网。

## 连接自己的测试账号

1. 安装依赖。在 Node.js 24 与 pnpm 11 下可使用 `pnpm install --frozen-lockfile --ignore-scripts`。也可使用 `npm install --ignore-scripts`。
2. 在 [Microsoft Entra](https://entra.microsoft.com/) 注册单租户应用，在“移动和桌面应用程序”下添加回调地址 `http://localhost`。无需客户端机密。
3. 将 `config.example.json` 复制为 `config.local.json`。填写租户 ID、应用程序客户端 ID 和目标账号的用户主体名称。配置中不要填写密码或令牌。
4. 运行 `node index.mjs --live`，在本机浏览器打开终端给出的临时入口。核对应用、账号以及授权范围。只需当前用户的 Microsoft Graph 委托权限 `User.Read` 和 `Files.Read`，无需全组织同意。MSAL 还会请求登录和维持访问所需的标准范围。
5. 打开终端打印的本机 HTML 路径。Windows 的真实报告位于 `%LOCALAPPDATA%\M365DriveInsights`，其他平台默认使用 `~/.local/share/M365DriveInsights`。报告包含文件路径，请仅在受信任设备上查看。

### Windows 自动化测试

| 命令 | 作用 |
| --- | --- |
| `node index.mjs --connect` | 交互登录，核对租户与账号后，在当前 Windows 用户下加密保存 MSAL 缓存，并生成报告 |
| `node index.mjs --check` | 复用授权验证 `/me` 和 OneDrive 根目录，最多取一条 ID 和大小，不写报告 |
| `node index.mjs --report` | 复用授权生成新的空间报告 |
| `node index.mjs --live` | 交互登录并生成报告，本次不使用持久缓存 |

缓存保存在 `%LOCALAPPDATA%\M365DriveInsights\auth`，使用当前用户的 Windows DPAPI 保护。同一 Windows 用户下运行的程序可以访问缓存，因此只建议在受信任设备上启用。清除本机授权时，先停止相关任务，删除该目录下对应客户端 ID 的 `.dpapi` 文件。如需撤销云端授权，使用 [Microsoft 我的应用](https://myapps.microsoft.com/) 或联系租户管理员。静默验证失败时退出，不自动打开登录页。

## 如何解读结果

- 真实报告通过 [Graph delta 接口](https://learn.microsoft.com/en-us/graph/api/driveitem-delta?view=graph-rest-1.0) 枚举当前用户的 OneDrive，按最终版本和父目录 ID 构建路径。每次从头读取，分页地址不落盘。单次最多 100 页或 50,000 个项目。达到限制、读取中断或跳过共享快捷方式、包等项目时会标注“部分结果”。
- [逐目录查询](https://learn.microsoft.com/en-us/graph/api/driveitem-list-children?view=graph-rest-1.0) 的实现保留在 `lib/inventory.mjs`，用于离线样例和比较分页行为。
- 统计范围限于已读普通文件的大小，不计回收站和历史版本。未下载正文，无法判定内容相同。疑似重复项只按文件名和字节数匹配，不能据此直接删除。
- 账号服务计划来自 [Graph 用户信息](https://learn.microsoft.com/en-us/graph/api/user-get?view=graph-rest-1.0)，按服务名称汇总。开发订阅状态以开发者中心显示为准。
- 登录或账号核对失败时退出码为 1。已生成报告但扫描不完整时退出码为 2。HTTP 429 和 503 按 Retry-After 做有限重试。

## 测试与发布

```sh
node --test
node verify.mjs
node verify.mjs --signed-in
```

第一条运行离线测试。第二条在离线测试通过后，检查公开 Graph 架构及 Azure 和 Entra 配置。第三条包含前两步并用已授权的 Windows 测试账号做小范围集成测试。按需要选择一条即可。新增 Graph 查询字段时，请一并更新 `verify.mjs` 的字段列表和相应的测试用例。

提交前检查文件清单。请将真实报告、本机配置、缓存、临时日志及依赖目录留在本机。
