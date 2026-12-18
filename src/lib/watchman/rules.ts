import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isOwner } from "@/lib/owner";

// What Watchman looks for. Two kinds of alert:
//  - account alerts: one account doing something no real person does. They come
//    with BLOCK / LEAVE IT buttons, and lock on their own after 10 minutes of
//    no answer.
//  - info alerts: the whole app (spend, a sign-up wave). A message only. Spend
//    never pauses the app — it only warns.

export type Found = {
  kind: string;
  userId: string | null;
  dedupeKey: string;
  detail: Record<string, unknown>;
  text: string;
  needsDecision: boolean;
};

const MIN = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const day = () => new Date().toISOString().slice(0, 10);
const hour = () => new Date().toISOString().slice(0, 13);

function num(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

// Thresholds. Each one is far above what a real person does, even a keen one.
export const LIMITS = {
  uploads10m: () => num("WATCH_UPLOADS_10M", 20),
  jobs10m: () => num("WATCH_JOBS_10M", 12),
  rejects1h: () => num("WATCH_REJECTS_1H", 4),
  userSpend24h: () => num("WATCH_USER_SPEND_24H", 3),
  signups10m: () => num("WATCH_SIGNUPS_10M", 25),
  spendLevels: () =>
    (process.env.WATCH_SPEND_LEVELS ?? "15,30,50")
      .split(",")
      .map((x) => Number(x.trim()))
      .filter((x) => Number.isFinite(x) && x > 0)
      .sort((a, b) => a - b),
};

const short = (id: string) => id.slice(0, 8);

function countBy(rows: { user_id: string | null }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) if (r.user_id) m.set(r.user_id, (m.get(r.user_id) ?? 0) + 1);
  return m;
}

function accountAlert(kind: string, userId: string, detail: Record<string, unknown>, what: string): Found {
  return {
    kind,
    userId,
    dedupeKey: `${kind}:${userId}:${day()}`,
    detail,
    needsDecision: true,
    text: `WATCHMAN — suspicious account\n\nAccount ${short(userId)}\n${what}\n\nBLOCK locks it now. LEAVE IT lets it be.\nNo answer in 10 minutes: I lock it.`,
  };
}

export async function findAlerts(admin: SupabaseClient): Promise<Found[]> {
  const out: Found[] = [];
  const keep = (id: string) => !isOwner(id);

  // 1. Upload burst: photos sent in the last 10 minutes.
  {
    const { data } = await admin.from("upload_ledger").select("user_id").gte("created_at", ago(10 * MIN)).limit(10000);
    for (const [id, n] of countBy(data ?? [])) {
      if (n >= LIMITS.uploads10m() && keep(id)) {
        out.push(accountAlert("upload_burst", id, { uploads: n }, `${n} photo uploads in 10 minutes.`));
      }
    }
  }

  // 2. Job burst: outfit / shopping / try-on jobs started in the last 10 minutes.
  {
    const { data } = await admin.from("jobs").select("user_id").gte("created_at", ago(10 * MIN)).limit(10000);
    for (const [id, n] of countBy(data ?? [])) {
      if (n >= LIMITS.jobs10m() && keep(id)) {
        out.push(accountAlert("job_burst", id, { jobs: n }, `${n} AI jobs started in 10 minutes.`));
      }
    }
  }

  // 3. Rejected photos: the moderation gate said no, again and again.
  {
    const { data } = await admin
      .from("moderation_log")
      .select("user_id")
      .eq("decision", "reject")
      .gte("created_at", ago(60 * MIN))
      .limit(10000);
    for (const [id, n] of countBy(data ?? [])) {
      if (n >= LIMITS.rejects1h() && keep(id)) {
        out.push(accountAlert("rejected_photos", id, { rejected: n }, `${n} photos refused by the safety check in 1 hour.`));
      }
    }
  }

  // 4. One account's AI spend in the last 24 hours.
  const { data: spendRows } = await admin
    .from("ai_usage")
    .select("user_id, cost_usd, created_at")
    .gte("created_at", ago(24 * 60 * MIN))
    .limit(50000);
  {
    const byUser = new Map<string, number>();
    for (const r of spendRows ?? []) {
      if (r.user_id) byUser.set(r.user_id, (byUser.get(r.user_id) ?? 0) + Number(r.cost_usd));
    }
    for (const [id, usd] of byUser) {
      if (usd >= LIMITS.userSpend24h() && keep(id)) {
        out.push(accountAlert("user_spend", id, { usd: round(usd) }, `Cost $${usd.toFixed(2)} in AI in 24 hours.`));
      }
    }
  }

  // 5. Today's total AI spend (UTC day). Warnings only, one per level.
  {
    const midnight = `${day()}T00:00:00.000Z`;
    const today = (spendRows ?? [])
      .filter((r) => r.created_at >= midnight)
      .reduce((s, r) => s + Number(r.cost_usd), 0);
    for (const level of LIMITS.spendLevels()) {
      if (today >= level) {
        out.push({
          kind: "spend_level",
          userId: null,
          dedupeKey: `spend_level:${level}:${day()}`,
          detail: { level, usd: round(today) },
          needsDecision: false,
          text: `WATCHMAN — spend\n\nAI spend today passed $${level}: $${today.toFixed(2)} so far.\nThe app keeps running. Look at it with me.`,
        });
      }
    }
  }

  // 6. Sign-up wave: new accounts in the last 10 minutes, across the app.
  {
    const { count } = await admin
      .from("users")
      .select("id", { count: "exact", head: true })
      .gte("created_at", ago(10 * MIN));
    if ((count ?? 0) >= LIMITS.signups10m()) {
      out.push({
        kind: "signup_wave",
        userId: null,
        dedupeKey: `signup_wave:${hour()}`,
        detail: { signups: count },
        needsDecision: false,
        text: `WATCHMAN — sign-ups\n\n${count} new accounts in 10 minutes. Could be a viral post. Could be bots.\nCheck where they come from before it costs anything.`,
      });
    }
  }

  return out;
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}

