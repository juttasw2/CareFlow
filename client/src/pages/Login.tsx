import { useState, type FormEvent } from "react";
import type { MetaDto, Role, SessionDto } from "../../../shared/types";
import { ROLE_LABEL } from "../../../shared/types";
import { errorText, post } from "../lib/api";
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

  const signIn = async (u: string, p: string) => {
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await post<SessionDto>("/auth/login", { username: u, password: p }));
    } catch (err) {
      setError(errorText(err));
      setPassword("");
    } finally {
      setBusy(false);
    }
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
        <button className="btn primary lg block" disabled={busy || !username || !password}>
          {busy ? "Signing in…" : "Sign in"}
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
              <button key={p.username} type="button" className="persona" disabled={busy} onClick={() => void signIn(p.username, DEMO_PASSWORD)}>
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
