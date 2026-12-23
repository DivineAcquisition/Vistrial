"use client";

import { useState } from "react";

import { EngineeringOsView, type EngineeringOsState, type Example } from "@/components/engineering-os/view";
import type { RoleList } from "@/components/engineering-os/roles";
import { StoryTheme } from "../story-theme";

const REVIEW: Example["review"] = { at: Date.UTC(2026, 11, 23, 15, 30), by: "Dana Reyes", you: true };

/** Each state of the page. Marking it reviewed here changes only this story. */
export function EngineeringOsStory({ example, roles, state, theme }: { example: Example; roles: RoleList["roles"]; state: string; theme: string }) {
  const [reviewed, setReviewed] = useState(state === "reviewed");
  const shown: EngineeringOsState =
    state === "loading" || state === "denied" || state === "unavailable"
      ? { kind: state }
      : {
          kind: "ready",
          data: { examples: state === "empty" ? [] : [{ ...example, review: reviewed ? REVIEW : null }], canReview: state !== "reader", accessEndsAt: 0 },
          roles,
          saving: null,
          problem: state === "problem" ? "Not found." : null,
          onReview: () => setReviewed(true),
        };
  return (
    <div className="min-h-dvh bg-background px-4 py-6 text-foreground md:px-8">
      <StoryTheme theme={theme} />
      <EngineeringOsView state={shown} />
    </div>
  );
}
