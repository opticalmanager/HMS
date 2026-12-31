import { mergeThreeWay, sameValue, type MergeConflict } from "@/lib/drafts/three-way-merge";

/** What the server last confirmed. Edits are compared with it to find out what changed. */
export interface ServerCopy<T> {
  data: T;
  updatedAt: string;
  id?: string;
  /** Finalized, so nothing can be saved into it any more. */
  locked?: boolean;
}

export interface Draft<T> {
  data: T;
  dirty: boolean;
  base: ServerCopy<T> | null;
  /** When the person last typed. Decides when a draft has no known starting point. */
  editedAt?: string;
}

export type SendResult<T> =
  | { kind: "saved"; copy: ServerCopy<T> }
  | { kind: "conflict"; copy: ServerCopy<T> }
  /** Sending the same thing again would not help. Waits for the next edit. */
  | { kind: "refused"; message: string }
  /** No answer. Tried again later. */
  | { kind: "offline" };

export type SyncStatus = "idle" | "waiting" | "saving" | "saved" | "offline" | "refused";

export interface SyncEvent {
  key: string;
  status: SyncStatus;
  /** The draft itself changed, because someone else's edit came in. */
  dataChanged: boolean;
  /** Fields that both sides changed. The value typed here was kept. */
  conflicts: MergeConflict[];
  /** Edits that could not be kept, because the record was finalized meanwhile. */
  lost: MergeConflict[];
  message?: string;
}

export interface DraftSyncOptions<T> {
  read(key: string): Draft<T> | null;
  write(key: string, draft: Draft<T>): void;
  send(
    key: string,
    draft: Draft<T>,
    options: { autosave: boolean; closing: boolean }
  ): Promise<SendResult<T>>;
  /** Milliseconds without typing before a save. */
  pauseMs?: number;
  /** Longest time that steady typing can hold a save back. */
  longestMs?: number;
  retryMs?: number[];
}

const MAX_ROUNDS = 5;

/**
 * Saves drafts to the server while someone types, and joins the edits of two computers. The
 * browser copy is written first, by the page, so a lost connection never loses anything.
 */
export class DraftSync<T> {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly firstEdit = new Map<string, number>();
  private readonly running = new Map<string, Promise<boolean>>();
  private readonly failures = new Map<string, number>();
  private readonly states = new Map<string, { status: SyncStatus; message?: string }>();
  private readonly listeners = new Set<(event: SyncEvent) => void>();

  constructor(private readonly options: DraftSyncOptions<T>) {}

