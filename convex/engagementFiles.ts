/**
 * Files kept for one engagement (docs/engineering-os/engagements.md). A file goes in and comes out through these two actions,
 * which ask who is calling each time. No address of a file is ever made, so there is none to copy: what someone could copy is
 * the page's address, and that asks again.
 */
import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import { addLink, decide, open, text } from "./engagements";
import { writeAudit } from "./lib/audit";
import { memberAction, memberIn, viewerAction } from "./lib/builders";
import { activeLinks } from "./lib/engineeringOs/engagements/links";
import { FILE_TYPES, LIMITS } from "./lib/engineeringOs/engagements/shapes";
import { notFound, userError } from "./lib/errors";

const starts = (bytes: Uint8Array, ...lead: number[]) => lead.every((byte, index) => bytes[index] === byte);
/** Whether the bytes are what they are said to be. A script with a picture's name is refused. */
export function looksLike(type: string, bytes: Uint8Array): boolean {
  if (type === "application/pdf") return starts(bytes, 0x25, 0x50, 0x44, 0x46);
  if (type === "image/png") return starts(bytes, 0x89, 0x50, 0x4e, 0x47);
  if (type === "image/jpeg") return starts(bytes, 0xff, 0xd8, 0xff);
  return type in FILE_TYPES && !bytes.includes(0);
}
/** A name safe to save under, without a path or anything a shell or browser would read into. */
export const safeName = (name: string) => name.replace(/^.*[\\/]/, "").replace(/[^\p{L}\p{N} ._()-]/gu, "_").replace(/^\.+/, "").trim();

/** Whether this person may add to this engagement now, asked before anything is stored. */
export const mayAdd = internalQuery({
  args: { workspaceId: v.id("workspaces"), engagementId: v.string() },
  handler: async (ctx, args): Promise<null> => {
    await open(await memberIn(ctx, args.workspaceId), "request", args.engagementId);
    return null;
  },
});

type Saved = { outcome: "done"; id: string | null } | { outcome: "stale" } | { outcome: "refused"; reason: string };

export const save = internalMutation({
  args: { workspaceId: v.id("workspaces"), engagementId: v.string(), operationId: v.string(), name: v.string(), type: v.string(), bytes: v.number(), print: v.string(), storageId: v.id("_storage") },
  handler: async (raw, { workspaceId, operationId, storageId, ...args }): Promise<Saved & { used: boolean }> => {
    const ctx = await memberIn(raw, workspaceId);
    const { engagement } = await open(ctx, "request", args.engagementId);
    let used = false;
    // The request is the file's contents, not where it was put, so sending the same one again finds the first.
    const result = await decide(ctx, operationId, engagement, { file: { name: args.name, type: args.type, print: args.print } }, async () => {
      const fileId = await ctx.db.insert("engagementFiles", { workspaceId, clientId: engagement.clientId, engagementId: engagement._id, name: args.name, type: args.type, bytes: args.bytes, storageId, addedBy: ctx.identity.subject, createdAt: Date.now() });
      used = true;
      return addLink(ctx, engagement, { kind: "attachment", ref: fileId }, args.name, ctx.identity.subject);
    });
    return { ...result, used };
  },
});

export const add = memberAction({
  args: { engagementId: v.string(), operationId: v.string(), name: v.string(), type: v.string(), bytes: v.bytes() },
  syntheticToo: true,
  handler: async (ctx, args): Promise<Saved> => {
    await ctx.runQuery(internal.engagementFiles.mayAdd, { workspaceId: ctx.workspaceId, engagementId: args.engagementId });
    const name = text(safeName(args.name), LIMITS.fileName, "Give the file a name.");
    const bytes = new Uint8Array(args.bytes);
    if (!bytes.length || bytes.length > LIMITS.fileBytes) throw userError("A file can be up to 1 MB.");
    if (!looksLike(args.type, bytes)) throw userError("Use a PDF, PNG, JPEG, text or CSV file.");
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const print = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const storageId: Id<"_storage"> = await ctx.storage.store(new Blob([bytes], { type: args.type }));
    let used = false;
    try {
      const { used: kept, ...result }: Saved & { used: boolean } = await ctx.runMutation(internal.engagementFiles.save, { workspaceId: ctx.workspaceId, engagementId: args.engagementId, operationId: args.operationId, name, type: args.type, bytes: bytes.length, print, storageId });
      used = kept;
      return result;
    } finally {
      // Refused, repeated or failed: the copy just stored belongs to nothing.
      if (!used) await ctx.storage.delete(storageId);
    }
  },
});

/** The file behind a link, for someone who may read this engagement at this moment. */
export const find = internalQuery({
  args: { workspaceId: v.id("workspaces"), engagementId: v.string(), linkId: v.string() },
  handler: async (raw, args): Promise<{ storageId: Id<"_storage">; name: string; type: string } | null> => {
    try {
      const ctx = await memberIn(raw, args.workspaceId);
      const { engagement } = await open(ctx, "read", args.engagementId);
      const link = (await activeLinks(ctx, engagement)).find((row) => row._id === args.linkId && row.kind === "attachment");
      const id = link ? ctx.db.normalizeId("engagementFiles", link.ref) : null;
      const file = id ? await ctx.db.get(id) : null;
      return file && file.engagementId === engagement._id ? { storageId: file.storageId, name: file.name, type: file.type } : null;
    } catch {
      return null;
    }
  },
});

/** That someone was refused a file: who and when, never which. */
export const refused = internalMutation({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    await writeAudit(ctx, { actorType: "user", actorId: args.userId, action: "engineeringOs.fileRefused", subject: "engagementFile" });
    return null;
  },
});

export const read = viewerAction({
  args: { engagementId: v.string(), linkId: v.string() },
  syntheticToo: true,
  handler: async (ctx, args): Promise<{ name: string; type: string; bytes: ArrayBuffer }> => {
    const file = await ctx.runQuery(internal.engagementFiles.find, { workspaceId: ctx.workspaceId, ...args });
    const blob = file ? await ctx.storage.get(file.storageId) : null;
    if (!file || !blob) {
      await ctx.runMutation(internal.engagementFiles.refused, { userId: ctx.userId });
      return notFound();
    }
    return { name: file.name, type: file.type, bytes: await blob.arrayBuffer() };
  },
});
