"use client";

import { SearchResults, SidebarSearch } from "@/components/shell/journey-sidebar";
import { ShellFrame } from "@/components/workspace-shell/workspace-shell";
import { navigation } from "@/lib/shell/navigation";
import { STORY_AGENTS } from "../../journey-sidebar/fixtures";
import { StoryScope } from "../../step2/frame";
import { StoryTheme } from "../../story-theme";

/** The workspace shell around an empty page, with invented agents and counts. */
export function ShellStory({ path, theme, os }: { path: string; theme: string; os: boolean }) {
  return (
    <>
      <StoryTheme theme={theme} />
      <ShellFrame groups={navigation({ agents: STORY_AGENTS, engineeringOs: os, counts: { dashboard: 4, briefing: 5, tasks: 3 } })} pathname={path} client="Meridian Advisory (fictional)" scope={() => <StoryScope role="owner" />} foot={() => null} search={(trigger) => <SidebarSearch trigger={trigger} renderResults={(text, close) => <SearchResults text={text} hits={[]} close={close} />} />}>
        <h1 className="text-2xl text-strong">The page goes here</h1>
      </ShellFrame>
    </>
  );
}
