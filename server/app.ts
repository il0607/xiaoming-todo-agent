import { resolve } from "node:path";
import { createHash } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { chatRequestSchema, type ChatMessage } from "../shared/chat.ts";
import type { TaskStore } from "./task-store.ts";
import { taskRouter } from "./tasks.ts";
import { createRequestLedger } from "./request-ledger.ts";

interface AppDependencies {
  reply(messages: ChatMessage[]): Promise<string>;
  tasks: TaskStore;
  ledgerPath?: string;
}

export function createApp({ reply, tasks, ledgerPath }: AppDependencies) {
  const durable = ledgerPath ? createRequestLedger(ledgerPath) : undefined;
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  // 有界、单进程去重。进行中的请求共享同一个 Promise；成功/失败均保留十分钟。
  const requests = new Map<
    string,
    { fingerprint: string; result: Promise<string>; expires: number }
  >();

  app.post("/api/chat", async (req, res) => {
    const input = chatRequestSchema.safeParse(req.body);
    if (!input.success) {
      return res.status(400).json({ error: "请提供对话记录，并以用户消息结尾。" });
    }
    const { messages, requestId } = input.data;
    if (!requestId) return res.json({ reply: await reply(messages) });
    for (const [id, entry] of requests) {
      if (entry.expires <= Date.now()) requests.delete(id);
    }
    const fingerprint = createHash("sha256").update(JSON.stringify(messages)).digest("hex");
    let entry = requests.get(requestId);
    if (entry && entry.fingerprint !== fingerprint) {
      return res.status(409).json({ error: "请求编号已用于其他消息，请重新发送。" });
    }
    if (!entry) {
      if (requests.size >= 500)
        return res.status(503).json({ error: "请求记录已满，请稍后重试。" });
      entry = {
        fingerprint,
        result: Promise.resolve().then(() =>
          durable ? durable(requestId, fingerprint, () => reply(messages)) : reply(messages),
        ),
        expires: Infinity,
      };
      requests.set(requestId, entry);
      const saved = entry;
      void saved.result.then(
        () => {
          saved.expires = Date.now() + 10 * 60_000;
        },
        () => {
          saved.expires = Date.now() + 10 * 60_000;
        },
      );
    }
    const answer = await entry.result;
    res.json({ reply: answer });
  });

  app.use("/api/tasks", taskRouter(tasks));
  app.use("/api", (_req, res) => res.status(404).json({ error: "接口不存在。" }));
  app.use(handleApiError);

  app.use(express.static(resolve("public")));
  app.get("/assets/chat.js", (_req, res) => res.sendFile(resolve("dist/chat.js")));
  return app;
}

const handleApiError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error.status === 409) return res.status(409).json({ error: error.message });
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "请求需要使用有效的 JSON。" });
  }
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: "对话太长，请刷新后开始新的对话。" });
  }
  console.error(error);
  res.status(500).json({ error: "服务暂时无法处理请求，请稍后重试。" });
};
