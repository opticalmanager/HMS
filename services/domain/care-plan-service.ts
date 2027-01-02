import "server-only";
import crypto from "node:crypto";
import { eq, and, desc, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { carePlans, type CarePlanEntity } from "@/db/schema/care-plans";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { branches } from "@/db/schema/branches";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { appointments } from "@/db/schema/appointments";
import { invoices, type InvoiceEntity } from "@/db/schema/billing";
import { auditLogs } from "@/db/schema/audit";
import type { PrescriptionTherapyItem } from "@/db/schema/prescriptions";
import {
  AppointmentDomainService,
  type AppointmentActorContext,
  type AppointmentSeriesSummary,
  type AppointmentWithDetails,
} from "@/services/domain/appointment-service";
import {
  BillingDomainService,
  type GroundedInvoiceItem,
} from "@/services/domain/billing-service";

export type CarePlanStatus = "DRAFT" | "ACTIVE" | "COMPLETED" | "CANCELLED";
export type CarePlanBillingStatus =
  | "NOT_BILLED"
  | "INVOICED"
  | "PARTIALLY_PAID"
  | "PAID"
  | "VOID";
export type CarePlanRecurrencePattern =
  | "DAILY"
  | "WEEKLY"
  | "WEEKDAYS"
  | "ALTERNATE"
  | "CUSTOM_DATES";
export type CarePlanSource = "DIRECT" | "OPD_PRESCRIPTION" | "OPD_CONSULTATION";

export class CarePlanNotFoundError extends Error {
  status = 404;
  code = "CARE_PLAN_NOT_FOUND";
  constructor(message = "Care plan not found in this clinic.") {
    super(message);
    this.name = "CarePlanNotFoundError";
  }
}

export class CarePlanValidationError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "CARE_PLAN_INVALID") {
    super(message);
    this.name = "CarePlanValidationError";
    this.status = status;
    this.code = code;
  }
}

export interface CarePlanProgress {
  totalSessions: number;
  completedSessions: number;
  cancelledSessions: number;
  upcomingSessions: number;
  nextSessionDate: string | null;
  lastSessionDate: string | null;
  status: CarePlanStatus;
}

export interface CarePlanSummary extends Omit<CarePlanEntity, "billingStatus" | "amountPaid"> {
  billingStatus: CarePlanBillingStatus;
  amountPaid: string;
  patientName: string | null;
  patientPhone: string | null;
  patientUhid: string | null;
  doctorName: string | null;
  branchName: string | null;
  appointmentTypeName: string | null;
  progress: CarePlanProgress;
  invoiceNumber: string | null;
  invoiceStatus: InvoiceEntity["status"] | null;
  invoiceBalanceDue: string | null;
}

export interface CarePlanDetail {
  carePlan: CarePlanSummary;
  progress: CarePlanProgress;
  appointments: AppointmentWithDetails[];
  invoice: InvoiceEntity | null;
}

export interface CreateCarePlanInput {
  patientId: string;
  doctorId: string;
  branchId?: string | null;
  appointmentTypeId?: string | null;
  department?: string | null;
  planName?: string | null;
  diagnosis?: string | null;
  notes?: string | null;
  totalSessions?: number;
  startDate?: string | null;
  endDate?: string | null;
  recurrencePattern?: CarePlanRecurrencePattern | null;
  packagePrice?: number | string | null;
  source?: CarePlanSource;
  prescriptionId?: string | null;
  opdConsultationId?: string | null;
  therapiesJson?: PrescriptionTherapyItem[];
  now?: Date;
}

export interface UpdateCarePlanInput {
  planName?: string | null;
  diagnosis?: string | null;
  notes?: string | null;
  totalSessions?: number;
  startDate?: string | null;
  endDate?: string | null;
  recurrencePattern?: CarePlanRecurrencePattern | null;
  packagePrice?: number | string | null;
  appointmentTypeId?: string | null;
  department?: string | null;
  now?: Date;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseMoney(value: number | string | null | undefined, label: string): number {
  if (value === undefined || value === null || value === "") return 0;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new CarePlanValidationError(`${label} must be a non-negative number.`, 400, "INVALID_AMOUNT");
  }
  return Math.round(num * 100) / 100;
}

