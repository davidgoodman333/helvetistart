// The dashboard's views, each at its own address, and the screen width that
// decides whether Documents is a page or a drawer.

import { useEffect, useState } from "react";

/** Where the "How HelvetiStart works" page is (src/how-it-works/HowItWorks.tsx). */
export const HOW_IT_WORKS_URL = `${import.meta.env.BASE_URL}how-it-works`;
export const isHowPath = () => window.location.pathname.replace(/\/+$/, "").endsWith("/how-it-works");

/** What the dashboard's main area shows, each at its own address. */
export type View = "path" | "how" | "documents";
export const VIEW_URLS: Record<View, string> = {
  path: import.meta.env.BASE_URL,
  how: HOW_IT_WORKS_URL,
  documents: `${import.meta.env.BASE_URL}documents`,
};
export function viewFromAddress(): View {
  const path = window.location.pathname.replace(/\/+$/, "");
  return path.endsWith("/how-it-works") ? "how" : path.endsWith("/documents") ? "documents" : "path";
}

// Screens with the sidebar (index.css: wider than 1050px) show Documents as a
// page; narrower ones keep it as a drawer, like the chat and Feedback.
const WIDE_QUERY = "(min-width: 1051px)";
export function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE_QUERY);
    const onChange = () => setWide(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return wide;
}
