"use client";

import { useEffect, useState } from "react";

/** How long to wait for a backend that never connected before saying so. */
export const PATIENCE_MS = 8_000;

/** True once `at` has passed. Time passing does not re-run a query, so the page has to notice for itself. */
export function usePast(at: number | null): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (at === null) return;
    const timer = setTimeout(() => setPast(true), Math.min(2 ** 31 - 1, Math.max(0, at - Date.now())));
    return () => {
      clearTimeout(timer);
      setPast(false);
    };
  }, [at]);
  return past;
}