function deriveBillingStatus(
  invoice: InvoiceEntity | null,
  fallback: CarePlanEntity["billingStatus"]
): CarePlanBillingStatus {
  if (!invoice) return fallback as CarePlanBillingStatus;
  if (invoice.status === "VOID") return "VOID";
  if (invoice.paymentStatus === "paid" || invoice.status === "PAID") return "PAID";
  if (invoice.paymentStatus === "partially_paid") return "PARTIALLY_PAID";
  if (invoice.status === "DRAFT") return "NOT_BILLED";
  return "INVOICED";
}

/** The bill may also have other items, so no more than the price of the plan counts for it. */
function paidForPlan(carePlan: CarePlanEntity, invoice: InvoiceEntity | null): string {
  if (!invoice) return carePlan.amountPaid;
  const price = Number(carePlan.packagePrice);
  return price > 0 && Number(invoice.amountPaid) > price
    ? carePlan.packagePrice
    : invoice.amountPaid;
}

function buildProgress(
  carePlan: CarePlanEntity,
  series: AppointmentSeriesSummary | undefined
): CarePlanProgress {
  if (!series) {
    return {
      totalSessions: carePlan.totalSessions,
      completedSessions: carePlan.completedSessions,
      cancelledSessions: carePlan.cancelledSessions,
      upcomingSessions: 0,
      nextSessionDate: null,
      lastSessionDate: carePlan.endDate ?? null,
      status: carePlan.status as CarePlanStatus,
    };
  }
  return {
    totalSessions: Math.max(
      series.totalSessions,
      carePlan.totalSessions,
      series.completedSessions + series.cancelledSessions + series.upcomingSessions
    ),
    completedSessions: series.completedSessions,
    cancelledSessions: series.cancelledSessions,
    upcomingSessions: series.upcomingSessions,
    nextSessionDate: series.nextSessionDate ?? null,
    lastSessionDate: series.lastSessionDate,
    status: series.status,
  };
}

const STATUS_ORDER: Record<CarePlanStatus, number> = {
  ACTIVE: 0,
  DRAFT: 1,
  COMPLETED: 2,
  CANCELLED: 3,
};

export class CarePlanDomainService {
  /**
   * Lists care plans for the active clinic with live session progress and derived billing state.
   * Every query is tenant-scoped and optionally branch-scoped.
   */
  static async listCarePlans(
    clinicId: string,
    options: {
      patientId?: string;
      doctorId?: string;
      branchId?: string;
      allowedBranchIds?: string[];
      status?: CarePlanStatus;
      source?: CarePlanSource;
      limit?: number;
    } = {}
  ): Promise<CarePlanSummary[]> {
    const conditions = [eq(carePlans.organizationId, clinicId)];

    if (options.patientId) conditions.push(eq(carePlans.patientId, options.patientId));
    if (options.doctorId && options.doctorId !== "all") {
      conditions.push(eq(carePlans.doctorId, options.doctorId));
    }
    if (options.allowedBranchIds) {
      if (options.allowedBranchIds.length === 0) return [];
      if (options.branchId && options.branchId !== "all") {
        if (!options.allowedBranchIds.includes(options.branchId)) return [];
        conditions.push(eq(carePlans.branchId, options.branchId));
      } else {
        conditions.push(inArray(carePlans.branchId, options.allowedBranchIds));
      }
    } else if (options.branchId && options.branchId !== "all") {
      conditions.push(eq(carePlans.branchId, options.branchId));
    }
    if (options.source) conditions.push(eq(carePlans.source, options.source));

    const rows = await db
      .select({
        carePlan: carePlans,
        patientName: patients.fullName,
        patientPhone: patients.phoneE164,
        patientRawPhone: patients.phone,
        patientUhid: patients.uhid,
        doctorName: doctors.fullName,
        branchName: branches.name,
        appointmentTypeName: appointmentTypes.name,
        invoice: invoices,
      })
      .from(carePlans)
      .leftJoin(
        patients,
        and(eq(carePlans.patientId, patients.id), eq(patients.organizationId, clinicId))
      )
      .leftJoin(
        doctors,
        and(eq(carePlans.doctorId, doctors.id), eq(doctors.organizationId, clinicId))
      )
      .leftJoin(
        branches,
        and(eq(carePlans.branchId, branches.id), eq(branches.organizationId, clinicId))
      )
      .leftJoin(
        appointmentTypes,
        and(
          eq(carePlans.appointmentTypeId, appointmentTypes.id),
          eq(appointmentTypes.organizationId, clinicId)
        )
      )
      .leftJoin(
        invoices,
        and(eq(carePlans.invoiceId, invoices.id), eq(invoices.organizationId, clinicId))
      )
      .where(and(...conditions))
      .orderBy(desc(carePlans.updatedAt))
      .limit(500);

    const seriesList = await AppointmentDomainService.listSeries(clinicId, {
      branchId: options.branchId,
      allowedBranchIds: options.allowedBranchIds,
      limit: 500,
    });
    const seriesMap = new Map(seriesList.map((s) => [s.seriesId, s]));

    const summaries: CarePlanSummary[] = rows.map((r) => {
      const progress = buildProgress(r.carePlan, seriesMap.get(r.carePlan.id));
      return {
        ...r.carePlan,
        patientName: r.patientName ?? null,
        patientPhone: r.patientPhone ?? r.patientRawPhone ?? null,
        patientUhid: r.patientUhid ?? null,
        doctorName: r.doctorName ?? null,
        branchName: r.branchName ?? null,
        appointmentTypeName: r.appointmentTypeName ?? null,
        billingStatus: deriveBillingStatus(r.invoice, r.carePlan.billingStatus),
        amountPaid: paidForPlan(r.carePlan, r.invoice),
        progress,
        invoiceNumber: r.invoice?.invoiceNumber ?? null,
        invoiceStatus: r.invoice?.status ?? null,
        invoiceBalanceDue: r.invoice?.balanceDue ?? null,
      };
    });

    const filtered = options.status
      ? summaries.filter((s) => s.progress.status === options.status)
      : summaries;

    filtered.sort((a, b) => {
      const orderDiff = STATUS_ORDER[a.progress.status] - STATUS_ORDER[b.progress.status];
      if (orderDiff !== 0) return orderDiff;
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    });

    const limit = Math.max(1, Math.min(200, options.limit || 100));
    return filtered.slice(0, limit);
  }

