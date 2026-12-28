import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients } from "@/db/schema/patients";
import { branches } from "@/db/schema/branches";
import { appointments } from "@/db/schema/appointments";
import { doctors } from "@/db/schema/doctors";
import { organizations } from "@/db/schema/organizations";
import { BillingDomainService } from "@/services/domain/billing-service";
import { verifyPublicInvoiceToken } from "@/lib/public-invoice-token";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const verified = verifyPublicInvoiceToken(token);
    if (!verified) {
      return NextResponse.json(
        { success: false, error: "Invalid or expired invoice link." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { organizationId, invoiceId } = verified;
    const invoice = await BillingDomainService.getInvoiceById(organizationId, invoiceId);
    if (!invoice) {
      return NextResponse.json(
        { success: false, error: "Invoice not found." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const [payments, patientRows, branchRows, orgRows, appointmentDocRows] = await Promise.all([
      BillingDomainService.listPayments(organizationId, invoiceId),
      db
        .select({
          uhid: patients.uhid,
          fullName: patients.fullName,
          age: patients.age,
          gender: patients.gender,
          address: patients.address,
        })
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, invoice.patientId)))
        .limit(1),
      db
        .select({
          name: branches.name,
          addressLine1: branches.addressLine1,
          city: branches.city,
          pincode: branches.pincode,
          phone: branches.phone,
        })
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, invoice.branchId)))
        .limit(1),
      db
        .select({
          name: organizations.name,
          logoUrl: organizations.logoUrl,
        })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1),
      invoice.appointmentId
        ? db
            .select({ doctorName: doctors.fullName })
            .from(appointments)
            .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
            .where(
              and(
                eq(appointments.organizationId, organizationId),
                eq(appointments.id, invoice.appointmentId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    return NextResponse.json(
      {
        success: true,
        invoice: {
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          status: invoice.status,
          invoiceType: invoice.invoiceType,
          items: invoice.items,
          subtotal: invoice.subtotal,
          taxTotal: invoice.taxTotal,
          discountTotal: invoice.discountTotal,
          grandTotal: invoice.grandTotal,
          amountPaid: invoice.amountPaid,
          balanceDue: invoice.balanceDue,
          paymentStatus: invoice.paymentStatus,
          paymentMode: invoice.paymentMode,
          notes: invoice.notes,
          createdAt: invoice.createdAt,
          billingEntitySnapshotJson: invoice.billingEntitySnapshotJson,
        },
        payments: payments.map((p) => ({
          id: p.id,
          receiptNumber: p.receiptNumber,
          amount: p.amount,
          paymentMode: p.paymentMode,
          transactionReference: p.transactionReference,
          paymentTimestamp: p.paymentTimestamp,
        })),
        patient: patientRows[0] ?? null,
        branch: branchRows[0] ?? null,
        clinic: orgRows[0] ?? null,
        doctorName: appointmentDocRows[0]?.doctorName ?? "",
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: "Unable to load invoice." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
