import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import { db } from "@/lib/drizzle";
import { account, invitation, member, user } from "@/db/schema/auth";
import { staffAccessControls, staffProfiles } from "@/db/schema/staff";
import { doctors } from "@/db/schema/doctors";
import {
  requireClinicSession,
  handleAuthError,
  invalidateStaffAuthCache,
} from "@/lib/auth-guard";
import { getOrSetCache, invalidateCachePrefix } from "@/lib/server-cache";
import { DoctorService } from "@/services/domain/doctor-service";
import {
  ALL_STAFF_PAGE_KEYS,
  getDefaultAccessForRole,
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
    gender: z
      .enum(["male", "female", "other", "prefer_not_to_say"])
      .optional()
      .nullable(),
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
    const { clinicId, role, user: currentUser } = await requireClinicSession(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const directory = await getOrSetCache(
      `clinic:${clinicId}:staff:directory`,
      30_000,
      async () => {
        const [membersRows, pendingInvites, clinicDoctors, profileRows, accessRows] =
          await Promise.all([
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
          ]);

        const doctorByUserId = new Map(
          clinicDoctors
            .filter((d) => Boolean(d.userId))
            .map((d) => [d.userId as string, d])
        );
        const profileByMemberId = new Map(profileRows.map((p) => [p.memberId, p]));
        const accessByMemberId = new Map(accessRows.map((a) => [a.memberId, a]));

        const staffRows = membersRows.map((m) => {
          const linkedDoc = doctorByUserId.get(m.userId) ?? null;
          const profile = profileByMemberId.get(m.memberId) ?? null;
          const access = accessByMemberId.get(m.memberId) ?? null;
          const defaults = getDefaultAccessForRole(m.role);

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
            allowedPagesCount: access
              ? access.allowedPages.length
              : defaults.allowedPages.length,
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

        return { staffRows, pendingInvites };
      }
    );

    const staff = directory.staffRows.map((s) => ({
      ...s,
      isCurrentUser: s.userId === currentUser.id,
    }));
    const pendingInvites = directory.pendingInvites;

    return NextResponse.json(
      {
        success: true,
        clinicId,
        role,
        invitations: pendingInvites,
        staff,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user: currentUser } = await requireClinicSession(
      { team: ["invite"] },
      { headers: request.headers, redirectIfUnauthorized: false }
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
    const defaults = getDefaultAccessForRole(input.role);
    const allowedPages = input.allowedPages
      ? input.allowedPages.filter((p) => ALL_STAFF_PAGE_KEYS.includes(p))
      : defaults.allowedPages;
    const controls = input.controls ?? defaults.controls;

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
          allowedBranchIds: input.allowedBranchIds,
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
          primaryBranchId: input.allowedBranchIds[0] ?? null,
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
