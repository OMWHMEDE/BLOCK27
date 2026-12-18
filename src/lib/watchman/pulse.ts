import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Found } from "@/lib/watchman/rules";

// Pulse: is the app itself working? Watchman watches people; Pulse watches the
// machine — background jobs failing or stuck, garment analysis not finishing,
// the app reporting failures, everything going quiet. Messages only, sent to the
// same Telegram chat. Each problem is reported at most once per 3 hours.

const MIN = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const bucket = () => {
  const d = new Date();
  return `${d.toISOString().slice(0, 10)}T${Math.floor(d.getUTCHours() / 3)}`;
};

function issue(kind: string, text: string, detail: Record<string, unknown>): Found {
  return {
    kind: `pulse_${kind}`,
    userId: null,
    dedupeKey: `pulse_${kind}:${bucket()}`,
    detail,
    needsDecision: false,
    text: `PULSE — something is broken\n\n${text}`,
  };
}

const clip = (s: string | null | undefined, n = 160) => (s ?? "").replace(/\s+/g, " ").slice(0, n);

export async function findHealthIssues(admin: SupabaseClient): Promise<Found[]> {
  const out: Found[] = [];

  // 1. Jobs finishing as failures (last 30 minutes), per kind.
  {
    const { data } = await admin
      .from("jobs")
      .select("kind, status, error, updated_at")
      .in("status", ["done", "failed"])
      .gte("updated_at", ago(30 * MIN))
      .order("updated_at", { ascending: false })
      .limit(2000);
    const byKind = new Map<string, { done: number; failed: number; lastError: string | null }>();
    for (const j of data ?? []) {
      const k = byKind.get(j.kind) ?? { done: 0, failed: 0, lastError: null };
      if (j.status === "failed") {
        k.failed++;
        k.lastError ??= j.error;
      } else k.done++;
      byKind.set(j.kind, k);
    }
    for (const [kind, k] of byKind) {
      const total = k.done + k.failed;
      if (k.failed >= 3 && k.failed / total >= 0.5) {
        out.push(
          issue(
            `jobs_${kind}`,
            `${k.failed} of the last ${total} ${kind} jobs failed (30 min).\nLast error: ${clip(k.lastError) || "none recorded"}`,
            { kind, failed: k.failed, total },
          ),
        );
      }
    }
  }

  // 2. Jobs stuck: still queued or running after 15 minutes.
  {
    const { data } = await admin
      .from("jobs")
      .select("kind")
      .in("status", ["queued", "processing"])
      .lt("created_at", ago(15 * MIN))
      .gte("created_at", ago(6 * 60 * MIN))
      .limit(500);
    if ((data?.length ?? 0) >= 3) {
      const kinds = [...new Set((data ?? []).map((j) => j.kind))].join(", ");
      out.push(issue("jobs_stuck", `${data!.length} jobs stuck for 15+ minutes (${kinds}).\nUsers are waiting on a spinner.`, { stuck: data!.length }));
    }
  }

  // 3. Garment analysis not finishing: pieces still pending/analyzing after 10 min.
  {
    const { data } = await admin
      .from("garments")
      .select("id")
      .in("status", ["pending", "analyzing"])
      .lt("created_at", ago(10 * MIN))
      .gte("created_at", ago(3 * 60 * MIN))
      .limit(500);
    if ((data?.length ?? 0) >= 3) {
      out.push(
        issue(
          "analysis_stuck",
          `${data!.length} uploaded pieces never finished analysis (10+ min).\nThe vision call or the AI key may be failing.`,
          { stuck: data!.length },
        ),
      );
    }
  }

  // 4. The app itself reporting failures (last hour).
  {
    const { data } = await admin
      .from("events")
      .select("name")
      .in("name", ["outfits_ready", "generate_failed", "shopping_ready", "shopping_failed"])
      .gte("received_at", ago(60 * MIN))
      .limit(5000);
    const n = (name: string) => (data ?? []).filter((e) => e.name === name).length;
    const pairs: [string, number, number][] = [
      ["outfits", n("generate_failed"), n("outfits_ready")],
      ["shopping", n("shopping_failed"), n("shopping_ready")],
    ];
    for (const [what, failed, ok] of pairs) {
      if (failed >= 5 && failed / (failed + ok) >= 0.5) {
        out.push(issue(`app_${what}`, `Phones reported ${failed} failed ${what} vs ${ok} that worked (last hour).`, { failed, ok }));
      }
    }
  }

  // 5. Silence: the app was busy, now nothing at all. Only once there is real
  //    traffic to compare with, so a quiet pre-launch day never fires it.
  {
    const [{ count: before }, { count: now }] = await Promise.all([
      admin.from("events").select("id", { count: "exact", head: true }).eq("name", "app_open").gte("received_at", ago(27 * 60 * MIN)).lt("received_at", ago(3 * 60 * MIN)),
      admin.from("events").select("id", { count: "exact", head: true }).eq("name", "app_open").gte("received_at", ago(3 * 60 * MIN)),
    ]);
    if ((before ?? 0) >= 40 && (now ?? 0) === 0) {
      out.push(
        issue(
          "silence",
          `No app opens in the last 3 hours (${before} the day before).\nThe API or the app may be down for everyone.`,
          { before, now },
        ),
      );
    }
  }

  return out;
}
