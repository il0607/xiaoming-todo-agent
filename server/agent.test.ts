import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createAgent } from "./agent.ts";
import { createJsonTaskStore } from "./task-store.ts";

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
    { action: "clarify", question: "你指哪一条？" },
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
