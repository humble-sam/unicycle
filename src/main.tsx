import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

/**
 * Work around Chromium/Android 15 edge-to-edge reporting a large (~48px)
 * env(safe-area-inset-bottom) even when an opaque 3-button system navbar
 * already sits below the viewport. Android gesture navigation insets stay <= 28px.
 */
function syncSafeBottomInset() {
  if (typeof window === "undefined" || !/\bAndroid\b/i.test(navigator.userAgent)) return;
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;bottom:0;left:0;width:0;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none;";
  document.body?.appendChild(probe);
  const measured = probe.getBoundingClientRect().height;
  probe.remove();
  if (measured >= 36) document.documentElement.style.setProperty("--safe-bottom", "0px");
  else document.documentElement.style.removeProperty("--safe-bottom");
}

syncSafeBottomInset();
window.addEventListener("resize", syncSafeBottomInset, { passive: true });

createRoot(document.getElementById("root")!).render(<App />);
