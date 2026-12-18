import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { createAdminClient } from "@/lib/supabase/admin";

// Who the current paid call is for. Set once where a request or job knows the
// account (withUser), read wherever the model or render call happens, so the
// brain and the hand never need a user id threaded through them.
const current = new AsyncLocalStorage<{ userId: string | null }>();

export function withUser<T>(userId: string | null, fn: () => Promise<T>): Promise<T> {
  return current.run({ userId }, fn);
}

// USD per million tokens: [input, output, cache write (5 min), cache read].
// Source: platform.claude.com pricing. Unknown models count at Sonnet rates so
// spend is never under-reported.
const PRICES: Record<string, [number, number, number, number]> = {
  "claude-sonnet-5": [2, 10, 2.5, 0.2],
  "claude-sonnet-5-5": [2, 10, 2.5, 0.2],
  "claude-haiku-4-5": [1, 5, 1.25, 0.1],
  "claude-haiku-5-5": [1, 5, 1.25, 0.1],
};
const FALLBACK: [number, number, number, number] = [3, 15, 3.75, 0.3];

// One FASHN try-on layer (CLAUDE.md cost model). Override with FASHN_COST_USD.
function renderCost(): number {
  const v = Number(process.env.FASHN_COST_USD);
  return Number.isFinite(v) && v > 0 ? v : 0.3;
}

type Usage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
};

function insert(row: Record<string, unknown>) {
  // Fire and forget: a failed bookkeeping write must never fail the user's call.
  void (async () => {
    try {
      const { error } = await createAdminClient().from("ai_usage").insert(row);
      if (error) console.warn("[watchman] usage insert failed", error.message);
    } catch (e) {
      console.warn("[watchman] usage insert failed", e instanceof Error ? e.message : e);
    }
  })();
}

export function recordAi(call: string, model: string, usage: Usage | null | undefined) {
  if (!usage) return;
  const [pin, pout, pw, pr] = PRICES[model] ?? FALLBACK;
  const input = usage.input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cost = (input * pin + output * pout + cacheWrite * pw + cacheRead * pr) / 1_000_000;
  insert({
    user_id: current.getStore()?.userId ?? null,
    call,
    model,
    input,
    output,
    cache_write: cacheWrite,
    cache_read: cacheRead,
    cost_usd: cost,
  });
}

export function recordRender() {
  insert({
    user_id: current.getStore()?.userId ?? null,
    call: "render",
    model: "fashn",
    cost_usd: renderCost(),
  });
}
