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
  // Trimmed on both sides: a secret copied from a phone often carries a stray
  // space or line break, and that alone was turning every tick into a 401.
  const secret = process.env.CRON_SECRET?.trim();
  const auth = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!secret || auth !== secret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  await ensureWebhook(new URL(request.url).origin);
  const result = await tick(createAdminClient());
  console.log(`[watchman] tick raised=${result.raised} autoLocked=${result.autoLocked}`);
  return NextResponse.json({ ok: true, ...result });
}

