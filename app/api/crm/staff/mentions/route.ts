import { NextResponse, type NextRequest } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { member, user } from "@/db/schema/auth";
import { staffAccessControls, staffProfiles } from "@/db/schema/staff";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { getOrSetCache } from "@/lib/server-cache";

export interface StaffMentionOption {
  userId: string;
  memberId: string;
  name: string;
  role: string;
  designation: string | null;
  department: string | null;
}

export async function GET(request: NextRequest) {
  try {
    const { clinicId, user: currentUser } = await requireApiAccess({
      headers: request.headers,
      redirectIfUnauthorized: false, pathname: request.nextUrl.pathname,
    });

    const staffList = await getOrSetCache<StaffMentionOption[]>(
      `clinic:${clinicId}:staff:mentions`,
      30_000,
      async () => {
        const [memberRows, profileRows, accessRows] = await Promise.all([
          db
            .select({
              memberId: member.id,
              userId: member.userId,
              role: member.role,
              name: user.name,
            })
            .from(member)
            .innerJoin(user, eq(member.userId, user.id))
            .where(eq(member.organizationId, clinicId))
            .orderBy(asc(user.name)),
          db
            .select({
              memberId: staffProfiles.memberId,
              fullName: staffProfiles.fullName,
              designation: staffProfiles.designation,
              department: staffProfiles.department,
              isActive: staffProfiles.isActive,
            })
            .from(staffProfiles)
            .where(eq(staffProfiles.organizationId, clinicId)),
          db
            .select({
              memberId: staffAccessControls.memberId,
              loginEnabled: staffAccessControls.loginEnabled,
            })
            .from(staffAccessControls)
            .where(eq(staffAccessControls.organizationId, clinicId)),
        ]);

        const profileMap = new Map(profileRows.map((p) => [p.memberId, p]));
        const accessMap = new Map(accessRows.map((a) => [a.memberId, a]));

        return memberRows
          .filter((m) => {
            const p = profileMap.get(m.memberId);
            const a = accessMap.get(m.memberId);
            if (p && p.isActive === false) return false;
            if (a && a.loginEnabled === false) return false;
            return true;
          })
          .map((m) => {
            const p = profileMap.get(m.memberId);
            return {
              userId: m.userId,
              memberId: m.memberId,
              name: p?.fullName || m.name,
              role: m.role,
              designation: p?.designation ?? null,
              department: p?.department ?? null,
            };
          });
      }
    );

    return NextResponse.json(
      {
        success: true,
        currentUserId: currentUser.id,
        staff: staffList,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=15, stale-while-revalidate=60",
        },
      }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
