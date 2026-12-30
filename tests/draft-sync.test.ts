import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DraftSync, type Draft, type SendResult, type SyncEvent } from "@/lib/drafts/draft-sync";
import { mergeThreeWay, sameValue } from "@/lib/drafts/three-way-merge";

describe("mergeThreeWay", () => {
  it("keeps the edits of both computers when they changed different fields", () => {
    const { value, conflicts } = mergeThreeWay(
      { od: "", os: "", notes: "old" },
      { od: "6/9", os: "", notes: "old" },
      { od: "", os: "6/6", notes: "new" }
    );
    assert.deepEqual(value, { od: "6/9", os: "6/6", notes: "new" });
    assert.deepEqual(conflicts, []);
  });

  it("keeps the own value and names the field when both changed the same one", () => {
    const { value, conflicts } = mergeThreeWay(
      { exam: { iop: "" } },
      { exam: { iop: "14" } },
      { exam: { iop: "18" } }
    );
    assert.deepEqual(value, { exam: { iop: "14" } });
    assert.deepEqual(conflicts, [{ path: "exam.iop", mine: "14", theirs: "18" }]);
  });

  it("lets a field be cleared", () => {
    assert.deepEqual(mergeThreeWay({ a: "x" }, { a: "" }, { a: "x" }).value, { a: "" });
  });

  it("joins rows by id: added on both sides, removed on one, changed on one", () => {
    const row = (id: string, dose = "1") => ({ id, dose });
    const { value } = mergeThreeWay(
      { items: [row("a"), row("b"), row("c")] },
      { items: [row("a"), row("c", "2"), row("mine")] },
      { items: [row("a"), row("b"), row("theirs")] }
    );
    // b was removed here. c was removed there but changed here, so it stays.
    assert.deepEqual(value, { items: [row("a"), row("c", "2"), row("mine"), row("theirs")] });
  });

  it("treats every way to store a blank field as the same", () => {
    assert.ok(sameValue({ a: null, b: [], c: "" }, {}));
    assert.ok(!sameValue({ a: 0 }, {}));
  });
});

type Form = Record<string, string>;

/** One stored form on a server that answers like the real one. */
function clinic(initial: Form = {}) {
  let clock = 1;
  const server = {
    data: initial,
    updatedAt: "t0001",
    locked: false,
    write(data: Form) {
      clock += 1;
      server.data = data;
      server.updatedAt = `t${String(clock).padStart(4, "0")}`;
    },
    copy: () => ({ data: server.data, updatedAt: server.updatedAt, locked: server.locked }),
  };
  return server;
}

