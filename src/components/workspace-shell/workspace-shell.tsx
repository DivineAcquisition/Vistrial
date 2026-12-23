"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { ThemeToggle } from "@/components/app/theme-toggle";
import { VistrialMark } from "@/components/brand/vistrial-mark";
import { BalanceNotice } from "@/components/billing/balance-notice";
import { AskButton, LiveChatPanel, useChatPanel } from "@/components/chat/side-panel";
import { useEngineeringOsCapability, useEngineeringOsOn } from "@/components/engineering-os/entry";
import { BookOpen, MenuIcon, PanelLeftIcon, RotateCcw, Search } from "@/components/icons";
import { ClientPicker } from "@/components/shell/client-picker";
import { LiveSearchResults, SidebarSearch, type HomeOverview } from "@/components/shell/journey-sidebar";
import { useLayoutChoice } from "@/components/shell/layout-choice";
import { OrganizationSwitcher } from "@/components/shell/organization-switcher";
import { useWorkspaceShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui/button";
import { Sheet, SheetPopup, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { MEMORY_HREF } from "@/lib/shell/journey";
import { currentItem, navigation, type NavGroup } from "@/lib/shell/navigation";
import type { RailAgent } from "@/lib/shell/rail";
import { cn } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { NavView } from "./nav-view";

const COLLAPSED = "vistrial.shell.collapsed.v1";

/** Whether the sidebar is narrow, remembered in this browser. Nothing about anyone's work is. */
function useCollapsed(): [boolean, (next: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(COLLAPSED) === "yes";
    } catch {
      return false;
    }
  });
  return [
    collapsed,
    (next) => {
      setCollapsed(next);
      try {
        window.localStorage.setItem(COLLAPSED, next ? "yes" : "no");
      } catch {
        // Blocked storage: it still collapses, it just is not remembered.
      }
    },
  ];
}

function Knowledge({ overview, onNavigate }: { overview: HomeOverview | undefined; onNavigate?: () => void }) {
  const known = overview?.knowledge;
  if (!known) return null;
  return (
    <Link href={known.next?.href ?? MEMORY_HREF} onClick={onNavigate} className="shell-row">
      <BookOpen aria-hidden className="size-4.5 shrink-0" />
      <span>
        What Vistrial knows
        {known.next ? <span className="sr-only">. Next: {known.next.label}</span> : null}
      </span>
      <span className="ml-auto text-[13px] text-(--shell-quiet) tabular-nums">{known.percent}%</span>
    </Link>
  );
}

/** Which client's work is on screen, in the bar, where it stays in view when the sidebar does not. */
function clientContext(shell: ReturnType<typeof useWorkspaceShell>): string | null {
  if (!shell?.clients?.length || !shell.choice || shell.choice === "all") return null;
  if (shell.choice === "own") return "Your own work";
  return shell.clients.find((row) => row.id === shell.choice)?.name ?? null;
}

export type ShellFrameProps = {
  groups: NavGroup[];
  pathname: string;
  /** Organization and client, at the top of the sidebar and the drawer. */
  scope: (onNavigate?: () => void) => ReactNode;
  foot: (onNavigate?: () => void) => ReactNode;
  search: (trigger: (open: () => void) => ReactNode) => ReactNode;
  client: string | null;
  aside?: ReactNode;
  children: ReactNode;
};

