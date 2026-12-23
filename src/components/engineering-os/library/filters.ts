import { LIBRARY_PATH } from "@/lib/shell/navigation";
import type { AgentRow, Library, SkillRow, State } from "./words";

/** What the list is narrowed to. It is in the address, so a link, Back and a refresh keep it. The search text is not. */
export type Filters = { view: "agents" | "skills"; archived: boolean; group: AgentRow["group"] | null; state: State | null };

const GROUPS: readonly string[] = ["coordination", "growth", "consulting", "engineering"];
const STATES: readonly string[] = ["available", "experimental", "active", "deprecated"];

/** Reads an address. Anything it does not know is ignored, so an old or edited link still opens the list. */
export function readFilters(query: { get(name: string): string | null }): Filters {
  const [group, state] = [query.get("group"), query.get("state")];
  return {
    view: query.get("view") === "skills" ? "skills" : "agents",
    archived: query.get("show") === "archived",
    group: group && GROUPS.includes(group) ? (group as Filters["group"]) : null,
    state: state && STATES.includes(state) ? (state as State) : null,
  };
}

export function writeFilters(filters: Filters): string {
  const query = new URLSearchParams();
  if (filters.view === "skills") query.set("view", "skills");
  if (filters.archived) query.set("show", "archived");
  if (filters.group && filters.view === "agents") query.set("group", filters.group);
  if (filters.state && !filters.archived) query.set("state", filters.state);
  const text = query.toString();
  return text ? `?${text}` : "";
}

const matches = (words: string, ...fields: string[]) => fields.join(" ").toLowerCase().includes(words.trim().toLowerCase());
const inPlace = (filters: Filters, state: State) => (filters.archived ? state === "archived" : state !== "archived" && (!filters.state || state === filters.state));

export const shownAgents = (data: Library, filters: Filters, search: string): AgentRow[] => data.agents.filter((row) => inPlace(filters, row.state) && (!filters.group || row.group === filters.group) && matches(search, row.name, row.job));
export const shownSkills = (data: Library, filters: Filters, search: string): SkillRow[] => data.skills.filter((row) => inPlace(filters, row.state) && matches(search, row.name, row.owner.name));

export const agentPath = (id: string) => `${LIBRARY_PATH}/agents/${encodeURIComponent(id)}`;
/** A skill's key is "slug@version"; its address is slug/version. */
export const skillPath = (key: string) => `${LIBRARY_PATH}/skills/${key.replace("@", "/")}`;
export const resultPath = (workId: string) => `${LIBRARY_PATH}/results/${workId}`;
/** One revision of a plan Director made, and its run. */
export const planPath = (planRow: string) => `${LIBRARY_PATH}/agents/director/plans/${planRow}`;
export const transferPath = (transferId: string) => `${LIBRARY_PATH}/transfers/${transferId}`;
