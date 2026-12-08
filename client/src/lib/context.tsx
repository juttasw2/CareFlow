import { createContext, useContext, type ReactNode } from "react";
import { CLINICAL } from "../../../shared/access";
import type { MetaDto, Role, ShiftStatusDto, UserDto, WardDto } from "../../../shared/types";
import { useResource, type Resource } from "./live";

export interface AppSession {
  user: UserDto;
  meta: MetaDto;
  startPage: string;
  signOut: () => void;
}

export const SessionContext = createContext<AppSession | null>(null);

export function useSession(): AppSession {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession outside of the signed-in app");
  return s;
}

export const isNurse = (r: Role) => r === "nurse" || r === "head_nurse";
export const isClinical = (r: Role) => CLINICAL.includes(r);

interface WardState {
  ward: Resource<WardDto> | null;
  shifts: Resource<ShiftStatusDto> | null;
}

const WardContext = createContext<WardState>({ ward: null, shifts: null });

/**
 * Ward data shared by the shell (alarm badge, search, doctor on duty) and the pages. Loaded in the
 * background; the ward overview reloads it as a view when it opens, so only real views are logged (C4-F4).
 */
export function WardProvider({ role, children }: { role: Role; children: ReactNode }) {
  const clinical = isClinical(role);
  const ward = useResource<WardDto>(clinical ? "/ward" : null, ["ward", "readings", "alarms", "shift"], { background: true });
  const shifts = useResource<ShiftStatusDto>(clinical ? "/shifts" : null, ["shift"], { background: true });
  return <WardContext.Provider value={{ ward: clinical ? ward : null, shifts: clinical ? shifts : null }}>{children}</WardContext.Provider>;
}

export const useWard = () => useContext(WardContext);
