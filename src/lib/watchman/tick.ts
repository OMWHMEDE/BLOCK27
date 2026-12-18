import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { lockUser } from "@/lib/watchman/lock";
import { findHealthIssues } from "@/lib/watchman/pulse";
import { dailyDigest, findAlerts } from "@/lib/watchman/rules";
import { edit, send } from "@/lib/watchman/telegram";

export const DECIDE_MINUTES = 10;
const REPORT_HOUR_UTC = 8;

export const decisionButtons = (id: number) => [
  { text: "BLOCK", data: `b:${id}` },
  { text: "LEAVE IT", data: `l:${id}` },
];
export const unlockButton = (id: number) => [{ text: "UNLOCK", data: `u:${id}` }];

// One pass: raise new alerts (Watchman + Pulse), lock what nobody answered,
// send the morning report.
export async function tick(admin: SupabaseClient) {
  let raised = 0;
  let autoLocked = 0;

  // 1. New alerts. dedupe_key is unique, so an alert already raised today is
  //    skipped by the insert itself.
  // Pulse rides on the same pass: app-health problems are info alerts.
  const found = [...(await findAlerts(admin)), ...(await findHealthIssues(admin))];
  for (const f of found) {
    const { data, error } = await admin
      .from("watch_alerts")
      .upsert(
        {
          kind: f.kind,
          user_id: f.userId,
          detail: f.detail,
          dedupe_key: f.dedupeKey,
          status: f.needsDecision ? "open" : "info",
        },
        { onConflict: "dedupe_key", ignoreDuplicates: true },
      )
      .select("id")
      .maybeSingle();
    if (error || !data) continue;
    raised++;
    const messageId = await send(f.text, f.needsDecision ? decisionButtons(data.id) : undefined);
    if (messageId) {
      await admin.from("watch_alerts").update({ telegram_message_id: messageId }).eq("id", data.id);
    }
  }

  // 2. Account alerts with no answer after 10 minutes: lock them.
  const { data: stale } = await admin
    .from("watch_alerts")
    .select("id, user_id, telegram_message_id, kind, detail")
    .eq("status", "open")
    .lt("created_at", new Date(Date.now() - DECIDE_MINUTES * 60_000).toISOString())
    .limit(100);
  for (const a of stale ?? []) {
    const locked = a.user_id ? await lockUser(admin, a.user_id) : false;
    await admin
      .from("watch_alerts")
      .update({ status: locked ? "auto_locked" : "left", decided_at: new Date().toISOString() })
      .eq("id", a.id)
      .eq("status", "open");
    if (locked) autoLocked++;
    if (a.telegram_message_id) {
      await edit(
        a.telegram_message_id,
        `WATCHMAN — ${a.kind}\n\nAccount ${String(a.user_id).slice(0, 8)}\nNo answer in ${DECIDE_MINUTES} minutes. ${locked ? "Locked." : "Could not lock — left as is."}`,
        locked ? unlockButton(a.id) : undefined,
      );
    }
  }

  // 3. Morning report, once a day.
  if (new Date().getUTCHours() === REPORT_HOUR_UTC) {
    const key = `report:${new Date().toISOString().slice(0, 10)}`;
    const { data } = await admin
      .from("watch_alerts")
      .upsert({ kind: "report", dedupe_key: key, status: "info" }, { onConflict: "dedupe_key", ignoreDuplicates: true })
      .select("id")
      .maybeSingle();
    if (data) await send(await dailyDigest(admin));
  }

  return { raised, autoLocked };
}
