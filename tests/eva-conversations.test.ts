import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import {
  appointments,
  branches,
  doctors,
  evaConversations as table,
  invoices,
  opdConsultations,
  organizations,
  patients,
  profiles,
  user,
} from "@/db/schema";
import { db } from "@/lib/drizzle";
import { evaConversations } from "@/lib/eva/conversations";
import {
  evaMessage,
  evaStoreActions,
  getEvaState,
  newConversation,
  type EvaVisit,
} from "@/lib/eva/eva-store";
import { addForm, billRef, conversationStatus, formState, popupRef, workupRef } from "@/lib/eva/form-refs";
import { recentTurns } from "@/lib/eva/recent-turns";
import {
  joinMessages,
  saveEvaConversationSchema,
  type SaveEvaConversation,
  type StoredEvaConversation,
} from "@/lib/validations/eva-conversation";
import { createEmptyWorkupData } from "@/lib/validations/opd-workup";
import {
  conversationPatientNote,
  evaPageContextSchema,
  withConversationPatient,
} from "@/modules/ai/copilot/voice-planner";
import {
  EvaConversationService,
  type EvaConversationOwner,
} from "@/services/domain/eva-conversation-service";

const id = () => crypto.randomUUID();
const [clinic, otherClinic, branch, otherBranch, doctor, patientA, patientB, visitA, visitB, staff, colleague] =
  Array.from({ length: 11 }, id);

const owner = (over: Partial<EvaConversationOwner> = {}): EvaConversationOwner => ({
  organizationId: clinic,
  userId: staff,
  branchLimit: null,
  ...over,
});
const content = (over: Partial<SaveEvaConversation> = {}): SaveEvaConversation => ({
  patientId: patientA,
  appointmentId: visitA,
  messages: [evaMessage("user", "Dry eyes for four days")],
  tab: null,
  bill: null,
  ...over,
});
const allPages = { opd: true, billing: true, appointments: true };
const unsavedBill: NonNullable<SaveEvaConversation["bill"]> = {
  draft: null,
  items: [
    {
      id: "1",
      description: "Refraction",
      category: "procedure",
      quantity: 1,
      unitPrice: 300,
      gstRate: 0,
      discount: 0,
      amount: 300,
    },
  ],
  settings: { entityKey: "" },
  invoiceDate: "2031-03-10",
  partialPaid: "",
  transactionRef: "",
};

before(async () => {
  await db.insert(organizations).values([
    { id: clinic, name: "Conversation test", slug: `ec-${clinic}` },
    { id: otherClinic, name: "Other clinic", slug: `ec-${otherClinic}` },
  ]);
  await db.insert(user).values(
    [staff, colleague].map((userId) => ({
      id: userId,
      name: "Staff",
      email: `${userId}@example.test`,
      emailVerified: true,
    }))
  );
  const place = {
    organizationId: clinic,
    addressLine1: "1 Test Road",
    city: "Test",
    pincode: "000000",
    phone: "0",
  };
  await db.insert(branches).values([
    { ...place, id: branch, name: "Main", branchCode: "MAIN" },
    { ...place, id: otherBranch, name: "Second", branchCode: "SEC" },
  ]);
  await db
    .insert(doctors)
    .values({ id: doctor, organizationId: clinic, fullName: "Dr Test", specialty: "Eye" });
  await db.insert(patients).values(
    [patientA, patientB].map((patientId, i) => ({
      id: patientId,
      organizationId: clinic,
      branchId: branch,
      fullName: `Patient ${i + 1}`,
      phoneE164: `+91000000000${i}`,
      uhid: `T-${i}`,
      phone: `000000000${i}`,
      gender: "other" as const,
    }))
  );
  await db.insert(appointments).values(
    [
      { visit: visitA, patientId: patientA, hour: "07" },
      { visit: visitB, patientId: patientB, hour: "08" },
    ].map(({ visit, patientId, hour }, i) => ({
      id: visit,
      organizationId: clinic,
      branchId: branch,
      doctorId: doctor,
      patientId,
      department: "Eye",
      tokenNumber: i + 1,
      appointmentDate: "2031-03-10",
      timeSlot: `${hour}:30`,
      slotStart: new Date(`2031-03-10T${hour}:30:00Z`),
      slotEnd: new Date(`2031-03-10T${hour}:45:00Z`),
      status: "scheduled" as const,
    }))
  );
});

