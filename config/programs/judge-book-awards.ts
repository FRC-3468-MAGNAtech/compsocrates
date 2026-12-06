import type { ProgramConfig } from "./types";

/**
 * Each program's Judge Book award list (T-007): groups of awards, each with a stable id that cards store, so an id is never renamed or reused (a label may change).
 * The lists are the owner's own groupings, kept as data so adding or moving an award touches only this file.
 */

export const FRC_JUDGE_BOOK: ProgramConfig["judgeBook"] = {
  groups: [
    {
      id: "machine",
      label: "Machine Attributes",
      awards: [
        { id: "autonomous", label: "Autonomous" },
        { id: "creativity", label: "Creativity" },
        { id: "excellence-in-engineering", label: "Excellence in Engineering" },
        { id: "industrial-design", label: "Industrial Design" },
        { id: "innovation-in-control", label: "Innovation in Control" },
        { id: "quality", label: "Quality" },
      ],
    },
    {
      id: "team",
      label: "Team Attributes",
      awards: [
        { id: "engineering-inspiration", label: "Engineering Inspiration" },
        { id: "gracious-professionalism", label: "Gracious Professionalism" },
        { id: "imagery", label: "Imagery" },
        { id: "judges", label: "Judges" },
        { id: "rising-all-star", label: "Rising All-Star" },
        { id: "rookie-all-star", label: "Rookie All-Star" },
        { id: "team-spirit", label: "Team Spirit" },
        { id: "team-sustainability", label: "Team Sustainability" },
      ],
    },
    {
      id: "submitted",
      label: "Submitted",
      awards: [
        { id: "first-impact", label: "FIRST Impact" },
        { id: "first-leadership", label: "FIRST Leadership" },
        { id: "woodie-flowers", label: "Woodie Flowers" },
      ],
    },
  ],
};

export const FTC_JUDGE_BOOK: ProgramConfig["judgeBook"] = {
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
