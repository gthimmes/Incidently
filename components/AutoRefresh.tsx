"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Keeps server-rendered data current while several people work the same
// incident: re-fetches the current route on an interval and when the tab
// regains focus. Client state (forms being typed into) is preserved.
export default function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();

  // Signals that client components (keyboard shortcuts included) are live.
  useEffect(() => {
    document.documentElement.setAttribute("data-app-ready", "true");
  }, []);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      // don't swap the page out from under someone mid-edit
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      router.refresh();
    };
    const timer = setInterval(refresh, seconds * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, seconds]);
  return null;
}
