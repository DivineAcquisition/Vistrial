/**
 * Where everything is, for the workspace shell (docs/engineering-os/interface-foundation.md). One list, drawn by the
 * sidebar, its collapsed rail and the phone's drawer. It only decides what to offer: each page and every function
 * behind it still checks who is asking, so a link that is missing or typed in by hand changes nothing.
 */
import { agentTabs, DEALMAKER, isLiveAgent } from "@/lib/shell/journey";
import type { RailAgent } from "@/lib/shell/rail";

/** Engineering OS is on the team's address (admin.vistrial.io), so nothing of it is in the app's list below. */
export const ENGINEERING_OS_PATH = "/admin/os";
export const ENGAGEMENTS_PATH = `${ENGINEERING_OS_PATH}/engagements`;
export const LIBRARY_PATH = `${ENGINEERING_OS_PATH}/library`;

export type NavIcon = "dashboard" | "briefing" | "tasks" | "calendar" | "library" | "clients" | "settings" | "billing" | "usage" | "customers" | "chats" | "engagement" | "sessions" | "evidence" | "reports" | "runs";
export type NavCounts = Partial<Record<"dashboard" | "briefing" | "tasks", number>>;

export type NavItem = {
  id: string;
  label: string;
  href: string;
  icon?: NavIcon;
  /** An agent's own row shows its portrait, state and what is under it. */
  agent?: RailAgent;
  children?: NavItem[];
  /** Only this exact address is this item. Without it, everything under the address is too. */
  exact?: boolean;
  /** Other addresses that belong to it: old links, and pages with no row of their own. */
  aliases?: string[];
  count?: number;
  /** What the count is, read out: "3 waiting on you". */
  countLabel?: string;
};
export type NavGroup = { id: "primary" | "management" | "growth" | "consulting" | "intelligence"; label: string; items: NavItem[] };

export type NavInput = {
  agents: RailAgent[];
  counts?: NavCounts;
};

const present = <T,>(items: (T | false | null | undefined)[]): T[] => items.filter((item): item is T => Boolean(item));

/** Every group in order, then the ones with nothing in them left out. */
export function navigation({ agents, counts = {} }: NavInput): NavGroup[] {
  const live = agents.filter(isLiveAgent).sort((a, b) => a.sort - b.sort);
  const calendar = live.filter((agent) => agent.slug === DEALMAKER).flatMap((agent) => agentTabs(agent).filter((tab) => tab.tab === "calendar"))[0];
  const groups: NavGroup[] = [
    {
      id: "primary",
      label: "Main",
      items: present<NavItem>([
        { id: "dashboard", label: "Dashboard", href: "/app", icon: "dashboard", exact: true, count: counts.dashboard, countLabel: "waiting" },
        // The approvals queue lives in the Briefing. There is no page of its own to link to.
        { id: "briefing", label: "Approvals & briefing", href: "/app/briefing", icon: "briefing", count: counts.briefing, countLabel: "new" },
        { id: "tasks", label: "Tasks", href: "/app/tasks", icon: "tasks", count: counts.tasks, countLabel: "proposed" },
        // Dealmaker's calendar is the only one there is, so it is here and not listed again under Dealmaker.
        calendar && { id: "calendar", label: "Calendar", href: calendar.href, icon: "calendar" },
      ]),
    },
    {
      id: "management",
      label: "Management",
      items: present<NavItem>([
        { id: "clients", label: "Clients", href: "/app/clients", icon: "clients" },
        { id: "settings", label: "Settings", href: "/app/settings", icon: "settings", aliases: ["/app/controls", "/app/team", "/app/profile", "/app/connections"] },
        { id: "billing", label: "Billing", href: "/app/billing", icon: "billing" },
        { id: "usage", label: "Usage", href: "/app/usage", icon: "usage" },
      ]),
    },
    {
      id: "growth",
      label: "Growth",
      items: present<NavItem>([
        ...live.map(
          (agent): NavItem => ({
            id: agent.slug,
            label: agent.name,
            href: `/app/agents/${agent.slug}`,
            agent,
            children: agentTabs(agent)
              .filter((tab) => tab.href !== calendar?.href)
              .map((tab) => ({ id: `${agent.slug}:${tab.tab}`, label: tab.label, href: tab.href })),
          }),
        ),
        { id: "customers", label: "Customers", href: "/app/leads", icon: "customers" },
        { id: "chats", label: "Chats", href: "/app/chats", icon: "chats" },
      ]),
    },
    {
      id: "intelligence",
      label: "Intelligence",
      items: [
        { id: "sessions", label: "Research sessions", href: "/app/research", icon: "sessions" },
        { id: "evidence", label: "Evidence", href: "/app/evidence", icon: "evidence" },
        { id: "reports", label: "Reports", href: "/app/assets", icon: "reports" },
        { id: "runs", label: "Run history", href: "/app/runs", icon: "runs" },
      ],
    },
  ];
  return groups.filter((group) => group.items.length > 0);
}

/** Engineering OS, on admin.vistrial.io. Later phases add their pages here, each when it works. */
export function osNavigation(): NavGroup[] {
  return [
    { id: "consulting", label: "Consulting", items: [{ id: "engagements", label: "Engagements", href: ENGAGEMENTS_PATH, icon: "clients" }, { id: "engagement", label: "Example engagement", href: ENGINEERING_OS_PATH, icon: "engagement", exact: true }] },
    { id: "management", label: "Management", items: [{ id: "library", label: "Agents & Skills", href: LIBRARY_PATH, icon: "library" }] },
  ];
}

const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** The one item the address belongs to: the longest match wins, so a page is never two places at once. */
export function currentItem(groups: NavGroup[], pathname: string): { group: NavGroup; item: NavItem; parent: NavItem | null } | null {
  let best: { group: NavGroup; item: NavItem; parent: NavItem | null } | null = null;
  let length = -1;
  const consider = (group: NavGroup, item: NavItem, parent: NavItem | null) => {
    const matches = [...(item.exact ? (pathname === item.href ? [item.href] : []) : under(pathname, item.href) ? [item.href] : []), ...(item.aliases ?? []).filter((alias) => under(pathname, alias))];
    for (const href of matches) {
      if (href.length <= length) continue;
      length = href.length;
      best = { group, item, parent };
    }
  };
  for (const group of groups)
    for (const item of group.items) {
      consider(group, item, null);
      for (const child of item.children ?? []) consider(group, child, item);
    }
  return best;
}

/** Working addresses the navigation leaves out on purpose, and why. A test keeps this true against the pages there are. */
export const LEFT_OUT: Readonly<Record<string, string>> = {
  "/app/day": "A placeholder with nothing in it",
  "/app/controls": "Moved into Settings",
  "/app/team": "Moved into Settings",
  "/app/profile": "Moved into Settings",
  "/app/connections": "Opened from Settings",
};
