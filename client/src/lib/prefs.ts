import { useSyncExternalStore } from "react";

/** Per-device preferences kept in localStorage (no patient data). */
type Prefs = { showReq: boolean; sound: boolean; wardView: "tiles" | "list"; dockOpen: boolean };

const KEY = "careflow.prefs";
const DEFAULTS: Prefs = { showReq: true, sound: false, wardView: "tiles", dockOpen: true };
const listeners = new Set<() => void>();

let prefs: Prefs = (() => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
})();

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  prefs = { ...prefs, [key]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* private mode: keep in memory */
  }
  listeners.forEach((l) => l());
}

export function usePref<K extends keyof Prefs>(key: K): Prefs[K] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => prefs[key],
  );
}

export function getPref<K extends keyof Prefs>(key: K): Prefs[K] {
  return prefs[key];
}
