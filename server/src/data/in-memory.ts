import type { Id } from "../model/domain";
import type { AppendOnlyLog, Collection, DataAccess } from "./data-access";

/** Generic in-memory collection. Returns copies so callers cannot mutate stored state by accident. */
export class InMemoryCollection<T extends { id: Id }> implements Collection<T> {
  private readonly items = new Map<Id, T>();

  get(id: Id): T | undefined {
    const item = this.items.get(id);
    return item ? structuredClone(item) : undefined;
  }

  all(): T[] {
    return [...this.items.values()].map((i) => structuredClone(i));
  }

  find(predicate: (item: T) => boolean): T[] {
    // Filter first, then copy only the matches (keeps large collections such as observations fast, NF-P2).
    const result: T[] = [];
    for (const item of this.items.values()) if (predicate(item)) result.push(structuredClone(item));
    return result;
  }

  insert(item: T): T {
    if (this.items.has(item.id)) throw new Error(`Duplicate id ${item.id}`);
    this.items.set(item.id, structuredClone(item));
    return item;
  }

  update(item: T): T {
    if (!this.items.has(item.id)) throw new Error(`Unknown id ${item.id}`);
    this.items.set(item.id, structuredClone(item));
    return item;
  }
}

export class InMemoryAppendOnlyLog<T> implements AppendOnlyLog<T> {
  private readonly entries: T[] = [];

  append(entry: T): T {
    this.entries.push(Object.freeze(structuredClone(entry)));
    return entry;
  }

  all(): readonly T[] {
    return this.entries;
  }

  last(): T | undefined {
    return this.entries.at(-1);
  }
}

export function createInMemoryDataAccess(): DataAccess {
  return {
    users: new InMemoryCollection(),
    departments: new InMemoryCollection(),
    wards: new InMemoryCollection(),
    beds: new InMemoryCollection(),
    patients: new InMemoryCollection(),
    cases: new InMemoryCollection(),
    notes: new InMemoryCollection(),
    orders: new InMemoryCollection(),
    slots: new InMemoryCollection(),
    appointments: new InMemoryCollection(),
    operatingRooms: new InMemoryCollection(),
    operations: new InMemoryCollection(),
    devices: new InMemoryCollection(),
    pairings: new InMemoryCollection(),
    observations: new InMemoryCollection(),
    thresholds: new InMemoryCollection(),
    alarms: new InMemoryCollection(),
    transfers: new InMemoryCollection(),
    consents: new InMemoryCollection(),
    emergencyAccess: new InMemoryCollection(),
    notifications: new InMemoryCollection(),
    audit: new InMemoryAppendOnlyLog(),
  };
}
