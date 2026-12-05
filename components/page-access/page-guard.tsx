"use client";

import { useState } from "react";
import { usePathname } from "@/lib/program/navigation";
import { NoAccessScreen, type RequestStatus } from "@/components/page-access/no-access-screen";
import { Shimmer } from "@/components/ui/shimmer";
import { useAuth } from "@/lib/auth";
import { useProgram } from "@/lib/program/context";
import { isRestrictableOpenPage, pageForPath, type PageDef } from "@/lib/page-access/pages";
import { requestPageAccess, usePageAccess, usePageAccessRequests } from "@/lib/page-access/store";

/**
 * P26: the route guard. Wraps the signed-in app's pages: a path owned by a registered page the person can't open shows the
 * no-access screen (never an error or a blank page); every other path (open pages, and routes no page owns) renders as it
 * always did. Restricted pages wait for the access doc (a skeleton, not a flash of the page). An open page an admin closed to the person's roles
 * (`openRestrictions`) is blocked at its URL too (T-033).
 */
export function PageGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { can, loaded } = usePageAccess();
  const page = pageForPath(pathname);

  if (!page) return <>{children}</>;
  if (page.access === "open") {
    // An open page is open to everyone unless an admin closed it to the person's roles (`openRestrictions`, T-033): then the URL is blocked too, not just the sidebar item.
    // Only the pages an admin may close wait for the access doc; the always-on ones (dashboard, account...) render at once, as before.
    if (!isRestrictableOpenPage(page.id)) return <>{children}</>;
    if (!loaded) return <Shimmer className="h-64" />;
    if (can(page.id)) return <>{children}</>;
    return <ClosedOpenPage page={page} />;
  }
  if (!loaded) return <Shimmer className="h-64" />;
  if (can(page.id)) return <>{children}</>;
  return <ConnectedNoAccess page={page} />;
}

/** The no-access screen for an open page an admin closed to this role: no request (an open page is not requestable), and no read of the request list. */
function ClosedOpenPage({ page }: { page: PageDef }) {
  return <NoAccessScreen pageTitle={page.title} adminOnly={false} closedByAdmin status="none" sending={false} error={null} onRequest={() => {}} />;
}

function ConnectedNoAccess({ page }: { page: PageDef }) {
  const { user, profile } = useAuth();
  const program = useProgram();
  const teamId = profile?.teamId ?? null;
  const { requests } = usePageAccessRequests(teamId, { all: false, uid: user?.uid ?? null });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mine = requests.find((r) => r.pageId === page.id);
  const status: RequestStatus = mine ? mine.status : "none";

  const send = async () => {
    if (!user || !profile) return;
    setSending(true);
    setError(null);
    try {
      await requestPageAccess({ teamId: profile.teamId, uid: user.uid, name: profile.name }, page.id, program);
    } catch {
      setError("Couldn't send that request. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  return <NoAccessScreen pageTitle={page.title} adminOnly={page.access === "admin"} status={status} sending={sending} error={error} onRequest={() => void send()} />;
}
