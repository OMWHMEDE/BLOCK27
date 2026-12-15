import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { USER_PHOTOS_BUCKET, basePhotoPath, avatarPath } from "@/lib/photos";
import type { GarmentAnalysis } from "@/lib/brain/types";

// Every helper here takes the CALLER'S authenticated Supabase client and runs
// under its RLS. It never creates its own client: a self-made cookie client is
// unauthenticated on a Bearer-token request (the native app), so its storage
// signing and reads would silently fail. The caller — a server component with
// the cookie client, or a route with the client from authenticateRequest —
// passes the one client that carries the real user. RLS is the guard for every
// read; the one exception is uploadToUserPhotos, which writes with the service
// role because clients can no longer write into the bucket (0036).

export { USER_PHOTOS_BUCKET };

export type Profile = {
  displayName: string | null;
  avatarUrl: string | null;
};

/**
 * A user's display name and a signed URL for their avatar. Both are optional —
 * an account with neither reads back {null, null}, which the UI renders as no
 * name and a plain block. The signed URL doubles as the avatar existence check.
 */
export async function getProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<Profile> {
  const { data } = await supabase
    .from("users")
    .select("display_name")
    .eq("id", userId)
    .maybeSingle();

  return {
    displayName: (data?.display_name as string | null) ?? null,
    avatarUrl: await signedUrl(supabase, avatarPath(userId)),
  };
}

/**
 * The ONLY way anything is allowed to read from the user-photos bucket.
 *
 * The bucket is private. There are no public object URLs — a public URL to
 * body photography is a permanent liability. Access is always a signed URL
 * that expires. Default 300 seconds: long enough to load an image, short
 * enough that a leaked link is worthless minutes later.
 *
 * Runs as the caller's authenticated user (their client, under RLS), so a user
 * can only sign URLs for their own objects. Returns null when the object does
 * not exist or the user cannot read it.
 */
export async function signedUrl(
  supabase: SupabaseClient,
  path: string,
  seconds = 300,
): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(USER_PHOTOS_BUCKET)
    .createSignedUrl(path, seconds);

  if (error || !data) return null;
  return data.signedUrl;
}

/**
 * Signed URL for a user's base photo, or null if they don't have one yet.
 * Doubles as the existence check — createSignedUrl errors on a missing object,
 * so a null return means "no base captured".
 */
export async function getBasePhotoUrl(
  supabase: SupabaseClient,
  userId: string,
  seconds = 300,
): Promise<string | null> {
  return signedUrl(supabase, basePhotoPath(userId), seconds);
}

/**
 * Write bytes into the private bucket (user-scoped, RLS). Used by the render
 * pipeline to store outputs. Returns false on failure. upsert so a re-render
 * overwrites the previous image.
 */
export async function uploadToUserPhotos(
  supabase: SupabaseClient,
  path: string,
  bytes: Buffer,
  contentType = "image/jpeg",
): Promise<boolean> {
  // Writes go through the service role: clients can't write into the bucket
  // (0036), so only paths the server built ever get stored. The caller's
  // client is kept in the signature for the callers that pass one.
  void supabase;
  const { error } = await createAdminClient()
    .storage.from(USER_PHOTOS_BUCKET)
    .upload(path, bytes, { upsert: true, contentType });
  return !error;
}

/** Best-effort delete of temporary render layers. */
export async function removeFromUserPhotos(
  supabase: SupabaseClient,
  paths: string[],
): Promise<void> {
  if (paths.length === 0) return;
  await supabase.storage.from(USER_PHOTOS_BUCKET).remove(paths);
}

export type GarmentThumb = {
  id: string;
  status: string;
  url: string | null;
  analysis: GarmentAnalysis | null;
  reject_reason: string | null;
};

/**
 * The user's garments, newest first, each with a 300s signed thumbnail URL and
 * its analysis (once the brain has written it). RLS scopes the rows to the user;
 * the whole batch is signed in one call.
 */
