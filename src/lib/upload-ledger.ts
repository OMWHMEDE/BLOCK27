import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Plan } from "@/lib/plan";

// Garment upload attempts, one row each, written by the server (service role)
// before the moderation gate runs. The piece cap counts what a wardrobe holds
// now, so delete-and-re-add would otherwise buy unlimited moderation and
// analysis calls. This caps the attempts themselves: a free account for good
// (its allowance never renews), a paid one per billing month. Generous enough
// that nobody building a real wardrobe — retakes and rejections included —
// ever meets it.
export const FREE_UPLOAD_ATTEMPTS = 40;
export const PAID_UPLOAD_ATTEMPTS = 300;

export async function uploadsExhausted(
  admin: SupabaseClient,
  userId: string,
  plan: Pick<Plan, "paid" | "windowStart">,
): Promise<boolean> {
  const cap = plan.paid ? PAID_UPLOAD_ATTEMPTS : FREE_UPLOAD_ATTEMPTS;
  const { count, error } = await admin
    .from("upload_ledger")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", plan.windowStart.toISOString());
  // Can't count: don't lock a real user out on our own error.
  if (error) {
    console.error("[uploads] ledger count failed", error.message);
    return false;
  }
  return (count ?? 0) >= cap;
}

export async function recordUpload(admin: SupabaseClient, userId: string): Promise<void> {
  const { error } = await admin.from("upload_ledger").insert({ user_id: userId });
  if (error) console.error("[uploads] ledger insert failed", error.message);
}
