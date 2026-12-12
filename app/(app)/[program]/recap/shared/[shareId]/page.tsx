"use client";

import { useParams, useSearchParams } from "next/navigation";
import { SharedRecapView } from "@/components/recap/shared-recap";

/** A recap someone shared (T-199). The server checks the viewer; this page has no share control (no reshare). */
export default function SharedRecapPage() {
  const params = useParams<{ shareId: string }>();
  const search = useSearchParams();
  return <SharedRecapView id={decodeURIComponent(params.shareId)} token={search.get("t")} />;
}
