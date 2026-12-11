// Rows that open on hover (mouse) or tap: the plan's stops and the documents.

import { useMemo, useRef, useState } from "react";

/**
 * Rows that open on hover (with a mouse) or on a tap, like the plan's stops.
 * A row opened by hovering closes when the mouse leaves; one opened by a tap or
 * click stays open until it's tapped again (otherwise layout shifts under a
 * resting cursor would close it at once).
 */
export function useExpandable<Id extends string | number>() {
  const [expanded, setExpanded] = useState<Id | null>(null);
  const hoverOpened = useRef<Id | null>(null);
  // The open row, for the pointer handlers (they mustn't re-open a pinned row).
  const expandedRef = useRef<Id | null>(null);
  expandedRef.current = expanded;
  // Hover-to-open only where there is a real hovering pointer (mouse, trackpad).
  // Phones and tablets use taps only.
  const canHover = useMemo(() => window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? true, []);
  const rowProps = (id: Id, onOpen?: () => void) => ({
    onClick: () => {
      // A click on a row the mouse just opened keeps it open (before, the
      // click closed it again, so its details only showed while hovering).
      if (hoverOpened.current === id) {
        hoverOpened.current = null;
        return;
      }
      onOpen?.();
      setExpanded((current) => (current === id ? null : id));
    },
    // On touch screens a tap fires "enter" and then the click, which closed it again.
    onPointerEnter: (event: React.PointerEvent) => {
      // In the phone layout rows open on a tap or click only, even with a mouse
      // (a narrow window): opening under a passing pointer felt random there.
      if (!canHover || event.pointerType !== "mouse" || window.matchMedia("(max-width: 820px)").matches) return;
      // Already open (pinned by a click): hovering it again changes nothing,
      // so the next click closes it.
      if (expandedRef.current === id) return;
      hoverOpened.current = id;
      onOpen?.();
      setExpanded(id);
    },
    onPointerLeave: (event: React.PointerEvent) => {
      if (event.pointerType !== "mouse" || hoverOpened.current !== id) return;
      hoverOpened.current = null;
      setExpanded((current) => (current === id ? null : current));
    },
  });
  return { expanded, rowProps };
}
