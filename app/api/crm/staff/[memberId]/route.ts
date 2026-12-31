import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import { db } from "@/lib/drizzle";
import { account, member, session, user } from "@/db/schema/auth";
import { branches } from "@/db/schema/branches";
import { doctors } from "@/db/schema/doctors";
import { staffAccessControls, staffProfiles } from "@/db/schema/staff";
import {
  requireApiAccess,
  handleAuthError,
  invalidateStaffAuthCache,
  roleHasPermission,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import { invalidateCachePrefix } from "@/lib/server-cache";
import { toWords } from "@/lib/audit-log";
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

const personalDetailsSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters"),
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
  isActive: z.boolean().optional(),
});

const accessControlsSchema = z.object({
  role: z
    .enum(["owner", "admin", "branch_incharge", "doctor", "receptionist"])
    .optional(),
  allowedPages: z.array(z.string()),
  dataScopeMode: z.enum(["ALL_BRANCHES", "ASSIGNED_BRANCHES"]),
  allowedBranchIds: z.array(z.string().uuid()),
  canAccessAllClinicPatients: z.boolean(),
  controls: staffOperationalControlsSchema,
  loginEnabled: z.boolean().optional(),
});

const credentialsSchema = z
  .object({
    loginId: z
      .string()
      .trim()
      .toLowerCase()
      .email("Login ID must be a valid email address"),
    password: z.string().optional(),
    confirmPassword: z.string().optional(),
    loginEnabled: z.boolean(),
    revokeSessions: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    const hasPassword = Boolean(data.password && data.password.length > 0);
    const hasConfirm = Boolean(
      data.confirmPassword && data.confirmPassword.length > 0
    );
    if (hasPassword || hasConfirm) {
      if (!data.password || data.password.length < 8) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Password must be at least 8 characters",
          path: ["password"],
        });
      }
      if (data.password !== data.confirmPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Password and Confirm Password do not match",
          path: ["confirmPassword"],
        });
      }
    }
  });

