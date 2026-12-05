import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { usePlatformStatus } from "@/lib/platform/hooks";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: Record<string, unknown>) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
          disableAutoSelect: () => void;
        };
      };
    };
  }
}

const GSI_SRC = "https://accounts.google.com/gsi/client";
let loader: Promise<void> | null = null;

function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = GSI_SRC;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { loader = null; reject(new Error("Could not load Google sign-in")); };
      document.head.appendChild(s);
    });
  }
  return loader;
}

/**
 * Official "Sign in with Google" button (Google Identity Services). Renders nothing unless the server has a
 * GOOGLE_CLIENT_ID configured, so the page never shows a button that can't work.
 * onCredential receives Google's ID token, which the server verifies.
 */
export function GoogleSignInButton({ onCredential, text = "continue_with", disabled, divider = true }: {
  onCredential: (credential: string) => void;
  text?: "signin_with" | "signup_with" | "continue_with";
  disabled?: boolean;
  divider?: boolean;
}) {
  const status = usePlatformStatus();
  const clientId = status.data?.googleClientId;
  const { resolvedTheme } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef(onCredential);
  cb.current = onCredential;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!clientId || !box.current) return;
    let cancelled = false;
    loadGsi()
      .then(() => {
        if (cancelled || !box.current || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (resp: { credential?: string }) => resp.credential && cb.current(resp.credential),
          ux_mode: "popup",
          auto_select: false,
          itp_support: true,
        });
        box.current.innerHTML = "";
        window.google.accounts.id.renderButton(box.current, {
          type: "standard",
          theme: resolvedTheme === "dark" ? "filled_black" : "outline",
          size: "large",
          shape: "pill",
          text,
          logo_alignment: "left",
          width: Math.max(200, Math.min(box.current.offsetWidth || 280, 400)),
        });
      })
      .catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; };
  }, [clientId, resolvedTheme, text]);

  if (!clientId) return null;
  if (failed) return <p className="text-center text-xs text-muted-foreground">Google sign-in couldn't load. Check your connection or use email instead.</p>;
  return (
    <div>
      <div ref={box} className={`flex justify-center ${disabled ? "pointer-events-none opacity-60" : ""}`} style={{ minHeight: 44 }} />
      {divider && (
        <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground" role="separator">
          <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
        </div>
      )}
    </div>
  );
}
