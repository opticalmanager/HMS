import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { defaultLlmClient } from "@/modules/ai/llm-client";
import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  createEmptyWorkupData,
  validateWorkupData,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";
import { WORKUP_SCHEMA_SPECS } from "@/modules/ai/copilot/workup-schema-catalog";

export const maxDuration = 60;

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

const scanRequestSchema = z.object({
  documents: z
    .array(
      z.object({
        mimeType: z
          .string()
          .trim()
          .refine((m) => ALLOWED_MIME_TYPES.has(m.toLowerCase()), {
            message: "Only JPEG, PNG, WEBP images or PDF files are supported",
          }),
        dataBase64: z.string().min(16, "Empty document payload"),
        label: z.string().max(120).optional(),
      })
    )
    .min(1, "Upload at least 1 photo or PDF page to scan")
    .max(6, "Maximum 6 pages can be scanned in one visit batch"),
  preferredReasons: z.array(z.enum(OPD_WORKUP_REASONS)).optional(),
  branchNames: z.array(z.string().max(120)).optional(),
  doctorNames: z.array(z.string().max(120)).optional(),
});

const HistoricalScanEnvelopeSchema = z.object({
  isClinicalDocument: z.boolean().default(true),
  patient: z.object({
    fullName: z.string().default(""),
    phone: z.string().default(""),
    gender: z.enum(["male", "female", "other", "unknown"]).default("unknown"),
    age: z.string().default(""),
    dateOfBirth: z.string().default(""),
    city: z.string().default(""),
    address: z.string().default(""),
    referredBy: z.string().default(""),
  }),
  visit: z.object({
    visitDate: z.string().default(""),
    branchNameHint: z.string().default(""),
    doctorNameHint: z.string().default(""),
    chiefComplaintSummary: z.string().default(""),
    diagnosisSummary: z.string().default(""),
  }),
  detectedReasons: z.array(z.enum(OPD_WORKUP_REASONS)).default([]),
  workups: z
    .array(
      z.object({
        workupReason: z.enum(OPD_WORKUP_REASONS),
        fieldsJson: z.string().default("{}"),
      })
    )
    .default([]),
  prescription: z.object({
    diagnosis: z.string().default(""),
    clinicalAdvice: z.string().default(""),
    followUpDays: z.string().default(""),
    items: z
      .array(
        z.object({
          brandName: z.string(),
          dosage: z.string().default(""),
          frequency: z.string().default(""),
          durationDays: z.number().int().min(0).default(0),
          instructions: z.string().default(""),
        })
      )
      .default([]),
  }),
  uncertainFields: z.array(z.string()).default([]),
  scanSummary: z.string().default(""),
});

function deepMergeWorkup(base: unknown, patch: unknown): unknown {
  if (patch === null || patch === undefined) return base;
  if (Array.isArray(base) && Array.isArray(patch)) {
    return patch.length > 0 ? patch : base;
  }
  if (
    typeof base === "object" &&
    base !== null &&
    !Array.isArray(base) &&
    typeof patch === "object" &&
    patch !== null &&
    !Array.isArray(patch)
  ) {
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const [key, val] of Object.entries(patch as Record<string, unknown>)) {
      if (val === null || val === undefined) continue;
      if (key in out) {
        out[key] = deepMergeWorkup(out[key], val);
      } else {
        out[key] = val;
      }
    }
    return out;
  }
  return patch;
}

