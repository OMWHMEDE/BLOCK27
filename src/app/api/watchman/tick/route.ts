import { createHash } from "node:crypto";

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
    // Says HOW the two differ without saying what either is: their lengths and
    // the first 6 characters of a one-way hash. Enough to spot a missing or
    // changed character from the Supabase side.
    return NextResponse.json(
      {
        error: "unauthorized",
        sent: auth ? { length: auth.length, hash: fingerprint(auth) } : null,
        expected: secret ? { length: secret.length, hash: fingerprint(secret) } : null,
      },
      { status: 401 },
    );
  }

  await ensureWebhook(new URL(request.url).origin);
  const result = await tick(createAdminClient());
  console.log(`[watchman] tick raised=${result.raised} autoLocked=${result.autoLocked}`);
  return NextResponse.json({ ok: true, ...result });
}

function fingerprint(v: string): string {
  return createHash("sha256").update(v).digest("hex").slice(0, 6);
}