  /**
   * Loads a single care plan with live progress, all session rows and the linked package invoice.
   */
  static async getCarePlanById(
    clinicId: string,
    carePlanId: string
  ): Promise<CarePlanDetail | null> {
    const [row] = await db
      .select({
        carePlan: carePlans,
        patientName: patients.fullName,
        patientPhone: patients.phoneE164,
        patientRawPhone: patients.phone,
        patientUhid: patients.uhid,
        doctorName: doctors.fullName,
        branchName: branches.name,
        appointmentTypeName: appointmentTypes.name,
        invoice: invoices,
      })
      .from(carePlans)
      .leftJoin(
        patients,
        and(eq(carePlans.patientId, patients.id), eq(patients.organizationId, clinicId))
      )
      .leftJoin(
        doctors,
        and(eq(carePlans.doctorId, doctors.id), eq(doctors.organizationId, clinicId))
      )
      .leftJoin(
        branches,
        and(eq(carePlans.branchId, branches.id), eq(branches.organizationId, clinicId))
      )
      .leftJoin(
        appointmentTypes,
        and(
          eq(carePlans.appointmentTypeId, appointmentTypes.id),
          eq(appointmentTypes.organizationId, clinicId)
        )
      )
      .leftJoin(
        invoices,
        and(eq(carePlans.invoiceId, invoices.id), eq(invoices.organizationId, clinicId))
      )
      .where(and(eq(carePlans.organizationId, clinicId), eq(carePlans.id, carePlanId)))
      .limit(1);

    if (!row) return null;

    const seriesDetail = await AppointmentDomainService.getSeriesById(clinicId, carePlanId);
    const progress = buildProgress(row.carePlan, seriesDetail?.summary);

    const carePlan: CarePlanSummary = {
      ...row.carePlan,
      patientName: row.patientName ?? null,
      patientPhone: row.patientPhone ?? row.patientRawPhone ?? null,
      patientUhid: row.patientUhid ?? null,
      doctorName: row.doctorName ?? null,
      branchName: row.branchName ?? null,
      appointmentTypeName: row.appointmentTypeName ?? null,
      billingStatus: deriveBillingStatus(row.invoice, row.carePlan.billingStatus),
      amountPaid: paidForPlan(row.carePlan, row.invoice),
      progress,
      invoiceNumber: row.invoice?.invoiceNumber ?? null,
      invoiceStatus: row.invoice?.status ?? null,
      invoiceBalanceDue: row.invoice?.balanceDue ?? null,
    };

    return {
      carePlan,
      progress,
      appointments: seriesDetail?.appointments ?? [],
      invoice: row.invoice ?? null,
    };
  }

