import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateRequest } from "@/lib/supabase/server";
import { isEventName } from "@/lib/events/names";

// Usage events from the app, sent in small batches. Open to guests (there's no
// account yet for the first steps), so everything is checked here: a known event
// name, a random device id of a sane shape, small props, at most 50 per batch.
// The user id comes only from a valid bearer token, never from the body.
// Never fails the app: bad entries are dropped, and errors still answer 204.

export const runtime = "nodejs";

const MAX_BATCH = 50;
const MAX_PROPS_BYTES = 512;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // queued offline for up to a week
const DEVICE_ID = /^[A-Za-z0-9_-]{8,64}$/;
// Flood guard: the endpoint is open, so cap what one network can write. A real
// phone sends a few dozen events an hour; this is far above that.
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_MAX_PER_WINDOW = 500;

// One-way hash of the caller's address, kept only for the flood guard.
function ipHashOf(request: Request): string | null {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    null;
  return ip ? createHash("sha256").update(`block27-events:${ip}`).digest("hex").slice(0, 32) : null;
}

type Incoming = { name?: unknown; props?: unknown; at?: unknown };

function cleanProps(v: unknown): Record<string, string | number | boolean> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, string | number | boolean> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 8)) {
    if (!/^[a-z_]{1,32}$/.test(k)) continue;
    if (typeof val === "number" && Number.isFinite(val)) out[k] = val;
    else if (typeof val === "boolean") out[k] = val;
    else if (typeof val === "string") out[k] = val.slice(0, 40);
  }
  return JSON.stringify(out).length <= MAX_PROPS_BYTES ? out : {};
}

function cleanTime(v: unknown, now: number): string {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t <= now + 60_000 && now - t <= MAX_AGE_MS
    ? new Date(t).toISOString()
    : new Date(now).toISOString();
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      device_id?: unknown;
      events?: unknown;
      app_version?: unknown;
      platform?: unknown;
    } | null;
    if (!body || typeof body.device_id !== "string" || !DEVICE_ID.test(body.device_id)) {
      return new NextResponse(null, { status: 400 });
    }
    const list = Array.isArray(body.events) ? (body.events as Incoming[]).slice(0, MAX_BATCH) : [];
    const now = Date.now();

    let userId: string | null = null;
    if (request.headers.get("authorization")) {
      const { user } = await authenticateRequest(request);
      userId = user?.id ?? null;
    }

    const rows = list
      .filter((e) => isEventName(e?.name))
      .map((e) => ({
        device_id: body.device_id as string,
        user_id: userId,
        name: e.name as string,
        props: cleanProps(e.props),
        created_at: cleanTime(e.at, now),
        app_version: typeof body.app_version === "string" ? body.app_version.slice(0, 20) : null,
        platform: typeof body.platform === "string" ? body.platform.slice(0, 10) : null,
      }));

    if (rows.length > 0) {
      const admin = createAdminClient();
      const ipHash = ipHashOf(request);
      if (ipHash) {
        const since = new Date(now - IP_WINDOW_MS).toISOString();
        const { count } = await admin
          .from("events")
          .select("id", { count: "exact", head: true })
          .eq("ip_hash", ipHash)
          .gte("received_at", since);
        if ((count ?? 0) + rows.length > IP_MAX_PER_WINDOW) {
          return new NextResponse(null, { status: 204 });
        }
      }
      const { error } = await admin
        .from("events")
        .insert(rows.map((r) => ({ ...r, ip_hash: ipHash })));
      if (error) console.error("[events] insert failed", error.message);
    }
  } catch (e) {
    console.error("[events] failed", e);
  }
  return new NextResponse(null, { status: 204 });
}
