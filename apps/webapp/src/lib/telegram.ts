/**
 * Thin layer over Telegram.WebApp.
 *
 * We DON'T use a third-party wrapper library — Telegram's SDK is small and
 * ships with the WebApp environment. We expose typed helpers around the bits
 * we actually use.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

type Tg = any; // official types not published; shape is well-known

function tg(): Tg | null {
  return (globalThis as any).Telegram?.WebApp ?? null;
}

export function initTelegram() {
  const t = tg();
  if (!t) return;
  t.ready();
  t.expand();
  // Match the body background to the Telegram theme so there's no visible
  // seam when the app loads.
  applyTheme(t);
  t.onEvent("themeChanged", () => applyTheme(t));
}

function applyTheme(t: Tg) {
  const tp = t.themeParams ?? {};
  const root = document.documentElement;
  const map: Record<string, string> = {
    bg_color: "--tg-bg",
    secondary_bg_color: "--tg-bg-2",
    text_color: "--tg-text",
    hint_color: "--tg-hint",
    link_color: "--tg-link",
    button_color: "--tg-accent",
    button_text_color: "--tg-accent-text",
  };
  for (const [k, cssVar] of Object.entries(map)) {
    if (tp[k]) root.style.setProperty(cssVar, tp[k]);
  }
  root.dataset.scheme = t.colorScheme ?? "light";
}

export function getInitData(): string {
  return tg()?.initData ?? "";
}

export function getStartParam(): string | null {
  const t = tg();
  // Telegram exposes this via initDataUnsafe.start_param, but it's ALSO in
  // the signed initData. The server reads from the signed one. Here we just
  // use it to render the right campaign BEFORE the server call lands.
  return t?.initDataUnsafe?.start_param ?? null;
}

export const haptic = {
  impact(style: "light" | "medium" | "heavy" = "light") {
    tg()?.HapticFeedback?.impactOccurred?.(style);
  },
  notify(type: "success" | "error" | "warning") {
    tg()?.HapticFeedback?.notificationOccurred?.(type);
  },
  selection() {
    tg()?.HapticFeedback?.selectionChanged?.();
  },
};

export const MainButton = {
  show(text: string, onClick: () => void) {
    const t = tg();
    if (!t) return;
    t.MainButton.setText(text);
    t.MainButton.onClick(onClick);
    t.MainButton.show();
  },
  hide() {
    tg()?.MainButton?.hide?.();
  },
};
