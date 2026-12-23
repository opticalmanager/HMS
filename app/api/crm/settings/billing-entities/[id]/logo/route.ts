import { NextResponse, type NextRequest } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { BillingEntityService } from "@/services/domain/billing-entity-service";

const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid billing entity UUID" },
        { status: 400 }
      );
    }

    const { clinicId } = await requireApiAccess(
      { clinic: ["update"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
      }
    );

    const existing = await BillingEntityService.getEntityById(clinicId, id);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Billing entity not found" },
        { status: 404 }
      );
    }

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

    const rawBytes = Buffer.from(await file.arrayBuffer());
    const uploadDir = path.join(process.cwd(), "public", "uploads", "logos");
    await mkdir(uploadDir, { recursive: true });

    let outBytes: Buffer = rawBytes;
    let outExt = ext;

    if (ext === "svg") {
      const svgText = rawBytes.toString("utf8");
      if (/<script[\s>]/i.test(svgText) || /\bon[a-z]+\s*=/i.test(svgText)) {
        return NextResponse.json(
          { success: false, error: "Unsafe SVG content rejected." },
          { status: 400 }
        );
      }
    } else {
      try {
        const sharp = (await import("sharp")).default;
        const pipeline = sharp(rawBytes)
          .rotate()
          .resize({ width: 600, height: 600, fit: "inside", withoutEnlargement: true });

        if (ext === "png") {
          outBytes = await pipeline
            .png({ compressionLevel: 9, palette: true, quality: 92, effort: 8 })
            .toBuffer();
          outExt = "png";
        } else {
          outBytes = await pipeline.webp({ quality: 88, alphaQuality: 92, effort: 5 }).toBuffer();
          outExt = "webp";
        }
      } catch {
        return NextResponse.json(
          { success: false, error: "Invalid or corrupted image file." },
          { status: 400 }
        );
      }
    }

    const filename = `entity-${id}-${Date.now()}.${outExt}`;
    await writeFile(path.join(uploadDir, filename), outBytes);
    const logoUrl = `/uploads/logos/${filename}`;

    const entity = await BillingEntityService.updateEntity(clinicId, id, { logoUrl });
    return NextResponse.json({ success: true, logoUrl, entity });
  } catch (error) {
    return handleAuthError(error);
  }
}
