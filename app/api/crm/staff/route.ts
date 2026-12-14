import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { member, user, invitation } from "@/db/schema/auth";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { DoctorService } from "@/services/domain/doctor-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user: currentUser } = await requireClinicSession(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const [membersRows, pendingInvites, clinicDoctors] = await Promise.all([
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
    ]);

    const doctorByUserId = new Map(
      clinicDoctors
        .filter((d) => Boolean(d.userId))
        .map((d) => [d.userId as string, d])
    );

    const staff = membersRows.map((m) => {
      const linkedDoc = doctorByUserId.get(m.userId) ?? null;
      return {
        memberId: m.memberId,
        userId: m.userId,
        name: m.name,
        email: m.email,
        emailVerified: m.emailVerified,
        image: m.image,
        role: m.role,
        joinedAt: m.joinedAt,
        isCurrentUser: m.userId === currentUser.id,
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

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      staff,
      invitations: pendingInvites,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
