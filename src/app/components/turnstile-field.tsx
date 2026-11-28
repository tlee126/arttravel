"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

const TEST_SITE_KEY = "1x00000000000000000000AA";
const OFFICIAL_TEST_SITE_KEYS = new Set([
  TEST_SITE_KEY,
  "2x00000000000000000000AB",
  "1x00000000000000000000BB",
  "2x00000000000000000000BB",
  "3x00000000000000000000FF",
]);

type TurnstileWidgetOptions = {
  sitekey: string;
  action: string;
  size: "normal" | "compact";
  callback: (token: string) => void;
  "error-callback": () => void;
  "expired-callback": () => void;
};

type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileWidgetOptions) => string;
  reset: (widgetId: string) => void;
  remove?: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export function TurnstileField({
  action,
  resetKey,
}: {
  action: string;
  resetKey: unknown;
}) {
  const configuredSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
  const siteKey = process.env.NODE_ENV === "production"
    ? (OFFICIAL_TEST_SITE_KEYS.has(configuredSiteKey) ? "" : configuredSiteKey)
    : configuredSiteKey || TEST_SITE_KEY;
  const containerRef = useRef<HTMLDivElement>(null);
  const tokenInputRef = useRef<HTMLInputElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [token, setToken] = useState("");

  useEffect(() => {
    const container = containerRef.current;
    const api = window.turnstile;
    if (!scriptReady || !siteKey || !container || !api) return;

    let renderedSize: TurnstileWidgetOptions["size"] | undefined;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      const size = width < 300 ? "compact" : "normal";
      if (width <= 0 || size === renderedSize) return;
      const current = widgetIdRef.current;
      if (current) api.remove?.(current);
      widgetIdRef.current = null;
      if (tokenInputRef.current) tokenInputRef.current.value = "";
      setToken("");

      try {
        widgetIdRef.current = api.render(container, {
          sitekey: siteKey,
          action,
          size,
          callback: setToken,
          "error-callback": () => setToken(""),
          "expired-callback": () => setToken(""),
        });
        renderedSize = size;
      } catch {
        // The server rejects submissions without a valid token.
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      const widgetId = widgetIdRef.current;
      if (widgetId) api.remove?.(widgetId);
      widgetIdRef.current = null;
    };
  }, [action, scriptReady, siteKey]);

  useEffect(() => {
    if (tokenInputRef.current) tokenInputRef.current.value = "";
    const widgetId = widgetIdRef.current;
    if (widgetId) window.turnstile?.reset(widgetId);
  }, [resetKey]);

  return (
    <div className="space-y-2" aria-live="polite">
      {siteKey ? (
        <>
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
            strategy="afterInteractive"
            onReady={() => setScriptReady(true)}
          />
          <div ref={containerRef} />
          <input ref={tokenInputRef} name="cf-turnstile-response" readOnly type="hidden" value={token} />
        </>
      ) : (
        <p className="text-sm text-amber-800" role="status">Biểu mẫu đang chờ cấu hình xác minh chống spam.</p>
      )}
    </div>
  );
}
