import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { ThemeToggle } from "@/components/app/theme-toggle";
import Logo from "@/components/brand/logo";
import { StaffDesk } from "@/components/shell/staff-desk";
import { StaffOnly } from "@/components/shell/staff-only";
import { PageHeader } from "@/components/ui/page-header";
import { webEnvironment } from "@/lib/engineering-os/environment";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

export default async function StaffPage() {
  await connection();
  return (
    <StaffOnly>
      <div className="min-h-dvh overflow-x-hidden bg-background text-foreground">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <Link href="/admin" aria-label="Vistrial staff">
            <Logo className="h-7 w-auto" />
          </Link>
          <ThemeToggle />
        </header>
        <main className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-8">
          <PageHeader
            eyebrow="Staff"
            title="Workspace access"
            description="Platform admin and service team are not an organization role."
          />
          <Link
            href="/admin/submissions"
            className="flex items-center justify-between rounded-[12px] border border-border bg-card px-4 py-3 text-sm font-medium text-strong hover:bg-muted"
          >
            Form submissions
            <span className="hidden text-muted-foreground sm:inline">Requests, contacts, and reports from the public site</span>
          </Link>
          <StaffDesk engineeringOs={webEnvironment().ok} />
        </main>
      </div>
    </StaffOnly>
  );
}
