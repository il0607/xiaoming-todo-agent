# 运行、测试与数据维护

## 安装与运行

需要 Node.js >= 24.12。

```sh
git clone https://github.com/il0607/xiaoming-todo-agent.git
cd xiaoming-todo-agent
npm ci
```

仅当 .env 不存在时，在 PowerShell 执行 Copy-Item .env.example .env。用编辑器填写 DEEPSEEK_API_KEY，保存后重启服务；不要把密钥发到聊天或提交仓库。

```sh
npm run dev
```

打开 http://127.0.0.1:3000。npm start 前需先 npm run build。前端改动需重新构建。Ctrl+C 停止前台服务。

## 资料空间与接口

页面右上角切换默认/个人/工作空间，切换会刷新聊天历史。它是本机资料分类，不是登录或权限系统。HTTP 使用 X-Local-Profile: default/personal/work，其他值返回 400。

- POST /api/chat：messages 数组，可附 UUID requestId 启用持久化去重。
- GET /api/tasks：当前空间的真实任务数据。
- POST /api/tasks：title，可附 dueAt、priority、parentId。
- PATCH /api/tasks/:id：修改 title、done 及元数据；dueAt/parentId 为 null 表示清除。
- DELETE /api/tasks/:id：直接删除；存在子任务时拒绝。REST 不执行聊天确认。

完整任务字段见 server/openapi.yaml。时间需使用带时区 ISO，例如 2026-11-28T15:00:00+08:00。

## 数据与恢复

默认空间保留 data/tasks.json；其他空间在 data/profiles/personal、data/profiles/work。各目录保存 requests.sqlite、tasks.json.lock.sqlite。

不要同时运行旧版无锁服务与新版服务，也不要在服务运行时手工改任务文件。备份前停止所有实例，整体备份 data 目录；不要只复制活跃 SQLite 主文件。

请求显示“结果尚未确认”时，先查看任务实际状态。不要自动换 requestId 重试，可能重复操作。确认未执行后才由使用者明确发起新请求；当前没有自动修复或请求历史管理界面。

确认码重启后失效，请重新发起操作。网页清单每三十秒检查到期任务，网页关闭时没有提醒。

## 验证

运行 npm test、npm run typecheck、npm run lint、npm run fmt:check、npm run build。测试不调用付费模型，使用独立临时数据。按 README 对话测试模型，并核对任务 API、空间切换、确认、刷新和重启行为。
