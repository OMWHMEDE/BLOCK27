import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isOwner } from "@/lib/owner";

// A lock is a Supabase Auth ban: the account can't sign in or refresh, and
// authenticateRequest refuses its token right away. Nothing is
// deleted — unlocking gives the account back exactly as it was.
const FOREVER = "876000h"; // ~100 years

export async function lockUser(admin: SupabaseClient, userId: string): Promise<boolean> {
  if (isOwner(userId)) return false; // the founder's own accounts are never locked
  const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: FOREVER });
  if (error) {
    console.warn("[watchman] lock failed", userId, error.message);
    return false;
  }
  return true;
}

export async function unlockUser(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
  if (error) {
    console.warn("[watchman] unlock failed", userId, error.message);
    return false;
  }
  return true;
}
