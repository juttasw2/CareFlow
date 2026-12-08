/**
 * C4-F2 Role-based access: which roles may open which page. The server answers page requests
 * of other roles with HTTP 403, the client hides the navigation and shows "Access denied".
 */
import type { Role } from "./types";

export const NURSES: Role[] = ["nurse", "head_nurse"];
export const CLINICAL: Role[] = ["nurse", "head_nurse", "doctor"];
export const ALL_ROLES: Role[] = ["nurse", "head_nurse", "doctor", "admin"];

export const PAGE_ROLES: { prefix: string; roles: Role[] }[] = [
  { prefix: "/ward", roles: CLINICAL },
  { prefix: "/patients", roles: CLINICAL },
  { prefix: "/alarms", roles: CLINICAL },
  { prefix: "/escalations", roles: ["doctor"] },
  { prefix: "/handover", roles: NURSES },
  { prefix: "/report", roles: ["head_nurse"] },
  { prefix: "/admin", roles: ["admin"] },
  { prefix: "/requirements", roles: ALL_ROLES },
];

export function pageAllowed(path: string, role: Role): boolean {
  const rule = PAGE_ROLES.find((r) => path === r.prefix || path.startsWith(r.prefix + "/"));
  return !rule || rule.roles.includes(role);
}

/** First page after sign-in for each role (C4-F1). */
export const START_PAGE: Record<Role, string> = {
  nurse: "/ward",
  head_nurse: "/ward",
  doctor: "/escalations",
  admin: "/admin/users",
};
