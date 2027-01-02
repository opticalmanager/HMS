import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { invoices } from "@/db/schema/billing";
import { carePlans } from "@/db/schema/care-plans";
import { doctors } from "@/db/schema/doctors";
import { prescriptions } from "@/db/schema/prescriptions";
import { testOrders } from "@/db/schema/test-orders";
import { collectTestOrderIds } from "@/lib/opd/test-orders";
import { collectBilledPlans, parseSessionCount, type PlanTherapy } from "@/lib/opd/therapy-plan";
import type { PatientCareSummary } from "@/lib/patients/care-summary";
import {
  billStatusOf,
  indexMedicineBills,
  medicineBilling,
  medicineCourse,
  medicineQuantity,
  type BilledOn,
  type BillForStatus,
} from "@/lib/patients/medicine-billing";
import { MedicineBillingService } from "@/services/domain/medicine-billing-service";
import { isMissingTable } from "@/services/domain/patient-document-service";

const MAX_ROWS = 100;
const UNBILLED: BilledOn = { status: "NOT_BILLED", invoiceId: null, invoiceNumber: null };

/** The bill that each ordered test or therapy is on. An issued bill wins over a draft. */
function indexBills(bills: BillForStatus[], idsOf: (items: unknown) => Iterable<string>) {
  const index = new Map<string, BilledOn>();
  for (const bill of bills) {
    const status = billStatusOf(bill);
    if (!status) continue;
    for (const id of idsOf(bill.items)) {
      const known = index.get(id);
      if (known && (known.status !== "DRAFT_BILL" || status === "DRAFT_BILL")) continue;
      index.set(id, { status, invoiceId: bill.id, invoiceNumber: bill.invoiceNumber });
    }
  }
  return index;
}

export class PatientCareService {
  /** The caller has already checked that this person may open the patient. */
  static async getSummary(
    organizationId: string,
    patientId: string,
    options: { canViewBilling: boolean }
  ): Promise<PatientCareSummary> {
    const { canViewBilling } = options;
    const [rxRows, testRows, planRows, bills, [totals]] = await Promise.all([
      db
        .select({
          id: prescriptions.id,
          appointmentId: prescriptions.appointmentId,
          status: prescriptions.status,
          items: prescriptions.itemsJson,
          approvedAt: prescriptions.approvedAt,
          createdAt: prescriptions.createdAt,
          doctorName: doctors.fullName,
        })
        .from(prescriptions)
        .leftJoin(
          doctors,
          and(eq(prescriptions.doctorId, doctors.id), eq(doctors.organizationId, organizationId))
        )
        .where(
          and(eq(prescriptions.organizationId, organizationId), eq(prescriptions.patientId, patientId))
        )
        .orderBy(desc(prescriptions.createdAt))
        .limit(MAX_ROWS),
      db
        .select()
        .from(testOrders)
        .where(and(eq(testOrders.organizationId, organizationId), eq(testOrders.patientId, patientId)))
        .orderBy(desc(testOrders.orderedAt))
        .limit(MAX_ROWS)
        .catch((error: unknown) => {
          if (isMissingTable(error)) return [];
          throw error;
        }),
      db
        .select({
          plan: carePlans,
          invoiceNumber: invoices.invoiceNumber,
          invoiceStatus: invoices.status,
          paymentStatus: invoices.paymentStatus,
        })
        .from(carePlans)
        .leftJoin(
          invoices,
          and(eq(invoices.id, carePlans.invoiceId), eq(invoices.organizationId, organizationId))
        )
        .where(and(eq(carePlans.organizationId, organizationId), eq(carePlans.patientId, patientId)))
        .orderBy(desc(carePlans.createdAt))
        .limit(MAX_ROWS),
      canViewBilling ? MedicineBillingService.billsOf(organizationId, patientId) : [],
      canViewBilling
        ? db
            .select({
              billed: sql<string>`coalesce(sum(${invoices.grandTotal}) filter (where ${invoices.status} in ('ISSUED', 'PAID')), 0)`,
              paid: sql<string>`coalesce(sum(${invoices.amountPaid}) filter (where ${invoices.status} in ('ISSUED', 'PAID')), 0)`,
              balanceDue: sql<string>`coalesce(sum(${invoices.balanceDue}) filter (where ${invoices.status} in ('ISSUED', 'PAID')), 0)`,
              unpaidBills: sql<string>`count(*) filter (where ${invoices.status} in ('ISSUED', 'PAID') and ${invoices.balanceDue} > 0)`,
              draftBills: sql<string>`count(*) filter (where ${invoices.status} = 'DRAFT')`,
            })
            .from(invoices)
            .where(and(eq(invoices.organizationId, organizationId), eq(invoices.patientId, patientId)))
        : [null],
    ]);

    const medicineBills = indexMedicineBills(bills);
    const testBills = indexBills(bills, collectTestOrderIds);
    const planBills = indexBills(bills, (items) => collectBilledPlans(items).keys());

    return {
      medicines: rxRows.flatMap((rx) => {
        const prescribedAt = rx.approvedAt ?? rx.createdAt;
        return rx.items.map((item, prescriptionItem) => ({
          prescriptionId: rx.id,
          prescriptionItem,
          appointmentId: rx.appointmentId,
          prescribedAt: prescribedAt.toISOString(),
          doctorName: rx.doctorName,
          name: item.brandName || item.genericName || "Medicine",
          genericName: item.brandName ? (item.genericName ?? null) : null,
          dosage: item.dosage ?? "",
          frequency: item.frequency ?? "",
          durationDays: item.durationDays || null,
          instructions: item.instructions ?? "",
          quantity: medicineQuantity(item),
          course: medicineCourse({ status: rx.status, prescribedAt }, item.durationDays),
          bill: canViewBilling
            ? medicineBilling(medicineBills, { prescriptionId: rx.id, prescriptionItem }, prescribedAt)
            : null,
        }));
      }),
      tests: testRows.map((test) => ({
        id: test.id,
        appointmentId: test.appointmentId,
        name: test.testName,
        orderedAt: test.orderedAt.toISOString(),
        isCancelled: test.cancelledAt !== null,
        bill: canViewBilling ? (testBills.get(test.id) ?? UNBILLED) : null,
      })),
      therapies: planRows.map(({ plan, invoiceNumber, invoiceStatus, paymentStatus }) => {
        const therapies = plan.therapiesJson as PlanTherapy[];
        const packageStatus = invoiceStatus
          ? billStatusOf({ status: invoiceStatus, paymentStatus })
          : null;
        return {
          id: plan.id,
          consultationId: plan.opdConsultationId,
          name: plan.planName,
          status: plan.status,
          sessions:
            plan.totalSessions || Math.max(0, ...therapies.map((t) => parseSessionCount(t.duration))),
          completedSessions: plan.completedSessions,
          isWithdrawn: therapies.length > 0 && therapies.every((t) => Boolean(t.withdrawnAt)),
          isOpdOrder: plan.source === "OPD_CONSULTATION",
          createdAt: plan.createdAt.toISOString(),
          bill: !canViewBilling
            ? null
            : packageStatus
              ? { status: packageStatus, invoiceId: plan.invoiceId, invoiceNumber }
              : (planBills.get(plan.id) ?? UNBILLED),
        };
      }),
      money: totals
        ? {
            billed: Number(totals.billed),
            paid: Number(totals.paid),
            balanceDue: Number(totals.balanceDue),
            unpaidBills: Number(totals.unpaidBills),
            draftBills: Number(totals.draftBills),
          }
        : null,
    };
  }
}
