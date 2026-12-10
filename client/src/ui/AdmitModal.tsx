import { useEffect, useState } from "react";
import { CONSCIOUSNESS_LABEL, type Consciousness } from "../../../shared/news2";
import type { FreeMonitorDto } from "../../../shared/types";
import { api, errorText, post } from "../lib/api";
import { useSession, useWard } from "../lib/context";
import { Icon } from "./Icon";
import { Modal, Req, useToast } from "./kit";

const ACVPU: Consciousness[] = ["alert", "confusion", "voice", "pain", "unresponsive"];

/** Scenario S1 data: Paul Rochat, bed 7, monitor MON-07 (A1 section 2.4). */
const PAUL = { patientNumber: "2041873", familyName: "ROCHAT", givenName: "Paul", dateOfBirth: "1954-03-14", bed: 7, monitor: "MON-07" };

/** C1-F2 Admit patient and assign monitor, with the first manual observation (C1-F4). */
export function AdmitModal({ freeBeds, bed, onClose }: { freeBeds: number[]; bed: number | null; onClose: () => void }) {
  const { meta } = useSession();
  const { ward } = useWard();
  const toast = useToast();
  const [monitors, setMonitors] = useState<FreeMonitorDto[] | null>(null);
  const [form, setForm] = useState({
    bed: bed ?? freeBeds[0] ?? 1,
    patientNumber: "",
    familyName: "",
    givenName: "",
    dateOfBirth: "",
    pregnant: false,
    monitorId: "",
    consciousness: "alert" as Consciousness,
    supplementalOxygen: false,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<FreeMonitorDto[]>("/monitors/free")
      .then((m) => {
        setMonitors(m);
        setForm((f) => ({ ...f, monitorId: f.monitorId || (m.find((x) => x.serialNumber === `MON-${String(f.bed).padStart(2, "0")}`) ?? m[0])?.id || "" }));
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setError(null);
  };

  const usePaul = () => {
    const mon = monitors?.find((m) => m.serialNumber === PAUL.monitor);
    setForm((f) => ({
      ...f,
      ...PAUL,
      bed: freeBeds.includes(PAUL.bed) ? PAUL.bed : f.bed,
      monitorId: mon?.id ?? f.monitorId,
      pregnant: false,
      consciousness: "alert",
      supplementalOxygen: false,
    }));
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await post("/admissions", { ...form, bed: Number(form.bed) });
      const mon = monitors?.find((m) => m.id === form.monitorId)?.serialNumber;
      toast({
        title: `${form.familyName.toUpperCase()}, ${form.givenName} admitted to bed ${form.bed}`,
        text: form.pregnant
          ? `Monitor ${mon} assigned. NEWS2 is not calculated during pregnancy; the vital signs are shown.`
          : `Monitor ${mon} assigned. NEWS2 appears with the first readings.`,
        kind: "success",
      });
      void ward?.refresh();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const ready = form.patientNumber && form.familyName && form.givenName && form.dateOfBirth && form.monitorId;
  return (
    <Modal
      wide
      icon="userPlus"
      title={
        <span className="row">
          Admit patient <Req ids={["C1-F2", "C1-F4"]} />
        </span>
      }
      description="Identity, bed and monitor. CareFlow stores no diagnosis, insurance or contact data."
      onClose={onClose}
      footer={
        <>
          {meta.demo && (
            <button className="btn ghost left" onClick={usePaul} disabled={!monitors}>
              <Icon name="play" size={14} /> Use scenario S1 data
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit} disabled={busy || !ready}>
            {busy ? "Admitting…" : "Admit and start monitoring"}
          </button>
        </>
      }
    >
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="adm-number">Patient number</label>
          <input id="adm-number" className="input num" inputMode="numeric" value={form.patientNumber} onChange={(e) => set("patientNumber", e.target.value.replace(/\D/g, ""))} placeholder="e.g. 2041873" aria-describedby="adm-number-help" />
          <span className="help" id="adm-number-help">Digits only, 4 to 12 (letters are left out).</span>
        </div>
        <div className="field">
          <label htmlFor="adm-dob">Date of birth</label>
          <input id="adm-dob" className="input" type="date" value={form.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} max={new Date().toISOString().slice(0, 10)} />
        </div>
        <div className="field">
          <label htmlFor="adm-family">Family name</label>
          <input id="adm-family" className="input" value={form.familyName} onChange={(e) => set("familyName", e.target.value)} autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="adm-given">Given name</label>
          <input id="adm-given" className="input" value={form.givenName} onChange={(e) => set("givenName", e.target.value)} autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="adm-bed">Bed</label>
          <select id="adm-bed" className="input" value={form.bed} onChange={(e) => set("bed", Number(e.target.value))}>
            {freeBeds.map((b) => (
              <option key={b} value={b}>
                Bed {b}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="adm-monitor">Monitor</label>
          <select id="adm-monitor" className="input" value={form.monitorId} onChange={(e) => set("monitorId", e.target.value)} disabled={!monitors}>
            {!monitors && <option>Loading…</option>}
            {monitors?.length === 0 && <option value="">No free monitor</option>}
            {monitors?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.serialNumber} · {m.type}
              </option>
            ))}
          </select>
          <span className="help">Only free, active monitors are listed.</span>
        </div>
        <div className="field wide">
          <span className="label">Pregnant</span>
          <div className="choice-row">
            {[false, true].map((v) => (
              <label key={String(v)} className={`choice${form.pregnant === v ? " on" : ""}`}>
                <input type="radio" name="pregnant" checked={form.pregnant === v} onChange={() => set("pregnant", v)} />
                {v ? "Yes" : "No"}
              </label>
            ))}
          </div>
          {form.pregnant && <span className="help">NEWS2 is not used during pregnancy; the tile shows the vital signs without a score.</span>}
        </div>
        <div className="field wide">
          <span className="label">
            First observation: consciousness (ACVPU) <Req ids="C1-F4" />
          </span>
          <div className="choice-row">
            {ACVPU.map((c) => (
              <label key={c} className={`choice${form.consciousness === c ? " on" : ""}`}>
                <input type="radio" name="acvpu" checked={form.consciousness === c} onChange={() => set("consciousness", c)} />
                {CONSCIOUSNESS_LABEL[c]}
                <span className="pts">{c === "alert" ? 0 : 3}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="field wide">
          <span className="label">Breathing</span>
          <div className="choice-row">
            {[false, true].map((v) => (
              <label key={String(v)} className={`choice${form.supplementalOxygen === v ? " on" : ""}`}>
                <input type="radio" name="oxygen" checked={form.supplementalOxygen === v} onChange={() => set("supplementalOxygen", v)} />
                {v ? "Supplemental oxygen" : "Room air"}
                <span className="pts">{v ? 2 : 0}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