const updateStaffPatchSchema = z.object({
  personalDetails: personalDetailsSchema.optional(),
  accessControls: accessControlsSchema.optional(),
  credentials: credentialsSchema.optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ memberId: string }> }
) {
  try {
    const { clinicId, role: viewerRole, user: viewerUser } =
      await requireApiAccess(
        { clinic: ["read"] },
        { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
      );

    const { memberId } = await context.params;

    const [memberRow] = await db
      .select({
        memberId: member.id,
        userId: member.userId,
        role: member.role,
        joinedAt: member.createdAt,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
      })
      .from(member)
      .innerJoin(user, eq(member.userId, user.id))
      .where(and(eq(member.id, memberId), eq(member.organizationId, clinicId)))
      .limit(1);

    if (!memberRow) {
      return NextResponse.json(
        { success: false, error: "Staff member not found in this clinic" },
        { status: 404 }
      );
    }

    const isSelf = memberRow.userId === viewerUser.id;
    const canReadTeam = roleHasPermission(viewerRole, { team: ["read"] });
    const canManageTeam = roleHasPermission(viewerRole, { team: ["update_role"] });

    // Staff PII is only readable by the member themselves or by team readers (owner/admin/branch incharge).
    if (!isSelf && !canReadTeam) {
      return NextResponse.json(
        {
          success: false,
          error: "Access forbidden: you can only view your own staff profile",
        },
        { status: 403 }
      );
    }

    const viewerScope = await getEffectiveBranchScope(
      clinicId,
      viewerUser.id,
      viewerRole
    );

    const [profileRow, accessRow, credentialAccounts, clinicBranches, linkedDoctor] =
      await Promise.all([
        db
          .select()
          .from(staffProfiles)
          .where(
            and(
              eq(staffProfiles.memberId, memberId),
              eq(staffProfiles.organizationId, clinicId)
            )
          )
          .limit(1),
        db
          .select()
          .from(staffAccessControls)
          .where(
            and(
              eq(staffAccessControls.memberId, memberId),
              eq(staffAccessControls.organizationId, clinicId)
            )
          )
          .limit(1),
        db
          .select({
            id: account.id,
            providerId: account.providerId,
            password: account.password,
            updatedAt: account.updatedAt,
          })
          .from(account)
          .where(
            and(
              eq(account.userId, memberRow.userId),
              eq(account.providerId, "credential")
            )
          )
          .limit(1),
        db
          .select({
            id: branches.id,
            name: branches.name,
            branchCode: branches.branchCode,
            city: branches.city,
            isPrimary: branches.isPrimary,
            isActive: branches.isActive,
          })
          .from(branches)
          .where(eq(branches.organizationId, clinicId))
          .orderBy(asc(branches.createdAt)),
        db
          .select({
            id: doctors.id,
            fullName: doctors.fullName,
            specialty: doctors.specialty,
            isActive: doctors.isActive,
          })
          .from(doctors)
          .where(
            and(
              eq(doctors.organizationId, clinicId),
              eq(doctors.userId, memberRow.userId)
            )
          )
          .limit(1),
      ]);

    const defaults = getDefaultAccessForRole(memberRow.role);
    const profile = profileRow[0] ?? null;
    const access = accessRow[0] ?? null;
    const credAccount = credentialAccounts[0] ?? null;
    const effectiveAllowedPages = resolveEffectiveAllowedPages(access, memberRow.role);

    // A branch-restricted manager can only grant branches inside their own scope.
    const visibleBranches = viewerScope.isRestricted
      ? clinicBranches.filter((b) => viewerScope.allowedBranchIds.includes(b.id))
      : clinicBranches;

    return NextResponse.json({
      success: true,
      viewerRole,
      isSelf,
      canManageTeam,
      staff: {
        memberId: memberRow.memberId,
        userId: memberRow.userId,
        role: memberRow.role,
        joinedAt: memberRow.joinedAt,
        isCurrentUser: memberRow.userId === viewerUser.id,
        name: profile?.fullName || memberRow.name,
        email: memberRow.email,
        emailVerified: memberRow.emailVerified,
        linkedDoctor: linkedDoctor[0] ?? null,
        personalDetails: {
          fullName: profile?.fullName || memberRow.name,
          employeeCode: profile?.employeeCode ?? "",
          designation: profile?.designation ?? "",
          department: profile?.department ?? "",
          phone: profile?.phone ?? "",
          alternatePhone: profile?.alternatePhone ?? "",
          gender: profile?.gender ?? "",
          dateOfBirth: profile?.dateOfBirth ?? "",
          joiningDate: profile?.joiningDate ?? "",
          address: profile?.address ?? "",
          city: profile?.city ?? "",
          state: profile?.state ?? "",
          pincode: profile?.pincode ?? "",
          emergencyContactName: profile?.emergencyContactName ?? "",
          emergencyContactPhone: profile?.emergencyContactPhone ?? "",
          qualification: profile?.qualification ?? "",
          registrationNumber: profile?.registrationNumber ?? "",
          notes: profile?.notes ?? "",
          isActive: profile?.isActive ?? true,
        },
        accessControls: {
          allowedPages: effectiveAllowedPages,
          dataScopeMode: access ? access.dataScopeMode : defaults.dataScopeMode,
          allowedBranchIds: access
            ? access.allowedBranchIds
            : defaults.allowedBranchIds,
          canAccessAllClinicPatients: access
            ? access.canAccessAllClinicPatients
            : defaults.canAccessAllClinicPatients,
          controls: access
            ? { ...defaults.controls, ...(access.controls || {}) }
            : defaults.controls,
          loginEnabled: access ? access.loginEnabled : defaults.loginEnabled,
        },
        credentials: {
          loginId: memberRow.email,
          hasPasswordAccount: Boolean(credAccount?.password),
          loginEnabled: access ? access.loginEnabled : defaults.loginEnabled,
          lastUpdatedAt: credAccount?.updatedAt ?? null,
        },
      },
      branches: visibleBranches,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ memberId: string }> }
) {
  try {
    const { clinicId, role: viewerRole, user: viewerUser } =
      await requireApiAccess(
        { team: ["update_role"] },
        { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canManageStaff" }
      );

    const { memberId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = updateStaffPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid update payload",
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const [targetMember] = await db
      .select({
        memberId: member.id,
        userId: member.userId,
        role: member.role,
        email: user.email,
      })
      .from(member)
      .innerJoin(user, eq(member.userId, user.id))
      .where(and(eq(member.id, memberId), eq(member.organizationId, clinicId)))
      .limit(1);

    if (!targetMember) {
      return NextResponse.json(
        { success: false, error: "Staff member not found in this clinic" },
        { status: 404 }
      );
    }

    if (targetMember.role === "owner" && viewerRole !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only clinic owners can modify an owner account" },
        { status: 403 }
      );
    }

    const payload = parsed.data;
    const now = new Date();
    const isOwnerViewer = viewerRole === "owner";
    const isSelf = targetMember.userId === viewerUser.id;

    // Self-escalation guard: a non-owner may never rewrite their own role or access matrix.
    if (isSelf && !isOwnerViewer && payload.accessControls) {
      return NextResponse.json(
        {
          success: false,
          error:
            "You cannot modify your own role or access controls. Ask a clinic owner to make this change.",
        },
        { status: 403 }
      );
    }

    // Peer-admin guard: admins cannot modify other administrators (self-edit of
    // personal details / credentials stays allowed; accessControls is blocked above).
    if (!isOwnerViewer && !isSelf && targetMember.role === "admin") {
      return NextResponse.json(
        {
          success: false,
          error: "Admins cannot modify other administrator accounts.",
        },
        { status: 403 }
      );
    }

    const requestedRole = payload.accessControls?.role;
    if (requestedRole && requestedRole !== targetMember.role) {
      if (targetMember.role === "owner") {
        return NextResponse.json(
          { success: false, error: "The clinic owner role cannot be changed." },
          { status: 400 }
        );
      }
      if ((requestedRole === "owner" || requestedRole === "admin") && !isOwnerViewer) {
        return NextResponse.json(
          {
            success: false,
            error: "Only a clinic owner can promote a staff member to Admin or Owner.",
          },
          { status: 403 }
        );
      }
    }

    let validatedBranchIds: string[] | null = null;
    if (payload.accessControls) {
      const ac = payload.accessControls;
      validatedBranchIds = Array.from(new Set(ac.allowedBranchIds));

      if (validatedBranchIds.length > 0) {
        const ownedBranches = await db
          .select({ id: branches.id })
          .from(branches)
          .where(
            and(
              eq(branches.organizationId, clinicId),
              inArray(branches.id, validatedBranchIds)
            )
          );
        if (ownedBranches.length !== validatedBranchIds.length) {
          return NextResponse.json(
            {
              success: false,
              error: "One or more selected branches do not belong to this clinic.",
            },
            { status: 400 }
          );
        }
      }

      if (ac.dataScopeMode === "ASSIGNED_BRANCHES" && validatedBranchIds.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Select at least one branch when using Assigned Branches scope.",
          },
          { status: 400 }
        );
      }

      if (sanitizeAllowedPages(ac.allowedPages).length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "At least one module page must be enabled for a staff account.",
          },
          { status: 400 }
        );
      }

      if (ac.controls.canManageStaff && !isOwnerViewer) {
        return NextResponse.json(
          {
            success: false,
            error: "Only a clinic owner can grant staff-management authority.",
          },
          { status: 403 }
        );
      }

      // A branch-restricted manager can only GRANT branches inside their own scope.
      // Branches the target already holds (e.g. assigned earlier by a clinic owner)
      // are preserved verbatim: the access matrix is round-tripped in full by the
      // staff detail page, and the branch picker only renders the viewer's own
      // branches, so re-submitting an existing out-of-scope assignment is not an
      // escalation and must not fail the whole save.
      const viewerScope = await getEffectiveBranchScope(
        clinicId,
        viewerUser.id,
        viewerRole
      );
      if (viewerScope.isRestricted) {
        const outOfScopeBranchIds = validatedBranchIds.filter(
          (id) => !viewerScope.allowedBranchIds.includes(id)
        );
        if (outOfScopeBranchIds.length > 0) {
          const [existingAccess] = await db
            .select({ allowedBranchIds: staffAccessControls.allowedBranchIds })
            .from(staffAccessControls)
            .where(
              and(
                eq(staffAccessControls.organizationId, clinicId),
                eq(staffAccessControls.memberId, memberId)
              )
            )
            .limit(1);
          const preAssignedBranchIds = new Set(
            existingAccess?.allowedBranchIds ?? []
          );
          if (outOfScopeBranchIds.some((id) => !preAssignedBranchIds.has(id))) {
            return NextResponse.json(
              {
                success: false,
                error:
                  "You cannot grant access to a branch outside your own assigned branch scope.",
              },
              { status: 403 }
            );
          }
        }
      }
    }

    if (payload.credentials) {
      const newEmail = payload.credentials.loginId.toLowerCase();
      if (newEmail !== targetMember.email.toLowerCase()) {
        const [conflictUser] = await db
          .select({ id: user.id })
          .from(user)
          .where(eq(user.email, newEmail))
          .limit(1);
        if (conflictUser && conflictUser.id !== targetMember.userId) {
          return NextResponse.json(
            {
              success: false,
              error: "Another user already uses this Login ID / Email",
            },
            { status: 409 }
          );
        }
      }
    }

    const hashedPassword =
      payload.credentials?.password && payload.credentials.password.length >= 8
        ? await hashPassword(payload.credentials.password)
        : null;

    await db.transaction(async (tx) => {
      if (payload.personalDetails) {
        const pd = payload.personalDetails;
        await tx
          .update(user)
          .set({ name: pd.fullName, updatedAt: now })
          .where(eq(user.id, targetMember.userId));

        await tx
          .insert(staffProfiles)
          .values({
            organizationId: clinicId,
            memberId,
            userId: targetMember.userId,
            fullName: pd.fullName,
            employeeCode: pd.employeeCode ?? null,
            designation: pd.designation ?? null,
            department: pd.department ?? null,
            phone: pd.phone ?? null,
            alternatePhone: pd.alternatePhone ?? null,
            gender: pd.gender ?? null,
            dateOfBirth: pd.dateOfBirth ?? null,
            joiningDate: pd.joiningDate ?? null,
            address: pd.address ?? null,
            city: pd.city ?? null,
            state: pd.state ?? null,
            pincode: pd.pincode ?? null,
            emergencyContactName: pd.emergencyContactName ?? null,
            emergencyContactPhone: pd.emergencyContactPhone ?? null,
            qualification: pd.qualification ?? null,
            registrationNumber: pd.registrationNumber ?? null,
            notes: pd.notes ?? null,
            isActive: pd.isActive ?? true,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: staffProfiles.memberId,
            set: {
              fullName: pd.fullName,
              employeeCode: pd.employeeCode ?? null,
              designation: pd.designation ?? null,
              department: pd.department ?? null,
              phone: pd.phone ?? null,
              alternatePhone: pd.alternatePhone ?? null,
              gender: pd.gender ?? null,
              dateOfBirth: pd.dateOfBirth ?? null,
              joiningDate: pd.joiningDate ?? null,
              address: pd.address ?? null,
              city: pd.city ?? null,
              state: pd.state ?? null,
              pincode: pd.pincode ?? null,
              emergencyContactName: pd.emergencyContactName ?? null,
              emergencyContactPhone: pd.emergencyContactPhone ?? null,
              qualification: pd.qualification ?? null,
              registrationNumber: pd.registrationNumber ?? null,
              notes: pd.notes ?? null,
              isActive: pd.isActive ?? true,
              updatedAt: now,
            },
          });
      }

      if (payload.accessControls) {
        const ac = payload.accessControls;
        if (
          ac.role &&
          ac.role !== targetMember.role &&
          targetMember.role !== "owner" &&
          (viewerRole === "owner" || ac.role !== "owner")
        ) {
          await tx
            .update(member)
            .set({ role: ac.role })
            .where(
              and(eq(member.id, memberId), eq(member.organizationId, clinicId))
            );
        }

        const sanitizedPages = sanitizeAllowedPages(ac.allowedPages);
        const defaults = getDefaultAccessForRole(ac.role || targetMember.role);
        const branchIdsToPersist = validatedBranchIds ?? [];

        await tx
          .insert(staffAccessControls)
          .values({
            organizationId: clinicId,
            memberId,
            userId: targetMember.userId,
            allowedPages: sanitizedPages,
            dataScopeMode: ac.dataScopeMode,
            allowedBranchIds: branchIdsToPersist,
            canAccessAllClinicPatients: ac.canAccessAllClinicPatients,
            controls: ac.controls,
            loginEnabled: ac.loginEnabled ?? defaults.loginEnabled,
            updatedBy: viewerUser.id,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: staffAccessControls.memberId,
            set: {
              allowedPages: sanitizedPages,
              dataScopeMode: ac.dataScopeMode,
              allowedBranchIds: branchIdsToPersist,
              canAccessAllClinicPatients: ac.canAccessAllClinicPatients,
              controls: ac.controls,
              ...(typeof ac.loginEnabled === "boolean"
                ? { loginEnabled: ac.loginEnabled }
                : {}),
              updatedBy: viewerUser.id,
              updatedAt: now,
            },
          });
      }

      if (payload.credentials) {
        const cred = payload.credentials;
        const normalizedEmail = cred.loginId.toLowerCase();

        await tx
          .update(user)
          .set({
            email: normalizedEmail,
            emailVerified: true,
            updatedAt: now,
          })
          .where(eq(user.id, targetMember.userId));

        if (hashedPassword) {
          const [existingAccount] = await tx
            .select({ id: account.id })
            .from(account)
            .where(
              and(
                eq(account.userId, targetMember.userId),
                eq(account.providerId, "credential")
              )
            )
            .limit(1);

          if (existingAccount) {
            await tx
              .update(account)
              .set({ password: hashedPassword, updatedAt: now })
              .where(eq(account.id, existingAccount.id));
          } else {
            await tx.insert(account).values({
              id: crypto.randomUUID(),
              accountId: targetMember.userId,
              providerId: "credential",
              userId: targetMember.userId,
              password: hashedPassword,
              createdAt: now,
              updatedAt: now,
            });
          }
        }

        const effectiveLoginEnabled =
          targetMember.role === "owner" ? true : cred.loginEnabled;
        const defaults = getDefaultAccessForRole(targetMember.role);

        await tx
          .insert(staffAccessControls)
          .values({
            organizationId: clinicId,
            memberId,
            userId: targetMember.userId,
            allowedPages: defaults.allowedPages,
            dataScopeMode: defaults.dataScopeMode,
            allowedBranchIds: defaults.allowedBranchIds,
            canAccessAllClinicPatients: defaults.canAccessAllClinicPatients,
            controls: defaults.controls,
            loginEnabled: effectiveLoginEnabled,
            updatedBy: viewerUser.id,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: staffAccessControls.memberId,
            set: {
              loginEnabled: effectiveLoginEnabled,
              updatedBy: viewerUser.id,
              updatedAt: now,
            },
          });

        if (!effectiveLoginEnabled || cred.revokeSessions) {
          await tx
            .delete(session)
            .where(eq(session.userId, targetMember.userId));
        }
      }
    });

    invalidateStaffAuthCache(clinicId, targetMember.userId);
    invalidateCachePrefix(`clinic:${clinicId}:staff`);
    invalidateCachePrefix(`clinic:${clinicId}:doctors`);

    if (payload.accessControls || payload.credentials) {
      const access = payload.accessControls;
      await AuditService.record({
        organizationId: clinicId,
        actor: { id: viewerUser.id, email: viewerUser.email, role: viewerRole },
        action: "STAFF_ACCESS_CHANGED",
        module: "staff",
        entityType: "staff",
        entityId: targetMember.userId,
        newData: {
          ...(access && {
            role: access.role ?? targetMember.role,
            pages: sanitizeAllowedPages(access.allowedPages).map(toWords),
            allowed: Object.entries(access.controls)
              .filter(([, on]) => on === true)
              .map(([key]) => toWords(key)),
            branches: access.dataScopeMode === "ALL_BRANCHES" ? "All" : "Assigned branches only",
          }),
          ...(payload.credentials && {
            loginEnabled: payload.credentials.loginEnabled,
            passwordChanged: Boolean(hashedPassword),
          }),
        },
      });
    }

    return NextResponse.json({
      success: true,
      message: "Staff details updated successfully",
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ memberId: string }> }
) {
  try {
    const { clinicId, role: viewerRole, user: viewerUser } = await requireApiAccess(
      { team: ["remove"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canManageStaff" }
    );

    const { memberId } = await context.params;
    const [target] = await db
      .select({
        id: member.id,
        userId: member.userId,
        role: member.role,
      })
      .from(member)
      .where(and(eq(member.id, memberId), eq(member.organizationId, clinicId)))
      .limit(1);

    if (!target) {
      return NextResponse.json(
        { success: false, error: "Staff member not found" },
        { status: 404 }
      );
    }
    if (target.userId === viewerUser.id) {
      return NextResponse.json(
        { success: false, error: "You cannot remove your own account" },
        { status: 400 }
      );
    }
    if (target.role === "owner") {
      return NextResponse.json(
        { success: false, error: "Clinic owner account cannot be removed" },
        { status: 403 }
      );
    }
    if (viewerRole !== "owner" && target.role === "admin") {
      return NextResponse.json(
        {
          success: false,
          error: "Only a clinic owner can remove an administrator account.",
        },
        { status: 403 }
      );
    }

    await db
      .delete(member)
      .where(and(eq(member.id, memberId), eq(member.organizationId, clinicId)));

    invalidateStaffAuthCache(clinicId, target.userId);
    invalidateCachePrefix(`clinic:${clinicId}:staff`);
    await AuditService.record({
      organizationId: clinicId,
      actor: { id: viewerUser.id, email: viewerUser.email, role: viewerRole },
      action: "STAFF_REMOVED",
      module: "staff",
      entityType: "staff",
      entityId: target.userId,
      oldData: { role: target.role },
    });

    return NextResponse.json({
      success: true,
      message: "Staff member removed from clinic",
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
