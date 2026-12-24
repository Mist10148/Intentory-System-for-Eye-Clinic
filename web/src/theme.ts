import { useEffect, useState } from "react";

// The choice is saved on this device. web/index.html reads the same key before the first paint.
const key = "optical-theme";
export const themes = [["light", "Light"], ["dark", "Dark"], ["device", "Match device"]] as const;
export type Theme = (typeof themes)[number][0];
const surfaces = { light: "#fdfcfc", dark: "#231b20" };

function saved(): Theme {
  try {
    const value = localStorage.getItem(key);
    return themes.find(([name]) => name === value)?.[0] ?? "light";
  } catch { return "light"; }
}

export function useTheme() {
  const [theme, setTheme] = useState(saved);
  useEffect(() => {
    const device = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const shown = theme === "dark" || (theme === "device" && device.matches) ? "dark" : "light";
      document.documentElement.dataset.theme = shown;
      document.querySelector("meta[name=theme-color]")?.setAttribute("content", surfaces[shown]);
    };
    apply();
    const onStorage = (event: StorageEvent) => { if (event.key === key) setTheme(saved()); };
    device.addEventListener("change", apply);
    window.addEventListener("storage", onStorage);
    return () => { device.removeEventListener("change", apply); window.removeEventListener("storage", onStorage); };
  }, [theme]);
  function choose(next: Theme) {
    try { localStorage.setItem(key, next); } catch { /* The choice still applies until the page closes. */ }
    setTheme(next);
  }
  return [theme, choose] as const;
}

// Automatic simplifies the page when the device asks for less motion or data, or has little memory. Both show the same figures.
const displayKey = "optical-dashboard-reduced";
export function useDisplay() {
  const [reduced, setReduced] = useState(() => {
    try { return localStorage.getItem(displayKey) === "true"; } catch { return false; }
  });
  const [automatic, setAutomatic] = useState(false);
  useEffect(() => {
    const media = ["(prefers-reduced-motion: reduce)", "(prefers-reduced-data: reduce)", "(forced-colors: active)"].map((query) => window.matchMedia(query));
    const hints = navigator as Navigator & { deviceMemory?: number; connection?: EventTarget & { saveData?: boolean } };
    const update = () => setAutomatic(media.some((query) => query.matches) || hints.connection?.saveData === true || (hints.deviceMemory ?? Infinity) <= 4);
    update();
    const sources: (EventTarget | undefined)[] = [...media, hints.connection];
    for (const source of sources) source?.addEventListener("change", update);
    return () => { for (const source of sources) source?.removeEventListener("change", update); };
  }, []);
  useEffect(() => { document.documentElement.dataset.display = reduced || automatic ? "reduced" : "standard"; }, [reduced, automatic]);
  function choose(next: boolean) {
    try { localStorage.setItem(displayKey, String(next)); } catch { /* The choice still applies until the page closes. */ }
    setReduced(next);
  }
  return { reduced, automatic, choose };
}
