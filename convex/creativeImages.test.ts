/**
 * @vitest-environment edge-runtime
 *
 * Images for an ad set: the price shown before anything is spent, the confirmation, the hold on credit while
 * images are being made, charging only for what is delivered, and what the image model is and is not told.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { EMPTY_BRAND } from "./lib/brandKits";
import { FRESH_LAYOUTS, designedPrompt, imagePrompt, missingText } from "./lib/creativeImages";
import { NOT_ALLOWED, NOT_FOUND } from "./lib/errors";
import { geminiImageBody, imageCostCents, readImage, type ScriptedGeminiImage } from "./lib/gemini";
import { IMAGE_SETUP_WORDS, gptImageQuoteCents, gptImagesOpen, readOpenRouterImage, type ScriptedOpenRouterImage } from "./lib/imageModels";
import { internal } from "./_generated/api";
import type { ScriptedModel } from "./lib/toolRouter";
import schema from "./schema";
import { archiveAgent } from "../src/lib/testing/archive-agent";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const makeTester = () => convexTest(schema, modules);
type Tester = ReturnType<typeof makeTester>;
const AGENT = "growth-architect";
type Globals = { __vistrialScriptedGeminiImage?: ScriptedGeminiImage; __vistrialScriptedModel?: ScriptedModel; __vistrialScriptedOpenRouterImage?: ScriptedOpenRouterImage };

function person(subject: string) {
  return { subject, email: `${subject}@example.com`, name: subject, issuer: "https://clerk.vistrial.test", tokenIdentifier: `https://clerk.vistrial.test|${subject}` };
}

async function message(run: Promise<unknown>) {
  try {
    await run;
  } catch (error) {
    const data = (error as { data?: { message?: unknown } }).data;
    if (data && typeof data.message === "string") return data.message;
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected a refusal");
}

/** A scripted image model that records every request. `failOn` refuses requests whose prompt holds that text. */
function imageModel(failOn?: string) {
  const bodies: ReturnType<typeof geminiImageBody>[] = [];
  (globalThis as Globals).__vistrialScriptedGeminiImage = (body) => {
    bodies.push(body);
    if (failOn && JSON.stringify(body.input[0]).includes(failOn)) return { status: "completed", steps: [{ type: "model_output", content: [{ type: "text" }] }] };
    return { status: "completed", steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "image", data: "aGVsbG8=", mime_type: "image/jpeg" }] }] };
  };
  return bodies;
}

const variation = (key: string) => ({
  key,
  hookType: "question",
  hook: `Hook ${key}`,
  primaryText: "Copy.",
  headline: `You are leaking jobs ${key}`,
  cta: "Find your leak",
  imageDirection: `A tidy room for ${key}`,
  hypothesis: "It wins.",
  design: { eyebrow: "For busy homeowners", kicker: "Where the time goes", accent: "leaking jobs", visual: `A glass funnel with holes, for ${key}`, labels: ["Missed call", "No follow-up"], subline: "After you already paid for them." },
});
/** Every line a designed ad for a variation must show. */
const wordsOf = (key: string) => ["For busy homeowners", "WHERE THE TIME GOES", `You are leaking jobs ${key}`, "Missed call", "No follow-up", "After you already paid for them.", "FIND YOUR LEAK →"];

