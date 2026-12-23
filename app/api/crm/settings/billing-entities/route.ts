import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import {
  BillingEntityError,
  BillingEntityService,
} from "@/services/domain/billing-entity-service";

const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const createBillingEntitySchema = z.object({
  name: z.string().trim().min(2, "Display name is required").max(120),
  legalName: z.string().trim().max(160).nullable().optional(),
  code: z
    .string()
    .trim()
    .min(1, "Entity code is required")
    .max(16)
    .regex(/^[A-Za-z0-9_-]+$/, "Code may only contain letters, numbers, - and _"),
  invoicePrefix: z
    .string()
    .trim()
    .min(1, "Invoice prefix is required")
    .max(12)
    .regex(/^[A-Za-z0-9_-]+$/, "Prefix may only contain letters, numbers, - and _"),
  logoUrl: z.string().trim().nullable().optional(),
  isGstEnabled: z.boolean().default(false),
  defaultGstMode: z.enum(["exempt", "exclude", "include"]).optional(),
  gstin: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => !v || gstinRegex.test(v), "Invalid 15-character Indian GSTIN format")
    .nullable()
    .optional(),
  stateCode: z.string().trim().min(1).max(4).default("09"),
  addressLine1: z.string().trim().max(200).nullable().optional(),
  addressLine2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  pincode: z.string().trim().max(12).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z
    .string()
    .trim()
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid email address")
    .nullable()
    .optional(),
  bannerTitle: z.string().trim().max(60).nullable().optional(),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { billing: ["read"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
      }
    );

    const includeInactive = request.nextUrl.searchParams.get("includeInactive") === "true";
    const entities = await BillingEntityService.listEntities(clinicId, {
      includeInactive,
    });

    return NextResponse.json({
      success: true,
      entities,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { clinic: ["update"] },
      {
        headers: request.headers,
        redirectIfUnauthorized: false,
        pathname: request.nextUrl.pathname,
      }
    );

    const body = await request.json().catch(() => null);
    const parsed = createBillingEntitySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Validation failed",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const entity = await BillingEntityService.createEntity(clinicId, parsed.data);
    return NextResponse.json({ success: true, entity }, { status: 201 });
  } catch (error) {
    if (error instanceof BillingEntityError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return handleAuthError(error);
  }
}
