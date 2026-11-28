import { useEffect, useState } from "react";
import { singleLine } from "../shared/task-title.ts";
export function profileHeaders() {
  return { "X-Local-Profile": localStorage.getItem("xiaoming-profile") || "default" };
}
interface Task {
  id: string;
  title: string;
  done: boolean;
  dueAt?: string | null;
  priority?: string | number;
  parentId?: string | null;
}
export function TaskOverview({ refresh }: { refresh: number }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const controller = new AbortController();
    async function update() {
      try {
        const response = await fetch("/api/tasks", {
          headers: profileHeaders(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("无法读取任务");
        const data = await response.json();
        if (!controller.signal.aborted) {
          setTasks(data);
          setError("");
          setNow(Date.now());
        }
      } catch {
        if (!controller.signal.aborted) setError("任务列表暂不可用，请稍后刷新。");
      }
    }
    void update();
    const timer = setInterval(() => void update(), 30_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [refresh]);
  const due = tasks.filter((task) => !task.done && task.dueAt && Date.parse(task.dueAt) <= now);
  return (
    <section
      aria-label="真实任务清单"
      style={{
        padding: "12px 20px",
        maxHeight: "220px",
        overflow: "auto",
        borderBottom: "1px solid #ddd",
      }}
    >
      <strong>任务清单（{tasks.length}）</strong>
      <small> · 到期提示每 30 秒更新，需保持网页打开</small>
      {error && <p role="alert">{error}</p>}
      {due.length > 0 && <p role="status">有 {due.length} 条未完成任务已到期。</p>}
      <ul>
        {tasks.map((task) => (
          <li key={task.id}>
            {task.done ? "✓ 已完成" : "○ 待办"} · {singleLine(task.title)} · 优先级{" "}
            {task.priority || "medium"}
            {task.dueAt && (
              <>
                {" "}
                · 到期 {new Date(task.dueAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
                （上海）
              </>
            )}
            {task.parentId && (
              <>
                {" "}
                · 子任务 /{" "}
                {singleLine(
                  tasks.find((parent) => parent.id === task.parentId)?.title || "父任务不存在",
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
