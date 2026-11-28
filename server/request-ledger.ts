import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// 先记录请求再执行：进程崩溃时保留 pending，拒绝盲目重做不确定的操作。
export function createRequestLedger(filename: string) {
  mkdirSync(dirname(filename), { recursive: true });
  function open() {
    const db = new DatabaseSync(filename, { timeout: 3000 });
    db.exec(
      "CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, reply TEXT)",
    );
    return db;
  }
  return async (
    id: string,
    fingerprint: string,
    action: () => Promise<string>,
  ): Promise<string> => {
    const db = open();
    try {
      const inserted = db
        .prepare("INSERT OR IGNORE INTO requests (id, fingerprint) VALUES (?, ?)")
        .run(id, fingerprint);
      if (!inserted.changes) {
        const row = db.prepare("SELECT fingerprint, reply FROM requests WHERE id = ?").get(id)!;
        if (row.fingerprint !== fingerprint)
          throw Object.assign(new Error("请求编号已用于其他内容。"), { status: 409 });
        if (row.reply === null)
          throw Object.assign(
            new Error(
              "该请求正在处理或结果尚未确认，请查看任务清单；为避免重复执行，本次没有重做。",
            ),
            { status: 409 },
          );
        return String(row.reply);
      }
    } finally {
      db.close();
    }
    const reply = await action();
    const writer = open();
    try {
      writer.prepare("UPDATE requests SET reply = ? WHERE id = ?").run(reply, id);
    } finally {
      writer.close();
    }
    return reply;
  };
}
