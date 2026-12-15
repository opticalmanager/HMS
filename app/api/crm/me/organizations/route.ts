import { NextResponse, type NextRequest } from "next/server";
import { desc, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/drizzle";
import { member } from "@/db/schema/auth";
import { organizations } from "@/db/schema/organizations";
import { staffAccessControls } from "@/db/schema/staff";

export async function GET(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Unauthenticated" },
        { status: 401 }
      );
    }

    const rows = await db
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
      .orderBy(desc(staffAccessControls.updatedAt), desc(member.createdAt));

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
