import { useState } from "react";
import { formatTime } from "../../../shared/time";
import type { AlarmDto } from "../../../shared/types";
import { errorText, post } from "../lib/api";
import { useWard } from "../lib/context";
import { triggerText } from "../lib/format";
import { Icon } from "./Icon";
import { Modal, PriorityPill, Req, useToast } from "./kit";

const MAX_NOTE = 1000;
const SUGGESTIONS = ["Doctor informed and patient reviewed.", "Supplemental oxygen started.", "Measurement repeated, value confirmed.", "Probe repositioned, artefact."];

/** Acknowledge (C2-F3) and close with a note (C2-F5), shared by the ward, alarm and patient screens. */
export function useAlarmActions(onDone?: () => void) {
  const toast = useToast();
  const { ward } = useWard();
  const [closing, setClosing] = useState<AlarmDto | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const acknowledge = async (a: AlarmDto) => {
    setBusy(a.id);
    try {
      await post(`/alarms/${a.id}/acknowledge`);
      toast({
        title: `Alarm acknowledged, bed ${a.bed}`,
        text: a.escalatedAt ? "The doctor stays informed." : "The 10-minute escalation is stopped.",
        kind: "success",
      });
      void ward?.refresh();
      onDone?.();
    } catch (err) {
      toast({ title: "Could not acknowledge", text: errorText(err), kind: "error" });
      void ward?.refresh();
    } finally {
      setBusy(null);
    }
  };

  const dialog = closing ? (
    <CloseAlarmModal
      alarm={closing}
      onCancel={() => setClosing(null)}
      onClosed={() => {
        setClosing(null);
        toast({ title: `Alarm closed, bed ${closing.bed}`, text: "The note is saved in the alarm history and the handover.", kind: "success" });
        void ward?.refresh();
        onDone?.();
      }}
    />
  ) : null;

  return { acknowledge, close: setClosing, dialog, busy };
}

function CloseAlarmModal({ alarm, onCancel, onClosed }: { alarm: AlarmDto; onCancel: () => void; onClosed: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const trimmed = note.trim();

  const submit = async () => {
    if (!trimmed) {
      setError("A closing note is required: what was done for the patient?");
      return;
    }
    setBusy(true);
    try {
      await post(`/alarms/${alarm.id}/close`, { note: trimmed });
      onClosed();
    } catch (err) {
      setError(errorText(err));
      toast({ title: "Could not close the alarm", text: errorText(err), kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={
        <span className="row">
          Close alarm, bed {alarm.bed} <Req ids="C2-F5" />
        </span>
      }
      description={`${alarm.patientName} · ${triggerText(alarm)}`}
      icon="checkCircle"
      onClose={onCancel}
      footer={
        <>
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit} disabled={busy || !trimmed || note.length > MAX_NOTE}>
            {busy ? "Closing…" : "Close alarm"}
          </button>
        </>
      }
    >
      <div className="row wrap small muted">
        <PriorityPill priority={alarm.priority} />
        <span>{alarm.triggerSummary}</span>
        {alarm.acknowledgedAt && <span>· acknowledged {formatTime(alarm.acknowledgedAt)} by {alarm.acknowledgedBy}</span>}
      </div>
      <div className="field">
        <label htmlFor="close-note">What was done? (required)</label>
        <textarea
          id="close-note"
          className="input"
          rows={4}
          value={note}
          aria-invalid={!!error}
          onChange={(e) => (setNote(e.target.value), setError(null))}
          placeholder="For example: Dr. Weber reviewed, 2 l/min oxygen started, SpO₂ back to 95."
        />
        <div className="row between">
          {error ? <span className="error">{error}</span> : <span className="help">The note goes into the alarm history and the handover summary.</span>}
          <span className={`counter${note.length > MAX_NOTE ? " over" : ""}`}>
            {note.length}/{MAX_NOTE}
          </span>
        </div>
        <div className="choice-row">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="btn xs" onClick={() => setNote((n) => (n ? `${n.trimEnd()} ${s}` : s))}>
              <Icon name="plus" size={12} />
              {s}
            </button>
          ))}
        </div>
      </div>
      <p className="small muted">
        If the score stays at or above the alarm threshold, CareFlow raises a new alarm only when the score gets worse, or after it went below
        the threshold first.
      </p>
    </Modal>
  );
}
