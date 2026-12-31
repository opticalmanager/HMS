import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { clinicRoles } from "@/lib/auth-permissions";
import { db } from "@/lib/drizzle";
import {
  appointments,
  clinicHolidays,
  clinicProfiles,
  doctorSchedules,
  doctorSlotBlocks,
  monthlyVisitCalendars,
  serviceTariffs,
} from "@/db/schema";
import { BranchService } from "@/services/domain/branch-service";
import { getOrSetCache } from "@/lib/server-cache";
import {
  AppointmentTypeService,
  isPractitionerEligibleForType,
} from "@/services/domain/appointment-type-service";
import { DoctorService } from "@/services/domain/doctor-service";
import { AppointmentDomainService } from "@/services/domain/appointment-service";
import { getLocalDateString } from "@/services/domain/schedule-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const isQuickWalkIn = searchParams.get("isQuickWalkIn") === "true";
    const requestedBranchId = searchParams.get("branchId") || undefined;
    const requestedTypeId = searchParams.get("appointmentTypeId") || undefined;
    const requestedDoctorId = searchParams.get("doctorId") || undefined;
    // metaOnly=1 returns just the branch/type/practitioner metadata (served from the 2-min server
    // cache) and skips the per-date occupancy queries, the in-memory slot loop, and recommendations.
    // The appointments page uses it to warm the client cache so the booking modal's upper section
    // paints instantly on first open.
    const metaOnly =
      searchParams.get("metaOnly") === "1" || searchParams.get("metaOnly") === "true";
    const dateParam = searchParams.get("date") || "";
    const date =
      dateParam ||
      getLocalDateString(await AppointmentDomainService.getClinicTimeZone(clinicId), new Date());

    if (requestedBranchId && !z.string().uuid().safeParse(requestedBranchId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid branchId UUID query parameter" },
        { status: 400 }
      );
    }
    if (requestedTypeId && !z.string().uuid().safeParse(requestedTypeId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid appointmentTypeId UUID query parameter" },
        { status: 400 }
      );
    }
    if (requestedDoctorId && !z.string().uuid().safeParse(requestedDoctorId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid doctorId UUID query parameter" },
        { status: 400 }
      );
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { success: false, error: "Invalid date format (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }

    const [y, m, d] = date.split("-").map(Number);
    const utcMidnightMs = Date.UTC(y, m - 1, d, 0, 0, 0);
    const wideStartUtc = new Date(utcMidnightMs - 14 * 3_600_000);
    const wideEndUtc = new Date(utcMidnightMs + 38 * 3_600_000);

    // Static clinic metadata (branches/types/doctors) is served from a 2-min server cache and is all
    // the branch/visit-mode/type/practitioner selectors need. The heavier per-date occupancy queries
    // and in-memory slot evaluation below are skipped for metaOnly prefetches.
    const staticMeta = await getOrSetCache(`booking:static:${clinicId}`, 120_000, async () => {
        const [
          branches,
          allAppointmentTypes,
          allDoctors,
          profileRows,
          allActiveSchedules,
          allCalendars,
          tariffRows,
        ] = await Promise.all([
          BranchService.listBranches(clinicId, { isActiveOnly: true }),
          AppointmentTypeService.listAppointmentTypes(clinicId, { isActiveOnly: true }),
          DoctorService.listDoctorsWithAssignments(clinicId, { isActiveOnly: true }),
          db
            .select({ timezone: clinicProfiles.timezone })
            .from(clinicProfiles)
            .where(eq(clinicProfiles.organizationId, clinicId))
            .limit(1),
          db
            .select()
            .from(doctorSchedules)
            .where(
              and(
                eq(doctorSchedules.organizationId, clinicId),
                eq(doctorSchedules.isActive, true)
              )
            )
            .orderBy(doctorSchedules.startTime),
          db
            .select()
            .from(monthlyVisitCalendars)
            .where(eq(monthlyVisitCalendars.organizationId, clinicId)),
          db
            .select()
            .from(serviceTariffs)
            .where(
              and(
                eq(serviceTariffs.organizationId, clinicId),
                eq(serviceTariffs.isActive, true)
              )
            ),
        ]);
        return {
          branches,
          allAppointmentTypes,
          allDoctors,
          profileRows,
          allActiveSchedules,
          allCalendars,
          tariffRows,
        };
    });

    // Per-date occupancy for live slot evaluation — skipped entirely for metaOnly prefetches.
    const [dateHolidays, wideSlotBlocks, dateActiveAppointments] = metaOnly
      ? [[], [], []]
      : await Promise.all([
      db
        .select()
        .from(clinicHolidays)
        .where(
          and(
            eq(clinicHolidays.organizationId, clinicId),
            eq(clinicHolidays.holidayDate, date),
            eq(clinicHolidays.isActive, true)
          )
        ),
      db
        .select()
        .from(doctorSlotBlocks)
        .where(
          and(
            eq(doctorSlotBlocks.organizationId, clinicId),
            lt(doctorSlotBlocks.startAt, wideEndUtc),
            gt(doctorSlotBlocks.endAt, wideStartUtc)
          )
        ),
      db
        .select({
          id: appointments.id,
          doctorId: appointments.doctorId,
          appointmentDate: appointments.appointmentDate,
          timeSlot: appointments.timeSlot,
          slotStart: appointments.slotStart,
          slotEnd: appointments.slotEnd,
          durationMinutes: appointments.durationMinutes,
          bufferMinutes: appointments.bufferMinutes,
        })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, clinicId),
            isNull(appointments.therapyStationNumber),
            inArray(appointments.status, [
              "pending_approval",
              "scheduled",
              "arrived",
              "in_consultation",
            ]),
            or(
              eq(appointments.appointmentDate, date),
              and(
                lt(appointments.slotStart, wideEndUtc),
                gt(appointments.slotEnd, wideStartUtc)
              )
            )
          )
        ),
    ]);

    const {
      branches,
      allAppointmentTypes,
      allDoctors,
      profileRows,
      allActiveSchedules,
      allCalendars,
      tariffRows,
    } = staticMeta;

    const clinicTimeZone = profileRows[0]?.timezone || "Asia/Kolkata";

    const canOverrideDuration =
      clinicRoles[role]?.authorize({ appointment: ["override_duration"] }).success === true;

    const tariffPriceById = new Map<string, number>();
    for (const row of tariffRows) {
      const price = Number(row.price);
      if (Number.isFinite(price)) tariffPriceById.set(row.id, price);
    }
    const enrichedAppointmentTypes = allAppointmentTypes.map((t) => ({
      ...t,
      defaultFee:
        t.defaultTariffId && tariffPriceById.has(t.defaultTariffId)
          ? tariffPriceById.get(t.defaultTariffId)!
          : null,
    }));

    // 1. Resolve initial branch
    const selectedBranch =
      (requestedBranchId ? branches.find((b) => b.id === requestedBranchId) : undefined) ||
      branches.find((b) => b.isPrimary) ||
      branches[0] ||
      null;
    const selectedBranchId = selectedBranch?.id || "";

    // 2. Filter appointment types eligible at selectedBranch and resolve initial type
    const branchTypes = selectedBranchId
      ? enrichedAppointmentTypes.filter((t) => {
          const allowed = t.allowedBranchIds || [];
          return allowed.length === 0 || allowed.includes(selectedBranchId);
        })
      : enrichedAppointmentTypes;

    const selectedType =
      (isQuickWalkIn ? branchTypes.find((t) => t.code === "WALK_IN") : undefined) ||
      (requestedTypeId ? branchTypes.find((t) => t.id === requestedTypeId) : undefined) ||
      branchTypes[0] ||
      null;
    const selectedTypeId = selectedType?.id || "";

    // 3. Filter practitioners eligible for (selectedBranchId, selectedType)
    const eligibleDoctors = allDoctors.filter((doc) => {
      const assign = selectedBranchId
        ? doc.branchAssignments?.find((a) => a.branchId === selectedBranchId) ?? null
        : null;
      if (
        selectedBranchId &&
        (!assign || assign.isActive === false || assign.assignmentMode === "UNAVAILABLE")
      ) {
        return false;
      }
      if (selectedType) {
        return isPractitionerEligibleForType({
          appointmentType: selectedType,
          doctor: doc,
          assignment: assign,
          branchId: selectedBranchId || undefined,
        });
      }
      return true;
    });

    // Helper: evaluate open slots for any eligible doctor 100% in memory
    const now = new Date();
    const nowMs = now.getTime();
    const todayStr = getLocalDateString(clinicTimeZone, now);
    const isToday = date === todayStr;

    const branchHoliday =
      dateHolidays.find(
        (h) =>
          (selectedBranchId && h.branchId === selectedBranchId) || h.branchId === null
      ) ?? null;

    const evaluateDocSlotsInMemory = (doc: (typeof eligibleDoctors)[number]) => {
      const docSchedules = allActiveSchedules.filter((s) => s.doctorId === doc.id);
      const docBranchCals = selectedBranchId
        ? allCalendars.filter(
            (c) => c.doctorId === doc.id && c.branchId === selectedBranchId
          )
        : [];
      const resolution = AppointmentDomainService.resolveDayScheduleAndContext({
        organizationId: clinicId,
        dateStr: date,
        docRow: doc,
        clinicTimeZone,
        branchId: selectedBranchId || null,
        branchRow: selectedBranch,
        holiday: branchHoliday,
        docAssignments: doc.branchAssignments ?? [],
        appointmentTypeId: selectedTypeId || null,
        appointmentTypeRow: selectedType,
        allDoctorSchedules: docSchedules,
        branchCalendars: docBranchCals,
        now,
      });
      if ("unavailable" in resolution) {
        return resolution.unavailable;
      }
      const { ready } = resolution;
      const docBlocks = wideSlotBlocks.filter(
        (b) =>
          b.doctorId === doc.id &&
          b.startAt < ready.dayEndUtc &&
          b.endAt > ready.dayStartUtc
      );
      const docAppts = dateActiveAppointments.filter((a) => a.doctorId === doc.id);

      return AppointmentDomainService.evaluateSlotsAgainstOccupancy({
        ready,
        dateStr: date,
        slotBlocks: docBlocks,
        activeAppointments: docAppts,
        maxSlots: 50,
        filterPast: isToday,
        enforceAdvanceNotice: true,
        nowMs,
      });
    };

    // 4. Pick initial practitioner and compute verified live slots in memory (0 extra DB queries)
    const getNoticeHours = (doc: (typeof eligibleDoctors)[number]) => {
      const assign = selectedBranchId
        ? doc.branchAssignments?.find((a) => a.branchId === selectedBranchId)
        : undefined;
      return Math.max(doc.minAdvanceNoticeHours || 0, assign?.minNoticeHours || 0);
    };

    const preferredDoc = selectedType?.preferredDoctorId
      ? eligibleDoctors.find((d) => d.id === selectedType.preferredDoctorId)
      : undefined;
    const requestedDoctor = requestedDoctorId
      ? eligibleDoctors.find((d) => d.id === requestedDoctorId)
      : undefined;
    const immediateDocs = isQuickWalkIn
      ? eligibleDoctors.filter((d) => getNoticeHours(d) === 0)
      : [];
    const primaryDoctor =
      requestedDoctor || preferredDoc || immediateDocs[0] || eligibleDoctors[0] || null;

    let selectedDoctorId = primaryDoctor?.id || "";

    // metaOnly prefetch: return the resolved selectors without evaluating any live slots.
    if (metaOnly) {
      return NextResponse.json({
        success: true,
        date,
        branches,
        allAppointmentTypes: enrichedAppointmentTypes,
        allDoctors,
        selectedBranchId,
        selectedTypeId,
        selectedDoctorId,
        canOverrideDuration,
        slots: [],
        unavailableCode: null,
        unavailableReason: null,
        effectiveDurationMinutes: selectedType?.durationMinutes ?? 15,
        bufferMinutes: selectedType?.bufferAfterMinutes ?? 0,
        minAdvanceNoticeHours: 0,
        advanceBookingWindowDays: null,
        recommendations: null,
        prefetchedSlotsByDoctor: {},
      });
    }

    let slotsResult: Awaited<
      ReturnType<typeof AppointmentDomainService.getAvailableSlotsWithContext>
    > | null = null;
    let recommendations: Awaited<
      ReturnType<typeof AppointmentDomainService.getSchedulingRecommendations>
    > | null = null;
    const prefetchedSlotsByDoctor: Record<
      string,
      {
        slots: Awaited<
          ReturnType<typeof AppointmentDomainService.getAvailableSlotsWithContext>
        >["slots"];
        unavailableReason: string | null;
      }
    > = {};
    const evaluatedByDoctor = new Map<string, ReturnType<typeof evaluateDocSlotsInMemory>>();

    if (eligibleDoctors.length > 0) {
      // Evaluate every eligible doctor's live slots in memory (0 extra DB queries)
      for (const cand of eligibleDoctors) {
        const res = evaluateDocSlotsInMemory(cand);
        evaluatedByDoctor.set(cand.id, res);
        prefetchedSlotsByDoctor[cand.id] = {
          slots: res.slots,
          unavailableReason: res.unavailableReason ?? null,
        };
      }

      // Keep the requested/preferred doctor when they have open slots; otherwise fall back to the
      // first eligible doctor with open slots so the modal never opens on an empty grid.
      let chosenDoctor = primaryDoctor;
      if (chosenDoctor && !requestedDoctor) {
        const chosenSlots = evaluatedByDoctor.get(chosenDoctor.id)?.slots.length ?? 0;
        if (chosenSlots === 0) {
          const withSlots = eligibleDoctors.find(
            (d) => (evaluatedByDoctor.get(d.id)?.slots.length ?? 0) > 0
          );
          if (withSlots) chosenDoctor = withSlots;
        }
      }

      if (chosenDoctor) {
        selectedDoctorId = chosenDoctor.id;
        slotsResult = evaluatedByDoctor.get(chosenDoctor.id) ?? null;
      }

      if (slotsResult && slotsResult.slots.length === 0) {
        recommendations = await AppointmentDomainService.getSchedulingRecommendations({
          organizationId: clinicId,
          doctorId: selectedDoctorId,
          date,
          branchId: selectedBranchId || undefined,
          appointmentTypeId: selectedTypeId || undefined,
        });
      }
    }

    return NextResponse.json({
      success: true,
      date,
      branches,
      allAppointmentTypes: enrichedAppointmentTypes,
      allDoctors,
      selectedBranchId,
      selectedTypeId,
      selectedDoctorId,
      canOverrideDuration,
      slots: slotsResult?.slots ?? [],
      unavailableCode: slotsResult?.unavailableCode ?? null,
      unavailableReason: slotsResult?.unavailableReason ?? null,
      effectiveDurationMinutes:
        slotsResult?.effectiveDurationMinutes ?? selectedType?.durationMinutes ?? 15,
      bufferMinutes: slotsResult?.bufferMinutes ?? selectedType?.bufferAfterMinutes ?? 0,
      minAdvanceNoticeHours: slotsResult?.minAdvanceNoticeHours ?? 0,
      advanceBookingWindowDays: slotsResult?.advanceBookingWindowDays ?? null,
      recommendations,
      prefetchedSlotsByDoctor,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
