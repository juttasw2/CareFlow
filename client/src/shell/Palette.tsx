import { useMemo, useState, type KeyboardEvent } from "react";
import { pageAllowed } from "../../../shared/access";
import { isNurse, useSession, useWard } from "../lib/context";
import { navigate } from "../lib/router";
import { Icon, type IconName } from "../ui/Icon";
import { ScoreBox } from "../ui/kit";
import type { ScoreDto } from "../../../shared/types";

interface Entry {
  group: "Patients" | "Pages" | "Actions";
  label: string;
  meta?: string;
  icon?: IconName;
  score?: ScoreDto | null;
  keywords: string;
  go: () => void;
}

const PAGES: { to: string; label: string; icon: IconName }[] = [
  { to: "/ward", label: "Ward overview", icon: "grid" },
  { to: "/escalations", label: "Escalations", icon: "phone" },
  { to: "/patients", label: "Patients", icon: "users" },
  { to: "/alarms", label: "Alarms", icon: "bell" },
  { to: "/handover", label: "Handover", icon: "clipboard" },
  { to: "/report", label: "Ward report", icon: "file" },
  { to: "/admin/users", label: "User accounts", icon: "users" },
  { to: "/admin/monitors", label: "Monitors", icon: "monitor" },
  { to: "/admin/access-log", label: "Access log", icon: "shield" },
  { to: "/requirements", label: "Requirements and traceability", icon: "book" },
];

/** Ctrl K: find a patient by name or bed, or jump to a page. */
export function Palette({ onClose }: { onClose: () => void }) {
  const { user } = useSession();
  const { ward } = useWard();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    for (const t of ward?.data?.tiles ?? []) {
      out.push({
        group: "Patients", label: `Bed ${t.bed} · ${t.patient.displayName}`, meta: `${t.patient.age} y`, score: t.score,
        keywords: `bed ${t.bed} ${t.bed} ${t.patient.familyName} ${t.patient.givenName}`.toLowerCase(),
        go: () => navigate(`/patients/${t.admissionId}`),
      });
    }
    if (isNurse(user.role)) {
      out.push({ group: "Actions", label: "Admit patient", icon: "plus", keywords: "admit patient new bed monitor", go: () => navigate("/ward?admit=1") });
    }
    for (const p of PAGES) if (pageAllowed(p.to, user.role)) out.push({ group: "Pages", label: p.label, icon: p.icon, keywords: p.label.toLowerCase(), go: () => navigate(p.to) });
    return out;
  }, [ward?.data, user.role]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = entries.filter((e) => words.every((w) => e.keywords.includes(w) || e.label.toLowerCase().includes(w)));
  const exactBed = words.length === 1 && /^\d+$/.test(words[0]) ? results.findIndex((e) => e.keywords.startsWith(`bed ${words[0]} `)) : -1;
  const ordered = exactBed > 0 ? [results[exactBed], ...results.filter((_, i) => i !== exactBed)] : results;
  const current = Math.min(sel, Math.max(ordered.length - 1, 0));

  const choose = (e: Entry | undefined) => {
    if (!e) return;
    onClose();
    e.go();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(s + 1, ordered.length - 1)));
    else if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)));
    else if (e.key === "Enter") (e.preventDefault(), choose(ordered[current]));
    else if (e.key === "Escape") onClose();
  };

  let lastGroup = "";
  return (
    <div className="backdrop top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Search">
        <div className="search">
          <Icon name="search" />
          <input
            autoFocus
            value={q}
            placeholder={ward ? "Search patient, bed number or page" : "Search page"}
            onChange={(e) => (setQ(e.target.value), setSel(0))}
            onKeyDown={onKey}
            aria-label="Search"
          />
          <kbd>Esc</kbd>
        </div>
        <ul role="listbox">
          {ordered.length === 0 && <li className="group">No results</li>}
          {ordered.map((e, i) => {
            const head = e.group !== lastGroup ? <li className="group" key={`g-${e.group}`}>{e.group}</li> : null;
            lastGroup = e.group;
            return [
              head,
              <li key={e.label}>
                <button className={i === current ? "sel" : ""} onMouseEnter={() => setSel(i)} onClick={() => choose(e)} role="option" aria-selected={i === current}>
                  {e.group === "Patients" ? <ScoreBox score={e.score} size="sm" /> : <Icon name={e.icon ?? "arrowRight"} size={18} />}
                  <span>{e.label}</span>
                  {e.meta && <span className="meta">{e.meta}</span>}
                </button>
              </li>,
            ];
          })}
        </ul>
        <div className="foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> to move
          </span>
          <span>
            <kbd>Enter</kbd> to open
          </span>
        </div>
      </div>
    </div>
  );
}
