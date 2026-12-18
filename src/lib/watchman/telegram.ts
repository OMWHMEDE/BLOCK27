import "server-only";

import { createHash } from "node:crypto";

// The one channel Watchman talks on: a private Telegram bot that only messages
// the founder's chat. TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID live in Vercel.
// Without them Watchman still records alerts and still locks; it just can't ask.

export type Button = { text: string; data: string };

function token(): string | null {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}

export function chatId(): string | null {
  return process.env.TELEGRAM_CHAT_ID?.trim() || null;
}

export function telegramReady(): boolean {
  return Boolean(token() && chatId());
}

// The secret Telegram sends back on every webhook call, so nobody else can
// press our buttons. Derived from CRON_SECRET: one less env var to set.
export function webhookSecret(): string | null {
  const s = process.env.CRON_SECRET;
  if (!s) return null;
  return createHash("sha256").update(`watchman:${s}`).digest("hex").slice(0, 48);
}

async function call<T = unknown>(method: string, body: Record<string, unknown>): Promise<T | null> {
  const t = token();
  if (!t) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${t}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null;
    if (!json?.ok) {
      console.warn(`[watchman] telegram ${method} failed`, json?.description ?? res.status);
      return null;
    }
    return json.result ?? null;
  } catch (e) {
    console.warn(`[watchman] telegram ${method} failed`, e instanceof Error ? e.message : e);
    return null;
  }
}

function keyboard(buttons?: Button[]) {
  if (!buttons?.length) return undefined;
  return { inline_keyboard: [buttons.map((b) => ({ text: b.text, callback_data: b.data }))] };
}

// Returns the message id, so the buttons can be replaced once decided.
export async function send(text: string, buttons?: Button[]): Promise<number | null> {
  const chat = chatId();
  if (!chat) return null;
  const msg = await call<{ message_id: number }>("sendMessage", {
    chat_id: chat,
    text,
    reply_markup: keyboard(buttons),
    disable_web_page_preview: true,
  });
  return msg?.message_id ?? null;
}

export async function edit(messageId: number, text: string, buttons?: Button[]) {
  const chat = chatId();
  if (!chat) return;
  await call("editMessageText", {
    chat_id: chat,
    message_id: messageId,
    text,
    reply_markup: keyboard(buttons) ?? { inline_keyboard: [] },
    disable_web_page_preview: true,
  });
}

export async function answer(callbackId: string, text: string) {
  await call("answerCallbackQuery", { callback_query_id: callbackId, text });
}

// Points the bot's button presses at this deployment. Cheap to check, so the
// tick does it every run: a new domain or a rotated secret heals itself.
export async function ensureWebhook(origin: string) {
  const secret = webhookSecret();
  if (!token() || !secret) return;
  const url = `${origin}/api/watchman/telegram`;
  const info = await call<{ url?: string }>("getWebhookInfo", {});
  if (info?.url === url) return;
  await call("setWebhook", {
    url,
    secret_token: secret,
    allowed_updates: ["callback_query", "message"],
  });
}
