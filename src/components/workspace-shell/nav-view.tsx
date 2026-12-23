"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import { Activity, BarChart3, BookOpen, BriefcaseBusiness, CalendarIcon, ChevronRight, ClipboardList, Coins, FileSearch, FileText, Home, Kanban, MessagesSquare, Newspaper, Settings, Users, WrenchIcon, type LucideIcon } from "@/components/icons";
import { AgentAvatar } from "@/components/live/agent-avatar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { currentItem, type NavGroup, type NavIcon, type NavItem } from "@/lib/shell/navigation";
import { agentStateLabel } from "@/lib/shell/rail";
import { cn } from "@/lib/utils";

const ICON: Record<NavIcon, LucideIcon> = {
  dashboard: Home,
  briefing: Newspaper,
  tasks: Kanban,
  calendar: CalendarIcon,
  library: WrenchIcon,
  clients: BriefcaseBusiness,
  settings: Settings,
  billing: Coins,
  usage: BarChart3,
  customers: Users,
  chats: MessagesSquare,
  engagement: ClipboardList,
  sessions: BookOpen,
  evidence: FileSearch,
  reports: FileText,
  runs: Activity,
};

function Glyph({ item }: { item: NavItem }) {
  if (item.agent) return <AgentAvatar slug={item.agent.slug} size="xs" />;
  const Icon = item.icon ? ICON[item.icon] : null;
  return Icon ? <Icon aria-hidden className="size-4.5 shrink-0" /> : null;
}

function Count({ item }: { item: NavItem }) {
  if (!item.count) return null;
  return (
    <span className="ml-auto shrink-0 rounded-full bg-overlay/[0.07] px-1.5 text-xs leading-5 font-medium text-(--shell-ink) tabular-nums">
      {item.count > 99 ? "99+" : item.count}
      <span className="sr-only"> {item.countLabel}</span>
    </span>
  );
}

type RowProps = { item: NavItem; current: NavItem | null; onNavigate?: () => void };

function RailRow({ item, current, onNavigate }: RowProps) {
  // On the rail an agent stands for the pages under it.
  const on = current?.id === item.id || Boolean(item.children?.some((child) => child.id === current?.id));
  const label = item.count ? `${item.label}, ${item.count} ${item.countLabel}` : item.label;
  return (
    <li>
      <Tooltip>
        <TooltipTrigger render={<Link href={item.href} onClick={onNavigate} aria-label={label} aria-current={on ? "page" : undefined} className="shell-row relative justify-center px-0" />}>
          <Glyph item={item} />
          {item.count ? <span aria-hidden className="absolute top-1.5 right-2 size-2 rounded-full bg-(--shell-accent)" /> : null}
        </TooltipTrigger>
        <TooltipPopup side="right">{label}</TooltipPopup>
      </Tooltip>
    </li>
  );
}

function AgentRow({ item, current, onNavigate }: RowProps) {
  const inside = Boolean(item.children?.some((child) => child.id === current?.id));
  // Open while you are in it, until you say otherwise.
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? (inside || current?.id === item.id);
  const listId = `nav-${item.id}`;
  return (
    <li>
      <div className="relative">
        <Link href={item.href} onClick={onNavigate} aria-current={current?.id === item.id ? "page" : undefined} className={cn("shell-row", item.children?.length && "pr-11")}>
          <Glyph item={item} />
          <span className="min-w-0 break-words">{item.label}</span>
          <span className="ml-auto shrink-0 text-xs text-(--shell-quiet)">{agentStateLabel(item.agent!)}</span>
        </Link>
        {item.children?.length ? (
          <button type="button" aria-expanded={open} aria-controls={listId} aria-label={`${open ? "Hide" : "Show"} ${item.label}'s pages`} onClick={() => setChoice(!open)} className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-lg text-(--shell-quiet) hover:text-(--shell-ink) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:w-11">
            <ChevronRight aria-hidden className={cn("size-4 transition-transform duration-(--shell-motion) motion-reduce:transition-none", open && "rotate-90")} />
          </button>
        ) : null}
      </div>
      {item.children?.length && open ? (
        <ul id={listId} aria-label={`${item.label}'s pages`} className="mt-0.5 ml-4 grid gap-0.5 border-l border-(--shell-line) pl-2.5">
          {item.children.map((child) => (
            <li key={child.id}>
              <Link href={child.href} onClick={onNavigate} aria-current={current?.id === child.id ? "page" : undefined} className="shell-row min-h-8 py-1 text-[13px]">
                {child.label}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The groups, as a full list or, `collapsed`, as a rail of icons with their names on hover, focus and for a reader. */
export function NavView({ groups, pathname, collapsed = false, onNavigate, top, foot }: { groups: NavGroup[]; pathname: string; collapsed?: boolean; onNavigate?: () => void; top?: ReactNode; foot?: ReactNode }) {
  const current = currentItem(groups, pathname)?.item ?? null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {top ? <div className={cn("grid gap-1.5 pt-3 pb-1", collapsed ? "justify-items-center px-2" : "px-3")}>{top}</div> : null}
      <nav aria-label="Workspace" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2">
        {groups.map((group, index) => (
          <section key={group.id} aria-labelledby={`nav-group-${group.id}`} className={cn(index > 0 && (collapsed ? "mt-2 border-t border-(--shell-line) pt-2" : "mt-5"))}>
            <h2 id={`nav-group-${group.id}`} className={cn("px-2 pb-1 text-[13px] font-medium text-(--shell-quiet)", (collapsed || group.id === "primary") && "sr-only")}>
              {group.label}
            </h2>
            <ul className="grid gap-0.5">
              {group.items.map((item) =>
                collapsed ? (
                  <RailRow key={item.id} item={item} current={current} onNavigate={onNavigate} />
                ) : item.agent ? (
                  <AgentRow key={item.id} item={item} current={current} onNavigate={onNavigate} />
                ) : (
                  <li key={item.id}>
                    <Link href={item.href} onClick={onNavigate} aria-current={current?.id === item.id ? "page" : undefined} className="shell-row">
                      <Glyph item={item} />
                      <span className="min-w-0 break-words">{item.label}</span>
                      <Count item={item} />
                    </Link>
                  </li>
                ),
              )}
            </ul>
          </section>
        ))}
      </nav>
      {foot ? <div className={cn("grid gap-1 border-t border-(--shell-line) py-2", collapsed ? "justify-items-center px-3" : "px-3")}>{foot}</div> : null}
    </div>
  );
}
