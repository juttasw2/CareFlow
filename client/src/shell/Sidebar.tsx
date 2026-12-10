import { shiftAt, SHIFT_LABEL } from "../../../shared/time";
import { ROLE_LABEL, type Role } from "../../../shared/types";
import { formatTime } from "../../../shared/time";
import { isClinical, isNurse, useSession, useWard } from "../lib/context";
import { EMBED } from "../lib/embed";
import { serverNow } from "../lib/live";
import { Link, useLocation } from "../lib/router";
import { Icon, Logo, type IconName } from "../ui/Icon";
import { useState } from "react";
import { Avatar, Req } from "../ui/kit";
import { PasswordModal } from "../ui/PasswordModal";

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  roles: (r: Role) => boolean;
  count?: number;
}

export function Sidebar({ open, onNavigate }: { open: boolean; onNavigate: () => void }) {
  const { user, meta, signOut } = useSession();
  const { ward, shifts } = useWard();
  const { path } = useLocation();
  const [changingPassword, setChangingPassword] = useState(false);
  const openAlarms = ward?.data?.openAlarms.length ?? 0;
  const mine = ward?.data?.openAlarms.filter((a) => a.state === "escalated" && a.escalatedTo === user.displayName && !a.closedAt).length ?? 0;

  const items: NavItem[] = [
    { to: "/ward", label: "Ward overview", icon: "grid", roles: isClinical },
    { to: "/escalations", label: "Escalations", icon: "phone", roles: (r) => r === "doctor", count: mine },
    { to: "/patients", label: "Patients", icon: "users", roles: isClinical },
    { to: "/alarms", label: "Alarms", icon: "bell", roles: isClinical, count: openAlarms },
    { to: "/handover", label: "Handover", icon: "clipboard", roles: isNurse },
    { to: "/report", label: "Ward report", icon: "file", roles: (r) => r === "head_nurse" },
    { to: "/admin/users", label: "User accounts", icon: "users", roles: (r) => r === "admin" },
    { to: "/admin/monitors", label: "Monitors", icon: "monitor", roles: (r) => r === "admin" },
    { to: "/admin/access-log", label: "Access log", icon: "shield", roles: (r) => r === "admin" },
  ];

  const shift = shiftAt(serverNow());
  const s = shifts?.data;
  const doctor = ward?.data?.doctorOnDuty;
  let sub: string = ROLE_LABEL[user.role];
  if (isClinical(user.role) && s) {
    if (s.myCheckIns.includes(shift.key)) sub += `, ${SHIFT_LABEL[shift.name].toLowerCase()}`;
    else if (s.myCheckIns.includes(s.next.key)) sub += `, ${SHIFT_LABEL[s.next.name].toLowerCase()} from ${formatTime(s.next.start)}`;
    else sub += ", not checked in";
  }

  return (
    <aside className={`sidebar${open ? " open" : ""}`} aria-label="Main navigation">
      <Link to="/" className="logo" onClick={onNavigate}>
        <Logo />
        CareFlow
      </Link>

      <div className="ward-card">
        <span className="ward-code">{meta.ward.code}</span>
        <div>
          <div className="title">{meta.ward.name}</div>
          <div className="small muted">
            Ward {meta.ward.code}, {meta.ward.beds} beds
          </div>
        </div>
      </div>

      <nav className="nav">
        {items
          .filter((i) => i.roles(user.role))
          .map((i) => (
            <Link key={i.to} to={i.to} className={path === i.to || path.startsWith(i.to + "/") ? "active" : ""} onClick={onNavigate} aria-current={path.startsWith(i.to) ? "page" : undefined}>
              <Icon name={i.icon} />
              {i.label}
              {!!i.count && <span className="count">{i.count}</span>}
            </Link>
          ))}
        <div className="nav-label">Project</div>
        <Link to="/requirements" className={path.startsWith("/requirements") ? "active" : ""} onClick={onNavigate}>
          <Icon name="book" />
          Requirements
        </Link>
        {meta.demo && !EMBED && (
          <a href="/present" className="present-link">
            <Icon name="play" />
            Presentation
          </a>
        )}
      </nav>

      <div className="sidebar-bottom">
        {isClinical(user.role) && ward?.data && (
          <div className="duty-card">
            <div className="label">
              Doctor on duty <Req ids="C2-F4" />
            </div>
            {doctor ? (
              <div className="person">
                <Avatar name={doctor.name} role="doctor" />
                <div style={{ minWidth: 0 }}>
                  <div className="name">{doctor.name}</div>
                  <div className="sub">Checked in {formatTime(doctor.checkedInAt)}</div>
                </div>
              </div>
            ) : (
              <div className="row small" style={{ color: "var(--medium-text)", fontWeight: 500 }}>
                <Icon name="alert" size={16} /> No doctor checked in for this shift
              </div>
            )}
          </div>
        )}
        <div className="user-card">
          <div className="row">
            <div className="person">
              <Avatar name={user.displayName} role={user.role} />
              <div style={{ minWidth: 0 }}>
                <div className="name">{user.displayName}</div>
                <div className="sub">{sub}</div>
              </div>
            </div>
            {!EMBED && (
              <span className="row" style={{ gap: 2 }}>
                <button className="icon-btn" onClick={() => setChangingPassword(true)} aria-label="Change password" title="Change password">
                  <Icon name="key" />
                </button>
                <button className="icon-btn" onClick={signOut} aria-label="Sign out" title="Sign out">
                  <Icon name="logout" />
                </button>
              </span>
            )}
          </div>
          <div className="idle-note">
            <Icon name="lock" size={14} /> Locks after 15 min idle <Req ids="C4-F1" />
          </div>
        </div>
      </div>
      {changingPassword && <PasswordModal onClose={() => setChangingPassword(false)} />}
    </aside>
  );
}
