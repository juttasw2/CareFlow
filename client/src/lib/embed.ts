/**
 * Presentation mode (demo only): the presentation shows the app in device frames. Each frame is an
 * <iframe name="careflow:<user name>:<device>"> and acts as that persona without signing in, so the
 * nurse's tablet and the doctor's phone can be shown side by side. `window.name` survives reloads
 * and navigation inside the frame, and is separate for every frame.
 */
const m = /^careflow:([a-z0-9._-]+):([a-z]+)$/.exec(window.name);

export const EMBED: { as: string; device: string } | null = m && window.parent !== window ? { as: m[1], device: m[2] } : null;

export type PresentMessage =
  | { type: "careflow:navigate"; path: string }
  | { type: "careflow:key"; key: string }
  | { type: "careflow:ready"; as: string; path: string };

/** Messages from the presentation to this frame, and keys forwarded so a clicker works while a frame has focus. */
export function connectEmbed(navigate: (path: string) => void, currentPath: () => string) {
  if (!EMBED) return;
  const embed = EMBED;
  window.addEventListener("message", (e: MessageEvent<PresentMessage>) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    if (e.data?.type === "careflow:navigate" && e.data.path !== currentPath()) navigate(e.data.path);
  });
  window.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
    if (["ArrowRight", "ArrowLeft", "PageDown", "PageUp"].includes(e.key)) {
      e.preventDefault();
      window.parent.postMessage({ type: "careflow:key", key: e.key } satisfies PresentMessage, location.origin);
    }
  });
  window.parent.postMessage({ type: "careflow:ready", as: embed.as, path: currentPath() } satisfies PresentMessage, location.origin);
}
