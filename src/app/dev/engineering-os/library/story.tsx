"use client";

import { useState } from "react";

import { readFilters, type Filters } from "@/components/engineering-os/library/filters";
import { LibraryStatus, LibraryView } from "@/components/engineering-os/library/lists";
import { AgentPanel, ChangeReview, ItemHeader } from "@/components/engineering-os/library/panels";
import { TransferView } from "@/components/engineering-os/library/transfer";
import type { AgentDetail, Library, Preview, TransferDetail } from "@/components/engineering-os/library/words";
import { StoryTheme } from "../../story-theme";

const nothing = () => {};
const accept = async () => null;

/** The library's screens with invented data. Nothing on this page reaches a server. */
export function LibraryStory({ state, theme, library, transfer, preview, agent }: { state: string; theme: string; library: Library; transfer: TransferDetail | null; preview: Preview; agent: AgentDetail }) {
  const [filters, setFilters] = useState<Filters>(() => ({ ...readFilters(new URLSearchParams()), view: state === "skills" ? "skills" : "agents", archived: state === "archived" || state === "empty" }));
  const [search, setSearch] = useState(state === "noResults" ? "nothing like this" : "");
  return (
    <div data-workspace-shell className="min-h-dvh bg-background px-4 py-6 text-foreground md:px-8">
      <StoryTheme theme={theme} />
      {transfer ? (
        <TransferView data={transfer} comparing={false} problem={null} backHref="#" onCompare={nothing} onApprove={accept} onCancel={accept} onReverse={accept} />
      ) : state === "review" ? (
        <div className="mx-auto max-w-xl">
          <ChangeReview preview={preview} onDecide={accept} onBack={nothing} />
        </div>
      ) : state === "agent" || state === "advisor" || state === "advisorReader" ? (
        <div className="mx-auto grid max-w-6xl gap-6">
          <h1 className="text-2xl text-strong">{agent.name}</h1>
          <ItemHeader data={agent} />
          <AgentPanel page data={agent} onStep={nothing} onRun={nothing} />
        </div>
      ) : state === "loading" || state === "denied" || state === "unavailable" || state === "failed" ? (
        <LibraryStatus kind={state} onRetry={nothing} />
      ) : (
        <LibraryView data={library} filters={filters} search={search} onFilters={setFilters} onSearch={setSearch} />
      )}
    </div>
  );
}
