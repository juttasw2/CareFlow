import { useEffect, useState, type FormEvent } from "react";
import type { MetaDto, Role, SessionDto } from "../../../shared/types";
import { ROLE_LABEL } from "../../../shared/types";
import { ApiError, errorText, post } from "../lib/api";
import { Icon, Logo } from "../ui/Icon";
import { Avatar, Req } from "../ui/kit";

/** Demo personas of the specification (A1 section 2.3). Shown only in demo mode; all use the README password. */
const PERSONAS: { username: string; name: string; role: Role; text: string }[] = [
  { username: "lea.fontaine", name: "Léa Fontaine", role: "nurse", text: "Night nurse. Admits Paul (S1), handles his alarm (S2), writes the handover (S3)." },
  { username: "jonas.weber", name: "Dr. Jonas Weber", role: "doctor", text: "Doctor on duty at night. Receives the escalation on his phone (S2)." },
  { username: "nadia.rossier", name: "Nadia Rossier", role: "nurse", text: "Early-shift nurse. Confirms the handover patient by patient (S3)." },
  { username: "andrea.baumann", name: "Andrea Baumann", role: "head_nurse", text: "Head nurse. Weekly ward report and overdue handovers." },
  { username: "thomas.brunner", name: "Thomas Brunner", role: "admin", text: "Administrator. Users, monitors and the access log export (S4)." },
];
const DEMO_PASSWORD = "careflow";

export function LoginPage({ meta, notice, onSignedIn }: { meta: MetaDto; notice: string | null; onSignedIn: (s: SessionDto) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** C4-F1: user name → end of its 15-minute lock, so the button is disabled and counts down. */
  const [locks, setLocks] = useState<Record<string, number>>({});
  const [, tick] = useState(0);
  const lockedUntil = locks[username.trim().toLowerCase()] ?? 0;
  const lockLeft = Math.max(0, lockedUntil - Date.now());
  useEffect(() => {
    if (lockLeft <= 0) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [lockLeft > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const signIn = async (u: string, p: string) => {
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await post<SessionDto>("/auth/login", { username: u, password: p }));
    } catch (err) {
      if (err instanceof ApiError && err.code === "locked") {
        const seconds = Number(err.data?.retryAfterSeconds ?? 900);
        setLocks((l) => ({ ...l, [u.trim().toLowerCase()]: Date.now() + seconds * 1000 }));
      }
      const left = err instanceof ApiError ? Number(err.data?.attemptsLeft ?? NaN) : NaN;
      setError(errorText(err) + (left > 0 && left <= 2 ? ` ${left} attempt${left === 1 ? "" : "s"} left before the account is locked for 15 minutes.` : ""));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };
  const mmss = (ms: number) => {
    const s = Math.ceil(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void signIn(username.trim(), password);
  };

  return (
    <div className={`login${meta.demo ? "" : " single"}`}>
      <form className="login-form" onSubmit={submit} noValidate>
        <header>
          <div className="row" style={{ gap: 10, fontSize: 18, fontWeight: 600 }}>
            <Logo size={32} /> CareFlow
          </div>
          <h1 style={{ marginTop: 20 }}>Sign in</h1>
          <p className="muted">
            Clinique du Lac · {meta.ward.name} ward {meta.ward.code}
          </p>
        </header>

        {notice && (
          <div className="banner blue" role="status" style={{ margin: 0 }}>
            <span className="icon">
              <Icon name="lock" size={18} />
            </span>
            <div className="body">{notice}</div>
          </div>
        )}
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}

        <div className="field">
          <label htmlFor="username">User name</label>
          <input id="username" className="input" autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button className="btn primary lg block" disabled={busy || !username || !password || lockLeft > 0}>
          {busy ? "Signing in…" : lockLeft > 0 ? (
            <>
              <Icon name="lock" size={16} /> Locked, try again in {mmss(lockLeft)}
            </>
          ) : "Sign in"}
        </button>
        <p className="small muted row wrap" style={{ gap: 6 }}>
          <Icon name="lock" size={14} /> Shared tablets lock after 15 minutes without use. Five wrong passwords lock the account for 15
          minutes. <Req ids="C4-F1" /> <Req ids="C5-NF1" />
        </p>
      </form>

      {meta.demo && (
        <aside className="login-side" aria-label="Demo accounts">
          <div>
            <span className="pill blue plain">Course prototype</span>
            <h2 style={{ fontSize: 20, marginTop: 12 }}>Sign in as one of the personas</h2>
            <p className="muted" style={{ marginTop: 4 }}>
              All patients are fictional. Every demo account uses the password <b className="num">{DEMO_PASSWORD}</b>.
            </p>
          </div>
          <div className="persona-list">
            {PERSONAS.map((p) => (
              <button key={p.username} type="button" className="persona" disabled={busy || (locks[p.username] ?? 0) > Date.now()} onClick={() => void signIn(p.username, DEMO_PASSWORD)}>
                <Avatar name={p.name} role={p.role} size="lg" />
                <span className="info">
                  <b>
                    {p.name} <span className="muted small" style={{ fontWeight: 500 }}>· {ROLE_LABEL[p.role]}</span>
                  </b>
                  <span>{p.text}</span>
                </span>
                <Icon name="arrowRight" className="arrow" />
              </button>
            ))}
          </div>
          <a className="btn lg block present-start" href="/present">
            <Icon name="play" size={18} /> Start the presentation
          </a>
        </aside>
      )}
    </div>
  );
}
