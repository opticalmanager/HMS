import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { and, eq } from "drizzle-orm";
import { appointments, auditLogs, branches, doctors, doctorSlotBlocks, medicineMaster, organizations, patients, user } from "@/db/schema";
import { auditDetails } from "@/lib/audit-log";
import { describeBreak, findBreak } from "@/lib/doctor-breaks";
import { db } from "@/lib/drizzle";
import { detectDocumentType } from "@/lib/patient-documents";
import { REPORTS, datesOfPeriod, reportCategoriesFor, type ReportId } from "@/lib/reports-catalog";
import { createEmptyWorkupData } from "@/lib/validations/opd-workup";
import { emptyRxDraft } from "@/lib/validations/rx-draft";
import { AuditService } from "@/services/domain/audit-service";
import { DoctorBreakService } from "@/services/domain/doctor-break-service";
import { OpdConflictError, OpdDomainService, OpdLockedError, OpdNotFoundError } from "@/services/domain/opd-service";
import { PatientDocumentService, type DocumentActor } from "@/services/domain/patient-document-service";
import { PrescriptionDomainService } from "@/services/domain/prescription-service";
import { ReportService } from "@/services/domain/report-service";
import { RxDraftConflictError, RxDraftService } from "@/services/domain/rx-draft-service";

const id = () => crypto.randomUUID();
const [clinic, otherClinic, branch, otherBranch, doctor, patient, visit, staff] = Array.from({ length: 8 }, id);
const PDF = Buffer.from("%PDF-1.4 scan");
const DAY = "2031-03-10";

const actor = (over: Partial<DocumentActor> = {}): DocumentActor => ({
  userId: staff,
  role: "receptionist",
  userEmail: "desk@example.test",
  userName: "Desk",
  canApprove: false,
  ...over,
});
const auditActor = { id: staff, email: "desk@example.test", role: "receptionist" };

before(async () => {
  await db.insert(organizations).values([
    { id: clinic, name: "Clinic data test", slug: `cd-${clinic}` },
    { id: otherClinic, name: "Other clinic", slug: `cd-${otherClinic}` },
  ]);
  await db.insert(user).values({ id: staff, name: "Desk", email: `${staff}@example.test`, emailVerified: true });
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
  await db.insert(doctors).values({ id: doctor, organizationId: clinic, fullName: "Dr Test", specialty: "Eye" });
  await db.insert(patients).values({
    id: patient,
    organizationId: clinic,
    branchId: branch,
    fullName: "Test Patient",
    phoneE164: "+910000000001",
    uhid: "T-1",
    phone: "0000000001",
    gender: "other",
  });
  await db.insert(appointments).values({
    id: visit,
    organizationId: clinic,
    branchId: branch,
    doctorId: doctor,
    patientId: patient,
    department: "Eye",
    tokenNumber: 1,
    appointmentDate: DAY,
    timeSlot: "13:00",
    slotStart: new Date(`${DAY}T07:30:00Z`),
    slotEnd: new Date(`${DAY}T07:45:00Z`),
    status: "scheduled",
  });
});

after(async () => {
  await db.delete(organizations).where(eq(organizations.id, clinic));
  await db.delete(organizations).where(eq(organizations.id, otherClinic));
  await db.delete(user).where(eq(user.id, staff));
});

describe("Patient documents", () => {
  const input = { patientId: patient, appointmentId: visit, title: "Scan", category: "lab" as const, notes: null, content: PDF };

  it("knows a file by its content, not its name", () => {
    assert.equal(detectDocumentType(PDF), "application/pdf");
    assert.equal(detectDocumentType(Buffer.from("<html><script>")), null);
  });

  it("stores a file once, returns the same bytes and keeps it inside clinic and branch", async () => {
    const [first, second] = await Promise.all([
      PatientDocumentService.add(clinic, input, null, actor()),
      PatientDocumentService.add(clinic, input, null, actor()),
    ]);
    assert.equal(first.document.id, second.document.id);
    assert.equal([first, second].filter((r) => r.alreadySaved).length, 1);

    const docId = first.document.id;
    assert.deepEqual((await PatientDocumentService.getFile(clinic, docId, [branch])).content, PDF);
    await assert.rejects(PatientDocumentService.getFile(otherClinic, docId, null), /not found/i);
    await assert.rejects(PatientDocumentService.getFile(clinic, docId, [otherBranch]));
    await assert.rejects(PatientDocumentService.list(otherClinic, patient, null), /not found/i);
    await assert.rejects(
      PatientDocumentService.add(clinic, { ...input, content: Buffer.from("<html>") }, null, actor()),
      /cannot be saved/
    );
  });

  it("lets only the uploader or a doctor remove it", async () => {
    const [doc] = await PatientDocumentService.list(clinic, patient, null);
    await assert.rejects(PatientDocumentService.remove(clinic, doc.id, null, actor({ userId: id() })), /Only the person/);
    await PatientDocumentService.remove(clinic, doc.id, null, actor());
    assert.deepEqual(await PatientDocumentService.list(clinic, patient, null), []);
  });
});

