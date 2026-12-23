"use client";

import { useClerk } from "@clerk/nextjs";
import { Authenticated, Unauthenticated } from "convex/react";
import type { ReactNode } from "react";

import { RedirectToSignIn } from "@/components/auth/redirect-to-sign-in";
import { useConvexReady } from "@/components/providers/convex-ready";
import { OsDesk } from "./desk";
import { OsMessage } from "./views";

/** Around every Engineering OS page (docs/engineering-os/address.md): signing in, then what the server says this person may open. */
export function OsFrame({ children }: { children: ReactNode }) {
  if (!useConvexReady()) return <OsMessage kind="error" title="Vistrial isn't connected here." detail="This server has no sign-in or backend settings, so there is nothing to show." />;
  return (
    <>
      <Authenticated>
        <SignedIn>{children}</SignedIn>
      </Authenticated>
      <Unauthenticated>
        <RedirectToSignIn />
      </Unauthenticated>
    </>
  );
}

function SignedIn({ children }: { children: ReactNode }) {
  const clerk = useClerk();
  return <OsDesk onSignOut={() => void clerk.signOut({ redirectUrl: "/sign-in" })}>{children}</OsDesk>;
}
