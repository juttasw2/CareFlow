import { useState } from "react";
import { errorText, post } from "../lib/api";
import { Modal, Req, useToast } from "./kit";

/** C4-F3: every user changes their own password; administrators still set initial and reset passwords. */
export function PasswordModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const mismatch = repeat.length > 0 && next !== repeat;
  const ready = current && next.length >= 8 && next === repeat;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await post("/auth/password", { currentPassword: current, newPassword: next });
      toast({ title: "Password changed", text: "Use the new password the next time you sign in.", kind: "success" });
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      icon="key"
      title={
        <span className="row">
          Change password <Req ids={["C4-F3", "C5-NF1"]} />
        </span>
      }
      description="At least 8 characters. CareFlow stores only a bcrypt hash of it."
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={busy || !ready}>
            {busy ? "Saving…" : "Change password"}
          </button>
        </>
      }
    >
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <form onSubmit={(e) => (e.preventDefault(), ready && void save())}>
        <div className="field">
          <label htmlFor="pw-current">Current password</label>
          <input id="pw-current" className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => (setCurrent(e.target.value), setError(null))} />
        </div>
        <div className="field">
          <label htmlFor="pw-new">New password</label>
          <input id="pw-new" className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => (setNext(e.target.value), setError(null))} />
          {next.length > 0 && next.length < 8 && <span className="help">{8 - next.length} more characters needed.</span>}
        </div>
        <div className="field">
          <label htmlFor="pw-repeat">Repeat the new password</label>
          <input id="pw-repeat" className="input" type="password" autoComplete="new-password" value={repeat} aria-invalid={mismatch} onChange={(e) => (setRepeat(e.target.value), setError(null))} />
          {mismatch && <span className="error">The two new passwords are not the same.</span>}
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