  subscribe(listener: (event: SyncEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  status(key: string): { status: SyncStatus; message?: string } {
    return this.states.get(key) ?? { status: "idle" };
  }

  /** Call after each edit has been written to the browser copy. */
  edited(key: string): void {
    this.failures.delete(key);
    const now = Date.now();
    if (!this.firstEdit.has(key)) this.firstEdit.set(key, now);
    const { pauseMs = 3_000, longestMs = 15_000 } = this.options;
    const held = now - (this.firstEdit.get(key) ?? now);
    this.schedule(key, Math.max(0, Math.min(pauseMs, longestMs - held)));
    if (this.status(key).status !== "saving") this.emit(key, "waiting");
  }

  /** Sends what is waiting now, for example when the person leaves the page. */
  async flush(closing = false): Promise<void> {
    await Promise.all([...this.timers.keys()].map((key) => this.run(key, { autosave: true, closing })));
  }

  /** Saves at once and tells whether everything typed so far is on the server. */
  async saveNow(key: string, { force = false, auto = false } = {}): Promise<boolean> {
    this.failures.delete(key);
    return this.run(key, { autosave: auto, closing: false, force });
  }

  /** Drops what is waiting, for a draft that was removed or has been turned into a record. */
  async forget(key: string): Promise<void> {
    this.cancel(key);
    this.states.delete(key);
    await this.running.get(key);
    this.cancel(key);
    this.states.delete(key);
  }

  /** Takes in the server's version, which another computer may have changed. */
  receive(key: string, copy: ServerCopy<T>): void {
    // The answer to a running save is newer than anything asked for before it.
    if (this.running.has(key)) return;
    const draft = this.options.read(key);
    if (draft?.base && draft.base.updatedAt >= copy.updatedAt) return;
    this.takeIn(key, copy);
  }

  /** Joins the server's version with the draft. Returns true when edits are left to send. */
  private takeIn(key: string, copy: ServerCopy<T>): boolean {
    const draft = this.options.read(key);
    if (!draft || !draft.dirty) {
      this.options.write(key, { data: copy.data, dirty: false, base: copy });
      this.emit(key, "saved", { dataChanged: true });
      return false;
    }
    if (copy.locked) {
      const lost = changedFields(draft.base?.data, draft.data, copy.data);
      this.cancel(key);
      this.options.write(key, { data: copy.data, dirty: false, base: copy });
      this.emit(key, "saved", { dataChanged: true, lost });
      return false;
    }
    // Without a known starting point nobody can say who changed what, so the later one counts.
    const prefer = !draft.base && (draft.editedAt ?? "") < copy.updatedAt ? "theirs" : "mine";
    const { value, conflicts } = mergeThreeWay(draft.base?.data, draft.data, copy.data, prefer);
    const dirty = !sameValue(value, copy.data);
    this.options.write(key, { data: value, dirty, base: copy, editedAt: draft.editedAt });
    this.emit(key, dirty ? "waiting" : "saved", {
      dataChanged: !sameValue(value, draft.data),
      conflicts: prefer === "mine" ? conflicts : [],
    });
    if (dirty && !this.running.has(key)) this.schedule(key, this.options.pauseMs ?? 3_000);
    return dirty;
  }

  private async run(
    key: string,
    options: { autosave: boolean; closing: boolean; force?: boolean }
  ): Promise<boolean> {
    this.cancel(key);
    // One save at a time for each draft, so that an older one can never arrive last.
    while (this.running.has(key)) await this.running.get(key);
    this.cancel(key);
    const job = this.send(key, options).finally(() => this.running.delete(key));
    this.running.set(key, job);
    return job;
  }

  private async send(
    key: string,
    { autosave, closing, force }: { autosave: boolean; closing: boolean; force?: boolean }
  ): Promise<boolean> {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const draft = this.options.read(key);
      if (!draft || (!draft.dirty && !force)) return true;
      const sent = JSON.stringify(draft.data);
      this.emit(key, "saving");
      const result = await this.options
        .send(key, draft, { autosave, closing })
        .catch((): SendResult<T> => ({ kind: "offline" }));

      if (result.kind === "saved") {
        this.failures.delete(key);
        // The person may have typed on while this was on its way.
        const now = this.options.read(key);
        const typedOn = Boolean(now?.dirty) && JSON.stringify(now?.data) !== sent;
        this.options.write(key, {
          data: now?.data ?? draft.data,
          dirty: typedOn,
          base: result.copy,
          editedAt: now?.editedAt,
        });
        this.emit(key, typedOn ? "waiting" : "saved");
        if (typedOn && !this.timers.has(key)) this.schedule(key, this.options.pauseMs ?? 3_000);
        return !typedOn || !autosave;
      }
      if (result.kind === "conflict") {
        if (this.takeIn(key, result.copy)) continue;
        return !result.copy.locked;
      }
      if (result.kind === "refused") {
        this.emit(key, "refused", { message: result.message });
        return false;
      }
      const failures = this.failures.get(key) ?? 0;
      this.failures.set(key, failures + 1);
      const waits = this.options.retryMs ?? [5_000, 15_000, 30_000, 60_000];
      this.emit(key, "offline");
      this.schedule(key, waits[Math.min(failures, waits.length - 1)]);
      return false;
    }
    this.emit(key, "offline");
    this.schedule(key, 30_000);
    return false;
  }

  private schedule(key: string, delay: number): void {
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.set(
      key,
      setTimeout(() => void this.run(key, { autosave: true, closing: false }), delay)
    );
  }

  private cancel(key: string): void {
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
    this.firstEdit.delete(key);
  }

  private emit(
    key: string,
    status: SyncStatus,
    { dataChanged = false, conflicts = [], lost = [], message }: Partial<SyncEvent> = {}
  ): void {
    this.states.set(key, { status, message });
    const event: SyncEvent = { key, status, dataChanged, conflicts, lost, message };
    this.listeners.forEach((listener) => listener(event));
  }
}

/** The fields typed here that the finalized record does not have. */
function changedFields(base: unknown, mine: unknown, theirs: unknown): MergeConflict[] {
  const found: MergeConflict[] = [];
  const walk = (from: unknown, own: unknown, other: unknown, path: string) => {
    if (sameValue(own, other) || sameValue(own, from)) return;
    const rows = Array.isArray(own) && own.every((row) => row && typeof row === "object");
    if (own && other && typeof own === "object" && typeof other === "object" && (rows || !Array.isArray(own))) {
      const [a, b, c] = [own, other, from ?? {}] as Array<Record<string, unknown>>;
      const inner = (key: string) => (rows ? `${path}[${key}]` : path ? `${path}.${key}` : key);
      Object.keys(a).forEach((key) => walk(c[key], a[key], b[key], inner(key)));
      return;
    }
    found.push({ path, mine: own, theirs: other });
  };
  walk(base, mine, theirs, "");
  return found;
}
