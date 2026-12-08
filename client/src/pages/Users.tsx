import { useState } from "react";
import { formatDate } from "../../../shared/time";
import { ROLE_LABEL, type Role, type UserDto } from "../../../shared/types";
import { errorText, patch, post } from "../lib/api";
import { useSession } from "../lib/context";
import { useResource } from "../lib/live";
import { Icon } from "../ui/Icon";
import { Avatar, Empty, ErrorState, Loading, Modal, Req, useToast } from "../ui/kit";

const ROLES: Role[] = ["nurse", "head_nurse", "doctor", "admin"];
const ROLE_TEXT: Record<Role, string> = {
  nurse: "Ward overview, patients, alarms, handover",
  head_nurse: "Everything a nurse can, plus the ward report",
  doctor: "Escalations, ward overview, patients, alarms",
  admin: "Users, monitors and the access log; no patient records",
};

/** C4-F3 Manage user accounts. Deactivated users keep their entries in the logs. */
export function UsersPage() {
  const { user: me } = useSession();
  const res = useResource<UserDto[]>("/users", []);
  const [editing, setEditing] = useState<UserDto | "new" | null>(null);
  const [q, setQ] = useState("");
  const list = (res.data ?? []).filter((u) => `${u.displayName} ${u.username} ${ROLE_LABEL[u.role]}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <main className="page narrow">
      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>User accounts</h1>
            <Req ids={["C4-F3", "C4-F2"]} />
          </div>
          <p className="lead">Each person has a personal account and one role. Accounts are deactivated, never deleted.</p>
        </div>
        <div className="actions">
          <div className="search-trigger" style={{ cursor: "auto", width: 240 }}>
            <Icon name="search" size={18} />
            <input style={{ border: 0, outline: "none", flex: 1, background: "transparent" }} placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter users" />
          </div>
          <button className="btn primary" onClick={() => setEditing("new")}>
            <Icon name="userPlus" size={18} /> Add user
          </button>
        </div>
      </div>
      {res.loading && !res.data ? (
        <Loading />
      ) : !res.data ? (
        <ErrorState message={res.error ?? ""} />
      ) : list.length === 0 ? (
        <div className="card">
          <Empty icon="users" title="No users found" />
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>User name</th>
                <th>Role</th>
                <th>Status</th>
                <th>Created</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((u) => (
                <tr key={u.id} style={{ opacity: u.active ? 1 : 0.6 }}>
                  <td>
                    <div className="person">
                      <Avatar name={u.displayName} role={u.role} />
                      <b>
                        {u.displayName}
                        {u.id === me.id && <span className="muted small"> (you)</span>}
                      </b>
                    </div>
                  </td>
                  <td className="num">{u.username}</td>
                  <td>{ROLE_LABEL[u.role]}</td>
                  <td>{u.active ? <span className="pill green">Active</span> : <span className="pill gray">Deactivated</span>}</td>
                  <td className="num">{formatDate(u.createdAt)}</td>
                  <td className="r">
                    <button className="btn xs" onClick={() => setEditing(u)}>
                      <Icon name="pencil" size={14} /> Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <UserModal
          user={editing === "new" ? null : editing}
          self={editing !== "new" && editing.id === me.id}
          onClose={() => setEditing(null)}
          onSaved={() => (setEditing(null), void res.refresh())}
        />
      )}
    </main>
  );
}

function UserModal({ user, self, onClose, onSaved }: { user: UserDto | null; self: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [displayName, setName] = useState(user?.displayName ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "nurse");
  const [active, setActive] = useState(user?.active ?? true);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (user) {
        await patch(`/users/${user.id}`, { displayName, role, active, ...(password ? { password } : {}) });
        toast({ title: `${displayName} updated`, text: password ? "The new password applies from the next sign-in." : undefined, kind: "success" });
      } else {
        await post("/users", { displayName, username, role, password });
        toast({ title: `${displayName} added`, text: `User name ${username}. Hand over the initial password in person.`, kind: "success" });
      }
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      icon={user ? "user" : "userPlus"}
      title={user ? `Edit ${user.displayName}` : "Add user"}
      description={user ? `User name ${user.username}` : "The person signs in with the user name and the initial password."}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={busy}>
            {user ? "Save changes" : "Add user"}
          </button>
        </>
      }
    >
      {error && <div className="form-error">{error}</div>}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="u-name">Full name</label>
          <input id="u-name" className="input" value={displayName} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="u-user">User name</label>
          <input id="u-user" className="input" value={username} disabled={!!user} onChange={(e) => setUsername(e.target.value.toLowerCase())} placeholder="firstname.lastname" />
        </div>
        <div className="field wide">
          <span className="label">Role</span>
          <div className="choice-row">
            {ROLES.map((r) => (
              <label key={r} className={`choice${role === r ? " on" : ""}`} title={ROLE_TEXT[r]} style={self ? { opacity: role === r ? 1 : 0.5 } : undefined}>
                <input type="radio" name="role" checked={role === r} disabled={self} onChange={() => setRole(r)} />
                {ROLE_LABEL[r]}
              </label>
            ))}
          </div>
          <span className="help">{self ? "You cannot change your own role." : ROLE_TEXT[role]}</span>
        </div>
        <div className="field wide">
          <label htmlFor="u-pass">{user ? "New password (optional)" : "Initial password"}</label>
          <input id="u-pass" className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
          <span className="help">Stored as a bcrypt hash only. <Req ids="C5-NF1" /></span>
        </div>
        {user && (
          <div className="field wide">
            <span className="label">Status</span>
            <div className="choice-row">
              {[true, false].map((v) => (
                <label key={String(v)} className={`choice${active === v ? " on" : ""}`}>
                  <input type="radio" name="active" checked={active === v} disabled={self} onChange={() => setActive(v)} />
                  {v ? "Active" : "Deactivated"}
                </label>
              ))}
            </div>
            <span className="help">{self ? "You cannot deactivate your own account." : "A deactivated user cannot sign in; their entries stay in the logs."}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
