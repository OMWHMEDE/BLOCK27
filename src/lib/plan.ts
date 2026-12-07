import "server-only";
import { createClient } from "@/lib/supabase/server";
import { capBonus } from "@/lib/cap-bonus";
import { TIERS, toTier, type Tier } from "@/lib/whop/plans";

// The plan line. The paid tier a user is on drives every usage limit: how many
// pieces their wardrobe holds and how many outfit generations / shopping consults
// they get per month. The tiers and their numbers live in @/lib/whop/plans (the
// same source /pricing reads); this file resolves a user to their tier and
// surfaces those limits.
//
//   Free    10 pieces · 5 generations · 3 shopping consults / mo
//   BLOCK27  90 pieces · 35 generations · 15 shopping consults / mo
//
// On top of the tier, the founder can grant one account extra room
// (cap_grants, migration 0031) — folded into the limits below.
//
// Try-on is switched off for launch, so tryOnsPerMonth is 0 here and not read from
// the tier config; restore it when the hand returns.
//
// The tier comes from users.plan_tier, written by the Whop webhook on payment.
// PAID_OVERRIDE_UIDS is a SCOPED testing allowlist: a comma-separated list of
// user ids that get full (Boss) access with all caps off, regardless of status.
// Per-account, never global — only listed ids are affected; empty/unset affects
// nobody. (Replaces the old global PAID_OVERRIDE switch, now ignored.)

// Kept for the guest→account migration, which caps carried-over pieces at the
// free allowance. Sourced from the tier config so there's one number.
export const FREE_PIECE_LIMIT = TIERS.free.pieces;

// The start of the user's current usage window. Anchored to their plan start
// (purchase time), falling back to account creation — never the calendar month,
// so nobody gets a fresh allowance at the 1st. Returns the most recent monthly
// anniversary of the anchor at or before `now`, in UTC, with the day clamped for
// short months (a 31st anchor lands on the 30th/28th).
// The free tier's usage window: the start of time, so every use ever counts.
export const FREE_FOREVER = new Date(0);

export function usageWindowStart(anchor: Date, now: Date = new Date()): Date {
  const day = anchor.getUTCDate();
  const h = anchor.getUTCHours();
  const mi = anchor.getUTCMinutes();
  const s = anchor.getUTCSeconds();
  const ms = anchor.getUTCMilliseconds();

  const at = (year: number, month: number): Date => {
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(day, lastDay), h, mi, s, ms));
  };

  let cand = at(now.getUTCFullYear(), now.getUTCMonth());
  if (cand.getTime() > now.getTime()) {
    const y =
      now.getUTCMonth() === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
    const m = now.getUTCMonth() === 0 ? 11 : now.getUTCMonth() - 1;
    cand = at(y, m);
  }
  return cand;
}

const PAID_STATUSES = new Set(["active", "trialing", "past_due", "pro", "paid"]);

// The override allowlist, parsed fresh each call (env is read at request time on
// the server). Trimmed, empty entries dropped — so "", " , ", and unset all
// yield an empty set and override nobody.
function paidOverrideUids(): Set<string> {
  const raw = process.env.PAID_OVERRIDE_UIDS ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0),
  );
}

// True only when this exact user id is on the testing allowlist. Never global.
export function isOverriddenUid(userId: string): boolean {
  return paidOverrideUids().has(userId);
}

// Pure status check — no override. Used as the fallback signal when the tier
// column isn't available yet.
export function isPaidStatus(status: string | null | undefined): boolean {
  return !!status && PAID_STATUSES.has(status);
}

