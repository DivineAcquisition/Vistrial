import type { FunctionReturnType } from "convex/server";

import Link from "next/link";

import { ChevronDown } from "@/components/icons";
import { Panel } from "@/components/ui/panel";
import { StatusBadge } from "@/components/ui/status-badge";
import type { api } from "../../../convex/_generated/api";
import { LIBRARY_PATH } from "@/lib/shell/navigation";

export type RoleList = FunctionReturnType<typeof api.engineeringOs.registry>;
type Role = RoleList["roles"][number];
type Skill = Role["skills"][number];

/** Two columns on a wide screen, one below the other on a phone. */
const COLUMNS: { id: Role["group"]; label: string }[][] = [
  [
    { id: "coordination", label: "Coordination" },
    { id: "growth", label: "Growth" },
  ],
  [
    { id: "consulting", label: "Consulting" },
    { id: "engineering", label: "Engineering" },
  ],
];

const REASON: Record<NonNullable<Skill["reason"]>, string> = {
  planned: "Not built yet",
  proposed_only: "Proposed. Not allowed yet",
  tools_not_granted: "Its tools are not allowed",
  grant_missing: "Not allowed in this workspace",
  grant_disabled: "Switched off in this workspace",
  agent_off: "The agent is off in this workspace",
  agent_archived: "The agent is archived here",
  agent_deprecated: "The agent is retired here",
  agent_not_active: "The agent is not active here",
  skill_archived: "This version is archived here",
  skill_deprecated: "This version is retired here",
  skill_not_active: "This version is not active here",
  day_cap_reached: "Today's limit is reached",
  synthetic_workspace: "Agents never run in a test workspace",
};

const wordsFor = (skill: Skill) => (skill.available ? "Example, allowed here" : skill.reason ? REASON[skill.reason] : "Not available here");

function RoleRow({ role }: { role: Role }) {
  return (
    <li className="py-1">
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg py-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <span className="grid min-w-0 flex-1 basis-56 gap-0.5">
            <span className="text-[15px] font-medium text-strong">{role.name}</span>
            <span className="text-sm text-muted-foreground">{role.job}</span>
          </span>
          <span className="flex items-center gap-3">
            <StatusBadge label={role.status === "active" ? "Active" : "Planned"} tone={role.status === "active" ? "good" : "neutral"} icon={role.status === "active" ? "done" : "soon"} />
            <span className="flex items-center gap-1 text-sm whitespace-nowrap text-muted-foreground tabular-nums">
              {role.skills.length} {role.skills.length === 1 ? "skill" : "skills"}
              <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            </span>
          </span>
        </summary>
        <div className="grid gap-3 pb-3">
          <p className="text-sm text-foreground">{role.limits}</p>
          <ul className="grid gap-2">
            {role.skills.map((skill) => (
              <li key={skill.slug} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
                <span className="text-foreground">
                  {skill.name} <span className="text-muted-foreground tabular-nums">version {skill.version}</span>
                </span>
                <span className="text-muted-foreground">{wordsFor(skill)}</span>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </li>
  );
}

/** The 14 roles by group. A reading list: nothing on it starts, changes or allows anything. */
export function RolesPanel({ roles }: { roles: Role[] }) {
  const active = roles.filter((role) => role.status === "active").length;
  return (
    <Panel as="section" className="grid gap-5 p-5 sm:p-6">
      <header className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold text-strong">Roles</h2>
          <Link href={LIBRARY_PATH} className="rounded text-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
            Open Agents & Skills
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">
          {active} of {roles.length} are agents that run today, in your own organizations. The rest are planned and cannot run anywhere.
        </p>
      </header>
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
        {COLUMNS.map((groups) => (
          <div key={groups[0].id} className="grid content-start gap-y-6">
            {groups.map((group) => (
              <section key={group.id} aria-labelledby={`roles-${group.id}`}>
                <h3 id={`roles-${group.id}`} className="border-b border-border pb-2 text-sm font-medium text-muted-foreground">
                  {group.label}
                </h3>
                <ul className="divide-y divide-border">
                  {roles
                    .filter((role) => role.group === group.id)
                    .map((role) => (
                      <RoleRow key={role.id} role={role} />
                    ))}
                </ul>
              </section>
            ))}
          </div>
        ))}
      </div>
    </Panel>
  );
}
