import { notFound } from "next/navigation";
import { TablesFixture } from "./fixture";

// A test-only page for the Playwright suite (e2e/analytics-tables.e2e.ts, T-003 and T-053): the real Match Scout table and the Team table with long header labels
// and enough rows and columns to scroll both ways, on in-memory data, with no login. A 404 unless E2E_THEME_CHECK=1 (playwright.config.ts).
export const dynamic = "force-dynamic";

export default function AnalyticsTablesPage() {
  if (process.env.E2E_THEME_CHECK !== "1") notFound();
  return <TablesFixture />;
}
