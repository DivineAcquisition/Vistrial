import { ConvexError } from "convex/values";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { StaffAnswer, StaffOnly } from "./staff-only";

const draw = (answer: object | Error | undefined) => renderToStaticMarkup(<StaffAnswer answer={answer} onRetry={() => undefined}>The desk</StaffAnswer>);

describe("the admin desk's door", () => {
  it("draws the desk only once the server has said yes", () => {
    expect(draw({ halted: false })).toBe("The desk");
    for (const answer of [undefined, new ConvexError({ code: "not_found", message: "Not found." }), new Error("offline")]) expect(draw(answer)).not.toContain("The desk");
  });

  it("says only Not found to anyone refused, and does not call a fault that", () => {
    expect(draw(new ConvexError({ code: "not_found", message: "Not found." })).replace(/<[^>]+>/g, "")).toBe("Not found.");
    expect(draw(new Error("offline"))).toContain("Try again");
    expect(draw(undefined).replace(/<[^>]+>/g, "")).toBe("");
  });

  it("is shut where nothing is connected", () => {
    expect(renderToStaticMarkup(<StaffOnly>The desk</StaffOnly>)).not.toContain("The desk");
  });
});
