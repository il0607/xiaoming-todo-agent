import type { ChatMessage } from "../shared/chat.ts";
import { profileHeaders } from "./TaskOverview.tsx";

export async function requestReply(messages: ChatMessage[], requestId: string): Promise<string> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...profileHeaders() },
    body: JSON.stringify({ messages, requestId }),
  });
  const body: unknown = await response.json();
  if (typeof body === "object" && body !== null) {
    if (response.ok && "reply" in body && typeof body.reply === "string") return body.reply;
    if ("error" in body && typeof body.error === "string") throw new Error(body.error);
  }
  throw new Error("服务暂时不可用。");
}
