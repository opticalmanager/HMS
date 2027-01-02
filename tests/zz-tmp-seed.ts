import fs from "node:fs";
import { hashPassword } from "better-auth/crypto";
import { db } from "@/lib/drizzle";
import * as s from "@/db/schema";
const S = "C:/Users/Gaurav/AppData/Local/Temp/claude/s/740992297544/scratchpad/pg";
const id = () => crypto.randomUUID();
const day = (n: number) => new Date(Date.now() + n * 864e5);
const iso = (n: number) => day(n).toISOString().slice(0, 10);
async function main() {
  const [org, userId, branchId, doctorId, patientId] = [id(), id(), id(), id(), id()];
  const password = "Test-" + id().slice(0, 12);
  await db.insert(s.organizations).values({ id: org, name: "Demo Eye Clinic", slug: "demo" });
  await db.insert(s.user).values({ id: userId, name: "Demo Owner", email: "owner@example.test", emailVerified: true });
  await db.insert(s.account).values({ id: id(), userId, accountId: userId, providerId: "credential", password: await hashPassword(password) });
  await db.insert(s.member).values({ organizationId: org, userId, role: "owner" });
  await db.insert(s.profiles).values({ id: userId, organizationId: org, fullName: "Demo Owner", role: "owner" } as never);
  await db.insert(s.branches).values({ id: branchId, organizationId: org, name: "Main", branchCode: "MAIN", addressLine1: "1", city: "Pune", pincode: "411001", phone: "+919800000000" });
  await db.insert(s.doctors).values({ id: doctorId, organizationId: org, fullName: "Dr. Meera Rao", specialty: "Ophthalmology" });
  await db.insert(s.patients).values({ id: patientId, organizationId: org, branchId, uhid: "MRD-1001", fullName: "Asha Example", phone: "+919811111111", gender: "female", age: 34, allergies: ["Penicillin (severe)"] });
  const visit = async (n: number, token: number, status: "completed" | "scheduled") => {
    const [a] = await db.insert(s.appointments).values({ organizationId: org, branchId, patientId, doctorId, department: "Eye", tokenNumber: token, appointmentDate: iso(n), timeSlot: "10:30", status }).returning();
    return a.id;
  };
  const v1 = await visit(-2, 1, "completed"), v0 = await visit(-40, 1, "completed");
  await visit(7, 2, "scheduled");
  const rx = async (appointmentId: string, n: number, status: "APPROVED" | "DRAFT", diagnosis: string) => {
    const [r] = await db.insert(s.prescriptions).values({
      organizationId: org, branchId, patientId, doctorId, appointmentId, status, diagnosis, createdAt: day(n), approvedAt: status === "APPROVED" ? day(n) : null,
      itemsJson: [
        { brandName: "Tab Azithral 500", dosage: "1-0-0", frequency: "Once daily", durationDays: 5, instructions: "After food" },
        { brandName: "Moxicip Eye Drops", dosage: "1 drop", frequency: "TDS", durationDays: 10, instructions: "Right eye" },
        { brandName: "Refresh Tears", dosage: "1 drop", frequency: "QID", durationDays: 30 },
      ],
      therapiesJson: [{ therapyName: "OCT Macula", itemType: "test" }],
    } as never).returning();
    return r.id;
  };
  const r1 = await rx(v1, -2, "APPROVED", "Bacterial conjunctivitis");
  await rx(v0, -40, "APPROVED", "Dry eye");
  await rx(v1, 0, "DRAFT", "Follow-up");
  const inv = async (no: string, status: "ISSUED" | "DRAFT" | "PAID", total: number, due: number, items: object[], appointmentId: string) =>
    db.insert(s.invoices).values({ billerId: userId, organizationId: org, branchId, patientId, appointmentId, invoiceNumber: no, status, paymentStatus: due === 0 ? "paid" : "partial", items, subtotal: String(total), taxTotal: "0", discountTotal: "0", grandTotal: String(total), amountPaid: String(total - due), balanceDue: String(due) } as never);
  const line = (description: string, unitPrice: number, more = {}) => ({ id: id(), name: description, description, quantity: 1, unitPrice, amount: unitPrice, taxRate: 0, gstRate: 0, taxAmount: 0, total: unitPrice, ...more });
  await inv("INV-0002", "ISSUED", 740, 240, [line("Consultation", 500), line("Moxicip Eye Drops", 240, { prescriptionId: r1, prescriptionItem: 1 })], v1);
  await inv("INV-0001", "PAID", 500, 0, [line("Consultation", 500)], v0);
  await inv("INV-0003", "DRAFT", 180, 180, [line("Refresh Tears", 180, { prescriptionId: r1, prescriptionItem: 2 })], v1);
  fs.writeFileSync(`${S}/login.json`, JSON.stringify({ email: "owner@example.test", password, patientId }));
  process.exit(0);
}
main().catch((e) => { console.error(String(e.cause ?? e).slice(0, 500)); process.exit(1); });