/** A workspace with a brand kit and an ad set as Creative Production saves it. */
async function seed(t: Tester, name: string, status: "draft" | "needsReview" = "draft") {
  const owner = t.withIdentity(person(`${name}-owner`));
  const workspaceId = await owner.mutation(api.workspace.create, { name });
  await owner.mutation(api.workspace.setAgentState, { workspaceId, slug: AGENT, state: "on" });
  const kit = await owner.mutation(api.brandKits.saveVersion, { workspaceId, kind: "own", name: `${name} Cleaning`, imageStyle: "Bright and calm.", colors: [{ label: "Teal", hex: "#0f8b8d" }], placements: ["1:1", "9:16"] });
  const assetId = await t.run(async (ctx) => {
    const runId = await ctx.db.insert("agentRuns", { workspaceId, agentSlug: AGENT, skillSlug: "creative-production", status: "completed", startedBy: "seed", inputRef: "x", startedAt: 1, costCents: 0, inputTokens: 0, outputTokens: 0 });
    const stepId = await ctx.db.insert("runSteps", { workspaceId, runId, index: 0, idempotencyKey: `${runId}:0`, kind: "tool", status: "completed", durationMs: 0, inputTokens: 0, outputTokens: 0, resultCode: "ok" });
    const record = {
      creative: { summary: "s", structure: {}, brief: {}, variations: ["A", "B", "C", "D"].map(variation), script: { beats: [] }, captions: [], claims: [], limits: [], contextUsed: {} },
      checks: { passed: status === "draft", results: [] },
      versions: 1,
      dial: "structure",
      kit: { id: kit.kitId, name: `${name} Cleaning`, kind: "own", version: 1 },
      reference: { sourceRefId: null, title: "Rival ad", url: null, platform: "upload", publisher: "Rival Co" },
      offer: null,
      disclaimers: [],
    };
    const body = JSON.stringify(record);
    await ctx.db.insert("runArtifacts", { workspaceId, runId, stepId, kind: "creative", byteSize: body.length, body });
    return ctx.db.insert("assets", { workspaceId, kind: "adCopySet", title: "Ad set", status, currentVersion: 1, createdByRun: runId, createdAt: 1 });
  });
  return { owner, workspaceId, assetId, kitId: kit.kitId as Id<"brandKits"> };
}

async function settle(t: Tester) {
  for (let i = 0; i < 20; i += 1) {
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
  }
}

async function fund(t: Tester, workspaceId: Id<"workspaces">, balanceCents: number) {
  await t.run((ctx) => ctx.db.insert("billingAccounts", { workspaceId, balanceCents, refreshedAt: 1 }));
}

describe("the image request", () => {
  it("asks for a picture with no text, no logo and no recognisable person, from the brand kit alone", () => {
    const prompt = imagePrompt({ direction: "A bright kitchen.", kit: { ...EMPTY_BRAND, imageStyle: "Natural light.", colors: [{ label: "Teal", hex: "#0f8b8d" }], industry: "Cleaning" }, placement: "9:16" });
    expect(prompt).toContain("A bright kitchen.");
    expect(prompt).toContain("Natural light.");
    expect(prompt).toContain("#0f8b8d");
    expect(prompt).toContain("no text");
    expect(prompt).toContain("No logos");
    expect(prompt).toContain("No real or recognisable people");
    const body = geminiImageBody({ model: "gemini-nano-banana-2.1", prompt, aspect: "9:16", size: "2K" });
    expect(body.response_format).toEqual({ type: "image", mime_type: "image/jpeg", aspect_ratio: "9:16", image_size: "2K" });
    expect(body.store).toBe(false);
    expect(imageCostCents("gemini-nano-banana-2.1", "2K")).toBe(5.04);
    expect(() => imageCostCents("some-other-model", "2K")).toThrow();
    expect(() => readImage({ status: "completed", steps: [{ type: "model_output", content: [] }] })).toThrow();
  });

  it("gives a designed ad every word exactly, and knows which ones a reading did not find", () => {
    const light = designedPrompt({ text: { eyebrow: "For roofers", kicker: "", headline: "Stop racing for the same lead.", accent: "same lead", visual: "One house, five phones.", labels: [], subline: "", cta: "Start" }, kit: { ...EMPTY_BRAND, name: "Alpha" }, placement: "1.91:1", tone: "light", styleRefs: 0 });
    expect(light).toContain('"Stop racing for the same lead."');
    expect(light).toContain("wide frame");
    expect(light).toContain("near-black text");
    expect(light).toContain("No labels on the visual.");
    expect(light).not.toContain("attached image");
    expect(light).toContain("Never: a logo");
    // A new design places the parts itself, differs by variation, is never shown a past ad, and marks example figures.
    const fresh = designedPrompt({ text: { eyebrow: "For roofers", kicker: "The leak", headline: "You are leaking jobs.", accent: "", visual: "A funnel.", labels: ["100 leads in", "12 booked"], subline: "", cta: "Start", note: "Example figures" }, kit: { ...EMPTY_BRAND, name: "Alpha" }, placement: "1:1", tone: "dark", styleRefs: 3, style: "fresh", variant: 2 });
    expect(fresh).toContain("Compose a new layout");
    expect(fresh).toContain(FRESH_LAYOUTS[2]);
    expect(fresh).not.toContain("attached image");
    expect(fresh).not.toContain("across the very top");
    expect(fresh).toContain('"You are leaking jobs."');
    expect(fresh).toContain('in very small print: "Example figures"');
    expect(light).not.toContain("Example figures");
    // Case, punctuation and the arrow on a button do not matter. A misspelling and a missing line do.
    expect(missingText(["Stop racing for the same lead.", "START"], ["STOP RACING FOR THE SAME LEAD", "Start →"])).toEqual([]);
    expect(missingText(["Stop racing for the same lead.", "Start"], ["Stop raceing for the same lead."])).toEqual(["Stop racing for the same lead.", "Start"]);
  });
});