export async function listGarmentThumbs(
  supabase: SupabaseClient,
  userId: string,
  seconds = 300,
): Promise<GarmentThumb[]> {
  const { data: rows, error } = await supabase
    .from("garments")
    .select("id, photo_path, thumb_path, status, analysis, reject_reason")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error || !rows || rows.length === 0) return [];

  // Serve the small thumbnail where one exists; older garments (thumb_path null)
  // fall back to the full-size original. Signed in one batch, mapped by index so
  // a mix of thumb and full paths resolves correctly.
  const signPaths = rows.map((r) => (r.thumb_path as string | null) ?? r.photo_path);
  const { data: signed } = await supabase.storage
    .from(USER_PHOTOS_BUCKET)
    .createSignedUrls(signPaths, seconds);

  return rows.map((r, i) => ({
    id: r.id,
    status: r.status,
    url: signed?.[i]?.signedUrl ?? null,
    analysis: (r.analysis as GarmentAnalysis | null) ?? null,
    reject_reason: (r.reject_reason as string | null) ?? null,
  }));
}

export type GarmentDetail = {
  id: string;
  status: string;
  url: string | null;
  analysis: GarmentAnalysis | null;
  reject_reason: string | null;
  created_at: string;
};

/**
 * One garment with its 300s signed photo URL and full analysis, scoped to the
 * owner by RLS. Null when the id isn't the user's or doesn't exist.
 */
export async function getGarmentDetail(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  seconds = 300,
): Promise<GarmentDetail | null> {
  const { data: row, error } = await supabase
    .from("garments")
    .select("id, photo_path, status, analysis, reject_reason, created_at")
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();

  if (error || !row) return null;

  return {
    id: row.id as string,
    status: row.status as string,
    url: await signedUrl(supabase, row.photo_path as string, seconds),
    analysis: (row.analysis as GarmentAnalysis | null) ?? null,
    reject_reason: (row.reject_reason as string | null) ?? null,
    created_at: row.created_at as string,
  };
}

/**
 * Real deletion: the stored photo AND the row, nothing left behind. Both are
 * user-scoped (RLS + storage policy). This is body-adjacent data — a soft flag
 * would be a lie. Returns the error rather than throwing so the UI can speak it.
 */
export async function deleteGarment(
  supabase: SupabaseClient,
  userId: string,
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const { data: row, error: selErr } = await supabase
    .from("garments")
    .select("photo_path, thumb_path")
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();
  if (selErr) return { ok: false, error: selErr.message };
  if (!row) return { ok: false, error: "That piece is already gone." };

  // File first: if the row went first and this failed, we'd orphan the photo —
  // the one outcome this promise can't allow. Remove the thumbnail alongside it
  // so it isn't orphaned either.
  const paths = [row.photo_path as string];
  if (row.thumb_path) paths.push(row.thumb_path as string);
  const { error: rmErr } = await supabase.storage
    .from(USER_PHOTOS_BUCKET)
    .remove(paths);
  if (rmErr) return { ok: false, error: rmErr.message };

  const { error: delErr } = await supabase
    .from("garments")
    .delete()
    .eq("user_id", userId)
    .eq("id", id);
  if (delErr) return { ok: false, error: delErr.message };

  return { ok: true };
}

export type RecommendationView = {
  id: string;
  category: string;
  title: string;
  look_for: string;
  why: string;
  price_low: number | null;
  price_high: number | null;
  spend: number | null;
  search_query: string;
  link: string | null; // the ready-to-shop search URL (affiliate_url seam)
};

/**
 * The user's current shopping picks, most-unlocking first. No images, so no
 * signing — just an RLS-scoped read of the stored consultation. `link` is the
 * search URL written into affiliate_url; `spend` is the budget allocation.
 */
export async function listRecommendations(
  supabase: SupabaseClient,
  userId: string,
): Promise<RecommendationView[]> {
  const { data, error } = await supabase
    .from("recommendations")
    .select(
      "id, category, title, look_for, why, price_low, price_high, spend, search_query, affiliate_url",
    )
    .eq("user_id", userId)
    .order("priority", { ascending: true });

  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id as string,
    category: r.category as string,
    title: r.title as string,
    look_for: r.look_for as string,
    why: r.why as string,
    price_low: (r.price_low as number | null) ?? null,
    price_high: (r.price_high as number | null) ?? null,
    spend: (r.spend as number | null) ?? null,
    search_query: (r.search_query as string) ?? "",
    link: (r.affiliate_url as string | null) ?? null,
  }));
}

export type ShoppingSessionView = {
  budget: number | null;
  spent: number;
  remaining: number | null;
  solid: boolean;
  advice: string;
  gaps: { need: string; why: string; unlocks: number }[];
};

/**
 * The consultation frame — budget, allocation, the ranked system audit, and the
 * closing advice — for the user's latest run. Null when they've never run one.
 * RLS scopes it to the owner.
 */
