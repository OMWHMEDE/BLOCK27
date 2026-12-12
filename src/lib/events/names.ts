// The only event names the server accepts. Anything else is dropped, so a typo
// or a tampered client can't fill the table with junk. Keep in step with the
// app's src/lib/track.ts.
export const EVENT_NAMES = [
  // Coming in
  "app_open", // every launch, and every return after 30 minutes away
  "intro_done",
  "guest_piece_added",
  "guest_outfit_ready",
  "signup_done",
  "signin_done",
  "onboarding_done",
  "ai_consent", // props.choice: allow | not_now
  // Building the wardrobe
  "piece_added", // props.count: pieces after this one
  "piece_rejected",
  "wardrobe_5", // reached five pieces
  // Outfits
  "generate_tapped",
  "outfits_ready", // props.count
  "generate_failed",
  "outfit_opened",
  "van_opened",
  "wore_it",
  "week_opened", // "Your outfits this week"; props.worn: days logged
  // The rest of the app
  "piece_opened",
  "gap_opened",
  "shopping_started",
  "shopping_ready",
  "shopping_failed",
  "light_switch", // props.to: light | dark
  "paywall_viewed",
  "limit_hit", // props.kind: pieces | generations | shopping
  "feedback_sent",
  "notif_allowed", // props.choice: allow | not_now | denied
  "notif_opened", // props.kind: morning | evening | weekly | day1..day4 | back3 | back7
] as const;

export type EventName = (typeof EVENT_NAMES)[number];
export const isEventName = (v: unknown): v is EventName =>
  typeof v === "string" && (EVENT_NAMES as readonly string[]).includes(v);