/** The layout: sidebar, bar and page on a wide screen; bar, drawer and page on a narrow one. Asks the server nothing. */
export function ShellFrame({ groups, pathname, scope, foot, search, client, aside, children }: ShellFrameProps) {
  const [collapsed, setCollapsed] = useCollapsed();
  const [menuOpen, setMenuOpen] = useState(false);
  const here = currentItem(groups, pathname);
  const close = () => setMenuOpen(false);
  const place = here ? (here.parent ? `${here.parent.label}, ${here.item.label}` : here.item.label) : "Vistrial";
  return (
    <div data-workspace-shell className="min-h-dvh overflow-x-clip bg-background text-foreground">
      <a href="#workspace-main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-background focus:px-3 focus:py-2 focus:outline-2 focus:outline-ring">
        Skip to content
      </a>
      <div className="flex min-h-dvh min-w-0">
        <aside aria-label="Sidebar" className={cn("sticky top-0 hidden h-dvh shrink-0 border-r border-(--shell-line) bg-(--shell-nav) lg:block print:hidden", collapsed ? "w-(--shell-rail-width)" : "w-(--shell-nav-width)")}>
          <NavView
            groups={groups}
            pathname={pathname}
            collapsed={collapsed}
            top={collapsed ? <VistrialMark /> : scope()}
            foot={
              <>
                {collapsed ? null : foot()}
                <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Widen the sidebar" : undefined} className={cn("shell-row w-full", collapsed && "justify-center px-0")}>
                  <PanelLeftIcon aria-hidden className="size-4.5 shrink-0" />
                  {collapsed ? null : "Narrow the sidebar"}
                </button>
              </>
            }
          />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-(--shell-bar-height) shrink-0 items-center gap-2 border-b border-(--shell-line) bg-background px-3 pt-[env(safe-area-inset-top)] sm:px-6 print:hidden">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger render={<Button variant="ghost" className="min-h-11 lg:hidden" />}>
                <MenuIcon aria-hidden className="size-5" />
                Menu
              </SheetTrigger>
              <SheetPopup side="left" className="max-w-xs bg-(--shell-nav) pt-[env(safe-area-inset-top)] duration-(--shell-motion)">
                <SheetTitle className="px-5 pt-5 text-base">Menu</SheetTitle>
                <NavView groups={groups} pathname={pathname} onNavigate={close} top={scope(close)} foot={foot(close)} />
              </SheetPopup>
            </Sheet>
            <p className="min-w-0 truncate text-sm font-medium text-strong max-sm:sr-only">{place}</p>
            {client ? <p className="min-w-0 truncate rounded-md bg-(--shell-select) px-2 py-0.5 text-[13px] text-(--shell-accent)">{client}</p> : null}
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              {search((open) => (
                <Button variant="ghost" className="max-sm:size-11 max-sm:px-0" aria-label="Search sessions and reports" onClick={open}>
                  <Search aria-hidden className="size-4.5" />
                  <span className="max-sm:hidden">Search</span>
                </Button>
              ))}
              <AskButton className="max-sm:h-11" />
              <span className="max-sm:hidden">
                <ThemeToggle />
              </span>
            </div>
          </header>
          <div className="flex min-w-0 flex-1">
            <main id="workspace-main" tabIndex={-1} className="min-w-0 flex-1 px-4 pt-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] outline-none sm:px-6 lg:px-8 lg:pt-8">
              {children}
            </main>
            {aside}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The frame, fed once: the sidebar and the drawer draw the same groups from the same three questions. */
export function WorkspaceShellLayout({ agents, children }: { agents: RailAgent[]; children: ReactNode }) {
  const shell = useWorkspaceShell();
  const pathname = usePathname();
  const panel = useChatPanel();
  const workspaceId: Id<"workspaces"> | null = shell?.workspaceId ?? null;
  const overview = useQuery(api.home.overview, workspaceId ? { workspaceId } : "skip");
  const { choose } = useLayoutChoice();
  // Asked only where Engineering OS is switched on. In production nothing about it is asked for or drawn.
  const engineeringOs = useEngineeringOsCapability(useEngineeringOsOn() ? workspaceId : null);
  const groups = useMemo(() => navigation({ agents, engineeringOs, counts: { dashboard: overview?.waiting.total, briefing: overview?.nav.briefing, tasks: overview?.nav.tasks } }), [agents, engineeringOs, overview?.waiting.total, overview?.nav.briefing, overview?.nav.tasks]);
  const name = overview?.workspaceName ?? "Your business";
  return (
    <ShellFrame
      groups={shell ? groups : []}
      pathname={pathname}
      client={clientContext(shell)}
      scope={(onNavigate) => (
        <>
          <OrganizationSwitcher name={name} onNavigate={onNavigate} />
          <ClientPicker organizationName={name} onNavigate={onNavigate} />
        </>
      )}
      foot={(onNavigate) => (
        <>
          <Knowledge overview={overview} onNavigate={onNavigate} />
          {choose ? (
            <button type="button" className="shell-row w-full" onClick={() => choose("older")}>
              <RotateCcw aria-hidden className="size-4.5 shrink-0" />
              Use the older layout
            </button>
          ) : null}
          <span className="flex items-center gap-2 px-2 text-sm text-(--shell-quiet) sm:hidden">
            <ThemeToggle /> Light or dark
          </span>
        </>
      )}
      search={(trigger) => <SidebarSearch trigger={trigger} renderResults={(text, close) => <LiveSearchResults text={text} close={close} />} />}
      aside={panel?.open ? <LiveChatPanel /> : null}
    >
      <BalanceNotice />
      {children}
    </ShellFrame>
  );
}