after(async () => {
  await db.delete(organizations).where(eq(organizations.id, clinic));
  await db.delete(organizations).where(eq(organizations.id, otherClinic));
  await db.delete(user).where(eq(user.id, staff));
  await db.delete(user).where(eq(user.id, colleague));
});

describe("Stored conversations", () => {
  it("come back with their patient, chat, tab and unsaved bill", async () => {
    const conversation = id();
    const sent = content({ tab: "bill", bill: unsavedBill });
    await EvaConversationService.save(owner(), conversation, sent);
    const found = await EvaConversationService.latest(owner(), { appointmentId: visitA });
    assert.equal(found?.id, conversation);
    assert.deepEqual(found?.visit, {
      patientId: patientA,
      patientName: "Patient 1",
      appointmentId: visitA,
    });
    assert.deepEqual(found?.messages, sent.messages);
    assert.deepEqual([found?.tab, found?.bill], ["bill", unsavedBill]);
  });

  it("belong to one person, one clinic and the branches they may open", async () => {
    const conversation = id();
    await EvaConversationService.save(owner(), conversation, content());
    const strangers = [
      owner({ userId: colleague }),
      owner({ organizationId: otherClinic }),
      owner({ branchLimit: [otherBranch] }),
      owner({ branchLimit: [] }),
    ];
    for (const stranger of strangers) {
      await assert.rejects(EvaConversationService.get(stranger, conversation), /not found/i);
      assert.deepEqual(await EvaConversationService.list(stranger, allPages), []);
      assert.equal(await EvaConversationService.latest(stranger, { patientId: patientA }), null);
    }
    await assert.rejects(
      EvaConversationService.save(owner({ userId: colleague }), conversation, content()),
      /not found/i
    );
    await assert.rejects(
      EvaConversationService.save(owner({ organizationId: otherClinic }), id(), content()),
      /not found/i
    );
    await assert.rejects(
      EvaConversationService.save(owner({ branchLimit: [otherBranch] }), id(), content()),
      /not found/i
    );
    await EvaConversationService.remove(owner({ userId: colleague }), conversation);
    assert.ok(await EvaConversationService.get(owner({ branchLimit: [branch] }), conversation));
  });

  it("never go over to another patient", async () => {
    const conversation = id();
    await EvaConversationService.save(owner(), conversation, content({ patientId: null, appointmentId: null }));
    await EvaConversationService.save(owner(), conversation, content());
    await assert.rejects(
      EvaConversationService.save(
        owner(),
        conversation,
        content({ patientId: patientB, appointmentId: visitB })
      ),
      /another patient/
    );
    await assert.rejects(
      EvaConversationService.save(owner(), id(), content({ appointmentId: visitB })),
      /not found/i
    );
  });

  it("keep the messages of two computers, and lose the ones that moved", async () => {
    const conversation = id();
    const [one, two, three] = ["one", "two", "three"].map((text) => evaMessage("user", text));
    await EvaConversationService.save(owner(), conversation, content({ messages: [one] }));
    await Promise.all([
      EvaConversationService.save(owner(), conversation, content({ messages: [one, two] })),
      EvaConversationService.save(owner(), conversation, content({ messages: [one, three] })),
    ]);
    const both = await EvaConversationService.get(owner(), conversation);
    assert.deepEqual(both.messages.map((m) => m.content).sort(), ["one", "three", "two"]);
    await EvaConversationService.save(
      owner(),
      conversation,
      content({ messages: [one], moved: [two.id] })
    );
    const rest = await EvaConversationService.get(owner(), conversation);
    assert.deepEqual(rest.messages.map((m) => m.content).sort(), ["one", "three"]);
  });

  it("say what is not finished, from the clinic's records", async () => {
    const conversation = id();
    const message = evaMessage("assistant", "Done.", {
      forms: [workupRef("GENERAL_OPD", "Dry eyes"), billRef([{ description: "Refraction" }])],
    });
    const save = (bill: SaveEvaConversation["bill"]) =>
      EvaConversationService.save(
        owner(),
        conversation,
        content({ patientId: patientB, appointmentId: visitB, messages: [message], bill })
      );
    const listed = async (sees = allPages) => {
      const all = await EvaConversationService.list(owner(), sees);
      return all.find((c) => c.id === conversation)!;
    };
    const statesOf = async (sees = allPages) =>
      (await listed(sees)).forms.map((form) => [form.label, form.filled, form.state]);
    const stateOf = async () =>
      (await EvaConversationService.visitStates(clinic, [visitB])).get(visitB);

    await save(unsavedBill);
    assert.equal((await listed()).openDrafts, 2);
    assert.equal(conversationStatus(await listed()), "open");
    assert.deepEqual(await statesOf(), [
      ["General OPD Consultation", "Dry eyes", "not_saved"],
      ["Bill", "Refraction", "not_saved"],
    ]);
    await db.insert(opdConsultations).values({
      organizationId: clinic,
      appointmentId: visitB,
      patientId: patientB,
      doctorRecordId: doctor,
      consultationNumber: "OPD-TEST-1",
      consultationDate: "2031-03-10",
      workupReason: "GENERAL_OPD",
      workupDataJson: createEmptyWorkupData("GENERAL_OPD"),
      status: "FINALIZED",
    });
    await db.insert(profiles).values({
      id: staff,
      organizationId: clinic,
      email: "desk@example.test",
      fullName: "Desk",
      role: "receptionist",
    });
    await db.insert(invoices).values({
      organizationId: clinic,
      branchId: branch,
      appointmentId: visitB,
      patientId: patientB,
      billerId: staff,
      invoiceNumber: "EC-TEST-1",
      invoiceType: "opd",
      items: [],
      subtotal: "300",
      grandTotal: "300",
      status: "ISSUED",
    });
    await save(null);
    assert.deepEqual(await stateOf(), {
      workups: { GENERAL_OPD: "finalized" },
      rx: "not_saved",
      bill: "issued",
    });
    assert.equal((await listed()).openDrafts, 0);
    assert.equal(conversationStatus(await listed()), "finalized");
    assert.deepEqual(
      (await statesOf({ ...allPages, billing: false })).map((form) => form[2]),
      ["finalized", null]
    );
    assert.deepEqual(
      (await EvaConversationService.visitStates(otherClinic, [visitB])).get(visitB)?.workups,
      {}
    );
  });

  it("are deleted without the records that they filled", async () => {
    const [row] = await db.select().from(table).where(eq(table.patientId, patientB));
    await EvaConversationService.remove(owner(), row.id);
    await assert.rejects(EvaConversationService.get(owner(), row.id), /not found/i);
    const forms = await db
      .select()
      .from(opdConsultations)
      .where(eq(opdConsultations.appointmentId, visitB));
    assert.equal(forms.length, 1);
  });
});

