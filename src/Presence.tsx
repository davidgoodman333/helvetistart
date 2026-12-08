import { ReactNode, useEffect, useState } from "react";

// How long a closing panel stays on screen for its exit transition (see .presence in index.css).
export const EXIT_MS = 180;

/**
 * Shows its content while `show` is true and keeps it for EXIT_MS after, with the
 * class "leaving", so drawers, dialogs and the menu ease out instead of vanishing.
 * The wrapper has no box of its own: fixed panels inside it stay where they were.
 */
export default function Presence({ show, children }: { show: boolean; children: () => ReactNode }) {
  const [mounted, setMounted] = useState(show);

  useEffect(() => {
    if (show) {
      setMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [show]);

  if (!show && !mounted) return null;
  return <div className={`presence ${show ? "" : "leaving"}`}>{children()}</div>;
}
