"use client";

import { useState } from "react";

import { LibraryView, type Filter, type LibraryState, type Shown } from "@/components/engineering-os/library/lists";
import { AgentPanel, ChangeReview } from "@/components/engineering-os/library/panels";
import { TransferView } from "@/components/engineering-os/library/transfer";
import type { AgentDetail, Library, Preview, TransferDetail } from "@/components/engineering-os/library/words";
import { StoryTheme } from "../../story-theme";

const nothing = () => {};
const accept = async () => null;

/** The library's screens with invented data. Nothing on this page reaches a server. */
export function LibraryStory({ state, theme, library, transfer, preview, agent }: { state: string; theme: string; library: Library; transfer: TransferDetail | null; preview: Preview; agent: AgentDetail }) {
  const [shown, setShown] = useState<Shown>(state === "skills" ? "skills" : "agents");
  const [filter, setFilter] = useState<Filter>(state === "archived" || state === "empty" ? "archived" : "inUse");
  const [search, setSearch] = useState(state === "noResults" ? "nothing like this" : "");
  const list: LibraryState = state === "loading" || state === "denied" || state === "unavailable" ? { kind: state } : { kind: "ready", data: library, shown, filter, search, onShown: setShown, onFilter: setFilter, onSearch: setSearch, onOpen: nothing };
  return (
    <div className="min-h-dvh bg-background px-4 py-6 text-foreground md:px-8">
      <StoryTheme theme={theme} />
      {transfer ? (
        <TransferView data={transfer} comparing={false} problem={null} onCompare={nothing} onApprove={accept} onCancel={accept} onReverse={accept} onBack={nothing} />
      ) : state === "review" ? (
        <div className="mx-auto max-w-xl">
          <ChangeReview preview={preview} onDecide={accept} onBack={nothing} />
        </div>
      ) : state === "agent" ? (
        <div className="mx-auto max-w-xl">
          <AgentPanel data={agent} onStep={nothing} onRun={nothing} />
        </div>
      ) : (
        <LibraryView state={list} />
      )}
    </div>
  );
}
