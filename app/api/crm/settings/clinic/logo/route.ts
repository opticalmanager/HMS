import { NextResponse, type NextRequest } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { organizations } from "@/db/schema/organizations";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";

const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { clinic: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { success: false, error: "Multipart form-data with a logo file is required" },
        { status: 400 }
      );
    }

    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "No image file provided" },
        { status: 400 }
      );
    }

    const ext = ALLOWED_MIME_TYPES[file.type];
    if (!ext) {
      return NextResponse.json(
        {
          success: false,
          error: "Unsupported image format. Please upload PNG, JPG, WebP, or SVG.",
        },
        { status: 400 }
      );
    }

    if (file.size > MAX_LOGO_BYTES) {
      return NextResponse.json(
        { success: false, error: "Logo file size must be 2 MB or smaller." },
        { status: 400 }
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const uploadDir = path.join(process.cwd(), "public", "uploads", "logos");
    await mkdir(uploadDir, { recursive: true });

    const filename = `${clinicId}-${Date.now()}.${ext}`;
    const filePath = path.join(uploadDir, filename);
    await writeFile(filePath, bytes);

    const logoUrl = `/uploads/logos/${filename}`;

    await db
      .update(organizations)
      .set({
        logo: logoUrl,
        logoUrl,
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, clinicId));

    return NextResponse.json({
      success: true,
      logoUrl,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { clinic: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    await db
      .update(organizations)
      .set({
        logo: null,
        logoUrl: null,
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, clinicId));

    return NextResponse.json({
      success: true,
      logoUrl: null,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
