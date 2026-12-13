import { afterEach, describe, expect, it } from "vitest";
import { formatMatch } from "@/lib/analytics/game-schema";
import { formatMatchIdLong } from "@/lib/analytics/cs-docs";
import { parseMatchType } from "@/lib/library/ids";
import type { EventMatch } from "@/lib/events/types";
import { clearFinalsRegistry, finalsOf, notePlayoffs, notingPlayoffs, playoffLabel } from "./finals-registry";

const playoff = (matchNumber: number, series: number) => ({ type: "Playoff", matchNumber, series }) as Pick<EventMatch, "type" | "matchNumber" | "series">;
// an FTC bracket: series 1 to 5, then the best-of-3 Finals (series 6, games numbered 6, 7, 8 since T-360)
const FTC = [1, 2, 3, 4, 5].map((n) => playoff(n, n)).concat([playoff(6, 6), playoff(7, 6), playoff(8, 6)]);

afterEach(() => clearFinalsRegistry());

describe("SF / F labels everywhere (T-366)", () => {
  it("labels a playoff match SF or F once its event's playoffs are known, matching the event code in any case", () => {
    notePlayoffs("USLAALQ", FTC);
    expect([...(finalsOf("uslaalq") ?? [])]).toEqual([6, 7, 8]);
    expect(formatMatch({ matchType: "Playoff", matchNumber: 2, eventCode: "uslaalq" })).toBe("SF2");
    expect(formatMatch({ matchType: "Playoff", matchNumber: 7, eventCode: "USLAALQ" })).toBe("F7");
    expect(formatMatch({ matchType: "Qualification", matchNumber: 12, eventCode: "USLAALQ" })).toBe("Q12");
  });

  it("keeps the plain F label for an event whose playoffs were never loaded, or with no event", () => {
    notePlayoffs("USLAALQ", FTC);
    expect(formatMatch({ matchType: "Playoff", matchNumber: 2, eventCode: "OTHER" })).toBe("F2");
    expect(formatMatch({ matchType: "Playoff", matchNumber: 2 })).toBe("F2");
    expect(playoffLabel({ matchType: "Practice", matchNumber: 1, eventCode: "USLAALQ" })).toBeNull();
  });

  it("records only from a successful fetch with playoff matches", () => {
    notingPlayoffs("A", { ok: false, error: { code: "unknown", message: "x" } } as never);
    notingPlayoffs("A", { ok: true, data: [] });
    expect(finalsOf("A")).toBeUndefined();
    notingPlayoffs("A", { ok: true, data: FTC as EventMatch[] });
    expect(finalsOf("a")?.has(8)).toBe(true);
  });

  it("names an FTC Finals game stored with a bracket id a Final in the long label", () => {
    notePlayoffs("USLAALQ", FTC);
    expect(formatMatchIdLong("sf6", "USLAALQ")).toBe("Final 6");
    expect(formatMatchIdLong("sf2", "USLAALQ")).toBe("Semifinal 2");
    expect(formatMatchIdLong("sf6")).toBe("Semifinal 6");
  });

  it("reads SF back as a playoff match when typed", () => {
    expect(parseMatchType("SF")).toBe("Playoff");
    expect(parseMatchType("f")).toBe("Playoff");
  });
});
