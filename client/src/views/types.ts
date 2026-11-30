import type { Me } from "../api.js";

export interface AppContext {
  me: Me;
  navigate: (hash: string) => void;
  refreshBadge: () => void;
}

/** A view renders into the main element and may return a cleanup function (stops polling). */
export type View = (main: HTMLElement, ctx: AppContext, param?: string) => Promise<void | (() => void)>;
