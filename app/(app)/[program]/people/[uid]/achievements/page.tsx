"use client";

import { useParams } from "next/navigation";
import { PersonAchievements } from "@/components/profile/person-achievements";

export default function PersonAchievementsPage() {
  const params = useParams<{ uid: string }>();
  return <PersonAchievements uid={decodeURIComponent(params.uid)} />;
}
