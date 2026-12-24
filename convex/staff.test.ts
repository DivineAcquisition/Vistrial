/**
 * @vitest-environment edge-runtime
 */
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import { NOT_FOUND } from "./lib/errors";
import * as staffFns from "./staff";
import { OWNER_USER_ID } from "./staffAdmin";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

function person(subject: string, email: string, extra: Record<string, string | boolean> = {}) {
  return {
    subject,
    email,
    name: email,
    issuer: "https://clerk.vistrial.test",
    tokenIdentifier: `https://clerk.vistrial.test|${subject}`,
    ...extra,
  };
}

describe("staff access", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("takes the app's own sign-in from the team, and nothing at all from anyone else", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.seed.agents, {});
    const owner = t.withIdentity(person("owner-a", "owner-a@example.com"));
    const workspaceId = await owner.mutation(api.workspace.create, { name: "Alpha" });
    await t.mutation(internal.staffAdmin.enroll, { userId: "staff-1", role: "platform_admin" });
    const staff = t.withIdentity(person("staff-1", "staff@example.com"));

    expect(await staff.query(api.platform.get, {})).toEqual({ halted: false, platformAdmin: true });
    // Being on the team still opens no organization by itself.
    await expect(staff.mutation(api.staff.enter, { workspaceId })).rejects.toThrow(NOT_FOUND);
    await staff.mutation(api.staff.grant, { workspaceId, reason: "Helping the owner", hours: 4 });
    expect((await staff.mutation(api.staff.enter, { workspaceId })).name).toBe("Alpha");

    // An owner, a stranger, someone who says they are staff, and someone signed out.
    for (const caller of [owner, t.withIdentity(person("stranger", "s@example.com")), t.withIdentity(person("liar", "staff@example.com", { role: "platform_admin", secondFactor: true })), t]) {
      await expect(caller.query(api.platform.get, {})).rejects.toThrow(NOT_FOUND);
      await expect(caller.query(api.staff.listMine, {})).rejects.toThrow(NOT_FOUND);
      await expect(caller.mutation(api.staff.grant, { workspaceId, reason: "Helping the owner", hours: 4 })).rejects.toThrow(NOT_FOUND);
    }
    await t.mutation(internal.staffAdmin.remove, { userId: "staff-1" });
    await expect(staff.query(api.platform.get, {})).rejects.toThrow(NOT_FOUND);
  });

  it("puts the owner on the team once, and never undoes a later decision", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.seed.agents, {});
    const owner = t.withIdentity(person(OWNER_USER_ID, "owner@example.com"));
    await expect(owner.query(api.platform.get, {})).rejects.toThrow(NOT_FOUND);

    expect(await t.mutation(internal.staffAdmin.ensureOwner, {})).toEqual({ enrolled: true });
    expect(await owner.query(api.platform.get, {})).toEqual({ halted: false, platformAdmin: true });
    expect((await owner.query(api.organizations.mine, {})).team).toBe(true);
    // Nobody else came with it.
    expect(await t.run((ctx) => ctx.db.query("staff").collect())).toHaveLength(1);
    await expect(t.withIdentity(person("stranger", "owner@example.com")).query(api.platform.get, {})).rejects.toThrow(NOT_FOUND);

    // The stop still works on the same record, and taking the owner off holds.
    await owner.mutation(api.platform.setHalt, { halted: true });
    expect(await t.mutation(internal.staffAdmin.ensureOwner, {})).toEqual({ enrolled: false });
    expect((await owner.query(api.platform.get, {})).halted).toBe(true);
    await t.mutation(internal.staffAdmin.remove, { userId: OWNER_USER_ID });
    expect(await t.mutation(internal.staffAdmin.ensureOwner, {})).toEqual({ enrolled: false });
    await expect(owner.query(api.platform.get, {})).rejects.toThrow(NOT_FOUND);
  });

  it("leaves an owner who was put on by hand as they are, and lifts one who was put on as support", async () => {
    for (const role of ["platform_admin", "service_team"] as const) {
      const t = convexTest(schema, modules);
      await t.mutation(internal.staffAdmin.enroll, { userId: OWNER_USER_ID, role });
      await t.mutation(internal.staffAdmin.ensureOwner, {});
      expect(await t.run((ctx) => ctx.db.query("staff").collect())).toMatchObject([{ userId: OWNER_USER_ID, role: "platform_admin" }]);
    }
  });

  it("refuses every staff function without a second factor where a deployment asks for one", async () => {
    vi.stubEnv("STAFF_SECOND_FACTOR", "required");
    const t = convexTest(schema, modules);
    await t.mutation(internal.seed.agents, {});
    const owner = t.withIdentity(person("owner-a", "owner-a@example.com"));
    const workspaceId = await owner.mutation(api.workspace.create, { name: "Alpha" });
    await t.mutation(internal.staffAdmin.enroll, { userId: "staff-1", role: "platform_admin" });

    expect(Object.keys(staffFns).sort()).toEqual(["engineeringOsDesk", "enter", "grant", "listMine", "openEngineeringOs"]);

    const bare = t.withIdentity(person("staff-1", "staff@example.com"));
    const stringClaim = t.withIdentity(person("staff-1", "staff@example.com", { secondFactor: "true" }));
    for (const caller of [bare, stringClaim]) {
      await expect(caller.mutation(api.staff.grant, { workspaceId, reason: "Helping the owner", hours: 4 })).rejects.toThrow(
        NOT_FOUND,
      );
      await expect(caller.mutation(api.staff.enter, { workspaceId })).rejects.toThrow(NOT_FOUND);
      await expect(caller.query(api.staff.listMine, {})).rejects.toThrow(NOT_FOUND);
      await expect(caller.query(api.staff.engineeringOsDesk, {})).rejects.toThrow(NOT_FOUND);
      await expect(caller.mutation(api.staff.openEngineeringOs, { workspaceId, reason: "Helping the owner", hours: 4 })).rejects.toThrow(NOT_FOUND);
    }

    const ready = t.withIdentity(person("staff-1", "staff@example.com", { secondFactor: true }));
    const missing = await t.run(async (ctx) => {
      const id = await ctx.db.insert("workspaces", {
        name: "Gone",
        slug: "gone-staff",
        timezone: "America/New_York",
        status: "active",
        createdAt: Date.now(),
      });
      await ctx.db.delete(id);
      return id;
    });
    await expect(ready.mutation(api.staff.enter, { workspaceId })).rejects.toThrow(NOT_FOUND);
    await expect(ready.mutation(api.staff.enter, { workspaceId: missing })).rejects.toThrow(NOT_FOUND);
    await expect(ready.mutation(api.staff.grant, { workspaceId: missing, reason: "Helping the owner", hours: 4 })).rejects.toThrow(
      NOT_FOUND,
    );

    await ready.mutation(api.staff.grant, { workspaceId, reason: "Helping the owner", hours: 4 });
    await expect(ready.mutation(api.staff.enter, { workspaceId })).resolves.toMatchObject({ name: "Alpha" });
    const listed = await ready.query(api.staff.listMine, {});
    expect(listed).toHaveLength(1);
    const openGrants = await t.run(async (ctx) => ctx.db.query("staffAccessGrants").take(5));
    await t.run(async (ctx) => {
      await ctx.db.patch(openGrants[0]!._id, { expiresAt: Date.now() - 1000 });
    });
    await expect(ready.mutation(api.staff.enter, { workspaceId })).rejects.toThrow(NOT_FOUND);
    await expect(ready.query(api.staff.listMine, {})).resolves.toEqual([]);

    const audit = await t.run(async (ctx) => ctx.db.query("auditLog").take(50));
    expect(audit.map((row) => row.action)).toEqual(expect.arrayContaining(["staff.enrolled", "staff.grant_created", "staff.entered"]));
    expect(audit.every((row) => row.count === undefined || typeof row.count === "number")).toBe(true);
  });

  it("enrolls, removes, and rotates a platform admin with an audit row each time", async () => {
    const t = convexTest(schema, modules);
    const enrolled = await t.mutation(internal.staffAdmin.enroll, { userId: "admin-1", role: "platform_admin" });
    expect(enrolled).toBeTruthy();
    await t.mutation(internal.staffAdmin.rotate, {
      fromUserId: "admin-1",
      toUserId: "admin-2",
      role: "platform_admin",
    });
    const rows = await t.run(async (ctx) => ctx.db.query("staff").take(10));
    expect(rows.map((row) => row.userId)).toEqual(["admin-2"]);
    await t.mutation(internal.staffAdmin.remove, { userId: "admin-2" });
    const after = await t.run(async (ctx) => ctx.db.query("staff").take(10));
    expect(after).toEqual([]);
    const audit = await t.run(async (ctx) => ctx.db.query("auditLog").take(20));
    const actions = audit.map((row) => row.action);
    expect(actions.filter((action) => action === "staff.enrolled")).toHaveLength(2);
    expect(actions.filter((action) => action === "staff.removed")).toHaveLength(2);
  });
});
