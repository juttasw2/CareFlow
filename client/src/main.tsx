import { lazy, StrictMode, Suspense, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { pageAllowed } from "../../shared/access";
import type { MetaDto, SessionDto } from "../../shared/types";
import { ROLE_LABEL } from "../../shared/types";
import { api, onAuthLost, post } from "./lib/api";
import { SessionContext, useSession, WardProvider, type AppSession } from "./lib/context";
import { connectEmbed, EMBED } from "./lib/embed";
import { live, setServerNow } from "./lib/live";
import { Link, match, navigate, useLocation } from "./lib/router";
import { AccessLogPage } from "./pages/AccessLog";
import { AlarmsPage } from "./pages/Alarms";
import { EscalationsPage } from "./pages/Escalations";
import { HandoverPage } from "./pages/Handover";
import { LoginPage } from "./pages/Login";
import { MonitorsPage } from "./pages/Monitors";
import { PatientPage } from "./pages/Patient";
import { PatientsPage } from "./pages/Patients";
import { ReportPage } from "./pages/Report";
import { RequirementsPage } from "./pages/Requirements";
import { UsersPage } from "./pages/Users";
import { WardPage } from "./pages/Ward";
import { AlarmNotifier, IdleGuard } from "./shell/Guards";
import { Palette } from "./shell/Palette";
import { Sidebar } from "./shell/Sidebar";
import { TopBar } from "./shell/TopBar";
import { Icon } from "./ui/Icon";
import { Empty, Req, Spinner, ToastProvider } from "./ui/kit";
import "./styles.css";

const EXPIRED = "Your session ended after 15 minutes without activity. Please sign in again.";

function App() {
  const [meta, setMeta] = useState<MetaDto | null>(null);
  const [session, setSession] = useState<SessionDto | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const { path, search } = useLocation();

  useEffect(() => {
    connectEmbed((p) => navigate(p), () => location.pathname);
    onAuthLost((reason, message) => {
      live.stop();
      setSession(null);
      setNotice(reason === "expired" ? message : null);
    });
    Promise.all([api<MetaDto>("/meta"), api<SessionDto>("/auth/session").catch(() => null)])
      .then(async ([m, s]) => {
        // The presentation stops the story clock; opening the app itself (not a device frame) lets it run again.
        if (m.demo && s && !EMBED) await post("/demo/resume").catch(() => {});
        setMeta(m);
        setServerNow(m.now);
        setSession(s);
      })
      .catch(() => setFatal("The CareFlow server cannot be reached."));
  }, []);

  useEffect(() => {
    if (session) live.start();
  }, [session]);

  // Signed out: every page shows the sign-in form; after sign-in the app returns to that page.
  useEffect(() => {
    if (session === null && path !== "/login") navigate(`/login${path !== "/" ? `?next=${encodeURIComponent(path)}` : ""}`, { replace: true });
    if (session && (path === "/" || path === "/login")) {
      const next = search.get("next");
      navigate(next && next.startsWith("/") && pageAllowed(next, session.user.role) ? next : session.startPage, { replace: true });
    }
  }, [session, path, search]);

  const signOut = useCallback((expired = false) => {
    live.stop();
    void post("/auth/logout").catch(() => {});
    setSession(null);
    setNotice(expired ? EXPIRED : null);
  }, []);

  if (fatal) {
    return (
      <div className="center-screen">
        <Empty icon="wifiOff" title={fatal}>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => location.reload()}>
            Try again
          </button>
        </Empty>
      </div>
    );
  }
  if (!meta || session === undefined) {
    return (
      <div className="center-screen">
        <Spinner />
      </div>
    );
  }
  if (!session) {
    return <LoginPage meta={meta} notice={notice} onSignedIn={(s) => (setNotice(null), setSession(s))} />;
  }
  const value: AppSession = { user: session.user, meta, startPage: session.startPage, signOut: () => signOut(false) };
  return (
    <SessionContext.Provider value={value}>
      <WardProvider role={session.user.role}>
        <Shell onExpire={() => signOut(true)} />
      </WardProvider>
    </SessionContext.Provider>
  );
}

function Shell({ onExpire }: { onExpire: () => void }) {
  const { path } = useLocation();
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <div className="app">
      <Sidebar open={menu} onNavigate={() => setMenu(false)} />
      <div className="main" onClick={() => menu && setMenu(false)}>
        <TopBar onMenu={() => setMenu(true)} onSearch={() => setPalette(true)} />
        <Routes path={path} />
      </div>
      {palette && <Palette onClose={() => setPalette(false)} />}
      {!EMBED && <IdleGuard onExpire={onExpire} />}
      <AlarmNotifier />
    </div>
  );
}

function Routes({ path }: { path: string }) {
  const { user, startPage } = useSession();
  if (!pageAllowed(path, user.role)) return <Forbidden role={ROLE_LABEL[user.role]} startPage={startPage} />;
  let m: Record<string, string> | null;
  if (path === "/ward") return <WardPage />;
  if (path === "/patients") return <PatientsPage />;
  if ((m = match("/patients/:id", path))) return <PatientPage key={m.id} admissionId={m.id} />;
  if (path === "/alarms") return <AlarmsPage />;
  if (path === "/escalations") return <EscalationsPage />;
  if (path === "/handover") return <HandoverPage />;
  if (path === "/report") return <ReportPage />;
  if (path === "/admin" || path === "/admin/users") return <UsersPage />;
  if (path === "/admin/monitors") return <MonitorsPage />;
  if (path === "/admin/access-log") return <AccessLogPage />;
  if (path === "/requirements") return <RequirementsPage />;
  if (path === "/" || path === "/login") return null;
  return <NotFound startPage={startPage} />;
}

function Forbidden({ role, startPage }: { role: string; startPage: string }) {
  return (
    <main className="page">
      <div className="card" style={{ maxWidth: 560, margin: "40px auto" }}>
        <Empty icon="lock" title="Access denied">
          <p>
            This page is not available for the role {role.toLowerCase()}. <Req ids="C4-F2" />
          </p>
          <Link to={startPage} className="btn primary" style={{ marginTop: 14 }}>
            Go to my start page
          </Link>
        </Empty>
      </div>
    </main>
  );
}

function NotFound({ startPage }: { startPage: string }) {
  return (
    <main className="page">
      <div className="card" style={{ maxWidth: 560, margin: "40px auto" }}>
        <Empty icon="search" title="Page not found">
          <p>The address does not exist in CareFlow.</p>
          <Link to={startPage} className="btn" style={{ marginTop: 14 }}>
            <Icon name="chevronLeft" size={16} /> Back to start
          </Link>
        </Empty>
      </div>
    </main>
  );
}

// The presentation is its own page, loaded only there: it needs no session, its device frames act as the personas.
const presenting = location.pathname === "/present" && !EMBED;
const Presentation = lazy(() => import("./present/Presentation").then((m) => ({ default: m.Presentation })));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {presenting ? (
      <Suspense fallback={null}>
        <Presentation />
      </Suspense>
    ) : (
      <ToastProvider>
        <App />
      </ToastProvider>
    )}
  </StrictMode>,
);