function collectPopulatedPaths(obj: unknown, prefix = "", out: string[] = []): string[] {
  if (obj === null || obj === undefined) return out;
  if (typeof obj === "string") {
    if (obj.trim() !== "" && prefix) out.push(prefix);
    return out;
  }
  if (typeof obj === "number") {
    if (prefix) out.push(prefix);
    return out;
  }
  if (typeof obj === "boolean") {
    if (obj === true && prefix) out.push(prefix);
    return out;
  }
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => {
      collectPopulatedPaths(item, prefix ? `${prefix}.${idx}` : String(idx), out);
    });
    return out;
  }
  if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (k === "id") continue;
      collectPopulatedPaths(v, prefix ? `${prefix}.${k}` : k, out);
    }
  }
  return out;
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { patient: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = scanRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid scan payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { documents, preferredReasons, branchNames, doctorNames } = parsed.data;
    const schemaGuideLines = OPD_WORKUP_REASONS.map(
      (reason) => `- ${reason} (${OPD_WORKUP_META[reason].label}): ${WORKUP_SCHEMA_SPECS[reason]}`
    ).join("\n");

    const systemPrompt = [
      "You are an ophthalmology & clinical EMR digitization assistant for Clinix.",
      "Read the uploaded photo(s) / PDF(s) of a patient's physical paper folder, OPD pad, refraction slip, lens sheet, or prescription.",
      "Extract ONLY data clearly visible on the pages. NEVER invent or guess numbers, +/- sphere/cylinder signs, axis values, dates, phone numbers, or visual acuity.",
      "If any handwritten field (especially +/- sign, decimal power, axis, or patient phone) is smudged or illegible, leave that field empty string \"\" and add a short human-readable note to `uncertainFields` (e.g. \"OD Cyl sign unclear on pad — verify manually\").",
      "If the uploaded file is NOT a medical/clinical/patient record (for example, an unrelated invoice, brochure, or random document), set `isClinicalDocument` to false, leave clinical/patient fields empty, and explain briefly in `scanSummary`.",
      "Dates MUST be formatted as YYYY-MM-DD (convert DD/MM/YYYY or DD-MM-YY to YYYY-MM-DD). Gender must be \"male\", \"female\", \"other\", or \"unknown\".",
      "Normalize refraction values cleanly when clear (e.g. \"-1.50\", \"+2.00\", \"90\", \"6/6\", \"N6\").",
      preferredReasons && preferredReasons.length > 0
        ? `Operator hinted these OPD form(s) may be on the pages: ${preferredReasons.join(", ")}. Still detect any others clearly present.`
        : "Detect whichever OPD form(s) match the paper content (most commonly GENERAL_OPD, REFRACTION, CASE_SHEET, ORTHOPTICS_BV, MYOPIA_CASE_SHEET, RGP_LENS, SCLERAL_LENS, or SOFT_CONTACT_LENS).",
      branchNames && branchNames.length > 0 ? `Clinic branches: ${branchNames.join(", ")}.` : "",
      doctorNames && doctorNames.length > 0 ? `Clinic doctors: ${doctorNames.join(", ")}.` : "",
      "For each detected OPD form in `workups`, set `fieldsJson` to a valid JSON string containing ONLY the extracted keys matching these exact schemas:",
      schemaGuideLines,
    ]
      .filter(Boolean)
      .join("\n\n");

    const res = await defaultLlmClient.generateStructuredFromDocuments(
      {
        organizationId: clinicId,
        actorId: user.id,
        actorRole: role,
        task: "historical_scan",
        documents: documents.map((d) => ({
          dataBase64: d.dataBase64,
          mimeType: d.mimeType === "image/jpg" ? "image/jpeg" : d.mimeType,
          label: d.label,
        })),
        systemPrompt,
        userPrompt:
          "Scan all uploaded pages carefully, extract patient demographics, backdated visit details, matching OPD workup form JSONs, prescription items (if any), and list any uncertain/illegible items in `uncertainFields`.",
        temperature: 0.1,
        maxOutputTokens: 8192,
      },
      HistoricalScanEnvelopeSchema
    );

    const extracted = res.data;
    const isClinicalDocument = extracted.isClinicalDocument !== false;
    const workupsByReason: Partial<Record<OpdWorkupReason, Record<string, unknown>>> = {};
    const highlightedByReason: Partial<Record<OpdWorkupReason, string[]>> = {};
    const resolvedReasons = new Set<OpdWorkupReason>(
      isClinicalDocument ? (extracted.detectedReasons ?? []) : []
    );

    if (isClinicalDocument) {
      for (const item of extracted.workups ?? []) {
        let parsedPatch: unknown = {};
        try {
          parsedPatch = JSON.parse(item.fieldsJson || "{}");
        } catch {
          continue;
        }
        if (!parsedPatch || typeof parsedPatch !== "object" || Array.isArray(parsedPatch)) {
          continue;
        }
        const empty = createEmptyWorkupData(item.workupReason);
        const merged = deepMergeWorkup(empty, parsedPatch);
        const validated = validateWorkupData(item.workupReason, merged);
        const finalData = (validated.success ? validated.data : empty) as Record<string, unknown>;

        // Track only fields actually present in AI patch so operator highlights stay exact
        const populatedPaths = collectPopulatedPaths(parsedPatch);
        if (populatedPaths.length > 0 || resolvedReasons.has(item.workupReason)) {
          resolvedReasons.add(item.workupReason);
          workupsByReason[item.workupReason] = finalData;
          highlightedByReason[item.workupReason] = populatedPaths;
        }
      }

      if (resolvedReasons.size === 0) {
        const fallbackReason = preferredReasons?.[0] ?? "GENERAL_OPD";
        resolvedReasons.add(fallbackReason);
        workupsByReason[fallbackReason] = createEmptyWorkupData(fallbackReason) as Record<
          string,
          unknown
        >;
      }
    }

    const normalizedGender =
      extracted.patient.gender === "unknown" ? "" : extracted.patient.gender;

    return NextResponse.json({
      success: true,
      isClinicalDocument,
      model: res.model,
      latencyMs: res.latencyMs,
      patient: {
        ...extracted.patient,
        gender: normalizedGender,
      },
      visit: extracted.visit,
      detectedReasons: Array.from(resolvedReasons),
      workupsByReason,
      highlightedByReason,
      prescription: extracted.prescription,
      uncertainFields: extracted.uncertainFields,
      scanSummary:
        extracted.scanSummary ||
        (!isClinicalDocument
          ? "No patient or clinical ophthalmology data detected in the uploaded file."
          : ""),
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
