# 本地运行与验证

## 安装

```sh
git clone https://github.com/il0607/xiaoming-todo-agent.git
cd xiaoming-todo-agent
npm ci
```

需要 Node.js >= 24.12。在 PowerShell 中复制配置：

```powershell
Copy-Item .env.example .env
```

仅在尚无 `.env` 时执行复制，已有配置不要覆盖。使用编辑器在本地填写 `DEEPSEEK_API_KEY`。macOS/Linux 可用 `cp .env.example .env`。模型名由 `DEEPSEEK_MODEL` 设置。

## 启动

```sh
npm run dev
```

打开 http://127.0.0.1:3000。启动时会构建前端；修改 TSX 后需另行运行 `npm run build` 并刷新。服务端源码修改会自动重启。

若端口已占用，PowerShell 可先执行 `$env:PORT = "3001"`，再启动。服务仅监听 127.0.0.1。

聊天会执行中文任务操作，不再返回模板的固定欢迎语。缺少密钥、网络失败或模型输出无效时，会提示本轮没有执行任务操作。修正配置后重启服务。

## 接口与数据

- `POST /api/chat`：请求体为 `{"messages":[{"role":"user","content":"看看清单"}]}`，响应为 `{"reply":"..."}`。
- `GET /api/tasks`：查询真实任务，独立于聊天和模型。
- 新增、修改和删除接口见 [server/openapi.yaml](server/openapi.yaml)。

任务文件是 `data/tasks.json`，在首次写入时创建。刷新或重启不会清空任务，但页面聊天历史不会保存。

## 验收

按 README 的对话逐条验证；删除需先核对标题，再按提示发送“确认删除 确认码”，也可取消。同时读取任务 API，避免只凭回复判断成功。之后测试否定、同名或相似标题、指代不明、模型连接异常，以及刷新/重启后的持久化。

自动检查：

```sh
npm test
npm run typecheck
npm run lint
npm run fmt:check
npm run build
```

自动测试不调用真实模型，不产生模型费用。测试用独立临时目录，不改动个人任务数据。

`npm start` 不自动构建前端；使用它之前先运行 `npm run build`。停止服务可在终端按 Ctrl+C。
