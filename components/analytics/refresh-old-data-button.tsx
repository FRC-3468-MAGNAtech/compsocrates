"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clearCsImportCache } from "@/lib/cs-import-cache";
import { clearLegacyCache } from "@/lib/legacy-cache";

/**
 * Old entries and practice sessions saved without a team (found through each member's name and id) are looked up once every 6 hours per device, because finding them reads a
 * lot of data; the practice matches imported from the old site are read once a day per device (T-240 (a)). This forgets both copies and reloads the page, which reads them
 * again. Everything else on the page is already live.
 */
export function RefreshOldDataButton() {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="gap-2"
      title="Old entries without a team are checked every 6 hours and imported practice matches once a day. This checks them now (reloads the page)."
      onClick={async () => {
        clearLegacyCache();
        await clearCsImportCache(); // finish before the reload, which would cut the IndexedDB clear short
        window.location.reload();
      }}
    >
      <RefreshCw className="h-4 w-4" aria-hidden />
      Refresh old entries
    </Button>
  );
}
