import { useEffect, useState } from "react";

/**
 * Ticking clock for live duration displays.
 * Also refreshes when the tab becomes visible again — browsers throttle
 * timers in the background, but elapsed time is based on wall-clock
 * startedAt so the display jumps to the correct total on return.
 */
export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const bump = () => setNow(new Date());
    const id = window.setInterval(bump, intervalMs);

    const onResume = () => {
      if (document.visibilityState === "visible") bump();
    };

    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", bump);
    window.addEventListener("pageshow", bump);

    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", bump);
      window.removeEventListener("pageshow", bump);
    };
  }, [intervalMs]);

  return now;
}
