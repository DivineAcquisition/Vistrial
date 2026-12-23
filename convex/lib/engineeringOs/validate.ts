/**
 * Checks a value against a Convex validator at run time. Convex does this for a function's own arguments; the
 * registry needs it for a skill's input and output, which are not arguments. A field nobody declared is refused,
 * so a private figure or an extra permission cannot ride along unseen.
 */
import type { GenericValidator } from "convex/values";

type Node = {
  kind: string;
  isOptional?: "optional" | "required";
  fields?: Record<string, Node>;
  members?: Node[];
  element?: Node;
  key?: Node;
  value?: unknown;
};

const at = (path: string, key: string | number) => (typeof key === "number" ? `${path}[${key}]` : path ? `${path}.${key}` : key);
const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** What is wrong with `value`, naming the field and never repeating what was in it. Null when it fits. */
export function problemWith(validator: GenericValidator, value: unknown, path = ""): string | null {
  return check(validator as unknown as Node, value, path);
}

function check(node: Node, value: unknown, path: string): string | null {
  const where = path || "The value";
  switch (node.kind) {
    case "string":
    case "id":
      return typeof value === "string" && (node.kind === "string" || value.length > 0) ? null : `${where} should be text.`;
    case "float64":
      return typeof value === "number" && Number.isFinite(value) ? null : `${where} should be a number.`;
    case "boolean":
      return typeof value === "boolean" ? null : `${where} should be yes or no.`;
    case "null":
      return value === null ? null : `${where} should be empty.`;
    case "literal":
      return value === node.value ? null : `${where} is not an allowed choice.`;
    case "array": {
      if (!Array.isArray(value)) return `${where} should be a list.`;
      for (const [index, item] of value.entries()) {
        const problem = check(node.element!, item, at(path, index));
        if (problem) return problem;
      }
      return null;
    }
    case "union": {
      if (node.members!.some((member) => check(member, value, path) === null)) return null;
      return `${where} does not match any allowed shape.`;
    }
    case "object": {
      if (!isPlain(value)) return `${where} should be a set of fields.`;
      const fields = node.fields!;
      for (const key of Object.keys(value)) if (!Object.hasOwn(fields, key)) return `${at(path, key)} is not part of this.`;
      for (const [key, field] of Object.entries(fields)) {
        if (value[key] === undefined) {
          if (field.isOptional === "optional") continue;
          return `${at(path, key)} is missing.`;
        }
        const problem = check(field, value[key], at(path, key));
        if (problem) return problem;
      }
      return null;
    }
    default:
      // Anything goes, big integers and bytes are not used by a contract, so one that asks for them is a mistake.
      return `${where} uses a kind this check does not allow (${node.kind}).`;
  }
}
