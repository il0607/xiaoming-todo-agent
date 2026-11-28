import express from "express";
import { join } from "node:path";
import { createApp } from "./app.ts";
import { createAgent } from "./agent.ts";
import { createJsonTaskStore } from "./task-store.ts";

// 本机资料空间选择器，不是身份认证。不可将此应用直接暴露到公网。
export function createLocalApp(dataDirectory = "data") {
  const app = express();
  const profiles = new Map<string, ReturnType<typeof createApp>>();
  app.use((req, res, next) => {
    const profile = req.get("X-Local-Profile") || "default";
    if (!["default", "personal", "work"].includes(profile))
      return res.status(400).json({ error: "未知的本机资料空间。" });
    let selected = profiles.get(profile);
    if (!selected) {
      const directory =
        profile === "default" ? dataDirectory : join(dataDirectory, "profiles", profile);
      const tasks = createJsonTaskStore(join(directory, "tasks.json"));
      selected = createApp({
        reply: createAgent(tasks),
        tasks,
        ledgerPath: join(directory, "requests.sqlite"),
      });
      profiles.set(profile, selected);
    }
    selected(req, res, next);
  });
  return app;
}
