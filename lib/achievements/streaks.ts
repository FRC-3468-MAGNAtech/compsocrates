import { STREAK_BADGE_DAYS } from "@/lib/profile/config";
import { KING_OF_THE_HILL_DAYS } from "./builtins";

// T-047: the streaks a scout sees on the Achievements page, because several achievements need one. Pure: the numbers come from `computeProfileStats`
// (`streak`/`longestStreak` for practice days, `perfectTrialStreak` for 100% Trial days); this only words them.

export type StreakRun = { current: number; longest: number };

export type StreakCard = {
  id: "practice" | "perfect-trial";
  title: string;
  /** What counts as a day on this streak. */
  help: string;
  current: number;
  best: number;
  /** The days the achievement that needs this streak asks for, and its name. */
  goal: number;
  achievementName: string;
  /** One line under the numbers: what is left, or that the goal was reached. */
  status: string;
};

export const dayWord = (n: number): string => (n === 1 ? "day" : "days");

function statusFor(run: StreakRun, goal: number, achievementName: string): string {
  if (run.current >= goal) return `${achievementName}: goal of ${goal} ${dayWord(goal)} reached.`;
  if (run.current > 0) {
    const left = goal - run.current;
    return `${left} more ${dayWord(left)} in a row for ${achievementName}. Keep it going today.`;
  }
  return run.longest >= goal ? `${achievementName} is already earned. A new run starts with your next qualifying day.` : `${goal} ${dayWord(goal)} in a row earns ${achievementName}.`;
}

/** The streak cards in display order: practice days, then 100% Trial days. */
export function buildStreakCards(input: { practice: StreakRun; perfectTrial: StreakRun }): StreakCard[] {
  const practiceName = `${STREAK_BADGE_DAYS}-Day Streak`;
  const kingName = "King of the Hill";
  return [
    {
      id: "practice",
      title: "Practice streak",
      help: "Days in a row with at least one finished practice session.",
      current: input.practice.current,
      best: Math.max(input.practice.longest, input.practice.current),
      goal: STREAK_BADGE_DAYS,
      achievementName: practiceName,
      status: statusFor(input.practice, STREAK_BADGE_DAYS, practiceName),
    },
    {
      id: "perfect-trial",
      title: "100% Trial streak",
      help: "Days in a row with a Trial practice session at 100% accuracy, in any game.",
      current: input.perfectTrial.current,
      best: Math.max(input.perfectTrial.longest, input.perfectTrial.current),
      goal: KING_OF_THE_HILL_DAYS,
      achievementName: kingName,
      status: statusFor(input.perfectTrial, KING_OF_THE_HILL_DAYS, kingName),
    },
  ];
}