describe("Doctor breaks", () => {
  const plan = {
    doctorIds: [doctor],
    branchId: null,
    startDate: DAY,
    endDate: "2031-03-11",
    startTime: "13:00",
    endTime: "14:00",
    reason: "Lunch break",
    notifyPatients: false,
  };

  it("names booked visits first, then blocks the hours on every day, once", async () => {
    const check = await DoctorBreakService.plan(clinic, { ...plan, dryRun: true }, { userId: staff, role: "owner" });
    assert.deepEqual(check.conflicts.map((c) => c.appointmentId), [visit]);
    assert.equal(check.created, 0);

    const save = () => DoctorBreakService.plan(clinic, { ...plan, dryRun: false }, { userId: staff, role: "owner" });
    assert.deepEqual((await Promise.all([save(), save()])).map((r) => r.created).sort(), [0, 2]);

    const breaks = await DoctorBreakService.list(clinic, { from: DAY, to: DAY, branchIds: null });
    assert.deepEqual(breaks.map((b) => [b.startsAt, b.endsAt]), [[`${DAY}T13:00`, `${DAY}T14:00`]]);
    assert.ok(findBreak(breaks, doctor, DAY, 13 * 60 + 45, 15));
    assert.equal(findBreak(breaks, doctor, DAY, 14 * 60, 15), undefined);
    assert.equal(findBreak(breaks, doctor, DAY, 12 * 60 + 45, 15), undefined);
    assert.deepEqual(await DoctorBreakService.list(otherClinic, { from: DAY, to: DAY, branchIds: null }), []);
  });

  it("refuses a doctor of another clinic", async () => {
    await assert.rejects(
      DoctorBreakService.plan(otherClinic, { ...plan, dryRun: false }, { userId: staff, role: "owner" }),
      /does not belong/
    );
    const rows = await db.select().from(doctorSlotBlocks).where(eq(doctorSlotBlocks.organizationId, otherClinic));
    assert.equal(rows.length, 0);
  });

  it("describes breaks in words", () => {
    assert.equal(describeBreak({ startsAt: "2031-01-09T13:00", endsAt: "2031-01-09T14:00" }), "09 Jan, 13:00 to 14:00");
    assert.equal(describeBreak({ startsAt: "2031-01-09T00:00", endsAt: "2031-01-10T00:00" }), "09 Jan, full day");
    assert.equal(describeBreak({ startsAt: "2031-01-09T00:00", endsAt: "2031-01-13T00:00" }), "09 Jan to 12 Jan, full days");
  });
});

describe("OPD forms on two computers", () => {
  const save = (notes: string, expectedUpdatedAt?: string | null) =>
    OpdDomainService.upsertConsultationWorkup(clinic, {
      appointmentId: visit,
      patientId: patient,
      doctorId: doctor,
      workupReason: "GENERAL_OPD",
      workupData: { ...createEmptyWorkupData("GENERAL_OPD"), notes } as Record<string, unknown>,
      expectedUpdatedAt,
    });

  it("does not let an older version replace a newer one", async () => {
    const results = await Promise.allSettled([save("one", null), save("two", null)]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.ok(lost.reason instanceof OpdConflictError);

    const start = (await OpdDomainService.listChangedConsultations(clinic, visit, new Date(0)))[0];
    const next = await save("three", start.updatedAt.toISOString());
    assert.equal(next.id, start.id);
    await assert.rejects(save("late", start.updatedAt.toISOString()), OpdConflictError);
    assert.deepEqual(await OpdDomainService.listChangedConsultations(clinic, visit, next.updatedAt), []);
    assert.deepEqual(await OpdDomainService.listChangedConsultations(otherClinic, visit, new Date(0)), []);
  });

  it("removes a draft with a note in the audit log, but never a finalized form", async () => {
    const [draft] = await OpdDomainService.listChangedConsultations(clinic, visit, new Date(0));
    await assert.rejects(OpdDomainService.removeDraft(otherClinic, draft.id, auditActor, null), OpdNotFoundError);
    await assert.rejects(OpdDomainService.removeDraft(clinic, draft.id, auditActor, [otherBranch]), OpdNotFoundError);
    await OpdDomainService.removeDraft(clinic, draft.id, auditActor, null);
    const notes = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.organizationId, clinic), eq(auditLogs.action, "OPD_DRAFT_REMOVED")));
    assert.equal(notes.length, 1);

    const final = await save("final", null);
    await OpdDomainService.finalizeConsultationWorkup(clinic, final.id);
    await assert.rejects(OpdDomainService.removeDraft(clinic, final.id, auditActor, null), OpdLockedError);
  });
});