describe("images for an ad set", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as Globals).__vistrialScriptedGeminiImage;
    delete (globalThis as Globals).__vistrialScriptedModel;
    delete (globalThis as Globals).__vistrialScriptedOpenRouterImage;
    delete process.env.AUTUMN_SECRET_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.MODEL_FAMILIES;
    delete process.env.GPT_IMAGE_MEASURED_CENTS;
  });

  it("with no key set, starts nothing and charges nothing, and tells a Platform Admin exactly what is missing", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    const quote = await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo" });
    // Everyone else is told what happened and what they can do, not which variable to set.
    expect(quote.setup).toEqual({ words: IMAGE_SETUP_WORDS.everyone, admin: false });
    expect(quote.setup?.words).toContain("nothing was charged");
    expect(quote.setup?.words).not.toContain("API_KEY");
    const refusal = await message(a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo", confirmedCents: quote.totalCents }));
    expect(refusal).toBe(IMAGE_SETUP_WORDS.everyone);
    await settle(t);
    expect(await t.run((ctx) => ctx.db.query("creativeImages").collect())).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("billingLedger").collect())).toEqual([]);

    await t.mutation(internal.staffAdmin.enroll, { userId: "Alpha-owner", role: "platform_admin" });
    const forAdmin = await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo" });
    expect(forAdmin.setup).toEqual({ words: IMAGE_SETUP_WORDS.admin, admin: true });
    expect(forAdmin.setup?.words).toContain("OPENROUTER_API_KEY");
    expect(forAdmin.setup?.words).toContain("GEMINI_API_KEY");
  });

  it("lists only the image models that can make images here", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    imageModel();
    const photo = await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo" });
    expect(photo.setup).toBeNull();
    expect(photo.models.value).toBe("gemini");
    // GPT images are closed until a price has been measured, and Claude makes no images: neither is listed.
    expect(photo.models.options.map((row) => [row.id, row.name])).toEqual([["gemini", "Nano Banana 2.1"]]);
    expect(photo).toMatchObject({ upTo: false, placementsOff: [], notice: null });
    const designed = await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "designed" });
    expect(designed.models.options[0].name).toBe("Nano Banana Pro");
    // Each of the three switches alone is not enough.
    process.env.MODEL_FAMILIES = "gpt";
    process.env.GPT_IMAGE_MEASURED_CENTS = "8";
    expect(gptImagesOpen()).toBe(false);
    (globalThis as Globals).__vistrialScriptedOpenRouterImage = () => ({ status: 500, body: null });
    expect(gptImagesOpen()).toBe(true);
    delete process.env.GPT_IMAGE_MEASURED_CENTS;
    expect(gptImagesOpen()).toBe(false);
    await expect(a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo", confirmedCents: 16, model: "gpt" })).rejects.toThrow("GPT images are not available here yet");
  });

  it("never charges more than the price confirmed, whatever the image turned out to cost", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    imageModel();
    // One photo, confirmed at 16 credits. The row holds that price while the image is made.
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], look: "photo", confirmedCents: 16, only: { variationKey: "A", placement: "1:1" } });
    const row = (await t.run((ctx) => ctx.db.query("creativeImages").collect()))[0];
    expect(row.holdCents).toBe(16);
    // The maker comes back saying it cost ten times as much (a setting or a key changed in between).
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["x"], { type: "image/png" })));
    await t.mutation(internal.creativeImages.saveMade, { imageId: row._id, storageId, costCents: 50 });
    const ledger = await t.run((ctx) => ctx.db.query("billingLedger").collect());
    expect(ledger.map((entry) => entry.priceCents)).toEqual([16]);
    expect((await t.run((ctx) => ctx.db.get(row._id)))?.costCents).toBeCloseTo(16 / 3, 6);
  });

  describe("GPT images", () => {
    const sent: Record<string, unknown>[] = [];
    const open = (cost: number | null) => {
      process.env.MODEL_FAMILIES = "gpt,gemini";
      process.env.GPT_IMAGE_MEASURED_CENTS = "8";
      sent.length = 0;
      (globalThis as Globals).__vistrialScriptedOpenRouterImage = (body) => {
        sent.push(body);
        return { status: 200, body: { data: [{ b64_json: "aGVsbG8=", media_type: "image/png" }], usage: cost === null ? {} : { cost } } };
      };
    };

    it("quotes up to a price worked out from the measured cost, and leaves out the shape the model does not make", async () => {
      const t = makeTester();
      const a = await seed(t, "Alpha");
      open(0.08);
      // 8 cents measured, plus OpenRouter's 5.5%, plus half again as headroom.
      expect(gptImageQuoteCents()).toBe(12.66);
      const quote = await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1", "4:5", "9:16"], look: "photo", model: "gpt" });
      expect(quote.models.value).toBe("gpt");
      expect(quote.models.options.map((row) => [row.id, row.name, row.cost])).toEqual([
        ["gemini", "Nano Banana 2.1", null],
        ["gpt", "GPT Image 2.6 Sunburst", "Usually costs more"],
      ]);
      expect(quote).toMatchObject({ upTo: true, placementsOff: ["4:5"], placements: ["1:1", "9:16"], eachCents: 38 });
      expect(quote.notice).toContain("not on a no-retention agreement");
      await expect(a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["4:5"], look: "photo", confirmedCents: quote.eachCents * 2, model: "gpt" })).rejects.toThrow("cannot make the 4:5 shape");
      expect(sent).toHaveLength(0);
    });

    it("charges what the image really cost with the fee, never more than the quote, and remembers the choice", async () => {
      const t = makeTester();
      const a = await seed(t, "Alpha");
      open(0.09);
      const quote = await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo", model: "gpt" });
      await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo", confirmedCents: quote.totalCents, model: "gpt" });
      await settle(t);
      expect(sent[0]).toMatchObject({ model: "openai/gpt-image-2.6-sunburst", aspect_ratio: "1:1", quality: "high", n: 1, provider: { only: ["openai"], allow_fallbacks: false } });
      expect(sent[0]).not.toHaveProperty("resolution");
      const rows = await t.run((ctx) => ctx.db.query("creativeImages").collect());
      // 9 cents reported, 9.49 with the fee: under the 12.66 quoted, so that is what is charged.
      expect(rows[0]).toMatchObject({ status: "ready", provider: "openrouter", model: "openai/gpt-image-2.6-sunburst", costCents: 9.49, reportedCents: 9, holdCents: 0 });
      const listed = await a.owner.query(api.creativeImages.list, { workspaceId: a.workspaceId, assetId: a.assetId });
      expect(listed.images[0].model).toEqual({ family: "gpt", name: "GPT Image 2.6 Sunburst" });
      expect(listed.images[0].retake).toEqual({ cents: 38, upTo: true, model: "gpt" });
      // Next time, with nothing picked, this person's images start on GPT. Nobody else's do.
      expect((await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo" })).models.value).toBe("gpt");
      // An image that cost more than was quoted is charged the quote, and no more.
      open(0.5);
      await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], confirmedCents: 38, model: "gpt", only: { variationKey: "A", placement: "1:1" } });
      await settle(t);
      const again = (await t.run((ctx) => ctx.db.query("creativeImages").collect())).find((row) => row.variationKey === "A");
      expect(again?.costCents).toBeCloseTo(9.49 + 12.66, 6);
      // With no cost reported, the measured cost with the fee stands in.
      open(null);
      await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], confirmedCents: 38, model: "gpt", only: { variationKey: "B", placement: "1:1" } });
      await settle(t);
      const second = (await t.run((ctx) => ctx.db.query("creativeImages").collect())).find((row) => row.variationKey === "B");
      expect(second?.costCents).toBeCloseTo(9.49 + 8.44, 6);
    });
  });

  it("makes images through OpenRouter when only that key is there, pinned to Google Cloud, at the price confirmed", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    const sent: Record<string, unknown>[] = [];
    (globalThis as Globals).__vistrialScriptedOpenRouterImage = (body) => {
      sent.push(body);
      return { status: 200, body: { created: 1, data: [{ b64_json: "aGVsbG8=", media_type: "image/png" }], usage: { prompt_tokens: 0, completion_tokens: 1680, total_tokens: 1680, cost: 0.0504 } } };
    };
    const quote = await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["9:16"], look: "photo" });
    expect(quote.setup).toBeNull();
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], look: "photo", confirmedCents: 16, only: { variationKey: "A", placement: "9:16" } });
    await settle(t);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ model: "google/gemini-nano-banana-2.1", aspect_ratio: "9:16", resolution: "2K", n: 1, provider: { only: ["google-vertex"], allow_fallbacks: false } });
    expect(String(sent[0].prompt)).toContain("A tidy room for A");
    expect(JSON.stringify(sent[0])).not.toMatch(/Rival/i);
    const row = (await t.run((ctx) => ctx.db.query("creativeImages").collect()))[0];
    // Charged the list price with OpenRouter's 5.5% fee, which is the price the person confirmed; what OpenRouter reported is kept beside it.
    expect(row).toMatchObject({ status: "ready", provider: "openrouter", costCents: 5.32, reportedCents: 5.04, holdCents: 0 });
    expect((await t.run((ctx) => ctx.db.query("billingLedger").collect())).map((entry) => [entry.costCents, entry.priceCents])).toEqual([[5.32, 16]]);
    const listed = await a.owner.query(api.creativeImages.list, { workspaceId: a.workspaceId, assetId: a.assetId });
    expect(listed.images[0].model).toEqual({ family: "gemini", name: "Nano Banana 2.1" });
  });

  it("charges nothing when OpenRouter fails, and shows no picture", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    (globalThis as Globals).__vistrialScriptedOpenRouterImage = () => ({ status: 502, body: { error: { code: 502, message: "upstream detail" } } });
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], look: "photo", confirmedCents: 16, only: { variationKey: "A", placement: "1:1" } });
    await settle(t);
    const listed = await a.owner.query(api.creativeImages.list, { workspaceId: a.workspaceId, assetId: a.assetId });
    expect(listed.images[0]).toMatchObject({ status: "failed", url: null, model: null });
    expect(listed.images[0].problem).not.toContain("upstream");
    expect(await t.run((ctx) => ctx.db.query("billingLedger").collect())).toEqual([]);
    // Codes only, whatever the service said.
    for (const [status, code] of [[401, "auth_failed"], [402, "no_credit"], [403, "blocked"], [429, "rate_limited"], [400, "bad_request"], [500, "provider_error"]] as const) {
      expect(() => readOpenRouterImage({ status, body: { error: { message: "secret" } } })).toThrow(code);
    }
    expect(() => readOpenRouterImage({ status: 200, body: { data: [] } })).toThrow("refused");
    expect(() => readOpenRouterImage({ status: 200, body: { data: [{ b64_json: "" }] } })).toThrow("refused");
  });

  it("uses the direct Google key first when both ways are set up", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    const direct = imageModel();
    const viaOpenRouter: unknown[] = [];
    (globalThis as Globals).__vistrialScriptedOpenRouterImage = (body) => {
      viaOpenRouter.push(body);
      return { status: 200, body: { data: [{ b64_json: "aGVsbG8=" }] } };
    };
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], look: "photo", confirmedCents: 16, only: { variationKey: "A", placement: "1:1" } });
    await settle(t);
    expect(direct).toHaveLength(1);
    expect(viaOpenRouter).toHaveLength(0);
    expect((await t.run((ctx) => ctx.db.query("creativeImages").collect()))[0]).toMatchObject({ status: "ready", provider: "google" });
  });

  it("shows the price first, makes exactly what was confirmed, and charges only for what was delivered", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    const bodies = imageModel();
    // One image per variation per placement: 4 × 2, at 5.04 cents of cost each, which is 16 cents of credit.
    const quote = await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["9:16", "1:1"], look: "photo" });
    expect(quote).toMatchObject({ count: 8, eachCents: 16, totalCents: 128, variations: 4, placements: ["1:1", "9:16"], kitPlacements: ["1:1", "9:16"], canAfford: true, blocked: null });

    // Archived after they were asked for: none is made, and none is charged. Asking while archived is refused.
    const only = { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo", confirmedCents: 64 };
    await a.owner.mutation(api.creativeImages.generate, only);
    const bringBack = await archiveAgent(t, a.workspaceId, "growth-architect");
    await settle(t);
    expect(bodies).toHaveLength(0);
    expect(await message(a.owner.mutation(api.creativeImages.generate, only))).toMatch(/archived here/);
    await bringBack();
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("creativeImages").collect()) {
        expect(row).toMatchObject({ status: "failed", costCents: 0 });
        await ctx.db.delete(row._id);
      }
    });

    // Confirming a different total makes nothing.
    expect(await message(a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1", "9:16"], look: "photo", confirmedCents: 64 }))).toContain("price changed");
    expect(await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1", "9:16"], look: "photo", confirmedCents: 128 })).toEqual({ started: 8, totalCents: 128 });
    // Pressing again while they are being made starts nothing more.
    expect(await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1", "9:16"], look: "photo", confirmedCents: 128 })).toEqual({ started: 0, totalCents: 0 });
    await settle(t);

    expect(bodies).toHaveLength(8);
    // The reference ad is no part of what the image model is told.
    expect(bodies.every((body) => !/Rival/i.test(JSON.stringify(body)))).toBe(true);
    expect(bodies.map((body) => body.response_format.aspect_ratio).sort()).toEqual(["1:1", "1:1", "1:1", "1:1", "9:16", "9:16", "9:16", "9:16"]);

    const listed = await a.owner.query(api.creativeImages.list, { workspaceId: a.workspaceId, assetId: a.assetId });
    expect(listed.brand).toMatchObject({ name: "Alpha Cleaning", accent: "#0f8b8d", logoUrl: null });
    expect(listed.images.filter((row) => row.status === "ready" && row.url)).toHaveLength(8);

    // Eight delivered, eight charged at 16 cents of credit each.
    const ledger = await t.run((ctx) => ctx.db.query("billingLedger").collect());
    expect(ledger.map((row) => [row.source, row.costCents, row.priceCents])).toEqual(Array.from({ length: 8 }, () => ["creative", 5.04, 16]));

    // One again, at its own price. The picture it replaces is deleted once the new one is in.
    imageModel();
    const before = await t.run((ctx) => ctx.db.query("creativeImages").collect());
    const kept = before.find((row) => row.variationKey === "A" && row.placement === "1:1")!;
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], look: "photo", confirmedCents: 16, only: { variationKey: "A", placement: "1:1" } });
    await settle(t);
    const after = (await t.run((ctx) => ctx.db.query("creativeImages").collect())).find((row) => row._id === kept._id)!;
    expect(after.storageId).not.toBe(kept.storageId);
    expect(await t.run(async (ctx) => (await ctx.storage.get(kept.storageId!)) === null)).toBe(true);
    expect((await t.run((ctx) => ctx.db.query("creativeImages").collect())).length).toBe(8);
    expect(await t.run(async (ctx) => (await ctx.db.query("billingLedger").collect()).length)).toBe(9);

    // A retake the service declines keeps the picture already there, and costs nothing.
    imageModel("for B");
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], look: "photo", confirmedCents: 16, only: { variationKey: "B", placement: "1:1" } });
    await settle(t);
    const retaken = (await a.owner.query(api.creativeImages.list, { workspaceId: a.workspaceId, assetId: a.assetId })).images.find((row) => row.variationKey === "B" && row.placement === "1:1");
    expect(retaken).toMatchObject({ status: "ready", problem: null });
    expect(await t.run(async (ctx) => (await ctx.db.query("billingLedger").collect()).length)).toBe(9);
  });

  it("charges nothing for an image the service declines, and says so plainly", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    imageModel("for C");
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], look: "photo", confirmedCents: 16, only: { variationKey: "C", placement: "9:16" } });
    await settle(t);
    const listed = await a.owner.query(api.creativeImages.list, { workspaceId: a.workspaceId, assetId: a.assetId });
    expect(listed.images).toHaveLength(1);
    expect(listed.images[0]).toMatchObject({ variationKey: "C", status: "failed", url: null });
    expect(listed.images[0].problem).toContain("declined");
    expect(await t.run((ctx) => ctx.db.query("billingLedger").collect())).toEqual([]);
    expect((await t.run((ctx) => ctx.db.query("creativeImages").collect()))[0].holdCents).toBe(0);
  });

  it("holds the price while images are being made, so two batches cannot spend the same credit", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    imageModel();
    process.env.AUTUMN_SECRET_KEY = "am_sk_test";
    await fund(t, a.workspaceId, 100);
    // 100 cents covers four images (64) and not eight (128).
    expect(await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1", "9:16"], look: "photo" })).toMatchObject({ totalCents: 128, availableCents: 100, canAfford: false });
    expect(await message(a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1", "9:16"], look: "photo", confirmedCents: 128 }))).toContain("does not cover these images");
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo", confirmedCents: 64 });
    // While those four are being made, 64 of the 100 is spoken for: a second batch of four does not fit.
    expect(await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["9:16"], look: "photo" })).toMatchObject({ availableCents: 36, canAfford: false });
    expect(await message(a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["9:16"], look: "photo", confirmedCents: 64 }))).toContain("does not cover these images");
    delete process.env.AUTUMN_SECRET_KEY;
    await settle(t);
    // Delivered and charged: the hold is gone and the balance is what was really spent.
    const account = await t.run((ctx) => ctx.db.query("billingAccounts").first());
    expect(account?.balanceCents).toBe(36);
    expect((await t.run((ctx) => ctx.db.query("creativeImages").collect())).every((row) => row.holdCents === 0 && row.status === "ready")).toBe(true);
  });

  it("spends nothing on an ad set that failed its checks, for a Viewer, or across workspaces", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    const b = await seed(t, "Beta", "needsReview");
    const bodies = imageModel();
    expect((await b.owner.query(api.creativeImages.quote, { workspaceId: b.workspaceId, assetId: b.assetId, placements: ["1:1"], look: "photo" })).blocked).toContain("did not pass its checks");
    expect(await message(b.owner.mutation(api.creativeImages.generate, { workspaceId: b.workspaceId, assetId: b.assetId, placements: ["1:1"], look: "photo", confirmedCents: 64 }))).toContain("did not pass its checks");

    expect(await message(b.owner.query(api.creativeImages.quote, { workspaceId: b.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo" }))).toBe(NOT_FOUND);
    expect(await message(b.owner.mutation(api.creativeImages.generate, { workspaceId: b.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo", confirmedCents: 64 }))).toBe(NOT_FOUND);
    expect(await message(b.owner.query(api.creativeImages.list, { workspaceId: a.workspaceId, assetId: a.assetId }))).toBe(NOT_FOUND);

    const invite = await a.owner.mutation(api.workspace.invite, { workspaceId: a.workspaceId, email: "viewer@example.com", role: "viewer" });
    const viewer = t.withIdentity({ ...person("viewer"), email: "viewer@example.com" });
    await viewer.mutation(api.workspace.acceptInvite, { token: invite.token });
    expect(await message(viewer.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"], look: "photo", confirmedCents: 64 }))).toBe(NOT_ALLOWED);

    expect(await message(a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["3:2"], look: "photo", confirmedCents: 64 }))).toContain("not one Vistrial makes");
    expect(await message(a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1", "4:5", "9:16", "16:9"], look: "photo", confirmedCents: 256 }))).toContain("12 images at a time");
    await settle(t);
    expect(bodies).toHaveLength(0);
  });
  it("draws a designed ad with the words in it, follows the brand's own ads, and reads every word back", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    // The brand kit holds one of the brand's own ads as a picture of its look.
    const own = await t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(6)])));
    await a.owner.mutation(api.brandKits.saveVersion, { workspaceId: a.workspaceId, kitId: a.kitId, name: "Alpha Cleaning", colors: [{ label: "Violet", hex: "#9a88fc" }], placements: ["1:1"], styleRefs: [{ storageId: own, name: "our-ad.png" }], styleRefsOwned: true });
    await t.run(async (ctx) => {
      await ctx.db.insert("modelRoutes", { workKind: "classify", provider: "fake", model: "fake-scripted", fallbackProvider: "fake", fallbackModel: "fake-scripted" });
      // The ad set was made with version 1 of the kit; point it at the version that holds the example ad.
      const artifact = (await ctx.db.query("runArtifacts").collect()).find((row) => row.kind === "creative")!;
      const record = JSON.parse(artifact.body!);
      record.kit.version = 2;
      await ctx.db.patch(artifact._id, { body: JSON.stringify(record) });
    });
    const bodies = imageModel();
    // The first reading of A misspells the headline; every other reading is right.
    let reads = 0;
    (globalThis as Globals).__vistrialScriptedModel = () => {
      reads += 1;
      const key = "ABCD"[Math.max(0, reads - 2)] ?? "D";
      return { text: JSON.stringify({ lines: reads === 1 ? wordsOf("A").map((line) => line.replace("leaking", "leeking")) : wordsOf(reads === 2 ? "A" : key) }) };
    };

    const quote = await a.owner.query(api.creativeImages.quote, { workspaceId: a.workspaceId, assetId: a.assetId, placements: ["1:1"] });
    // A designed image costs 13.4 cents plus half a cent for reading it back: 42 cents of credit.
    expect(quote).toMatchObject({ look: "designed", count: 4, eachCents: 42, totalCents: 168, styleRefs: 1 });
    expect(quote.looks.map((row) => [row.value, row.eachCents])).toEqual([["designed", 42], ["photo", 16]]);

    // One at a time, so each reading is matched to its picture.
    for (const key of ["A", "B", "C", "D"]) {
      await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], confirmedCents: 42, look: "designed", tone: "dark", only: { variationKey: key, placement: "1:1" } });
      await settle(t);
    }
    // A was drawn twice (the first had a misspelling), the others once.
    expect(bodies).toHaveLength(5);
    const first = bodies[0];
    expect(first.model).toBe("gemini-3-pro-image");
    const prompt = (first.input[0] as { text: string }).text;
    expect(prompt).toContain('"You are leaking jobs A"');
    expect(prompt).toContain('Set the words "leaking jobs" in the accent colour');
    expect(prompt).toContain('"Missed call", "No follow-up"');
    expect(prompt).toContain("#9a88fc");
    expect(prompt).toContain("near-black background");
    expect(prompt).toContain("show exactly the words given above");
    // The brand's own ad goes along as a picture of the look. The ad the creative was modelled on never does.
    expect(first.input.filter((part) => part.type === "image")).toHaveLength(1);
    expect(bodies.every((body) => !/Rival/i.test(JSON.stringify(body.input[0])))).toBe(true);

    const listed = await a.owner.query(api.creativeImages.list, { workspaceId: a.workspaceId, assetId: a.assetId });
    expect(listed.images.map((row) => [row.variationKey, row.look, row.status])).toEqual([["A", "designed", "ready"], ["B", "designed", "ready"], ["C", "designed", "ready"], ["D", "designed", "ready"]]);
    // Four kept, four charged at the price quoted. The picture that was thrown away cost the customer nothing.
    const ledger = await t.run((ctx) => ctx.db.query("billingLedger").collect());
    expect(ledger.map((row) => row.priceCents)).toEqual([42, 42, 42, 42]);

    // "New design": the same words, a layout of its own, and the brand's past ad is not sent.
    expect(quote.styles.map((row) => [row.value, row.label])).toEqual([["brand", "Like your past ads"], ["fresh", "New design"]]);
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], confirmedCents: 42, style: "fresh", only: { variationKey: "B", placement: "1:1" } });
    await settle(t);
    const made = bodies.slice(5);
    expect(made.length).toBeGreaterThan(0);
    expect(made.every((body) => body.input.filter((part) => part.type === "image").length === 0)).toBe(true);
    const freshPrompt = (made[0].input[0] as { text: string }).text;
    expect(freshPrompt).toContain(FRESH_LAYOUTS[1]);
    expect(freshPrompt).toContain('"You are leaking jobs B"');
  });

  it("does not keep or charge for a designed ad whose words come out wrong twice", async () => {
    const t = makeTester();
    const a = await seed(t, "Alpha");
    await t.run((ctx) => ctx.db.insert("modelRoutes", { workKind: "classify", provider: "fake", model: "fake-scripted", fallbackProvider: "fake", fallbackModel: "fake-scripted" }));
    const bodies = imageModel();
    (globalThis as Globals).__vistrialScriptedModel = () => ({ text: JSON.stringify({ lines: ["You are leeking jobs A", "FIND YOUR LEEK"] }) });
    await a.owner.mutation(api.creativeImages.generate, { workspaceId: a.workspaceId, assetId: a.assetId, placements: [], confirmedCents: 42, look: "designed", only: { variationKey: "A", placement: "1:1" } });
    await settle(t);
    expect(bodies).toHaveLength(2);
    const listed = await a.owner.query(api.creativeImages.list, { workspaceId: a.workspaceId, assetId: a.assetId });
    expect(listed.images[0]).toMatchObject({ status: "failed", url: null });
    expect(listed.images[0].problem).toContain("wrong words twice");
    expect(await t.run((ctx) => ctx.db.query("billingLedger").collect())).toEqual([]);
    expect(await t.run(async (ctx) => (await ctx.db.system.query("_storage").collect()).length)).toBe(0);
  });
});
