import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import { db } from "@/lib/drizzle";
import { account, invitation, member, user } from "@/db/schema/auth";
import { branches } from "@/db/schema/branches";
import { staffAccessControls, staffProfiles } from "@/db/schema/staff";
import { doctors } from "@/db/schema/doctors";
import {
  requireApiAccess,
  handleAuthError,
  invalidateStaffAuthCache,
  roleHasPermission,
} from "@/lib/auth-guard";
import { getOrSetCache, invalidateCachePrefix } from "@/lib/server-cache";
import { DoctorService } from "@/services/domain/doctor-service";
import { AuditService } from "@/services/domain/audit-service";
import {
  getDefaultAccessForRole,
  resolveEffectiveAllowedPages,
  sanitizeAllowedPages,
  staffOperationalControlsSchema,
} from "@/lib/staff-access";

const optionalTrimmedString = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

const createStaffSchema = z
  .object({
    fullName: z.string().trim().min(2, "Full name must be at least 2 characters"),
    loginId: z
      .string()
      .trim()
      .toLowerCase()
      .email("Login ID must be a valid email address"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password is too long"),
    confirmPassword: z.string(),
    role: z.enum(["admin", "branch_incharge", "doctor", "receptionist"]),
    employeeCode: optionalTrimmedString,
    designation: optionalTrimmedString,
    department: optionalTrimmedString,
    phone: optionalTrimmedString,
    alternatePhone: optionalTrimmedString,
    gender: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : v),
      z.enum(["male", "female", "other", "prefer_not_to_say"]).optional().nullable(),
    ),
    dateOfBirth: optionalTrimmedString,
    joiningDate: optionalTrimmedString,
    address: optionalTrimmedString,
    city: optionalTrimmedString,
    state: optionalTrimmedString,
    pincode: optionalTrimmedString,
    emergencyContactName: optionalTrimmedString,
    emergencyContactPhone: optionalTrimmedString,
    qualification: optionalTrimmedString,
    registrationNumber: optionalTrimmedString,
    notes: optionalTrimmedString,
    loginEnabled: z.boolean().optional().default(true),
    allowedPages: z.array(z.string()).optional(),
    dataScopeMode: z
      .enum(["ALL_BRANCHES", "ASSIGNED_BRANCHES"])
      .optional()
      .default("ALL_BRANCHES"),
    allowedBranchIds: z.array(z.string().uuid()).optional().default([]),
    canAccessAllClinicPatients: z.boolean().optional().default(true),
    controls: staffOperationalControlsSchema.optional(),
    createDoctorProfile: z.boolean().optional().default(false),
    doctorSpecialty: optionalTrimmedString,
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Password and Confirm Password do not match",
    path: ["confirmPassword"],
  });

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user: currentUser } = await requireApiAccess(
      { team: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const canManageTeam = roleHasPermission(role, { team: ["update_role"] });

    const directory = await getOrSetCache(
      `clinic:${clinicId}:staff:directory`,
      30_000,
      async () => {
        const [
          membersRows,
          pendingInvites,
          clinicDoctors,
          profileRows,
          accessRows,
          branchRows,
        ] = await Promise.all([
          db
            .select({
              memberId: member.id,
              userId: member.userId,
              role: member.role,
              joinedAt: member.createdAt,
              name: user.name,
              email: user.email,
              emailVerified: user.emailVerified,
              image: user.image,
            })
            .from(member)
            .innerJoin(user, eq(member.userId, user.id))
            .where(eq(member.organizationId, clinicId))
            .orderBy(asc(member.createdAt)),
          db
            .select({
              id: invitation.id,
              email: invitation.email,
              role: invitation.role,
              status: invitation.status,
              expiresAt: invitation.expiresAt,
              createdAt: invitation.createdAt,
            })
            .from(invitation)
            .where(
              and(
                eq(invitation.organizationId, clinicId),
                eq(invitation.status, "pending")
              )
            )
            .orderBy(asc(invitation.createdAt)),
          DoctorService.listDoctors(clinicId, { isActiveOnly: false }),
          db
            .select()
            .from(staffProfiles)
            .where(eq(staffProfiles.organizationId, clinicId)),
          db
            .select()
            .from(staffAccessControls)
            .where(eq(staffAccessControls.organizationId, clinicId)),
          db
            .select({
              id: branches.id,
              name: branches.name,
              branchCode: branches.branchCode,
            })
            .from(branches)
            .where(eq(branches.organizationId, clinicId))
            .orderBy(asc(branches.createdAt)),
        ]);

        const doctorByUserId = new Map(
          clinicDoctors
            .filter((d) => Boolean(d.userId))
            .map((d) => [d.userId as string, d])
        );
        const profileByMemberId = new Map(profileRows.map((p) => [p.memberId, p]));
        const accessByMemberId = new Map(accessRows.map((a) => [a.memberId, a]));
        const branchById = new Map(branchRows.map((b) => [b.id, b]));

        const staffRows = membersRows.map((m) => {
          const linkedDoc = doctorByUserId.get(m.userId) ?? null;
          const profile = profileByMemberId.get(m.memberId) ?? null;
          const access = accessByMemberId.get(m.memberId) ?? null;
          const defaults = getDefaultAccessForRole(m.role);
          const effectivePages = resolveEffectiveAllowedPages(access, m.role);
          const allowedBranchIds = access ? access.allowedBranchIds : defaults.allowedBranchIds;

          return {
            memberId: m.memberId,
            userId: m.userId,
            name: profile?.fullName || m.name,
            email: m.email,
            emailVerified: m.emailVerified,
            image: m.image,
            role: m.role,
            joinedAt: m.joinedAt,
            employeeCode: profile?.employeeCode ?? null,
            designation: profile?.designation ?? null,
            department: profile?.department ?? null,
            phone: profile?.phone ?? null,
            isActive: profile?.isActive ?? true,
            loginEnabled: access ? access.loginEnabled : defaults.loginEnabled,
            dataScopeMode: access ? access.dataScopeMode : defaults.dataScopeMode,
            allowedPagesCount: effectivePages.length,
            allowedBranchIds,
            allowedBranchNames: allowedBranchIds
              .map((id) => branchById.get(id)?.name ?? null)
              .filter((n): n is string => Boolean(n)),
            linkedDoctor: linkedDoc
              ? {
                  id: linkedDoc.id,
                  fullName: linkedDoc.fullName,
                  specialty: linkedDoc.specialty,
                  isActive: linkedDoc.isActive,
                }
              : null,
          };
        });

        return { staffRows, pendingInvites, branchRows };
      }
    );

    const staff = directory.staffRows.map((s) => ({
      ...s,
      isCurrentUser: s.userId === currentUser.id,
    }));

    return NextResponse.json(
      {
        success: true,
        clinicId,
        role,
        canManageTeam,
        // Pending invitation emails are only exposed to owner/admin.
        invitations: canManageTeam ? directory.pendingInvites : [],
        branches: directory.branchRows,
        staff,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role: creatorRole, user: currentUser } = await requireApiAccess(
      { team: ["invite"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canManageStaff" }
    );

    const body = await request.json().catch(() => null);
    const parsed = createStaffSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid staff payload",
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const normalizedEmail = input.loginId.toLowerCase();
    const isOwnerCreator = creatorRole === "owner";

    // Only clinic owners may mint another admin account.
    if (input.role === "admin" && !isOwnerCreator) {
      return NextResponse.json(
        {
          success: false,
          error: "Only a clinic owner can create another Admin account.",
        },
        { status: 403 }
      );
    }

    // Branch scope must reference branches that actually belong to this clinic.
    const requestedBranchIds = Array.from(new Set(input.allowedBranchIds));
    if (requestedBranchIds.length > 0) {
      const ownedBranches = await db
        .select({ id: branches.id })
        .from(branches)
        .where(
          and(
            eq(branches.organizationId, clinicId),
            inArray(branches.id, requestedBranchIds)
          )
        );
      if (ownedBranches.length !== requestedBranchIds.length) {
        return NextResponse.json(
          {
            success: false,
            error: "One or more selected branches do not belong to this clinic.",
          },
          { status: 400 }
        );
      }
    }

    if (input.dataScopeMode === "ASSIGNED_BRANCHES" && requestedBranchIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Select at least one branch when using Assigned Branches scope.",
        },
        { status: 400 }
      );
    }

    const defaults = getDefaultAccessForRole(input.role);
    const allowedPages = input.allowedPages
      ? sanitizeAllowedPages(input.allowedPages)
      : defaults.allowedPages;
    if (allowedPages.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "At least one module page must be enabled for a staff account.",
        },
        { status: 400 }
      );
    }

    const controls = { ...defaults.controls, ...(input.controls ?? {}) };
    // Staff-management authority is owner-only.
    if (controls.canManageStaff && !isOwnerCreator) {
      return NextResponse.json(
        {
          success: false,
          error: "Only a clinic owner can grant staff-management authority.",
        },
        { status: 403 }
      );
    }

    const [existingUser] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, normalizedEmail))
      .limit(1);

    if (existingUser) {
      const [existingMember] = await db
        .select({ id: member.id })
        .from(member)
        .where(
          and(
            eq(member.organizationId, clinicId),
            eq(member.userId, existingUser.id)
          )
        )
        .limit(1);

      if (existingMember) {
        return NextResponse.json(
          {
            success: false,
            error: "This Login ID / Email is already a staff member in this clinic.",
          },
          { status: 409 }
        );
      }
    }

    const hashedPassword = await hashPassword(input.password);

    const created = await db.transaction(async (tx) => {
      const userId = existingUser ? existingUser.id : crypto.randomUUID();
      const memberId = crypto.randomUUID();
      const accountId = crypto.randomUUID();
      const now = new Date();

      if (!existingUser) {
        await tx.insert(user).values({
          id: userId,
          name: input.fullName,
          email: normalizedEmail,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        });

        await tx.insert(account).values({
          id: accountId,
          accountId: userId,
          providerId: "credential",
          userId,
          password: hashedPassword,
          createdAt: now,
          updatedAt: now,
        });
      } else {
        await tx
          .update(user)
          .set({ name: input.fullName, updatedAt: now })
          .where(eq(user.id, userId));

        const [existingCred] = await tx
          .select({ id: account.id })
          .from(account)
          .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
          .limit(1);

        if (existingCred) {
          await tx
            .update(account)
            .set({ password: hashedPassword, updatedAt: now })
            .where(eq(account.id, existingCred.id));
        } else {
          await tx.insert(account).values({
            id: accountId,
            accountId: userId,
            providerId: "credential",
            userId,
            password: hashedPassword,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      await tx.insert(member).values({
        id: memberId,
        organizationId: clinicId,
        userId,
        role: input.role,
        createdAt: now,
      });

      const [profile] = await tx
        .insert(staffProfiles)
        .values({
          organizationId: clinicId,
          memberId,
          userId,
          employeeCode: input.employeeCode ?? null,
          fullName: input.fullName,
          designation: input.designation ?? null,
          department: input.department ?? null,
          phone: input.phone ?? null,
          alternatePhone: input.alternatePhone ?? null,
          gender: input.gender ?? null,
          dateOfBirth: input.dateOfBirth ?? null,
          joiningDate: input.joiningDate ?? null,
          address: input.address ?? null,
          city: input.city ?? null,
          state: input.state ?? null,
          pincode: input.pincode ?? null,
          emergencyContactName: input.emergencyContactName ?? null,
          emergencyContactPhone: input.emergencyContactPhone ?? null,
          qualification: input.qualification ?? null,
          registrationNumber: input.registrationNumber ?? null,
          notes: input.notes ?? null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [access] = await tx
        .insert(staffAccessControls)
        .values({
          organizationId: clinicId,
          memberId,
          userId,
          allowedPages,
          dataScopeMode: input.dataScopeMode,
          allowedBranchIds: requestedBranchIds,
          canAccessAllClinicPatients: input.canAccessAllClinicPatients,
          controls,
          loginEnabled: input.loginEnabled,
          updatedBy: currentUser.id,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (input.role === "doctor" && input.createDoctorProfile) {
        await tx.insert(doctors).values({
          organizationId: clinicId,
          userId,
          primaryBranchId: requestedBranchIds[0] ?? null,
          fullName: input.fullName,
          roleTitle: input.designation ?? "Consultant",
          specialty: input.doctorSpecialty || input.department || "General",
          phoneE164: input.phone ?? null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        });
      }

      return { memberId, userId, profile, access };
    });

    invalidateStaffAuthCache(clinicId, created.userId);
    invalidateCachePrefix(`clinic:${clinicId}:staff`);
    invalidateCachePrefix(`clinic:${clinicId}:doctors`);
    await AuditService.record({
      organizationId: clinicId,
      actor: { id: currentUser.id, email: currentUser.email, role: creatorRole },
      action: "STAFF_ADDED",
      module: "staff",
      entityType: "staff",
      entityId: created.userId,
      newData: { role: input.role },
    });

    return NextResponse.json(
      {
        success: true,
        memberId: created.memberId,
        userId: created.userId,
        profile: created.profile,
        access: created.access,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