function computer(server: ReturnType<typeof clinic>) {
  let draft: Draft<Form> = { data: server.data, dirty: false, base: server.copy() };
  const events: SyncEvent[] = [];
  const self = {
    answer: null as null | (() => Promise<SendResult<Form>>),
    sends: 0,
    events,
    draft: () => draft,
    sync: null as unknown as DraftSync<Form>,
    type(changes: Form) {
      draft = { ...draft, data: { ...draft.data, ...changes }, dirty: true, editedAt: "t9999" };
      self.sync.edited("k");
    },
  };
  self.sync = new DraftSync<Form>({
    pauseMs: 10,
    longestMs: 40,
    retryMs: [10],
    read: () => draft,
    write: (_key, next) => {
      draft = next;
    },
    async send(_key, sent) {
      self.sends += 1;
      if (self.answer) return self.answer();
      if (server.locked || sent.base?.updatedAt !== server.updatedAt) {
        return { kind: "conflict", copy: server.copy() };
      }
      server.write(sent.data);
      return { kind: "saved", copy: server.copy() };
    },
  });
  self.sync.subscribe((event) => events.push(event));
  return self;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("DraftSync", () => {
  it("sends once after a pause in typing", async () => {
    const server = clinic();
    const pc = computer(server);
    pc.type({ a: "1" });
    pc.type({ a: "12" });
    await wait(40);
    assert.equal(pc.sends, 1);
    assert.deepEqual(server.data, { a: "12" });
    assert.equal(pc.draft().dirty, false);
    assert.equal(pc.sync.status("k").status, "saved");
  });

  it("does not wait for ever while someone types without a pause", async () => {
    const pc = computer(clinic());
    for (let i = 0; i < 16; i += 1) {
      pc.type({ a: String(i) });
      await wait(5);
    }
    assert.ok(pc.sends >= 1);
  });

  it("joins the work of two computers, whoever saves first", async () => {
    const server = clinic({ a: "", b: "" });
    const [one, two] = [computer(server), computer(server)];
    one.type({ a: "from one" });
    two.type({ b: "from two" });
    assert.equal(await one.sync.saveNow("k"), true);
    assert.equal(await two.sync.saveNow("k"), true);
    assert.deepEqual(server.data, { a: "from one", b: "from two" });
    one.sync.receive("k", server.copy());
    assert.deepEqual(one.draft().data, server.data);
    assert.ok(two.events.every((event) => event.conflicts.length === 0));
  });

  it("reports a field that both changed", async () => {
    const server = clinic({ a: "" });
    const [one, two] = [computer(server), computer(server)];
    one.type({ a: "1" });
    two.type({ a: "2" });
    await one.sync.saveNow("k");
    await two.sync.saveNow("k");
    assert.deepEqual(server.data, { a: "2" });
    const reported = two.events.flatMap((event) => event.conflicts);
    assert.deepEqual(reported, [{ path: "a", mine: "2", theirs: "1" }]);
  });

  it("keeps what is typed while a save is on its way", async () => {
    const server = clinic();
    const pc = computer(server);
    let release = () => {};
    pc.answer = () =>
      new Promise((resolve) => {
        release = () => {
          server.write({ a: "1" });
          resolve({ kind: "saved", copy: server.copy() });
        };
      });
    pc.type({ a: "1" });
    const saving = pc.sync.saveNow("k", { auto: true });
    await wait(1);
    pc.type({ a: "12" });
    pc.answer = null;
    release();
    assert.equal(await saving, false);
    assert.equal(pc.draft().data.a, "12");
    await wait(40);
    assert.deepEqual(server.data, { a: "12" });
  });

  it("tries again after a lost connection, and not after a refusal", async () => {
    const server = clinic();
    const pc = computer(server);
    pc.answer = async () => ({ kind: "offline" });
    pc.type({ a: "1" });
    assert.equal(await pc.sync.saveNow("k"), false);
    assert.equal(pc.sync.status("k").status, "offline");
    pc.answer = null;
    await wait(40);
    assert.deepEqual(server.data, { a: "1" });

    pc.answer = async () => ({ kind: "refused", message: "No" });
    pc.type({ a: "2" });
    await wait(60);
    assert.equal(pc.sends, 3);
    assert.equal(pc.draft().dirty, true);
    assert.equal(pc.sync.status("k").message, "No");
  });

  it("shows the finalized record and names what was not saved", async () => {
    const server = clinic({ a: "", b: "" });
    const pc = computer(server);
    pc.type({ a: "late" });
    server.write({ a: "", b: "final" });
    server.locked = true;
    assert.equal(await pc.sync.saveNow("k"), false);
    assert.deepEqual(pc.draft().data, { a: "", b: "final" });
    assert.equal(pc.draft().dirty, false);
    assert.deepEqual(
      pc.events.flatMap((event) => event.lost),
      [{ path: "a", mine: "late", theirs: "" }]
    );
  });

  it("names the single field inside a list of rows that was not saved", async () => {
    const events: SyncEvent[] = [];
    const rows = (notes: string) => ({ eyes: [{ id: "e1", notes }] });
    let draft: Draft<ReturnType<typeof rows>> = {
      data: rows("mine"),
      dirty: true,
      base: { data: rows(""), updatedAt: "t1" },
    };
    const sync = new DraftSync<ReturnType<typeof rows>>({
      read: () => draft,
      write: (_key, next) => {
        draft = next;
      },
      send: async () => ({ kind: "conflict", copy: { data: rows("final"), updatedAt: "t2", locked: true } }),
    });
    sync.subscribe((event) => events.push(event));
    await sync.saveNow("k");
    assert.deepEqual(events.flatMap((event) => event.lost), [
      { path: "eyes[0].notes", mine: "mine", theirs: "final" },
    ]);
  });

  it("ignores an older answer from the server", () => {
    const server = clinic({ a: "new" });
    const pc = computer(server);
    pc.sync.receive("k", { data: { a: "old" }, updatedAt: "t0000" });
    assert.deepEqual(pc.draft().data, { a: "new" });
  });

  it("sends nothing after the draft was removed", async () => {
    const pc = computer(clinic());
    pc.type({ a: "1" });
    await pc.sync.forget("k");
    await wait(40);
    assert.equal(pc.sends, 0);
  });
});
