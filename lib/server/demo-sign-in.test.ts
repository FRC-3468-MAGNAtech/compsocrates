import { describe, expect, it } from "vitest";
import { PROGRAMS } from "@/config/programs";
import { PROGRAM_IDS } from "@/config/programs/types";
import { userIsAdmin } from "@/lib/memberships/flows";
import { TEST_ACCOUNT_ROLE } from "@/lib/roles";
import { demoUserDoc } from "@/lib/server/demo-sign-in";

describe("the Demo account's user document (T-393)", () => {
  for (const program of PROGRAM_IDS) {
    it(`${program}: on the team, Test Account, never an admin or owner`, () => {
      const m = PROGRAMS[program].membership;
      const doc = demoUserDoc(program, "TEAM1", { [m.userFields.isAdmin]: true });
      expect(doc.teamId).toBe("TEAM1");
      expect(doc[m.userFields.secondaryRoles]).toEqual([TEST_ACCOUNT_ROLE]);
      expect(doc[m.userFields.isAdmin]).toBe(false);
      expect(doc[m.userFields.isOwner]).toBe(false);
      expect(userIsAdmin(program, doc)).toBe(false);
      for (const field of m.nameFields) expect(doc[field]).toBe("Demo");
    });
  }
});
