import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PushMessage } from "../../../shared/types";
import { api, ApiError, errorText } from "./api";
import { EMBED } from "./embed";

/* ------------------------------------------------------------------ Server clock */

/**
 * Offset between the server clock and this browser. In demo mode the story clock runs at a different
 * time (e.g. 02:39 at night), so every time on screen is shown in server time.
 */
let clockOffset = 0;
const clockListeners = new Set<() => void>();

export function setServerNow(iso: string) {
  const offset = new Date(iso).getTime() - Date.now();
  if (Math.abs(offset - clockOffset) > 1500) {
    clockOffset = offset;
    clockListeners.forEach((l) => l());
  }
}

export function serverNow(): Date {
  return new Date(Date.now() + clockOffset);
}

/** Current server time, re-rendered every `everyMs` (default 1 s). */
export function useNow(everyMs = 1000): Date {
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), everyMs);
    const l = () => force((x) => x + 1);
    clockListeners.add(l);
    return () => {
      clearInterval(t);
      clockListeners.delete(l);
    };
  }, [everyMs]);
  return serverNow();
}

/* ------------------------------------------------------------------ Push channel */

type Listener = (msg: PushMessage) => void;

/** Close code the server uses when the session or account is no longer valid (server/src/http/push.ts). */
const CLOSE_SIGNED_OUT = 4401;

/**
 * WebSocket push channel (C2-F1, C6-NF1). Messages only say *what* changed; the page then reloads
 * the data through the API, which checks the role and writes the access log.
 */
class LiveChannel {
  private ws: WebSocket | undefined;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<() => void>();
  private retryMs = 1000;
  private stopped = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  connected = false;

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.open();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.ws?.close();
    this.ws = undefined;
    this.setConnected(false);
  }

  private open() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws${EMBED ? `?as=${encodeURIComponent(EMBED.as)}` : ""}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retryMs = 1000;
      this.setConnected(true);
    };
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(String(e.data)) as PushMessage;
        if ("now" in msg) setServerNow(msg.now);
        this.listeners.forEach((l) => l(msg));
      } catch {
        /* ignore malformed messages */
      }
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.setConnected(false);
      if (this.stopped) return;
      if (e.code === CLOSE_SIGNED_OUT) {
        // The server ended the session (sign-out elsewhere, idle timeout, deactivated account).
        // Asking for the session shows the sign-in form with the reason; if it is still valid, reconnect.
        void api("/auth/session", { refresh: true }).then(
          () => !this.stopped && this.open(),
          (err) => !(err instanceof ApiError && err.status === 401) && this.retry(),
        );
        return;
      }
      this.retry();
    };
  }

  private retry() {
    if (this.stopped) return;
    this.timer = setTimeout(() => this.open(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, 15_000);
  }

  private setConnected(v: boolean) {
    if (this.connected === v) return;
    this.connected = v;
    this.statusListeners.forEach((l) => l());
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  subscribeStatus = (fn: () => void): (() => void) => {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  };
}

export const live = new LiveChannel();

export function useLiveConnected(): boolean {
  return useSyncExternalStore(live.subscribeStatus, () => live.connected);
}

export function useLiveMessages(fn: Listener) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => live.subscribe((m) => ref.current(m)), []);
}

/* ------------------------------------------------------------------ Live resources */

/** Fallback refresh when the push channel is down: the dashboard still updates every 5 seconds (C2-F1). */
const POLL_OFFLINE_MS = 5000;
const POLL_ONLINE_MS = 30_000;

export interface Resource<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  /** Reload as an automatic refresh (not logged as a new view). */
  refresh: () => Promise<void>;
  /** Reload as a view by the user (written to the access log). */
  view: () => Promise<void>;
  setData: (d: T) => void;
}

/**
 * Loads `path`, then keeps it current: reloads when the server pushes a change to one of `topics`,
 * and polls as a fallback. The first load counts as a view; the reloads are refreshes.
 */
export function useResource<T>(path: string | null, topics: string[], opts: { background?: boolean } = {}): Resource<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);
  const topicKey = topics.join("|");
  const connected = useLiveConnected();

  const load = useCallback(
    async (refresh: boolean) => {
      if (!path) return;
      const my = ++seq.current;
      try {
        const d = await api<T>(path, { refresh });
        if (my !== seq.current) return;
        setData(d);
        setError(null);
        const now = (d as { now?: unknown } | null)?.now;
        if (typeof now === "string") setServerNow(now);
      } catch (err) {
        if (my !== seq.current) return;
        if (!refresh) setError(errorText(err));
      } finally {
        if (my === seq.current) setLoading(false);
      }
    },
    [path],
  );

  useEffect(() => {
    setLoading(!!path);
    setError(null);
    setData(undefined);
    void load(!!opts.background);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, path]);

  // The delayed refresh must load the current path: a filter changed within the delay would
  // otherwise be overwritten by the previous path's answer.
  const loadRef = useRef(load);
  loadRef.current = load;
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pending.current), [path]);
  useLiveMessages((msg) => {
    const wanted = topicKey.split("|");
    const hit =
      msg.type === "reload" ||
      (msg.type === "alarm" && (wanted.includes("ward") || wanted.includes("alarms"))) ||
      (msg.type === "changed" && msg.topics.some((t) => t === "clock" || wanted.includes(t)));
    if (!hit) return;
    clearTimeout(pending.current);
    pending.current = setTimeout(() => void loadRef.current(true), 60);
  });

  useEffect(() => {
    if (!path) return;
    const t = setInterval(() => void load(true), connected ? POLL_ONLINE_MS : POLL_OFFLINE_MS);
    return () => clearInterval(t);
  }, [load, path, connected]);

  const refresh = useCallback(() => load(true), [load]);
  const view = useCallback(() => load(false), [load]);
  return { data, error, loading, refresh, view, setData };
}