export async function getShoppingSession(
  supabase: SupabaseClient,
  userId: string,
): Promise<ShoppingSessionView | null> {
  const { data } = await supabase
    .from("shopping_sessions")
    .select("budget, spent, remaining, solid, advice, gaps")
    .eq("user_id", userId)
    .maybeSingle();

  if (!data) return null;
  return {
    budget: (data.budget as number | null) ?? null,
    spent: (data.spent as number | null) ?? 0,
    remaining: (data.remaining as number | null) ?? null,
    solid: (data.solid as boolean | null) ?? false,
    advice: (data.advice as string | null) ?? "",
    gaps:
      (data.gaps as { need: string; why: string; unlocks: number }[] | null) ??
      [],
  };
}

export type OutfitView = {
  id: string;
  reasoning: string;
  renderUrl: string | null;
  items: {
    id: string;
    url: string | null;
    descriptor: string;
    category: string;
  }[];
};

// The user's PUBLISHED outfit generation (users.outfits_generation). Rows at this
// generation are the visible set; rows above it are an in-progress draft. Defaults
// to 0, which is where every existing row and every existing user already sit.
async function publishedGeneration(
  supabase: SupabaseClient,
  userId: string,
): Promise<number> {
  const { data } = await supabase
    .from("users")
    .select("outfits_generation")
    .eq("id", userId)
    .maybeSingle();
  return Number(data?.outfits_generation ?? 0);
}

/**
 * The user's PUBLISHED outfits, newest first, each resolved to its garments'
 * thumbnails (300s signed) and descriptors. A half-written draft generation is
 * excluded, so a run in progress never replaces the visible set early.
 */
export async function listOutfits(
  supabase: SupabaseClient,
  userId: string,
  seconds = 300,
): Promise<OutfitView[]> {
  const gen = await publishedGeneration(supabase, userId);
  return outfitsAtGeneration(supabase, userId, gen, "eq", seconds);
}

/**
 * The user's in-progress DRAFT outfits — the generation above the published one,
 * appearing one at a time as the background worker writes them. Empty when no run
 * is in progress. Same shape as listOutfits.
 */
export async function listDraftOutfits(
  supabase: SupabaseClient,
  userId: string,
  seconds = 300,
): Promise<OutfitView[]> {
  const gen = await publishedGeneration(supabase, userId);
  return outfitsAtGeneration(supabase, userId, gen, "gt", seconds);
}

async function outfitsAtGeneration(
  supabase: SupabaseClient,
  userId: string,
  gen: number,
  op: "eq" | "gt",
  seconds: number,
): Promise<OutfitView[]> {
  const base = supabase
    .from("outfits")
    .select("id, item_ids, reasoning, render_path")
    .eq("user_id", userId);
  const filtered = op === "eq" ? base.eq("generation", gen) : base.gt("generation", gen);
  const { data: outfits, error } = await filtered.order("created_at", {
    ascending: false,
  });

  if (error || !outfits || outfits.length === 0) return [];

  const ids = [...new Set(outfits.flatMap((o) => o.item_ids as string[]))];
  const { data: garments } = await supabase
    .from("garments")
    .select("id, photo_path, analysis")
    .in("id", ids);

  // Sign garment thumbnails and render images in one batch.
  const renderPaths = outfits
    .map((o) => o.render_path as string | null)
    .filter((p): p is string => !!p);
  const paths = [
    ...(garments ?? []).map((g) => g.photo_path as string),
    ...renderPaths,
  ];
  const urlByPath = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await supabase.storage
      .from(USER_PHOTOS_BUCKET)
      .createSignedUrls(paths, seconds);
    for (const s of signed ?? []) {
      if (s.path && s.signedUrl) urlByPath.set(s.path, s.signedUrl);
    }
  }
  const byId = new Map((garments ?? []).map((g) => [g.id as string, g]));

  return outfits.map((o) => ({
    id: o.id as string,
    reasoning: (o.reasoning as string) ?? "",
    renderUrl: o.render_path
      ? (urlByPath.get(o.render_path as string) ?? null)
      : null,
    items: (o.item_ids as string[])
      .map((id) => {
        const g = byId.get(id);
        if (!g) return null;
        const a = g.analysis as GarmentAnalysis | null;
        return {
          id,
          url: urlByPath.get(g.photo_path) ?? null,
          descriptor: a?.descriptor ?? "",
          category: a?.category ?? "",
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
  }));
}