describe("Prescription drafts", () => {
  it("are shared, checked for conflicts and closed to other clinics and branches", async () => {
    const save = (diagnosis: string, expectedUpdatedAt: string | null) =>
      RxDraftService.save(clinic, staff, { appointmentId: visit, draft: emptyRxDraft({ diagnosis }), expectedUpdatedAt });
    const first = await save("Dry eye", null);
    await assert.rejects(save("Other", null), (error) => {
      assert.ok(error instanceof RxDraftConflictError);
      assert.equal(error.current.draft.diagnosis, "Dry eye");
      return true;
    });
    await save("Dry eye, mild", first.updatedAt);
    assert.equal((await RxDraftService.get(clinic, visit))?.draft.diagnosis, "Dry eye, mild");
    assert.equal(await RxDraftService.get(otherClinic, visit), null);
    await assert.rejects(RxDraftService.assertAppointment(otherClinic, visit, null), OpdNotFoundError);
    await assert.rejects(RxDraftService.assertAppointment(clinic, visit, [otherBranch]), OpdNotFoundError);
    await RxDraftService.remove(otherClinic, visit);
    assert.ok(await RxDraftService.get(clinic, visit));
    await RxDraftService.remove(clinic, visit);
    assert.equal(await RxDraftService.get(clinic, visit), null);
  });
});

describe("Medicine names", () => {
  const ground = (spokenName: string, namesChecked: boolean) =>
    PrescriptionDomainService.groundExtractionMedicines(
      clinic,
      [{ spokenName, dosage: "1 drop", frequency: "1-0-1", durationDays: 5, instructions: "", confidence: 1 }],
      { namesChecked }
    ).then(([item]) => item);

  before(async () => {
    await db.insert(medicineMaster).values({
      organizationId: clinic,
      brandName: "Moxitest Eye Drops",
      genericName: "moxitestacin",
      form: "DROPS",
    });
  });

  it("are never replaced by a medicine that only looks alike", async () => {
    for (const namesChecked of [true, false]) {
      const other = await ground("Drops X", namesChecked);
      assert.equal(other.brandName, "Drops X");
      assert.equal(other.medicineMasterId, null);
      assert.equal(other.needsReview, true);
    }
    // Read on screen: another product of the same family stays what was written.
    assert.equal((await ground("Moxitest D Eye Drops", true)).brandName, "Moxitest D Eye Drops");
  });

  it("are linked to the clinic's catalog when they are the same", async () => {
    const same = await ground("moxitest eye drops", true);
    assert.equal(same.brandName, "Moxitest Eye Drops");
    assert.equal(same.genericName, "moxitestacin");
    assert.equal(same.needsReview, false);
  });
});

describe("Reports and audit log", () => {
  const range = { from: "2031-03-01", to: "2031-03-31" };

  it("runs every report and shows nothing of another clinic or without a branch", async () => {
    const ids = Object.keys(REPORTS) as ReportId[];
    const count = async (clinicId: string, branchIds: string[] | null) => {
      const results = await Promise.all(
        ids.map((reportId) => ReportService.run(clinicId, { reportId, ...range, branchIds }))
      );
      return results.reduce((sum, result) => sum + result.rows.length, 0);
    };
    assert.ok((await count(clinic, null)) > 0);
    assert.equal(await count(otherClinic, null), 0);
    assert.equal(await count(clinic, []), 0);
  });

  it("hides money reports from people without that permission", () => {
    const all = reportCategoriesFor(true).flatMap((c) => c.reports);
    const some = reportCategoriesFor(false).flatMap((c) => c.reports);
    assert.ok(some.length > 0 && some.length < all.length);
  });

  it("counts periods from the clinic's day", () => {
    assert.deepEqual(datesOfPeriod("last_month", "2031-03-10"), { from: "2031-02-01", to: "2031-02-28" });
    assert.deepEqual(datesOfPeriod("last7", "2031-03-03"), { from: "2031-02-25", to: "2031-03-03" });
  });

  it("lists changes of the clinic and its branches only", async () => {
    const today = new Date();
    const day = (shift: number) => new Date(today.getTime() + shift * 86_400_000).toISOString().slice(0, 10);
    const list = (organizationId: string, branchIds: string[] | null) =>
      AuditService.list(organizationId, { from: day(-1), to: day(1), page: 1, branchIds, withoutBranch: false });
    assert.ok((await list(clinic, null)).entries.length > 0);
    assert.equal((await list(clinic, [otherBranch])).entries.length, 0);
    assert.equal((await list(otherClinic, null)).entries.length, 0);
  });

  it("describes a change in words without internal ids", () => {
    assert.deepEqual(auditDetails({ status: "DRAFT" }, { status: "FINAL", documentId: id() }), [
      { label: "Status", before: "DRAFT", after: "FINAL" },
    ]);
    const [long] = auditDetails({ values: "x".repeat(1000) }, {});
    assert.ok((long.before ?? "").length <= 301);
  });
});
