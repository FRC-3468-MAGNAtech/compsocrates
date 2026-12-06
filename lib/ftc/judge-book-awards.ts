import type { ProgramConfig } from "@/config/programs/types";

/** The FTC Judge Book award list (T-007): groups of awards with stable ids that cards store (an id is never renamed or reused; a label may change). The owner's own grouping. */

export const FTC_JUDGE_BOOK: ProgramConfig["judgeBook"] = {
  legacyCollection: false,
  groups: [
    {
      id: "machine",
      label: "Machine",
      awards: [
        { id: "machine", label: "Machine" },
        { id: "creativity", label: "Creativity" },
      ],
    },
    {
      id: "innovation",
      label: "Innovation",
      awards: [
        { id: "design", label: "Design" },
        { id: "control", label: "Control" },
        { id: "innovate", label: "Innovate" },
      ],
    },
    {
      id: "team",
      label: "Team Attributes",
      awards: [
        { id: "connect", label: "Connect" },
        { id: "reach", label: "Reach" },
        { id: "sustain", label: "Sustain" },
      ],
    },
    {
      id: "excellence",
      label: "Excellence",
      awards: [
        { id: "think", label: "Think" },
        { id: "judges-choice", label: "Judges' Choice" },
        { id: "inspire", label: "Inspire" },
      ],
    },
  ],
};
