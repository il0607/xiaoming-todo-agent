import { z } from "zod";

// 同时用于输入和历史数据显示，防止换行、控制字符伪造清单行。
export function singleLine(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

export const taskTitleSchema = z
  .string()
  .max(2000)
  .transform(singleLine)
  .pipe(z.string().min(1).max(200));
