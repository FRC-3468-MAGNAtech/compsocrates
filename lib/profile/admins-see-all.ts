"use client";

import { useContext } from "react";
import { OurTeamContext } from "@/lib/our-team";

/**
 * T-289: the TEAM's "Admins can see every profile" switch (the team document's `adminsSeeAllProfiles`; missing means on), from the team document the app shell already
 * reads: no read of its own. `null` means "not known yet"; callers treat it as ON, the default, and the profile rules (which read the same field) stay the real gate.
 */
export function useAdminsSeeAllProfiles(): boolean | null {
  const team = useContext(OurTeamContext);
  return typeof team?.adminsSeeAllProfiles === "boolean" ? team.adminsSeeAllProfiles : null;
}