// The steps that matter, in order. Each is an event name the app sends.
const JOURNEY: [string, string][] = [
  ["app_open", "Opened"],
  ["intro_done", "Intro"],
  ["signup_done", "Signed up"],
  ["wardrobe_5", "5 pieces"],
  ["outfits_ready", "Outfits"],
  ["wore_it", "Wore it"],
  ["paywall_viewed", "Paywall"],
];

// Morning report: yesterday in numbers (UTC day), plus the user journey.
export async function dailyDigest(admin: SupabaseClient): Promise<string> {
  const end = `${day()}T00:00:00.000Z`;
  const start = new Date(Date.parse(end) - 24 * 60 * MIN).toISOString();
  const label = start.slice(0, 10);

  const [{ count: signups }, { data: usage }, { data: alerts }, { data: events }, { count: feedback }] = await Promise.all([
    admin.from("users").select("id", { count: "exact", head: true }).gte("created_at", start).lt("created_at", end),
    admin.from("ai_usage").select("user_id, call, cost_usd").gte("created_at", start).lt("created_at", end).limit(50000),
    admin.from("watch_alerts").select("kind, status").gte("created_at", start).lt("created_at", end).limit(1000),
    admin
      .from("events")
      .select("name, user_id, device_id")
      .in("name", JOURNEY.map(([name]) => name))
      .gte("received_at", start)
      .lt("received_at", end)
      .limit(100000),
    admin.from("feedback").select("id", { count: "exact", head: true }).gte("created_at", start).lt("created_at", end),
  ]);

  // The user journey: how many different people reached each step yesterday.
  const reached = new Map<string, Set<string>>();
  for (const e of events ?? []) {
    const who = e.user_id ?? e.device_id;
    if (!who) continue;
    if (!reached.has(e.name)) reached.set(e.name, new Set());
    reached.get(e.name)!.add(who);
  }
  const journey = JOURNEY.map(([name, label]) => `${label} ${reached.get(name)?.size ?? 0}`).join(" → ");

  let total = 0;
  const byCall = new Map<string, number>();
  const byUser = new Map<string, number>();
  for (const r of usage ?? []) {
    const c = Number(r.cost_usd);
    total += c;
    byCall.set(r.call, (byCall.get(r.call) ?? 0) + c);
    if (r.user_id) byUser.set(r.user_id, (byUser.get(r.user_id) ?? 0) + c);
  }
  const calls = [...byCall.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const top = [...byUser.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const locked = (alerts ?? []).filter((a) => a.status === "blocked" || a.status === "auto_locked").length;

  return [
    `WATCHMAN — report for ${label}`,
    "",
    `New accounts: ${signups ?? 0}`,
    `AI spend: $${total.toFixed(2)} (${usage?.length ?? 0} calls)`,
    ...calls.map(([c, v]) => `  ${c}: $${v.toFixed(2)}`),
    top.length ? `Top accounts: ${top.map(([id, v]) => `${short(id)} $${v.toFixed(2)}`).join(", ")}` : "Top accounts: none",
    `Alerts: ${alerts?.length ?? 0}, locked: ${locked}`,
    "",
    `Journey (people): ${journey}`,
    `Feedback sent: ${feedback ?? 0}`,
  ].join("\n");
}
