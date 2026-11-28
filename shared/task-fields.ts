import { z } from "zod";
export const taskFields = {
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  parentId: z.string().min(1).nullable().optional(),
};
export function shanghaiDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
