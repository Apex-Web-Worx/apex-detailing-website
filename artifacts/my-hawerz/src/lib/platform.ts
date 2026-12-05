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

/** Coarse phone / tablet pointer — popups are unreliable. */
export function isTouchPhone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(max-width: 820px) and (pointer: coarse)").matches;
}

/**
 * Prefer in-app downloads (ICS / HTML) over window.open.
 * On iOS standalone and many mobile WebViews, window.open navigates the
 * current document away → blank white screen when returning.
 */
export function shouldAvoidWindowOpen(): boolean {
  return isInstalledPwa() || isTouchPhone();
}

/**
 * Open an external URL without trapping the PWA.
 * Returns false when we refuse (caller should download / show an in-app link).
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
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch {
    return false;
  }
}