  /**
   * Creates a standalone care plan (typically from an OPD therapy prescription).
   * The plan starts as DRAFT with zero sessions until reception schedules them.
   */
  static async createCarePlan(
    clinicId: string,
    input: CreateCarePlanInput,
    actor?: AppointmentActorContext
  ): Promise<CarePlanEntity> {
    const now = input.now ?? new Date();
    const totalSessions = input.totalSessions ?? 0;
    if (!Number.isInteger(totalSessions) || totalSessions < 0 || totalSessions > 60) {
      throw new CarePlanValidationError(
        "Total sessions must be an integer between 0 and 60.",
        400,
        "INVALID_SESSION_COUNT"
      );
    }
    const packagePrice = parseMoney(input.packagePrice, "Package price");
    if (input.startDate && !DATE_RE.test(input.startDate)) {
      throw new CarePlanValidationError("Start date must be YYYY-MM-DD.", 400, "INVALID_DATE");
    }
    if (input.endDate && !DATE_RE.test(input.endDate)) {
      throw new CarePlanValidationError("End date must be YYYY-MM-DD.", 400, "INVALID_DATE");
    }

    const [patientRow] = await db
      .select({ id: patients.id })
      .from(patients)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.id, input.patientId)))
      .limit(1);
    if (!patientRow) {
      throw new CarePlanValidationError(
        "Selected patient does not belong to this clinic.",
        400,
        "PATIENT_NOT_FOUND"
      );
    }

    const [doctorRow] = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.organizationId, clinicId), eq(doctors.id, input.doctorId)))
      .limit(1);
    if (!doctorRow) {
      throw new CarePlanValidationError(
        "Selected doctor does not belong to this clinic.",
        400,
        "DOCTOR_NOT_FOUND"
      );
    }

    if (input.branchId) {
      const [branchRow] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.organizationId, clinicId), eq(branches.id, input.branchId)))
        .limit(1);
      if (!branchRow) {
        throw new CarePlanValidationError(
          "Selected branch does not belong to this clinic.",
          400,
          "BRANCH_NOT_FOUND"
        );
      }
    }

    let typeName: string | null = null;
    if (input.appointmentTypeId) {
      const [typeRow] = await db
        .select({ id: appointmentTypes.id, name: appointmentTypes.name })
        .from(appointmentTypes)
        .where(
          and(
            eq(appointmentTypes.organizationId, clinicId),
            eq(appointmentTypes.id, input.appointmentTypeId)
          )
        )
        .limit(1);
      if (!typeRow) {
        throw new CarePlanValidationError(
          "Selected appointment type does not belong to this clinic.",
          400,
          "APPOINTMENT_TYPE_NOT_FOUND"
        );
      }
      typeName = typeRow.name;
    }

    const department = input.department?.trim() || typeName || "General";
    const planName = input.planName?.trim() || `${department} Care Plan`;

    const [created] = await db
      .insert(carePlans)
      .values({
        organizationId: clinicId,
        branchId: input.branchId || null,
        patientId: input.patientId,
        doctorId: input.doctorId,
        appointmentTypeId: input.appointmentTypeId || null,
        department,
        planName,
        diagnosis: input.diagnosis?.trim() || null,
        notes: input.notes?.trim() || null,
        status: "DRAFT",
        totalSessions,
        startDate: input.startDate || null,
        endDate: input.endDate || null,
        recurrencePattern: input.recurrencePattern ?? null,
        packagePrice: packagePrice.toFixed(2),
        source: input.source || "DIRECT",
        prescriptionId: input.prescriptionId || null,
        opdConsultationId: input.opdConsultationId || null,
        therapiesJson: input.therapiesJson ?? [],
        createdByUserId: actor?.userId ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (actor) {
      await db.insert(auditLogs).values({
        organizationId: clinicId,
        branchId: created.branchId || null,
        actorUserId: actor.userId,
        userEmail: actor.userEmail || "staff@clinic.local",
        userRole: actor.role,
        action: "CARE_PLAN_CREATED",
        module: "appointments",
        entityType: "care_plan",
        entityId: created.id,
        newData: {
          planName: created.planName,
          totalSessions: created.totalSessions,
          source: created.source,
          packagePrice: created.packagePrice,
        },
      });
    }

    return created;
  }

  /**
   * Updates editable care plan metadata. Session counts for scheduled plans are managed by
   * Extend Plan / Cancel Remaining, and package price is locked once the invoice is issued.
   */
  static async updateCarePlan(
    clinicId: string,
    carePlanId: string,
    input: UpdateCarePlanInput,
    actor?: AppointmentActorContext
  ): Promise<CarePlanEntity | null> {
    const [existing] = await db
      .select()
      .from(carePlans)
      .where(and(eq(carePlans.organizationId, clinicId), eq(carePlans.id, carePlanId)))
      .limit(1);
    if (!existing) return null;

    const now = input.now ?? new Date();
    const updateValues: Partial<typeof carePlans.$inferInsert> = { updatedAt: now };

    if (input.planName !== undefined) {
      const name = input.planName?.trim();
      if (!name) {
        throw new CarePlanValidationError("Plan name cannot be empty.", 400, "INVALID_PLAN_NAME");
      }
      updateValues.planName = name;
    }
    if (input.diagnosis !== undefined) updateValues.diagnosis = input.diagnosis?.trim() || null;
    if (input.notes !== undefined) updateValues.notes = input.notes?.trim() || null;
    if (input.department !== undefined) {
      const dept = input.department?.trim();
      if (!dept) {
        throw new CarePlanValidationError("Department cannot be empty.", 400, "INVALID_DEPARTMENT");
      }
      updateValues.department = dept;
    }
    if (input.startDate !== undefined) {
      if (input.startDate && !DATE_RE.test(input.startDate)) {
        throw new CarePlanValidationError("Start date must be YYYY-MM-DD.", 400, "INVALID_DATE");
      }
      updateValues.startDate = input.startDate || null;
    }
    if (input.endDate !== undefined) {
      if (input.endDate && !DATE_RE.test(input.endDate)) {
        throw new CarePlanValidationError("End date must be YYYY-MM-DD.", 400, "INVALID_DATE");
      }
      updateValues.endDate = input.endDate || null;
    }
    if (input.recurrencePattern !== undefined) {
      updateValues.recurrencePattern = input.recurrencePattern ?? null;
    }
    if (input.totalSessions !== undefined) {
      if (
        !Number.isInteger(input.totalSessions) ||
        input.totalSessions < 0 ||
        input.totalSessions > 60
      ) {
        throw new CarePlanValidationError(
          "Total sessions must be an integer between 0 and 60.",
          400,
          "INVALID_SESSION_COUNT"
        );
      }
      const [sessionCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(appointments)
        .where(
          and(eq(appointments.organizationId, clinicId), eq(appointments.seriesId, carePlanId))
        );
      if ((sessionCount?.count ?? 0) > 0 && input.totalSessions !== existing.totalSessions) {
        throw new CarePlanValidationError(
          "Session count for a scheduled plan is managed by Extend Plan / Cancel Remaining.",
          409,
          "TOTAL_SESSIONS_MANAGED"
        );
      }
      updateValues.totalSessions = input.totalSessions;
    }
    if (input.packagePrice !== undefined) {
      const price = parseMoney(input.packagePrice, "Package price");
      if (existing.invoiceId) {
        const [inv] = await db
          .select({ status: invoices.status })
          .from(invoices)
          .where(and(eq(invoices.organizationId, clinicId), eq(invoices.id, existing.invoiceId)))
          .limit(1);
        if (inv && inv.status !== "DRAFT") {
          throw new CarePlanValidationError(
            "Package price cannot be changed after the package invoice is issued.",
            409,
            "PACKAGE_PRICE_LOCKED"
          );
        }
      }
      updateValues.packagePrice = price.toFixed(2);
    }
    if (input.appointmentTypeId !== undefined) {
      if (input.appointmentTypeId) {
        const [typeRow] = await db
          .select({ id: appointmentTypes.id })
          .from(appointmentTypes)
          .where(
            and(
              eq(appointmentTypes.organizationId, clinicId),
              eq(appointmentTypes.id, input.appointmentTypeId)
            )
          )
          .limit(1);
        if (!typeRow) {
          throw new CarePlanValidationError(
            "Selected appointment type does not belong to this clinic.",
            400,
            "APPOINTMENT_TYPE_NOT_FOUND"
          );
        }
      }
      updateValues.appointmentTypeId = input.appointmentTypeId || null;
    }

    const [updated] = await db
      .update(carePlans)
      .set(updateValues)
      .where(and(eq(carePlans.organizationId, clinicId), eq(carePlans.id, carePlanId)))
      .returning();

    if (actor) {
      await db.insert(auditLogs).values({
        organizationId: clinicId,
        branchId: updated.branchId || null,
        actorUserId: actor.userId,
        userEmail: actor.userEmail || "staff@clinic.local",
        userRole: actor.role,
        action: "CARE_PLAN_UPDATED",
        module: "appointments",
        entityType: "care_plan",
        entityId: updated.id,
        oldData: {
          planName: existing.planName,
          diagnosis: existing.diagnosis,
          notes: existing.notes,
          totalSessions: existing.totalSessions,
          packagePrice: existing.packagePrice,
        },
        newData: {
          planName: updated.planName,
          diagnosis: updated.diagnosis,
          notes: updated.notes,
          totalSessions: updated.totalSessions,
          packagePrice: updated.packagePrice,
        },
      });
    }

    return updated;
  }

  /**
   * Generates and issues a single package invoice for the care plan (idempotent when already
   * invoiced). The invoice is linked back to the plan and the plan's billing status is updated.
   */
  static async createPackageInvoice(
    clinicId: string,
    carePlanId: string,
    input: { packagePrice?: number | string | null; notes?: string | null; now?: Date } = {},
    actor?: AppointmentActorContext
  ): Promise<{
    invoice: InvoiceEntity;
    carePlan: CarePlanEntity;
    alreadyInvoiced: boolean;
  } | null> {
    const [carePlan] = await db
      .select()
      .from(carePlans)
      .where(and(eq(carePlans.organizationId, clinicId), eq(carePlans.id, carePlanId)))
      .limit(1);
    if (!carePlan) return null;

    if (carePlan.invoiceId) {
      const [existingInvoice] = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.organizationId, clinicId), eq(invoices.id, carePlan.invoiceId)))
        .limit(1);
      if (existingInvoice) {
        return { invoice: existingInvoice, carePlan, alreadyInvoiced: true };
      }
    }

    const price = parseMoney(
      input.packagePrice !== undefined && input.packagePrice !== null
        ? input.packagePrice
        : carePlan.packagePrice,
      "Package price"
    );
    if (price <= 0) {
      throw new CarePlanValidationError(
        "Set a package price before generating a package invoice.",
        400,
        "PACKAGE_PRICE_REQUIRED"
      );
    }

    const now = input.now ?? new Date();
    const sessionLabel =
      carePlan.totalSessions > 0
        ? `${carePlan.totalSessions} session${carePlan.totalSessions === 1 ? "" : "s"} package`
        : "package";
    const item: GroundedInvoiceItem = {
      id: crypto.randomUUID(),
      name: `${carePlan.planName} — ${sessionLabel}`,
      description: `${carePlan.department} care plan package`,
      quantity: 1,
      unitPrice: price,
      amount: price,
      taxRate: 0,
      taxAmount: 0,
      total: price,
      tariffId: null,
      priceSource: "DOCTOR_OVERRIDE",
      confidence: 1,
      matchScore: 1,
      needsReview: false,
      // Issuing the bill then links the plan and closes the alerts about it.
      carePlanId: carePlan.id,
    };

    const draft = await BillingDomainService.createDraftInvoiceFromGroundedItems({
      organizationId: clinicId,
      patientId: carePlan.patientId,
      appointmentId: null,
      groundedItems: [item],
      billerUserId: actor?.userId ?? null,
      branchId: carePlan.branchId,
      invoiceType: "opd",
      notes: input.notes?.trim() || `Care Plan ${carePlan.id} — ${carePlan.planName}`,
    });

    const issued = await BillingDomainService.issueInvoice({
      organizationId: clinicId,
      invoiceId: draft.id,
      issuedByUserId: actor?.userId,
    });

    const [updated] = await db
      .update(carePlans)
      .set({
        invoiceId: issued.id,
        packagePrice: price.toFixed(2),
        billingStatus: "INVOICED",
        updatedAt: now,
      })
      .where(and(eq(carePlans.organizationId, clinicId), eq(carePlans.id, carePlanId)))
      .returning();

    if (actor) {
      await db.insert(auditLogs).values({
        organizationId: clinicId,
        branchId: carePlan.branchId || null,
        actorUserId: actor.userId,
        userEmail: actor.userEmail || "staff@clinic.local",
        userRole: actor.role,
        action: "CARE_PLAN_INVOICED",
        module: "appointments",
        entityType: "care_plan",
        entityId: carePlan.id,
        oldData: { invoiceId: carePlan.invoiceId, billingStatus: carePlan.billingStatus },
        newData: {
          invoiceId: issued.id,
          invoiceNumber: issued.invoiceNumber,
          packagePrice: price.toFixed(2),
          grandTotal: issued.grandTotal,
        },
      });
    }

    return { invoice: issued, carePlan: updated, alreadyInvoiced: false };
  }
}
