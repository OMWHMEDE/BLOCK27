import { describe, it, expect, vi, beforeEach } from "vitest";

// Every call the brain makes is captured here, and answered with whatever the
// test queues next.
const calls: Array<Record<string, unknown>> = [];
const replies: unknown[] = [];

vi.mock("@anthropic-ai/sdk", () => {
  class Anthropic {
    messages = {
      create: async (params: Record<string, unknown>) => {
        calls.push(params);
        return {
          content: [{ type: "tool_use", name: "x", id: "t", input: replies.shift() }],
          usage: { input_tokens: 1, output_tokens: 1 },
        };
      },
    };
  }
  return { default: Anthropic };
});

import { composeGapAnalysis, composeNextOutfit } from "@/lib/brain/composeOutfits";
import type { GarmentAnalysis } from "@/lib/brain/types";

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const C = "33333333-3333-3333-3333-333333333333";
const piece = (descriptor: string) =>
  ({
    usable: true,
    reject_reason: "",
    category: "tops",
    accessory_type: "none",
    subcategory: "tee",
    length: "none",
    descriptor,
    colors: ["black"],
    pattern: "solid",
    material_guess: "cotton",
    formality: 2,
    seasons: ["all-season"],
    fit: "regular",
    pairs_with: "anything",
    clashes_with: "nothing",
    read: "quiet",
    summary: "",
    photo_warning: "",
  }) as GarmentAnalysis;
const wardrobe = [
  { id: A, analysis: piece("black tee") },
  { id: B, analysis: piece("grey trousers") },
  { id: C, analysis: piece("navy coat") },
];

beforeEach(() => {
  calls.length = 0;
  replies.length = 0;
});

describe("generation caching", () => {
  it("sends short ids, never UUIDs, and maps the answer back to real ids", async () => {
    replies.push({ more: true, item_ids: ["p1", "p2", "p9"], hero: "p1", angle: "a", reasoning: "r", gap_points: [] });
    const step = await composeNextOutfit(wardrobe, undefined, "en", [{ item_ids: [C], angle: "x" }]);
    expect(step.outfit?.item_ids).toEqual([A, B]); // p9 doesn't exist: dropped
    const sent = JSON.stringify(calls[0]);
    expect(sent).not.toContain(A);
    expect(sent).toContain("[p3]"); // the prior outfit, in short ids
  });

  it("gives every call of a generation the identical cached prefix", async () => {
    replies.push({ more: true, item_ids: ["p1", "p2"], hero: "p1", angle: "a", reasoning: "r", gap_points: [] });
    replies.push({ gaps: [], blocked: [{ item_ids: ["p3", "p7"], missing: "shoes" }] });
    await composeNextOutfit(wardrobe, "dinner", "en", []);
    const gaps = await composeGapAnalysis(wardrobe, "dinner", "en", [{ item_ids: [A, B], angle: "a" }]);

    const [step, gap] = calls;
    expect(gap.system).toEqual(step.system);
    expect(JSON.stringify(gap.tools)).toBe(JSON.stringify(step.tools));
    const system = step.system as Array<{ text: string; cache_control?: unknown }>;
    expect(system.at(-1)?.cache_control).toEqual({ type: "ephemeral" });
    expect(system.at(-1)?.text).toContain("navy coat");
    expect(gaps.blocked).toEqual([{ item_ids: [C], missing: "shoes" }]);
  });
});
