# 文件空间统计 API

使用 Node.js 22 或更新版本，无需安装依赖。运行 `node api/server.mjs` 在本机 127.0.0.1 的 8080 端口启动服务。运行 `node --test api/server.test.mjs` 在临时端口执行真实 HTTP 测试。

- `GET /health` 返回服务状态和版本。
- `POST /v1/storage/summary` 接收 JSON 格式的文件扩展名与字节数，返回数量、总大小、最大文件大小和按类型汇总的结果。扩展名忽略大小写，仅支持 1 至 16 个英文字母或数字。单次请求最多 500 条、64 KiB。

```powershell
$body = '{"files":[{"extension":"pdf","size":70},{"extension":"PDF","size":30}]}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8080/v1/storage/summary -ContentType application/json -Body $body
```

示例应返回 2 个文件、100 字节、最大 70 字节。服务无登录要求，只用于匿名统计测试。不要发送文件名、文件内容、真实账号或令牌。服务不写数据库，不访问 Graph。

## Azure App Service

部署需要有效 Azure 订阅和可用的免费 F1 Linux 计划。仅打包本目录中的 server.mjs 到部署包根目录，选择受支持的 Node.js 运行时，启动命令为 `node server.mjs`。服务读取平台提供的 PORT。关闭额外计费的监控与日志，不创建存储账户。免费层不可用时停止部署。上线后通过 HTTPS 对上述两个端点使用相同样例做验证。
