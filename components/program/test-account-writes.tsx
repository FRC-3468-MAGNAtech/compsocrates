"use client";

import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { useProgram } from "@/lib/program/context";
import { isTestAccount } from "@/lib/roles";
import { setTestAccountWrites } from "@/lib/test-account";

/** T-288: tells the writers whether the signed-in person is a Test Account in this program (what they save is then stamped `isTest`). Renders nothing. */
export function TestAccountWrites() {
  const program = useProgram();
  const { profile } = useAuth();
  const on = isTestAccount(profile);
  useEffect(() => {
    setTestAccountWrites(program, on);
  }, [program, on]);
  return null;
}
