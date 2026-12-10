import { shiftAt, SHIFT_LABEL, formatTime } from "../../../shared/time";
import { isClinical, useSession, useWard } from "../lib/context";
import { useLiveConnected, useNow } from "../lib/live";
import { setPref, usePref } from "../lib/prefs";
import { navigate } from "../lib/router";
import { useSyncExternalStore } from "react";
import { audioReady, playAlarm, subscribeAudio, unlockAudio } from "../lib/sound";
import { Icon } from "../ui/Icon";
import { Switch, useToast } from "../ui/kit";

export function TopBar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const { user, meta } = useSession();
  const { ward } = useWard();
  const now = useNow();
  const showReq = usePref("showReq");
  const sound = usePref("sound");
  const audioOk = useSyncExternalStore(subscribeAudio, audioReady);
  const connected = useLiveConnected();
  const toast = useToast();
  const clinical = isClinical(user.role);
  const open = ward?.data?.openAlarms ?? [];
  const urgent = open.some((a) => !a.acknowledgedAt);

  return (
    <header className="topbar">
      <button className="icon-btn menu-btn" onClick={onMenu} aria-label="Open navigation">
        <Icon name="menu" />
      </button>
      <button className="search-trigger" onClick={onSearch} aria-label="Search patient, bed or page">
        <Icon name="search" size={18} />
        <span>{clinical ? "Search patient or bed" : "Search page"}</span>
        <kbd>Ctrl K</kbd>
      </button>
      <div className="spacer" />
      {!connected && (
        <span className="offline" title="Live updates are reconnecting; the page refreshes every 5 seconds meanwhile.">
          <Icon name="wifiOff" size={16} /> Reconnecting
        </span>
      )}
      <Switch checked={showReq} onChange={(v) => setPref("showReq", v)} label="Requirement IDs" title="Show the requirement ID (for example C2-F2) next to each function" />
      <span className="divider" />
      {(() => {
        const shift = shiftAt(now);
        return (
          <span className="shift-label" title={`${SHIFT_LABEL[shift.name]}, ${formatTime(shift.start)} to ${formatTime(shift.end)}`}>
            {SHIFT_LABEL[shift.name]}<span className="shift-hours">, {formatTime(shift.start)} to {formatTime(shift.end)}</span>
          </span>
        );
      })()}
      <span className={`clock num${meta.demo ? " demo" : ""}`} title={meta.demo ? "Story clock of the demo" : "Ward time"}>
        {formatTime(now)}
      </span>
      {clinical && (
        <>
          <button
            className={`icon-btn${sound ? " on" : ""}`}
            aria-label={sound ? "Alarm sound on" : "Alarm sound off"}
            title={sound ? (audioOk ? "Alarm sound on" : "Alarm sound on: click anywhere on the page to allow sound") : "Alarm sound off"}
            onClick={() => {
              if (!sound) {
                unlockAudio();
                setTimeout(() => playAlarm("medium"), 50); // a test tone, so the nurse knows the volume is up
              }
              setPref("sound", !sound);
              toast({
                title: sound ? "Alarm sound off" : "Alarm sound on",
                text: sound ? "This device stays silent when an alarm is raised." : "New alarms play a tone on this device, repeated every 30 s until acknowledged.",
                kind: "info",
              });
            }}
          >
            <Icon name={sound ? "volume" : "volumeOff"} />
            {sound && !audioOk && <span className="dot" title="Click anywhere to allow sound" />}
          </button>
          <button className="icon-btn" aria-label={`${open.length} open alarms`} title={`${open.length} open alarms`} onClick={() => navigate(user.role === "doctor" ? "/escalations" : "/alarms")}>
            <Icon name="bell" />
            {urgent && <span className="dot" />}
          </button>
        </>
      )}
    </header>
  );
}
