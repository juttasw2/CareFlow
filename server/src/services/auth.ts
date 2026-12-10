import bcrypt from "bcryptjs";
import type { Role, UserDto } from "../../../shared/types";
import { DomainError, type Actor, type User } from "../model";
import { addMs, MINUTE, type ServiceContext } from "./context";
import { userDto } from "./dto";

/** bcrypt cost factor (C5-NF1: at least 10). */
export const BCRYPT_COST = 10;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;
/** Generic message: never reveals whether the user name or the password was wrong (C4-F1). */
export const SIGN_IN_FAILED = "The user name or password is not correct.";
export const SIGN_IN_LOCKED = "Sign-in is blocked for 15 minutes after 5 failed attempts.";

const ROLES: Role[] = ["nurse", "head_nurse", "doctor", "admin"];

/** Hashes are cached per user and password so that seeding the demo stays fast; every user still has their own salt. */
const hashCache = new Map<string, string>();
export function hashPassword(password: string, cacheKey?: string): string {
  if (cacheKey) {
    const k = `${cacheKey}\u0000${password}`;
    let h = hashCache.get(k);
    if (!h) {
      h = bcrypt.hashSync(password, BCRYPT_COST);
      hashCache.set(k, h);
    }
    return h;
  }
  return bcrypt.hashSync(password, BCRYPT_COST);
}

// A fixed hash to compare against when the user does not exist, so the response time does not reveal it.
let dummyHash: string | undefined;

export interface UserInput {
  username?: string;
  displayName?: string;
  role?: string;
  password?: string;
  active?: boolean;
}

/** C4-F1 Sign in and C4-F3 Manage user accounts. */
export class AuthService {
  constructor(private readonly ctx: ServiceContext) {}

  /** Checks user name and password with the lockout rule; returns the user or throws 401/423. */
  signIn(usernameRaw: string, password: string): User {
    const username = usernameRaw.trim().toLowerCase();
    const now = this.ctx.clock.now();
    const attempts = this.ctx.store.loginAttempts.get(username);
    if (attempts?.locked_until && new Date(attempts.locked_until) > now) {
      throw AuthService.locked(attempts.locked_until, now);
    }
    const user = this.ctx.store.users.byUsername(username);
    dummyHash ??= bcrypt.hashSync("not-a-password", BCRYPT_COST);
    const ok = bcrypt.compareSync(password, user?.passwordHash ?? dummyHash) && !!user && user.active;
    if (!ok) {
      const windowStart = attempts && new Date(attempts.first_failure_at).getTime() > now.getTime() - LOCK_MINUTES * MINUTE && !attempts.locked_until
        ? attempts.first_failure_at : now.toISOString();
      const failures = windowStart === attempts?.first_failure_at ? attempts.failures + 1 : 1;
      const locked = failures >= MAX_FAILED_ATTEMPTS ? addMs(now, LOCK_MINUTES * MINUTE) : null;
      this.ctx.store.loginAttempts.save(username, failures, windowStart, locked);
      // The fifth failure locks the account at once, so the sign-in page can say so and disable the button.
      if (locked) throw AuthService.locked(locked, now);
      throw new DomainError(401, SIGN_IN_FAILED, "invalid", { attemptsLeft: MAX_FAILED_ATTEMPTS - failures });
    }
    this.ctx.store.loginAttempts.clear(username);
    return user!;
  }

  /** 423 with the seconds until the lock ends, so the sign-in page can count down (C4-F1). */
  private static locked(lockedUntil: string, now: Date): DomainError {
    const retryAfterSeconds = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - now.getTime()) / 1000));
    return new DomainError(423, SIGN_IN_LOCKED, "locked", { retryAfterSeconds });
  }

  /** Every user changes their own password; the current password is required (C4-F3, C5-NF1). */
  changeOwnPassword(actor: Actor, current: string, next: string): void {
    const user = this.ctx.store.users.byId(actor.id);
    if (!user || !user.active) throw new DomainError(401, "Please sign in.", "signed-out");
    if (!bcrypt.compareSync(current ?? "", user.passwordHash)) throw new DomainError(422, "The current password is not correct.", "wrong-password");
    if (typeof next !== "string" || next.length < 8) throw new DomainError(422, "The new password needs at least 8 characters.");
    if (next === current) throw new DomainError(422, "Choose a new password that differs from the current one.");
    this.ctx.store.users.update({ ...user, passwordHash: hashPassword(next) });
  }

  actor(user: User): Actor {
    return { id: user.id, role: user.role, displayName: user.displayName };
  }

  list(): UserDto[] {
    return this.ctx.store.users.all().map(userDto);
  }

  create(input: UserInput): UserDto {
    const username = (input.username ?? "").trim().toLowerCase();
    const displayName = (input.displayName ?? "").trim();
    if (!/^[a-z][a-z0-9._-]{2,39}$/.test(username)) throw new DomainError(422, "User name: 3 to 40 lower-case letters, digits, dots or dashes, starting with a letter.");
    if (!displayName) throw new DomainError(422, "Enter the full name.");
    const role = this.role(input.role);
    const password = input.password ?? "";
    if (password.length < 8) throw new DomainError(422, "The initial password needs at least 8 characters.");
    if (this.ctx.store.users.byUsername(username)) throw new DomainError(409, "This user name is already taken.");
    const user: User = {
      id: this.ctx.newId(), username, displayName, role, passwordHash: hashPassword(password), active: true,
      createdAt: this.ctx.clock.now().toISOString(),
    };
    this.ctx.store.users.insert(user);
    return userDto(user);
  }

  /** Edit name and role, (de)activate, or set a new password. Deactivated users keep all their entries (C4-F3). */
  update(actor: Actor, id: string, input: UserInput): UserDto {
    const user = this.ctx.store.users.byId(id);
    if (!user) throw new DomainError(404, "User not found.");
    if (input.active === false && id === actor.id) throw new DomainError(409, "You cannot deactivate your own account.");
    if (input.role !== undefined && id === actor.id && input.role !== user.role) throw new DomainError(409, "You cannot change your own role.");
    const next: User = { ...user };
    if (input.displayName !== undefined) {
      if (!input.displayName.trim()) throw new DomainError(422, "Enter the full name.");
      next.displayName = input.displayName.trim();
    }
    if (input.role !== undefined) next.role = this.role(input.role);
    if (input.active !== undefined) next.active = !!input.active;
    if (input.password !== undefined && input.password !== "") {
      if (input.password.length < 8) throw new DomainError(422, "The password needs at least 8 characters.");
      next.passwordHash = hashPassword(input.password);
    }
    this.ctx.store.users.update(next);
    this.ctx.events.emit("accountChanged", id);
    return userDto(next);
  }

  private role(r: string | undefined): Role {
    if (!r || !ROLES.includes(r as Role)) throw new DomainError(422, "Choose a role: nurse, head nurse, doctor or administrator.");
    return r as Role;
  }
}
