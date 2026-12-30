"use client";

import * as React from "react";

const FOCUS_GAP_MS = 5_000;

/**
 * Reloads what is on screen when it may be out of date: when the person comes back to the tab,
 * when the connection returns, when another part of the page reports a change, and every
 * `everyMs` while the tab is visible. A hidden tab asks the server nothing.
 */
export function useKeepFresh(
  refresh: () => void | Promise<unknown>,
  { everyMs, events = [] }: { everyMs: number; events?: string[] }
): void {
  const refreshRef = React.useRef(refresh);
  React.useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  const eventNames = events.join(" ");
  React.useEffect(() => {
    let last = Date.now();
    const run = () => {
      last = Date.now();
      void refreshRef.current();
    };
    const returned = () => {
      if (document.visibilityState === "visible" && Date.now() - last > FOCUS_GAP_MS) run();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - last >= everyMs) run();
    }, Math.min(everyMs, 10_000));
    const names = eventNames ? eventNames.split(" ") : [];
    window.addEventListener("focus", returned);
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", returned);
    names.forEach((name) => window.addEventListener(name, run));
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", returned);
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", returned);
      names.forEach((name) => window.removeEventListener(name, run));
    };
  }, [everyMs, eventNames]);
}
