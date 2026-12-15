import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients } from "@/db/schema/patients";
import { branches } from "@/db/schema/branches";
import { appointments } from "@/db/schema/appointments";
import { doctors } from "@/db/schema/doctors";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { BillingDomainService } from "@/services/domain/billing-service";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId, user } = await requireClinicSession(
      { billing: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid invoice UUID" },
        { status: 400 }
      );
    }

    const invoice = await BillingDomainService.getInvoiceById(clinicId, id);
    if (!invoice) {
      return NextResponse.json(
        { success: false, error: "Invoice not found.", code: "INVOICE_NOT_FOUND" },
        { status: 404 }
      );
    }

    const [payments, patientRows, branchRows, appointmentDocRows] = await Promise.all([
      BillingDomainService.listPayments(clinicId, id),
      db
        .select({
          id: patients.id,
          uhid: patients.uhid,
          fullName: patients.fullName,
          phone: patients.phone,
          phoneE164: patients.phoneE164,
          age: patients.age,
          gender: patients.gender,
          address: patients.address,
        })
        .from(patients)
        .where(and(eq(patients.organizationId, clinicId), eq(patients.id, invoice.patientId)))
        .limit(1),
      db
        .select({
          id: branches.id,
          name: branches.name,
          branchCode: branches.branchCode,
        })
        .from(branches)
        .where(and(eq(branches.organizationId, clinicId), eq(branches.id, invoice.branchId)))
        .limit(1),
      invoice.appointmentId
        ? db
            .select({
              doctorName: doctors.fullName,
              specialty: doctors.specialty,
            })
            .from(appointments)
            .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
            .where(
              and(
                eq(appointments.organizationId, clinicId),
                eq(appointments.id, invoice.appointmentId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    return NextResponse.json({
      success: true,
      invoice,
      payments,
      patient: patientRows[0] ?? null,
      branch: branchRows[0] ?? null,
      doctorName: appointmentDocRows[0]?.doctorName ?? "",
      operatorName: user.name || "",
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
