import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { lockUser, unlockUser } from "@/lib/watchman/lock";
import { answer, chatId, edit, send, webhookSecret } from "@/lib/watchman/telegram";
import { DECIDE_MINUTES, unlockButton } from "@/lib/watchman/tick";

// Telegram calls this when the founder presses BLOCK / LEAVE IT / UNLOCK, or
// sends /status. Two checks before anything runs: Telegram's secret header
// (only our bot knows it) and the chat id (only the founder's chat counts).
export const runtime = "nodejs";

type Update = {
  callback_query?: {
    id: string;
    data?: string;
    message?: { message_id: number; chat: { id: number } };
  };
  message?: { text?: string; chat: { id: number } };
};

export async function POST(request: Request) {
  const secret = webhookSecret();
  if (!secret || request.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const update = (await request.json().catch(() => null)) as Update | null;
  const mine = (id?: number) => id !== undefined && String(id) === chatId();
  const admin = createAdminClient();

  // A button.
  const cb = update?.callback_query;
  if (cb && mine(cb.message?.chat.id)) {
    const [action, raw] = (cb.data ?? "").split(":");
    const id = Number(raw);
    const { data: alert } = await admin
      .from("watch_alerts")
      .select("id, user_id, kind, status, telegram_message_id")
      .eq("id", id)
      .maybeSingle();
    if (!alert?.user_id) {
      await answer(cb.id, "Not found.");
      return NextResponse.json({ ok: true });
    }
    const who = `Account ${alert.user_id.slice(0, 8)}`;
    const messageId = cb.message?.message_id ?? alert.telegram_message_id;
    const now = new Date().toISOString();

    if (action === "b") {
      const ok = await lockUser(admin, alert.user_id);
      await admin.from("watch_alerts").update({ status: ok ? "blocked" : "left", decided_at: now }).eq("id", id);
      await answer(cb.id, ok ? "Locked." : "Could not lock.");
      if (messageId) await edit(messageId, `WATCHMAN — ${alert.kind}\n\n${who}\n${ok ? "BLOCKED by you." : "Could not lock (owner account?)."}`, ok ? unlockButton(id) : undefined);
    } else if (action === "l") {
      // LEAVE IT on an account already auto-locked also gives it back.
      if (alert.status === "auto_locked" || alert.status === "blocked") await unlockUser(admin, alert.user_id);
      await admin.from("watch_alerts").update({ status: "left", decided_at: now }).eq("id", id);
      await answer(cb.id, "Left alone.");
      if (messageId) await edit(messageId, `WATCHMAN — ${alert.kind}\n\n${who}\nLEFT ALONE by you.`);
    } else if (action === "u") {
      const ok = await unlockUser(admin, alert.user_id);
      await admin.from("watch_alerts").update({ status: ok ? "unlocked" : alert.status, decided_at: now }).eq("id", id);
      await answer(cb.id, ok ? "Unlocked." : "Could not unlock.");
      if (messageId) await edit(messageId, `WATCHMAN — ${alert.kind}\n\n${who}\n${ok ? "UNLOCKED by you." : "Unlock failed. Try again."}`, ok ? undefined : unlockButton(id));
    } else {
      await answer(cb.id, "Unknown.");
    }
    return NextResponse.json({ ok: true });
  }

  // /status: today at a glance.
  const msg = update?.message;
  if (msg && mine(msg.chat.id) && msg.text?.trim().toLowerCase().startsWith("/status")) {
    const midnight = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
    const [{ data: usage }, { count: open }, { count: signups }] = await Promise.all([
      admin.from("ai_usage").select("cost_usd").gte("created_at", midnight).limit(50000),
      admin.from("watch_alerts").select("id", { count: "exact", head: true }).eq("status", "open"),
      admin.from("users").select("id", { count: "exact", head: true }).gte("created_at", midnight),
    ]);
    const spend = (usage ?? []).reduce((s, r) => s + Number(r.cost_usd), 0);
    await send(
      `WATCHMAN — today so far\n\nAI spend: $${spend.toFixed(2)} (${usage?.length ?? 0} calls)\nNew accounts: ${signups ?? 0}\nWaiting on you: ${open ?? 0} (auto-lock after ${DECIDE_MINUTES} min)`,
    );
  }

  return NextResponse.json({ ok: true });
}
