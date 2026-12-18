import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { USER_PHOTOS_BUCKET } from "@/lib/photos";
import { analyzeGarmentImage } from "@/lib/brain/analyzeGarment";
import { downscaleForVision } from "@/lib/images";
import { getUserLanguage } from "@/lib/lang";
import { captureServerError } from "@/lib/sentry/report";
import { ERR_GENERIC } from "@/lib/support";
import { withUser } from "@/lib/watchman/usage";

// Node runtime (the Anthropic SDK + Buffer need it), and a duration long enough
// for a vision call. Without this the platform default (~10s) can kill the
// function mid-call, wedging the garment at 'analyzing' with no catchable error.
export const runtime = "nodejs";
export const maxDuration = 60;

// Analyze a garment exactly once. The claim (pending -> analyzing) is atomic and
// scoped to the user, so a duplicate trigger is a no-op. On success the
// dense text record is stored and status becomes analyzed (or rejected). On a
// transient failure the garment returns to pending so it can be retried later.
export async function POST(request: Request) {
  const { garmentId, reclaim } = (await request.json().catch(() => ({}))) as {
    garmentId?: string;
    reclaim?: boolean;
  };
  if (!garmentId) {
    return NextResponse.json({ error: "garmentId required" }, { status: 400 });
  }

  const { supabase, user } = await authenticateRequest(request);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Claim: only one caller wins the transition to 'analyzing'. Garment rows are
  // server-written only (0036), so the claim runs as the service role through
  // claim_garment_analysis, still scoped to this user. It allows pending ->
  // analyzing, or — with `reclaim` — re-taking a row stranded in 'analyzing' by a
  // function that died, but only once it has sat there longer than any live
  // call could run. Each claim counts an attempt; a photo that fails three times
  // is rejected instead of retried forever.
  const admin = createAdminClient();
  const { data: claimedRows, error: claimErr } = await admin.rpc("claim_garment_analysis", {
    p_user_id: user.id,
    p_garment_id: garmentId,
    p_reclaim: reclaim === true,
  });

  if (claimErr) {
    console.error("[analyze] claim failed", claimErr.message);
    return NextResponse.json({ ok: false, error: ERR_GENERIC }, { status: 500 });
  }

  const claimed = (Array.isArray(claimedRows) ? claimedRows[0] : claimedRows) as
    | { id: string; photo_path: string }
    | null
    | undefined;
  if (!claimed?.id) {
    // No row: already analyzing/analyzed, not this user's garment, or out of
    // attempts (the function marks that one rejected).
    return NextResponse.json({ ok: true, skipped: true });
  }

  try {
    const { data: file, error: dlErr } = await supabase.storage
      .from(USER_PHOTOS_BUCKET)
      .download(claimed.photo_path);
    if (dlErr || !file) throw new Error("could not read garment photo");

    // Downscale before the vision call — the model down-samples large images
    // anyway, so full-size only costs upload time and image tokens. Best-effort:
    // on a resize failure this returns the original bytes as JPEG, exactly the
    // behavior before this step.
    const original = Buffer.from(await file.arrayBuffer());
    const { bytes, mediaType } = await downscaleForVision(original);
    const base64 = bytes.toString("base64");
    const language = await getUserLanguage(supabase, user.id);
    const analysis = await withUser(user.id, () => analyzeGarmentImage(base64, mediaType, language));

    if (!analysis.usable) {
      const { error: rejErr } = await admin
        .from("garments")
        .update({
          status: "rejected",
          reject_reason: analysis.reject_reason || "That photo won't work.",
          analysis: null,
        })
        .eq("id", garmentId)
        .eq("user_id", user.id);
      if (rejErr) throw new Error(`store failed: ${rejErr.message}`);
      return NextResponse.json({ ok: true, rejected: true });
    }

    // Project the accessory kind into the queryable sub_type column — only for a
    // real accessory of one of the four typed kinds; null for everything else.
    const ACCESSORY_TYPES = new Set(["glasses", "watch", "chain", "bracelet"]);
    const subType =
      analysis.category === "accessory" &&
      ACCESSORY_TYPES.has(analysis.accessory_type)
        ? analysis.accessory_type
        : null;

    const { error: upErr } = await admin
      .from("garments")
      .update({
        status: "analyzed",
        analysis,
        reject_reason: null,
        sub_type: subType,
      })
      .eq("id", garmentId)
      .eq("user_id", user.id);
    if (upErr) throw new Error(`store failed: ${upErr.message}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    // Release the claim so it can be retried; never leave it stuck analyzing.
    const message = err instanceof Error ? err.message : "Analysis failed";
    console.error("[analyze] failed for garment", garmentId, message);
    captureServerError(err, {
      area: "garments.analyze",
      userId: user.id,
      extra: { garmentId },
    });
    await admin
      .from("garments")
      .update({ status: "pending" })
      .eq("id", garmentId)
      .eq("user_id", user.id);
    // The real reason is logged above; the user sees a generic, warm line — no
    // technical/provider detail ever reaches the screen.
    return NextResponse.json({ ok: false, error: ERR_GENERIC }, { status: 500 });
  }
}
