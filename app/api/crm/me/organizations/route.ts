import { NextResponse, type NextRequest } from "next/server";
import { eq, sql } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/drizzle";
import { member } from "@/db/schema/auth";
import { organizations } from "@/db/schema/organizations";
import { staffAccessControls } from "@/db/schema/staff";
import { getOrSetCache } from "@/lib/server-cache";

export async function GET(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthenticated" },
        { status: 401 }
      );
    }

    const rows = await getOrSetCache(
      `user:${session.user.id}:organizations`,
      60_000,
      async () =>
        db
          .select({
            id: organizations.id,
            name: organizations.name,
            slug: organizations.slug,
            role: member.role,
            joinedAt: member.createdAt,
            accessUpdatedAt: staffAccessControls.updatedAt,
          })
          .from(member)
          .innerJoin(organizations, eq(member.organizationId, organizations.id))
          .leftJoin(staffAccessControls, eq(staffAccessControls.memberId, member.id))
          .where(eq(member.userId, session.user.id))
          .orderBy(
            sql`COALESCE(${staffAccessControls.loginEnabled}, true) DESC`,
            sql`${staffAccessControls.updatedAt} DESC NULLS LAST`,
            sql`${member.createdAt} DESC`
          )
    );

    return NextResponse.json(
      {
        success: true,
        organizations: rows,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to load clinics" },
      { status: 500 }
    );
  }
}
