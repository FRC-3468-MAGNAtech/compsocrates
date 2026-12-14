import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/team", () => ({ setTeamAdminsSeeAllProfiles: vi.fn(async () => {}) }));

import { OurTeamContext, ourTeamFrom } from "@/lib/our-team";
import { AdminsSeeProfilesSetting } from "./admins-see-profiles-setting";

// T-289: a team setting on Team Settings, for the team's admins.
const render = (adminsSeeAllProfiles: boolean | undefined, canEdit = true) =>
  renderToString(
    <OurTeamContext.Provider value={{ ...ourTeamFrom(null), ...(adminsSeeAllProfiles !== undefined ? { adminsSeeAllProfiles } : {}) }}>
      <AdminsSeeProfilesSetting teamId="T1" canEdit={canEdit} />
    </OurTeamContext.Provider>,
  );
const switchTag = (out: string) => {
  const at = out.indexOf('aria-label="Admins can see every profile on this team"');
  expect(at).toBeGreaterThan(-1);
  return out.slice(out.lastIndexOf("<", at), out.indexOf(">", at) + 1);
};

describe("AdminsSeeProfilesSetting (T-289)", () => {
  it("is usable and on while the team's setting is not known yet", () => {
    const tag = switchTag(render(undefined));
    expect(tag).not.toMatch(/\sdisabled(=|\s|>)/);
    expect(tag).toMatch(/aria-checked="true"/);
  });
  it("shows the team's own setting", () => {
    expect(switchTag(render(false))).toMatch(/aria-checked="false"/);
  });
  it("is not shown to someone who cannot edit the team", () => {
    expect(render(true, false)).not.toContain("Admins can see every profile");
  });
});
