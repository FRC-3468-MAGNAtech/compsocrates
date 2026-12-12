// P25: small display helpers for the profile header.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "6 days ago", then a date. */
export function relativeTime(ms: number, now: number = Date.now()): string {
  const diff = now - ms;
  if (diff < MINUTE) return "just now";
  if (diff < HOUR) {
    const m = Math.floor(diff / MINUTE);
    return `${m} minute${m === 1 ? "" : "s"} ago`;
  }
  if (diff < DAY) {
    const h = Math.floor(diff / HOUR);
    return `${h} hour${h === 1 ? "" : "s"} ago`;
  }
  const days = Math.floor(diff / DAY);
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/**
 * T-258: join dates before this moment are not real: they are the day the record was first stamped, not the day the person joined (the owner saw
 * "Oct 2026" on both programs). Anything on or before October 2026 is shown as "before join dates were recorded".
 */
export const JOIN_DATES_RECORDED_FROM_MS = Date.UTC(2026, 10, 1);

/** T-257 / T-258: "Joined Dec 11, 2026", or "Joined before join dates were recorded" for a date before they were recorded. */
export function joinedLabel(ms: number): string {
  if (ms < JOIN_DATES_RECORDED_FROM_MS) return "Joined before join dates were recorded";
  return `Joined ${new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
}
