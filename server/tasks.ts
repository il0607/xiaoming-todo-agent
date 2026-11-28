import { Router } from "express";
import { z } from "zod";
import type { TaskStore } from "./task-store.ts";
import { taskTitleSchema } from "../shared/task-title.ts";
import { taskFields } from "../shared/task-fields.ts";

const createTaskSchema = z.strictObject({ title: taskTitleSchema, ...taskFields });
const updateTaskSchema = createTaskSchema
  .partial()
  .extend({ done: z.boolean().optional() })
  .refine((changes) => Object.keys(changes).length > 0);

const taskNotFound = { error: "找不到这条任务。" };

export function taskRouter(tasks: TaskStore) {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json(tasks.list());
  });

  router.post("/", (req, res) => {
    const input = createTaskSchema.safeParse(req.body);
    if (!input.success) {
      return res.status(400).json({ error: "请提供 1 至 200 个字符的任务标题。" });
    }
    try {
      res.status(201).json(tasks.create(input.data.title, input.data));
    } catch (error) {
      res.status(409).json({ error: error instanceof Error ? error.message : "无法创建任务" });
    }
  });

  router.patch("/:id", (req, res) => {
    const input = updateTaskSchema.safeParse(req.body);
    if (!input.success) {
      return res.status(400).json({ error: "请提供有效的 title 或 done 字段。" });
    }

    let updated;
    try {
      updated = tasks.update(req.params.id, input.data);
    } catch (error) {
      return res
        .status(409)
        .json({ error: error instanceof Error ? error.message : "无法修改任务" });
    }
    if (!updated) return res.status(404).json(taskNotFound);
    res.json(updated);
  });

  router.delete("/:id", (req, res) => {
    try {
      if (!tasks.remove(req.params.id)) return res.status(404).json(taskNotFound);
    } catch (error) {
      return res
        .status(409)
        .json({ error: error instanceof Error ? error.message : "无法删除任务" });
    }
    res.sendStatus(204);
  });

  return router;
}
