"use client";

import { SourceText } from "@/components/engineering-os/director/evidence";
import { DeskView } from "@/components/engineering-os/director/screen";
import { PlanScreen } from "@/components/engineering-os/director/view";
import type { Desk, EvidenceView, PlanView } from "@/components/engineering-os/director/words";
import { Canvas } from "@/components/engineering-os/present/parts";
import { ShellFrame } from "@/components/workspace-shell/workspace-shell";
import { LIBRARY_PATH, osNavigation } from "@/lib/shell/navigation";
import { StoryTheme } from "../../story-theme";

/** Director's pages in their frame, with invented data. No button does anything. */
export function DirectorStory({ theme, plan, desk, evidence }: { theme: string; plan: PlanView | null; desk: Desk; evidence: EvidenceView | null }) {
  const nothing = () => undefined;
  return (
    <>
      <StoryTheme theme={theme} />
      <ShellFrame groups={osNavigation()} pathname={`${LIBRARY_PATH}/agents/director`} client={null} scope={() => null} foot={() => null}>
        {plan ? <PlanScreen data={plan} listHref={LIBRARY_PATH} busy={null} problem={null} onAct={nothing} onOpen={nothing} onRevise={nothing} /> : <Canvas>{evidence ? <SourceText data={evidence} /> : <DeskView desk={desk} onSubmit={async () => "This is a drawing. Nothing was asked."} />}</Canvas>}
      </ShellFrame>
    </>
  );
}