describe("The conversation on the screen", () => {
  const asha: EvaVisit = { patientId: id(), patientName: "Asha Test", appointmentId: id() };
  const ravi: EvaVisit = { patientId: id(), patientName: "Ravi Test", appointmentId: id() };
  const sent: SaveEvaConversation[] = [];
  const realFetch = globalThis.fetch;
  const current = () => getEvaState().conversation;

  before(() => {
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      if (init?.method === "PUT") sent.push(JSON.parse(String(init.body)));
      return Response.json({ success: true, conversation: null, conversations: [] });
    }) as typeof fetch;
  });
  after(() => {
    globalThis.fetch = realFetch;
  });
  beforeEach(async () => {
    await evaConversations.forget();
    sent.length = 0;
  });

  it("goes on when its patient is opened, and changes for another patient", async () => {
    await evaConversations.start();
    evaStoreActions.setMessages([evaMessage("user", "Who is next?")]);
    const general = current().id;
    await evaConversations.openForVisit(asha);
    assert.equal(current().id, general);
    assert.deepEqual(current().visit, asha);

    evaStoreActions.updateConversation(general, { tab: "bill", bill: unsavedBill });
    await evaConversations.openForVisit(ravi);
    assert.notEqual(current().id, general);
    assert.deepEqual([current().messages, current().bill, current().visit], [[], null, ravi]);
    assert.deepEqual(sent.find((c) => c.bill)?.patientId, asha.patientId);

    assert.equal(await evaConversations.open(general), "The conversation could not be opened. Check the connection.");
  });

  it("takes the question about the patient along, and nothing else", async () => {
    await evaConversations.start();
    await evaConversations.openForVisit(asha);
    const earlier = current().id;
    evaStoreActions.setMessages([
      evaMessage("user", "Dry eyes"),
      evaMessage("assistant", "Done."),
      evaMessage("user", "Open Ravi"),
      evaMessage("assistant", "Which Ravi?", { asksPatient: true }),
    ]);
    await evaConversations.openForVisit(ravi);
    assert.deepEqual(current().messages.map((m) => m.content), ["Open Ravi", "Which Ravi?"]);
    const left = sent.filter((c) => c.patientId === asha.patientId).at(-1);
    assert.deepEqual(left?.messages.map((m) => m.content), ["Dry eyes", "Done."]);
    assert.equal(left?.moved?.length, 2);
    assert.notEqual(current().id, earlier);
  });

  it("comes back with its chat, tab and forms after other pages, patients and a refresh", async () => {
    const answers = globalThis.fetch;
    const server = new Map<string, StoredEvaConversation>();
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input), "http://test.local");
      const key = url.pathname.split("/conversations/")[1];
      if (init?.method === "PUT") {
        const { patientId, appointmentId, ...rest } = JSON.parse(String(init.body)) as SaveEvaConversation;
        const visit = patientId ? { patientId, appointmentId, patientName: "Patient" } : null;
        server.set(key, { ...rest, id: key, visit, updatedAt: new Date().toISOString() });
        return Response.json({ success: true });
      }
      const about = url.searchParams.get("appointmentId");
      const found = key
        ? server.get(key)
        : [...server.values()].reverse().find((c) => !about || c.visit?.appointmentId === about);
      return Response.json({ success: true, conversation: found ?? null });
    }) as typeof fetch;
    try {
      const form = workupRef("GENERAL_OPD", "Dry eyes");
      await evaConversations.start();
      await evaConversations.openForVisit(asha);
      const first = current().id;
      evaStoreActions.setMessages([evaMessage("assistant", "Done.", { forms: [form] })]);
      evaStoreActions.updateConversation(first, { tab: "bill", bill: unsavedBill });
      const isWhole = () => {
        const { id: openId, tab, bill, messages } = current();
        assert.deepEqual([openId, tab, bill], [first, "bill", unsavedBill]);
        assert.deepEqual(messages[0].forms, [form]);
      };
      for (let round = 0; round < 3; round++) {
        await evaConversations.openForVisit(ravi);
        assert.deepEqual([current().messages, current().bill], [[], null]);
        await evaConversations.openForVisit(asha);
        isWhole();
        evaConversations.startNew();
        assert.equal(await evaConversations.open(first), null);
        isWhole();
        // Nothing stays in the browser tab, like after a refresh or on another computer.
        await evaConversations.forget();
        await evaConversations.start();
        await evaConversations.openForVisit(asha);
        isWhole();
      }
    } finally {
      globalThis.fetch = answers;
    }
  });

  it("asks a person who comes back, and never mixes the answer", async () => {
    const comeBackTo = async () => {
      evaStoreActions.setMode("closed");
      evaStoreActions.setMode("dictate");
      // The state of the forms is looked up first.
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    const isAsking = () => getEvaState().resume !== null;
    globalThis.window ??= { location: { pathname: "/patients" } } as Window & typeof globalThis;
    const { document } = globalThis;
    Object.assign(globalThis, { document: new EventTarget() });
    window.addEventListener ??= () => {};
    window.removeEventListener ??= () => {};
    const stop = evaConversations.watch();
    try {
      await evaConversations.start();
      await evaConversations.openForVisit(asha);
      const first = current().id;
      evaStoreActions.setMode("dictate");
      evaStoreActions.setMessages([evaMessage("user", "Dry eyes")]);
      evaStoreActions.updateConversation(first, { bill: unsavedBill });

      await comeBackTo();
      assert.equal(getEvaState().resume?.status, "open");
      evaConversations.goOn();
      assert.deepEqual([isAsking(), current().id], [false, first]);

      await comeBackTo();
      assert.equal(evaConversations.beforeCommand(), true);
      assert.deepEqual([isAsking(), current().visit, current().messages], [false, null, []]);
      await comeBackTo();
      assert.equal(isAsking(), false, "an unused conversation is not asked about");

      evaStoreActions.setMessages([evaMessage("user", "Who is next?")]);
      const general = current().id;
      await comeBackTo();
      assert.equal(getEvaState().resume?.status, "chat");
      await evaConversations.openForVisit(ravi);
      assert.notEqual(current().id, general);
      assert.deepEqual([current().visit, current().messages], [ravi, []]);

      evaStoreActions.setMessages([evaMessage("user", "Itching")]);
      evaStoreActions.setVoiceStatus("executing");
      await comeBackTo();
      assert.equal(isAsking(), false, "a running command goes on");
    } finally {
      stop();
      evaStoreActions.setVoiceStatus("idle");
      evaStoreActions.setMode("closed");
      Object.assign(globalThis, { document });
    }
  });

  it("is forgotten when the person signs out", async () => {
    await evaConversations.start();
    await evaConversations.openForVisit(asha);
    evaStoreActions.setMessages([evaMessage("user", "Dry eyes")]);
    await evaConversations.forget();
    assert.deepEqual([current().visit, current().messages], [null, []]);
  });

  it("is never shown to the next person on the same computer", async () => {
    await evaConversations.start("clinic:one");
    await evaConversations.openForVisit(asha);
    await evaConversations.start("clinic:one");
    assert.deepEqual(current().visit, asha);
    await evaConversations.start("clinic:two");
    assert.deepEqual([current().visit, current().messages], [null, []]);
  });

  it("marks a pop-up form as saved, also when its message comes later", () => {
    const formId = id();
    const form = popupRef(formId, { form: "new_enquiry", patientName: "Demo" }, "enquiry form");
    assert.equal(form.label, "Enquiry form");
    evaStoreActions.setConversation(newConversation());
    evaStoreActions.markFormSaved(form.key, {});
    const message = evaMessage("assistant", "Done.", { forms: [form] });
    assert.deepEqual(message.forms?.[0].saved, {});
    assert.equal(formState(message.forms![0], null, false), "saved");
    assert.equal(formState(form, null, false), "not_saved");
  });
});

