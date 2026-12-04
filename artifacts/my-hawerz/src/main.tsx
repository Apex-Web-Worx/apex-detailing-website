import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

/** Safari-safe SW registration — drop broken v1 caches, always check updates. */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void (async () => {
      try {
        // Clear legacy shell cache that could blank Safari after a publish.
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.startsWith("hawerz-shell-"))
            .map((k) => caches.delete(k)),
        );

        const reg = await navigator.serviceWorker.register("/sw.js", {
          updateViaCache: "none",
        });
        void reg.update();
      } catch {
        /* private mode / blocked */
      }
    })();
  });
}
