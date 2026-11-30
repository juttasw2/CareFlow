import type { Id, Notification, Role } from "../model/domain";
import type { ServiceContext } from "./context";

/**
 * C3-F3 Notify users. The prototype delivers in-app notifications only;
 * e-mail and SMS channels are deferred (see specs/traceability.md).
 */
export class NotificationService {
  constructor(private readonly ctx: ServiceContext) {}

  notify(userId: Id, title: string, body: string): Notification {
    return this.ctx.db.notifications.insert({
      id: this.ctx.newId(), userId, channel: "in-app", title, body,
      createdAt: this.ctx.now().toISOString(), read: false,
    });
  }

  /** Notifies the user account that belongs to a patient (if the patient has portal access). */
  notifyPatient(patientId: Id, title: string, body: string): void {
    for (const u of this.ctx.db.users.find((u) => u.patientId === patientId)) this.notify(u.id, title, body);
  }

  notifyDepartment(departmentId: Id, roles: Role[], title: string, body: string): Id[] {
    const users = this.ctx.db.users.find((u) => roles.includes(u.role) && u.departmentIds.includes(departmentId));
    for (const u of users) this.notify(u.id, title, body);
    return users.map((u) => u.id);
  }

  listFor(userId: Id): Notification[] {
    return this.ctx.db.notifications
      .find((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  markRead(userId: Id, id: Id): void {
    const n = this.ctx.db.notifications.get(id);
    if (n && n.userId === userId) this.ctx.db.notifications.update({ ...n, read: true });
  }
}
