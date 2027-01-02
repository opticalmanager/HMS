import "server-only";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { invoices } from "@/db/schema/billing";
import { prescriptions } from "@/db/schema/prescriptions";
import {
  collectMedicineLinks,
  hasRepeatedMedicine,
  indexMedicineBills,
  medicineLinkKey,
  medicineQuantity,
  type BillableMedicine,
  type BillForStatus,
} from "@/lib/patients/medicine-billing";
import type { Tx } from "@/services/domain/visit-orders";

/** A medicine was billed already, is not approved, or belongs to someone else. */
export class MedicineNotBillableError extends Error {
  status = 409;
  code = "MEDICINE_NOT_BILLABLE";
  constructor(message: string) {
    super(message);
    this.name = "MedicineNotBillableError";
  }
}

const nameOf = (item: { brandName?: string; genericName?: string } | undefined) =>
  item?.brandName || item?.genericName || "Medicine";

/** Which prescribed medicines are on which bill. The bills themselves hold the link. */
export class MedicineBillingService {
  /** Every bill of the patient that is not cancelled, newest first. */
  static async billsOf(
    organizationId: string,
    patientId: string,
    client: Tx | typeof db = db
  ): Promise<BillForStatus[]> {
    return client
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        status: invoices.status,
        paymentStatus: invoices.paymentStatus,
        items: invoices.items,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, organizationId),
          eq(invoices.patientId, patientId),
          ne(invoices.status, "VOID")
        )
      )
      .orderBy(desc(invoices.createdAt));
  }

  /** The medicines of one approved prescription that are not on an issued bill. */
  static async listBillable(
    organizationId: string,
    prescriptionId: string,
    branchLimit: string[] | null
  ): Promise<{ medicines: BillableMedicine[]; isVisitBilled: boolean } | null> {
    if (branchLimit?.length === 0) return null;
    const [rx] = await db
      .select()
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.organizationId, organizationId),
          eq(prescriptions.id, prescriptionId),
          eq(prescriptions.status, "APPROVED"),
          branchLimit ? inArray(prescriptions.branchId, branchLimit) : undefined
        )
      )
      .limit(1);
    if (!rx) return null;

    const [bills, visitBills] = await Promise.all([
      this.billsOf(organizationId, rx.patientId),
      rx.appointmentId
        ? db
            .select({ id: invoices.id })
            .from(invoices)
            .where(
              and(
                eq(invoices.organizationId, organizationId),
                eq(invoices.appointmentId, rx.appointmentId),
                inArray(invoices.status, ["ISSUED", "PAID"])
              )
            )
            .limit(1)
        : [],
    ]);
    const billed = indexMedicineBills(bills.filter((bill) => bill.status !== "DRAFT"));
    return {
      medicines: rx.itemsJson.flatMap((item, prescriptionItem) =>
        billed.has(medicineLinkKey({ prescriptionId, prescriptionItem }))
          ? []
          : [{ prescriptionId, prescriptionItem, name: nameOf(item), quantity: medicineQuantity(item) }]
      ),
      isVisitBilled: visitBills.length > 0,
    };
  }

  /**
   * Rejects a bill with a medicine that is billed already, not approved, or someone else's.
   * With `tx` it runs while the bill is issued and waits for other bills of the patient, so that
   * two cashiers cannot bill one medicine twice.
   */
  static async assertBillable(
    organizationId: string,
    patientId: string,
    items: unknown,
    issuing?: { tx: Tx; invoiceId: string }
  ): Promise<void> {
    const links = collectMedicineLinks(items);
    if (links.length === 0) return;
    if (hasRepeatedMedicine(items)) {
      throw new MedicineNotBillableError("A prescribed medicine is on this bill twice. Remove one of the lines.");
    }
    const client = issuing?.tx ?? db;
    if (issuing) {
      await issuing.tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`medicine-bills:${organizationId}:${patientId}`}))`
      );
    }

    const found = await client
      .select({ id: prescriptions.id, status: prescriptions.status, items: prescriptions.itemsJson })
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.organizationId, organizationId),
          eq(prescriptions.patientId, patientId),
          inArray(prescriptions.id, [...new Set(links.map((link) => link.prescriptionId))])
        )
      );
    const byId = new Map(found.map((rx) => [rx.id, rx]));
    for (const link of links) {
      const rx = byId.get(link.prescriptionId);
      if (!rx?.items[link.prescriptionItem]) {
        throw new MedicineNotBillableError("A medicine on this bill does not belong to this patient.");
      }
      if (rx.status !== "APPROVED") {
        throw new MedicineNotBillableError(
          "The doctor has not approved this prescription yet, so its medicines cannot be billed."
        );
      }
    }

    const bills = await this.billsOf(organizationId, patientId, client);
    const billed = indexMedicineBills(
      bills.filter((bill) => bill.status !== "DRAFT" && bill.id !== issuing?.invoiceId)
    );
    const twice = links.filter((link) => billed.has(medicineLinkKey(link)));
    if (twice.length > 0) {
      const names = twice.map((link) => {
        const name = nameOf(byId.get(link.prescriptionId)?.items[link.prescriptionItem]);
        return `${name} (${billed.get(medicineLinkKey(link))?.invoiceNumber})`;
      });
      throw new MedicineNotBillableError(
        `Already on another bill: ${names.join(", ")}. Remove it from this bill.`
      );
    }
  }
}
