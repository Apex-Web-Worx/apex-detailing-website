/** Detect installed PWA / iOS home-screen — window.open often replaces the app. */
export function isInstalledPwa(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    Boolean(nav.standalone) ||
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches
  );
}

/** Coarse phone / tablet pointer. */
export function isTouchPhone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(max-width: 820px) and (pointer: coarse)").matches;
}

export function isAppleMobile(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

/**
 * Only installed PWAs blank when window.open runs.
 * Mobile Safari tabs can open Google in a new tab via a real <a target=_blank>.
 */
export function shouldAvoidWindowOpen(): boolean {
  return isInstalledPwa();
}

/** Phone UI should use the in-app calendar sheet (reliable user gesture). */
export function shouldUseCalendarSheet(): boolean {
  return isInstalledPwa() || isTouchPhone() || isAppleMobile();
}

/**
 * Open an external URL without trapping the PWA.
 * Returns false when we refuse (caller should show an in-app link / .ics).
 */
export function openExternalUrl(
  url: string,
  opts?: { force?: boolean },
): boolean {
  if (!url) return false;
  if (!opts?.force && shouldAvoidWindowOpen()) return false;
  try {
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    // Keep in DOM briefly — some mobile browsers ignore detached clicks.
    a.style.position = "fixed";
    a.style.left = "-9999px";
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => a.remove(), 500);
    return true;
  } catch {
    return false;
  }
}
