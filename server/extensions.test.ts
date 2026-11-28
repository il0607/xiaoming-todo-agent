import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { createJsonTaskStore } from "./task-store.ts";
import { createRequestLedger } from "./request-ledger.ts";
import { createAgent } from "./agent.ts";
import { shanghaiDate } from "../shared/task-fields.ts";
import { createLocalApp } from "./local-app.ts";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

test("本机空间 HTTP 数据分离并拒绝任意路径", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "todo-profiles-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const server = createLocalApp(dir).listen(0, "127.0.0.1");
  t.after(() => server[Symbol.asyncDispose]());
  await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/tasks`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Local-Profile": "work" },
    body: JSON.stringify({
      title: "工作任务",
      dueAt: "2026-11-28T10:00:00+08:00",
      priority: "high",
    }),
  });
  assert.equal(response.status, 201);
  assert.equal(
    (await (await fetch(url, { headers: { "X-Local-Profile": "work" } })).json()).length,
    1,
  );
  assert.deepEqual(await (await fetch(url)).json(), []);
  assert.deepEqual(
    await (await fetch(url, { headers: { "X-Local-Profile": "personal" } })).json(),
    [],
  );
  assert.equal((await fetch(url, { headers: { "X-Local-Profile": "../escape" } })).status, 400);
});

test("请求结果跨实例重放；不确定结果拒绝重做；不同空间独立", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "todo-ledger-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let calls = 0;
  const action = async () => {
    calls++;
    return "已完成";
  };
  const file = join(dir, "requests.sqlite");
  assert.equal(await createRequestLedger(file)("id", "body", action), "已完成");
  assert.equal(await createRequestLedger(file)("id", "body", action), "已完成");
  assert.equal(calls, 1);
  await assert.rejects(createRequestLedger(file)("id", "other", action), /其他内容/);
  await assert.rejects(
    createRequestLedger(file)("crash", "body", async () => {
      throw new Error("crash");
    }),
  );
  await assert.rejects(createRequestLedger(file)("crash", "body", action), /尚未确认/);
  assert.equal(calls, 1);
  await createRequestLedger(join(dir, "other.sqlite"))("id", "body", action);
  assert.equal(calls, 2);
});

test("子任务防循环、防孤立、完成顺序及日期优先级持久化", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "todo-fields-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "tasks.json");
  const store = createJsonTaskStore(file);
  const parent = store.create("项目");
  const child = store.create("设计", {
    parentId: parent.id,
    dueAt: "2026-11-28T09:00:00+08:00",
    priority: "high",
  });
  assert.throws(() => store.update(parent.id, { parentId: child.id }), /循环/);
  assert.throws(() => store.remove(parent.id), /子任务/);
  assert.throws(() => store.update(parent.id, { done: true }), /子任务/);
  assert.throws(() => store.create("错误", { parentId: "missing" }), /不存在/);
  assert.deepEqual(createJsonTaskStore(file).list(), [parent, child]);
  store.update(child.id, { done: true });
  store.update(parent.id, { done: true });
  assert.throws(() => store.update(child.id, { done: false }), /父任务/);
  const before = store.list()[0];
  store.update(parent.id, { title: "新项目" });
  assert.equal(store.remove(parent.id, before), false);
});

test("多个进程写入同一文件不丢任务", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "todo-process-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "tasks.json");
  const moduleUrl = new URL("./task-store.ts", import.meta.url).href;
  await Promise.all(
    [0, 1, 2].map(
      (worker) =>
        new Promise<void>((resolve, reject) => {
          const script = `import {createJsonTaskStore} from ${JSON.stringify(moduleUrl)}; const store=createJsonTaskStore(${JSON.stringify(file)}); for(let i=0;i<10;i++) store.create(${JSON.stringify(String(worker))}+':'+i);`;
          const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
            windowsHide: true,
            stdio: "pipe",
          });
          let error = "";
          child.stderr.on("data", (data) => {
            error += data;
          });
          child.on("error", reject);
          child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(error))));
        }),
    ),
  );
  assert.equal(createJsonTaskStore(file).list().length, 30);
});

test("日期筛选按上海日期；修改先确认才生效", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "todo-date-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createJsonTaskStore(join(dir, "tasks.json"));
  const today = shanghaiDate(new Date());
  const task = store.create("今日任务", { dueAt: today + "T09:00:00+08:00" });
  store.create("远期任务", { dueAt: "2099-01-01T09:00:00+08:00" });
  let intent: unknown = { action: "list", status: "all", due: "today" };
  const reply = createAgent(store, async () => intent);
  const ask = () => reply([{ role: "user", content: "测试" }]);
  const list = await ask();
  assert.match(list, /今日任务/);
  assert.doesNotMatch(list, /远期任务/);
  intent = { action: "update", id: task.id, priority: "high" };
  const proposal = await ask();
  assert.equal(store.list()[0].priority, undefined);
  const code = /确认修改 ([a-f0-9]{16})/.exec(proposal)![1];
  await reply([{ role: "user", content: `确认修改 ${code}` }]);
  assert.equal(store.list()[0].priority, "high");
  assert.equal(shanghaiDate(new Date("2026-11-27T16:00:00Z")), "2026-11-28");
});