export type Plan = {
  // The resolved tier. Drives the limits below.
  tier: Tier;
  // True for any paid tier (or a test-exempt account). The render/base gates
  // read this — a free account never reaches the hand.
  paid: boolean;
  status: string;
  // Wardrobe capacity and monthly allowances for this tier.
  pieceLimit: number;
  tryOnsPerMonth: number;
  compositionsPerMonth: number;
  shoppingPerMonth: number;
  // Start of the user's current usage window (billing-anchored, not calendar).
  // Every monthly counter — try-ons, compositions, shopping — measures from here.
  windowStart: Date;
  // The single test-account bypass. True only when this user's id is in
  // PAID_OVERRIDE_UIDS: EVERY usage limit is off (piece cap, try-on cap, plan
  // gate). Usage limits ONLY — never moderation, RLS, or account deletion.
  exempt: boolean;
};

// Resolve a user's plan from their row. A missing row (shouldn't happen for a
// real user) reads as free — fail toward the more restrictive tier, never the
// looser one. The render gate depends on this being conservative.
export async function getPlan(userId: string): Promise<Plan> {
  const supabase = await createClient();

  // Read the tier column alongside status. If migration 0011 hasn't been run
  // yet, selecting plan_tier errors on the missing column — fall back to a
  // status-only read so nothing 500s during the migration window.
  let status = "none";
  let tierRaw: string | null = null;
  let anchor: Date | null = null;
  let createdAt: Date | null = null;

  const withTier = await supabase
    .from("users")
    .select("subscription_status, plan_tier, plan_anchor_at, created_at")
    .eq("id", userId)
    .maybeSingle();

  if (withTier.error) {
    // Pre-migration (plan_tier or plan_anchor_at column absent): degrade to a
    // status + created_at read so nothing 500s during the migration window.
    const fallback = await supabase
      .from("users")
      .select("subscription_status, created_at")
      .eq("id", userId)
      .maybeSingle();
    status = (fallback.data?.subscription_status as string | null) ?? "none";
    createdAt = fallback.data?.created_at
      ? new Date(fallback.data.created_at as string)
      : null;
  } else {
    status = (withTier.data?.subscription_status as string | null) ?? "none";
    tierRaw = (withTier.data?.plan_tier as string | null) ?? null;
    anchor = withTier.data?.plan_anchor_at
      ? new Date(withTier.data.plan_anchor_at as string)
      : null;
    createdAt = withTier.data?.created_at
      ? new Date(withTier.data.created_at as string)
      : null;
  }

  const exempt = isOverriddenUid(userId);

  // Effective tier: test accounts get the paid tier (everything, with caps off);
  // otherwise the stored plan_tier (legacy premium/pro/boss collapse to the paid
  // tier via toTier). When plan_tier is absent (pre-migration), a paid status
  // still grants paid access — default it to the paid tier so such an account
  // isn't stranded on free limits.
  let tier: Tier;
  if (exempt) tier = "block27";
  else if (tierRaw) tier = toTier(tierRaw);
  else tier = isPaidStatus(status) ? "block27" : "free";

  const limits = TIERS[tier];
  const paid = exempt || tier !== "free" || isPaidStatus(status);

  // Founder grants on top of the tier (0 when there are none).
  const [extraPieces, extraCompositions, extraShopping] = exempt
    ? [0, 0, 0]
    : await Promise.all([
        capBonus(supabase, userId, "pieces"),
        capBonus(supabase, userId, "composition"),
        capBonus(supabase, userId, "shopping"),
      ]);

  return {
    tier,
    paid,
    status,
    pieceLimit: limits.pieces + extraPieces,
    // Try-on is off for launch and no longer part of the tier config; 0 for all.
    tryOnsPerMonth: 0,
    compositionsPerMonth: limits.compositionsPerMonth + extraCompositions,
    shoppingPerMonth: limits.shoppingPerMonth + extraShopping,
    // Free: the allowance is given once and never refills, so its window is all
    // of time. Paid: it refills each month from the purchase anchor, for as long
    // as they keep paying (a lapsed subscription reads as free, and its usage
    // then counts against the free allowance).
    windowStart: paid ? usageWindowStart(anchor ?? createdAt ?? new Date()) : FREE_FOREVER,
    exempt,
  };
}
