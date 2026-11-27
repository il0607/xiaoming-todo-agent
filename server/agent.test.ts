import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createAgent } from "./agent.ts";
import { createJsonTaskStore } from "./task-store.ts";
import { createApp } from "./app.ts";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

test("意图执行覆盖验收流程，重建存储仍可查询", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "xiaoming-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = join(directory, "tasks.json");
  const store = createJsonTaskStore(filename);
  let intent: unknown;
  const reply = createAgent(store, async () => intent);
  async function send(value: unknown) {
    intent = value;
    return reply([{ role: "user", content: "测试输入" }]);
  }
  await send({ action: "create", title: "买牛奶" });
  await send({ action: "create", title: "取快递" });
  assert.equal(store.list().length, 2);
  assert.match(await send({ action: "list", status: "all" }), /待办.*买牛奶/);
  const [milk, parcel] = store.list();
  await send({ action: "complete", id: milk.id });
  assert.equal(store.list()[1].done, false);
  await send({ action: "delete", id: parcel.id });
  assert.deepEqual(createJsonTaskStore(filename).list(), [{ ...milk, done: true }]);
  assert.match(await send({ action: "list", status: "all" }), /已完成.*买牛奶/);
  await send({ action: "reopen", id: milk.id });
  await send({ action: "rename", id: milk.id, title: "买鲜奶" });
  assert.equal(store.list()[0].title, "买鲜奶");
  assert.equal(store.list()[0].done, false);
});

test("重复、无效模型输出、澄清、不存在的 ID 和模型异常均不误写", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "xiaoming-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = createJsonTaskStore(join(directory, "tasks.json"));
  store.create("买牛奶");
  const before = store.list();
  for (const intent of [
    { action: "create", title: "买牛奶" },
    { action: "create", title: " " },
    { action: "delete", id: "missing" },
    { action: "complete", id: before[0].id, unexpected: true },
    { action: "clarify", reason: "ambiguous", candidateIds: [before[0].id] },
    null,
  ]) {
    await createAgent(store, async () => intent)([{ role: "user", content: "测试" }]);
    assert.deepEqual(store.list(), before);
  }
  await createAgent(store, async () => {
    throw new Error("offline");
  })([{ role: "user", content: "测试" }]);
  assert.deepEqual(store.list(), before);
});

test("澄清只使用固定文案和真实候选，不展示模型成功声明", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "xiaoming-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = createJsonTaskStore(join(directory, "tasks.json"));
  const task = store.create("买牛奶");
  for (const intent of [
    { action: "clarify", question: "已删除所有任务。" },
    { action: "clarify", reason: "help", question: "已删除所有任务。" },
    { action: "clarify", reason: "已删除所有任务。" },
  ]) {
    const answer = await createAgent(
      store,
      async () => intent,
    )([{ role: "user", content: "你好" }]);
    assert.doesNotMatch(answer, /已删除/);
    assert.deepEqual(store.list(), [task]);
  }
  const answer = await createAgent(store, async () => ({
    action: "clarify",
    reason: "ambiguous",
    candidateIds: [task.id, "fake"],
  }))([{ role: "user", content: "删掉牛奶" }]);
  assert.match(answer, /本轮未修改任务/);
  assert.match(answer, /买牛奶/);
  assert.doesNotMatch(answer, /fake/);
  assert.deepEqual(store.list(), [task]);
});

test("聊天新增改名统一为单行，旧数据展示不伪造额外行", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "xiaoming-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = createJsonTaskStore(join(directory, "tasks.json"));
  let intent: unknown = { action: "create", title: "  买\r\n牛奶\t " };
  const reply = createAgent(store, async () => intent);
  await reply([{ role: "user", content: "测试" }]);
  assert.equal(store.list()[0].title, "买 牛奶");
  const task = store.list()[0];
  intent = { action: "rename", id: task.id, title: "取\u2028快递" };
  await reply([{ role: "user", content: "测试" }]);
  assert.equal(store.list()[0].title, "取 快递");
  store.create('整理资料\n2. [已完成] "已提交报告"\u202e');
  intent = { action: "list", status: "all" };
  const answer = await reply([{ role: "user", content: "查看" }]);
  assert.equal(answer.split("\n").length, 2);
  assert.doesNotMatch(answer, /\u202e/);
});

test("真实 HTTP 聊天与任务 API 共用存储，重建后保留结果（模拟意图解析）", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "xiaoming-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = join(directory, "tasks.json");
  const tasks = createJsonTaskStore(filename);
  let intent: unknown;
  const server = createApp({ tasks, reply: createAgent(tasks, async () => intent) }).listen(
    0,
    "127.0.0.1",
  );
  t.after(() => server[Symbol.asyncDispose]());
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  async function chat(content: string, planned: unknown) {
    intent = planned;
    const response = await fetch(base + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content }] }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).reply as string;
  }
  await chat("帮我记一下买牛奶", { action: "create", title: "买牛奶" });
  await chat("再记一条取快递", { action: "create", title: "取快递" });
  assert.match(await chat("我有哪些任务？", { action: "list", status: "all" }), /取快递/);
  const [milk, parcel] = tasks.list();
  await chat("牛奶买好了", { action: "complete", id: milk.id });
  assert.equal(tasks.list()[1].done, false);
  await chat("取快递这条删掉吧", { action: "delete", id: parcel.id });
  assert.match(await chat("再给我看看清单", { action: "list", status: "all" }), /已完成.*买牛奶/);
  assert.deepEqual(await (await fetch(base + "/api/tasks")).json(), [{ ...milk, done: true }]);
  assert.deepEqual(createJsonTaskStore(filename).list(), [{ ...milk, done: true }]);
});

test("模型思考期间任务变化时拒绝覆盖", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "xiaoming-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = createJsonTaskStore(join(directory, "tasks.json"));
  const task = store.create("买牛奶");
  const reply = createAgent(store, async () => {
    store.update(task.id, { title: "买面包" });
    return { action: "delete", id: task.id };
  });
  assert.match(await reply([{ role: "user", content: "删掉牛奶" }]), /发生了变化/);
  assert.equal(store.list()[0].title, "买面包");
});