describe("What a conversation holds", () => {
  it("shows one card for each form", () => {
    const forms = addForm(
      addForm([workupRef("GENERAL_OPD", "Dry eyes")], billRef([{ description: "Refraction" }])),
      workupRef("GENERAL_OPD", "Vision 6/9")
    );
    assert.deepEqual(forms.map((f) => f.filled), ["Dry eyes. Vision 6/9", "Refraction"]);
    const longer = addForm(forms, billRef([{ description: "Refraction" }, { description: "Lens" }]));
    assert.equal(longer[1].filled, "Refraction, Lens");
    assert.equal(formState(forms[1], null, true), "not_saved");
    assert.equal(formState(forms[0], { visit: { workups: {} }, appointments: {} }, false), "not_saved");
    assert.equal(formState(forms[0], null, false), null);
  });

  it("reminds Eva of the last turns and the forms that were filled", () => {
    const turns = recentTurns([
      ...Array.from({ length: 9 }, () => evaMessage("user", "x".repeat(900))),
      evaMessage("assistant", "Done.", { forms: [workupRef("GENERAL_OPD", "Dry eyes")] }),
    ]);
    assert.equal(turns.length, 8);
    assert.ok(turns.every((turn) => turn.text.length <= 600));
    assert.match(turns[7].text, /General OPD.*Dry eyes/);
  });

  it("accepts what the screen sends and refuses anything else", () => {
    const forms = [popupRef(id(), { form: "edit_patient", patientId: patientA }, "details")];
    const sent = content({ messages: [evaMessage("assistant", "", { forms })], bill: unsavedBill });
    const read = saveEvaConversationSchema.parse(JSON.parse(JSON.stringify(sent)));
    assert.deepEqual(read.messages[0].forms?.[0].request, forms[0].request);
    const wrong = { ...sent, messages: [{ ...sent.messages[0], forms: [{ ...forms[0], request: { form: "delete_all" } }] }] };
    assert.equal(saveEvaConversationSchema.safeParse(wrong).success, false);
    const huge = content({ messages: Array.from({ length: 100 }, () => evaMessage("user", "x".repeat(19_000))) });
    assert.equal(saveEvaConversationSchema.safeParse(huge).success, false);
  });

  it("joins two copies in the order in which things were said", () => {
    const [a, b] = [evaMessage("user", "a"), evaMessage("assistant", "b")];
    assert.deepEqual(joinMessages([b], [{ ...a }, { ...b, content: "b2" }]).map((m) => m.content), ["a", "b2"]);
  });
});

describe("The patient of the conversation, for Eva", () => {
  const conversationPatient = { patientId: patientA, appointmentId: visitA, patientName: "Patient 1" };

  it("is meant on a page that shows no patient", () => {
    const context = withConversationPatient(
      evaPageContextSchema.parse({ pathname: "/inventory", conversationPatient })
    );
    assert.equal(context?.activePatientId, patientA);
    assert.equal(context?.activeAppointmentId, visitA);
    assert.match(conversationPatientNote(context), /not open on this page/);
  });

  it("gives way to the patient on the screen", () => {
    const context = withConversationPatient({
      pathname: "/opd",
      activePatientId: patientB,
      activePatientName: "Patient 2",
      conversationPatient,
    });
    assert.equal(context?.activePatientName, "Patient 2");
    assert.equal(conversationPatientNote(context), "");
  });
});
