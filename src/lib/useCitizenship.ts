// The citizenship group of what the student typed, asked from the server.

import { useEffect, useState } from "react";
import { Citizenship, classifyCitizenship } from "./api";

/**
 * Ask the server which citizenship group a nationality belongs to (the server
 * is the single source of truth), shortly after the student stops typing.
 */
export function useCitizenship(nationality: string): Citizenship | null {
  const [result, setResult] = useState<Citizenship | null>(null);
  useEffect(() => {
    const value = nationality.trim();
    if (!value) {
      setResult(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      classifyCitizenship(value)
        .then((r) => !cancelled && setResult(r))
        .catch(() => {
          // backend unreachable — the server re-checks on save anyway
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [nationality]);
  return result;
}
