import { useState } from "react";
import { formatTime, SHIFT_LABEL, shiftLabel } from "../../../shared/time";
import type { CheckInDto } from "../../../shared/types";
import { errorText, post } from "../lib/api";
import { useSession, useWard } from "../lib/context";
import { useNow } from "../lib/live";
import { Icon } from "./Icon";
import { Req, useToast } from "./kit";

/**
 * Shift check-in: doctors so that escalations reach the doctor on duty (C2-F4), nurses so that the
 * handover knows the outgoing and the incoming nurse (C3-F2, C3-F3). Shown until the user is checked in.
 */
export function CheckInBanner({ purpose }: { purpose: "ward" | "handover" | "escalations" }) {
  const { user } = useSession();
  const { shifts, ward } = useWard();
  const now = useNow(15_000);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const s = shifts?.data;
  if (!s) return null;
  const inCurrent = s.myCheckIns.includes(s.current.key);
  const inNext = s.myCheckIns.includes(s.next.key);
  const nextOpen = now.getTime() >= new Date(s.nextCheckInOpensAt).getTime();
  if (inCurrent && (inNext || !nextOpen || purpose !== "handover")) return null;
  if (inNext && !inCurrent) return null;

  const checkIn = async (which: "current" | "next") => {
    setBusy(true);
    try {
      const c = await post<CheckInDto>("/shifts/check-in", { which });
      const shift = which === "next" ? s.next : s.current;
      toast({ title: `Checked in for the ${SHIFT_LABEL[shift.name].toLowerCase()}`, text: `${c.name}, ${formatTime(c.checkedInAt)}.`, kind: "success" });
      await Promise.all([shifts.refresh(), ward?.refresh()]);
    } catch (err) {
      toast({ title: "Check-in failed", text: errorText(err), kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const why =
    user.role === "doctor"
      ? "Escalated alarms go to the doctor who checked in for the shift."
      : purpose === "handover"
        ? "The outgoing nurse adds remarks, the incoming nurse confirms the takeover. CareFlow knows who is who from the check-in."
        : "Check in so the handover and the ward report know who was on duty.";

  if (inCurrent && nextOpen && !inNext && purpose === "handover") {
    return (
      <div className="banner blue">
        <span className="icon">
          <Icon name="userCheck" size={18} />
        </span>
        <div className="body">
          <b>Staying for the {SHIFT_LABEL[s.next.name].toLowerCase()}?</b>
          <p>You are checked in for the {SHIFT_LABEL[s.current.name].toLowerCase()}. Check in for the next shift only if you work it too.</p>
        </div>
        <div className="btns">
          <button className="btn sm" disabled={busy} onClick={() => checkIn("next")}>
            Check in for {SHIFT_LABEL[s.next.name].toLowerCase()}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="banner blue">
      <span className="icon">
        <Icon name="userCheck" size={18} />
      </span>
      <div className="body">
        <b>
          You are not checked in for this shift <Req ids={user.role === "doctor" ? "C2-F4" : "C3-F3"} />
        </b>
        <p>{why}</p>
      </div>
      <div className="btns">
        {!inCurrent && (
          <button className={`btn sm${nextOpen ? "" : " primary"}`} disabled={busy} onClick={() => checkIn("current")} title={shiftLabel(s.current)}>
            Check in for {SHIFT_LABEL[s.current.name].toLowerCase()}
          </button>
        )}
        {nextOpen && !inNext && (
          <button className="btn sm primary" disabled={busy} onClick={() => checkIn("next")} title={shiftLabel(s.next)}>
            Check in for {SHIFT_LABEL[s.next.name].toLowerCase()} ({formatTime(s.next.start)})
          </button>
        )}
      </div>
    </div>
  );
}
