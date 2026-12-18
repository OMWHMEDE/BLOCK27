import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { ensureWebhook } from "@/lib/watchman/telegram";
import { tick } from "@/lib/watchman/tick";

// Watchman's heartbeat. Called every 5 minutes by Supabase pg_cron (Vercel Hobby
// crons run once a day, too slow for a 10-minute lock), authorised with
// CRON_SECRET. Without the secret set the route refuses, never runs open.
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  await ensureWebhook(new URL(request.url).origin);
  const result = await tick(createAdminClient());
  console.log(`[watchman] tick raised=${result.raised} autoLocked=${result.autoLocked}`);
  return NextResponse.json({ ok: true, ...result });
}
