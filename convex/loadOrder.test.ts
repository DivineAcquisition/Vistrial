// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";

/**
 * The skills and the run path import each other. Whichever is loaded first, every tool must still have its code.
 * A wrong order shows here, and in Convex's bundle, as a tool that is quietly missing rather than as an error.
 */
describe("load order", () => {
  it.each([
    ["the skills", () => import("./lib/skills")],
    ["the run path", () => import("./runs")],
    ["the role registry", () => import("./lib/engineeringOs/registry")],
    ["the Engineering OS functions", () => import("./engineeringOs")],
    ["the Agents and Skills library", () => import("./engineeringOsLibrary")],
    ["Director", () => import("./engineeringOsDirector")],
    ["the engagements", () => import("./engagements")],
    ["the engagement files", () => import("./engagementFiles")],
    ["the schema", () => import("./schema")],
  ])("every tool has its code when %s load first", async (_, load) => {
    vi.resetModules();
    await load();
    const { mutationTools } = await import("./runs");
    const tools: Record<string, unknown> = mutationTools();
    expect(Object.keys(tools)).toEqual(expect.arrayContaining(["mi.save", "oi.save", "gd.save", "cp.save", "lp.save", "lpb.save", "tp.read", "tp.save", "it.save", "pf.save", "pbs.save", "dbr.save", "fu.save", "cr.save", "obp.save", "pa.save"]));
    for (const [slug, code] of Object.entries(tools)) expect(code, slug).toBeTypeOf("function");
  });
});
