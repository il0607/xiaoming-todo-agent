import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { DatabaseSync } from "node:sqlite";
import { taskFields } from "../shared/task-fields.ts";

const storedTask = z.looseObject({
  id: z.string(),
  title: z.string(),
  done: z.boolean(),
  ...taskFields,
  priority: z.union([z.enum(["low", "medium", "high"]), z.number()]).optional(),
});
const taskList = z.array(storedTask);
type Task = z.infer<typeof storedTask>;
export type TaskChanges = Partial<Pick<Task, "title" | "done" | "dueAt" | "priority" | "parentId">>;

export interface TaskStore {
  list(): Task[];
  create(title: string, fields?: TaskChanges): Task;
  update(id: string, changes: TaskChanges, expected?: Task): Task | undefined;
  remove(id: string, expected?: Task): boolean;
}

export function createJsonTaskStore(filename: string): TaskStore {
  function write<T>(action: () => T): T {
    mkdirSync(dirname(filename), { recursive: true });
    const lock = new DatabaseSync(filename + ".lock.sqlite", { timeout: 3000 });
    try {
      lock.exec("BEGIN IMMEDIATE");
      const result = action();
      lock.exec("COMMIT");
      return result;
    } finally {
      lock.close();
    }
  }
  function validate(tasks: Task[], task: Task) {
    const seen = new Set([task.id]);
    let parent = task.parentId;
    while (parent) {
      if (seen.has(parent)) throw new Error("子任务不能形成循环。");
      seen.add(parent);
      const item = tasks.find((entry) => entry.id === parent);
      if (!item) throw new Error("父任务不存在。");
      parent = item.parentId;
    }
    if (task.done && tasks.some((entry) => entry.parentId === task.id && !entry.done))
      throw new Error("请先完成所有子任务。");
    if (!task.done && task.parentId && tasks.find((entry) => entry.id === task.parentId)?.done)
      throw new Error("请先恢复父任务为待办。");
  }
  function list(): Task[] {
    if (!existsSync(filename)) return [];
    return taskList.parse(JSON.parse(readFileSync(filename, "utf8")));
  }

  // 同一服务进程内同步完成读写；替换文件前，原清单始终完整可读。
  function save(tasks: Task[]) {
    mkdirSync(dirname(filename), { recursive: true });
    const temporary = filename + ".tmp";
    writeFileSync(temporary, JSON.stringify(tasks, null, 2) + "\n");
    renameSync(temporary, filename);
  }

  return {
    list,

    create(title, fields = {}) {
      return write(() => {
        const tasks = list();
        const task = storedTask.parse({ ...fields, id: randomUUID(), title, done: false });
        validate(tasks, task);
        save([...tasks, task]);
        return task;
      });
    },

    update(id, changes, expected) {
      return write(() => {
        const tasks = list();
        const task = tasks.find((item) => item.id === id);
        if (!task) return undefined;
        if (expected && JSON.stringify(task) !== JSON.stringify(expected)) return undefined;

        Object.assign(task, changes);
        validate(tasks, task);
        save(tasks);
        return task;
      });
    },

    remove(id, expected) {
      return write(() => {
        const tasks = list();
        if (
          expected &&
          JSON.stringify(tasks.find((task) => task.id === id)) !== JSON.stringify(expected)
        )
          return false;
        if (tasks.some((task) => task.parentId === id))
          throw new Error("请先删除子任务，避免产生孤立任务。");
        const remaining = tasks.filter((task) => task.id !== id);
        if (remaining.length === tasks.length) return false;

        save(remaining);
        return true;
      });
    },
  };
}
