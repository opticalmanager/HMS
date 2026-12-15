import "server-only";
import { eq, and, sql, ilike } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { patients, type PatientEntity } from "@/db/schema/patients";
import { doctors, type DoctorEntity } from "@/db/schema/doctors";
import { serviceTariffs } from "@/db/schema/catalog";
import { defaultLlmClient, LlmClient } from "../llm-client";
import { DOCTOR_DICTATION_PROMPT_V1 } from "../prompts";
import {
  VisitExtractionSchema,
  type VisitExtraction,
  type ExtractedPatientDetails,
  type ExtractedBillableItem,
} from "@/lib/validations/clinical-ai";
import { normalizePhoneE164 } from "@/lib/phone";
import {
  PrescriptionDomainService,
  type GroundedPrescriptionItem,
} from "@/services/domain/prescription-service";
import {
  BillingDomainService,
  type GroundedInvoiceItem,
} from "@/services/domain/billing-service";
import { prescriptions, type PrescriptionEntity } from "@/db/schema/prescriptions";
import type { InvoiceEntity } from "@/db/schema/billing";

export interface AllergyAlert {
  medicineName: string;
  genericName?: string | null;
  matchedAllergen: string;
  severity: "CRITICAL" | "HIGH" | "WARNING";
  message: string;
}

export interface DictateVisitOptions {
  organizationId: string;
  doctorId: string;
  patientId?: string | null;
  appointmentId?: string | null;
  actorUserId?: string | null;
  actorRole?: string | null;
  text?: string;
  audioBase64?: string;
  mimeType?: string;
}

export interface DictationResult {
  extraction: VisitExtraction;
  patientDetails: ExtractedPatientDetails;
  prescription: PrescriptionEntity | null;
  invoice: InvoiceEntity | null;
  draftInvoiceNotes: string | null;
  requiresPatientBinding: boolean;
  allergyAlerts: AllergyAlert[];
  groundedMedicines: GroundedPrescriptionItem[];
  groundedBillableItems: GroundedInvoiceItem[];
}

/**
 * Common antibiotic and pharmaceutical drug allergy groups for deterministic cross-check.
 */
const ALLERGY_SYNONYM_GROUPS: Record<string, string[]> = {
  penicillin: ["amoxicillin", "ampicillin", "augmentin", "cloxacillin", "piperacillin", "penicillin"],
  amoxicillin: ["amoxicillin", "augmentin", "moxikind", "novamox", "penicillin"],
  sulfa: ["sulfamethoxazole", "bactrim", "septran", "sulfa", "sulfonamide"],
  aspirin: ["aspirin", "acetylsalicylic", "ecosprin", "disprin"],
  paracetamol: ["paracetamol", "acetaminophen", "dolo", "crocin", "calpol", "pacimol"],
  cephalosporin: ["cefixime", "ceftriaxone", "cefuroxime", "cefpodoxime", "cephalexin"],
  fluoroquinolone: ["ciprofloxacin", "ofloxacin", "levofloxacin", "norfloxacin"],
  nsaid: ["ibuprofen", "diclofenac", "naproxen", "aceclofenac", "ketorolac", "mefenamic"],
};

export class DictationOrchestrator {
  private llmClient: LlmClient;

  constructor(llmClient?: LlmClient) {
    this.llmClient = llmClient || defaultLlmClient;
  }

  /**
   * Deterministically cross-checks patient's documented allergies against prescribed drugs
   * using salt-level (genericName), brand name, spoken name, and cross-reactive groups.
   */
  static checkAllergies(
    patientAllergies: string[],
    items: GroundedPrescriptionItem[]
  ): AllergyAlert[] {
    const alerts: AllergyAlert[] = [];
    if (!patientAllergies || patientAllergies.length === 0 || !items || items.length === 0) {
      return alerts;
    }

    const cleanPatientAllergies = patientAllergies
      .map((a) => a.toLowerCase().trim())
      .filter((a) => a.length > 0);

    for (const item of items) {
      const spoken = (item.spokenName || "").toLowerCase();
      const brand = (item.brandName || "").toLowerCase();
      const generic = (item.genericName || "").toLowerCase();

      for (const allergen of cleanPatientAllergies) {
        let isMatch = false;

        // 1. Direct substring match in spoken, brand, or generic salt
        if (
          spoken.includes(allergen) ||
          brand.includes(allergen) ||
          generic.includes(allergen)
        ) {
          isMatch = true;
        }

        // 2. Cross-reactivity group match
        if (!isMatch) {
          for (const [groupKey, members] of Object.entries(ALLERGY_SYNONYM_GROUPS)) {
            const groupMatchesAllergen = allergen.includes(groupKey) || members.some((m) => allergen.includes(m));
            if (groupMatchesAllergen) {
              const drugMatchesGroup = members.some(
                (m) => spoken.includes(m) || brand.includes(m) || generic.includes(m)
              );
              if (drugMatchesGroup) {
                isMatch = true;
                break;
              }
            }
          }
        }

        if (isMatch) {
          alerts.push({
            medicineName: item.brandName || item.spokenName,
            genericName: item.genericName,
            matchedAllergen: allergen,
            severity: "CRITICAL",
            message: `CRITICAL ALLERGY ALERT: Patient has a documented allergy to "${allergen.toUpperCase()}". The prescribed item "${item.brandName || item.spokenName}" (${item.genericName || "same class"}) may cause severe hypersensitivity.`,
          });
          item.needsReview = true;
        }
      }
    }

    return alerts;
  }

  /**
   * Sanitizes extracted patient demographics so unmentioned or placeholder values stay null.
   */
  static sanitizePatientDetails(raw?: ExtractedPatientDetails | null): ExtractedPatientDetails {
    const cleanStr = (val?: string | null): string | null => {
      if (!val || typeof val !== "string") return null;
      const trimmed = val.trim();
      if (!trimmed) return null;
      const lower = trimmed.toLowerCase();
      if (["null", "none", "n/a", "na", "unknown", "patient", "unspecified", "-"].includes(lower)) {
        return null;
      }
      return trimmed;
    };

    const fullName = cleanStr(raw?.fullName);
    const rawPhone = cleanStr(raw?.phone);
    let phone: string | null = null;
    if (rawPhone) {
      const normalized = normalizePhoneE164(rawPhone);
      if (normalized) {
        phone = normalized;
      } else {
        const digits = rawPhone.replace(/\D/g, "");
        phone = digits.length >= 7 ? digits : null;
      }
    }

    const age =
      typeof raw?.age === "number" && Number.isFinite(raw.age) && raw.age >= 0 && raw.age <= 120
        ? Math.floor(raw.age)
        : null;

    const gender =
      raw?.gender === "male" || raw?.gender === "female" || raw?.gender === "other"
        ? raw.gender
        : null;

    const cleanArr = (arr?: string[] | null): string[] => {
      if (!Array.isArray(arr)) return [];
      const seen = new Set<string>();
      const out: string[] = [];
      for (const item of arr) {
        const cleaned = cleanStr(item);
        if (cleaned && !seen.has(cleaned.toLowerCase())) {
          seen.add(cleaned.toLowerCase());
          out.push(cleaned);
        }
      }
      return out;
    };

    const rawDob = cleanStr(raw?.dateOfBirth);
    const dateOfBirth = rawDob && /^\d{4}-\d{2}-\d{2}$/.test(rawDob) ? rawDob : null;

    const rawEmail = cleanStr(raw?.email);
    const email = rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;

    const validBloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
    const bloodGroup = validBloodGroups.includes(raw?.bloodGroup as (typeof validBloodGroups)[number])
      ? (raw?.bloodGroup as (typeof validBloodGroups)[number])
      : null;

    const rawEmergencyPhone = cleanStr(raw?.emergencyContactPhone);
    const emergencyContactPhone = rawEmergencyPhone
      ? normalizePhoneE164(rawEmergencyPhone) || rawEmergencyPhone
      : null;

    const validReferrals = [
      "WALK_IN",
      "WHATSAPP",
      "PHONE",
      "WEBSITE",
      "GOOGLE",
      "JUSTDIAL",
      "DOCTOR_REFERRAL",
      "SOCIAL_MEDIA",
    ] as const;
    const referralSource = validReferrals.includes(
      raw?.referralSource as (typeof validReferrals)[number]
    )
      ? (raw?.referralSource as (typeof validReferrals)[number])
      : null;

    return {
      fullName,
      phone,
      age,
      gender,
      dateOfBirth,
      email,
      bloodGroup,
      address: cleanStr(raw?.address),
      city: cleanStr(raw?.city),
      pincode: cleanStr(raw?.pincode),
      allergies: cleanArr(raw?.allergies),
      chronicConditions: cleanArr(raw?.chronicConditions),
      emergencyContactName: cleanStr(raw?.emergencyContactName),
      emergencyContactPhone,
      referralSource,
      referringDoctorName: cleanStr(raw?.referringDoctorName),
    };
  }

  /**
   * Main entry point for voice & text consultation dictation.
   * Supports both bound patient encounters and patient-less quick dictation.
   */
  async dictateVisit(options: DictateVisitOptions): Promise<DictationResult> {
    const {
      organizationId,
      doctorId,
      patientId,
      appointmentId,
      actorUserId,
      actorRole,
      text,
      audioBase64,
      mimeType,
    } = options;

    // 1. Load patient ONLY if patientId is provided
    let patient: PatientEntity | null = null;
    if (patientId) {
      const [found] = await db
        .select()
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, patientId)))
        .limit(1);

      if (!found) {
        throw new Error(`Patient not found: ${patientId}`);
      }
      patient = found;
    }

    // 2. Load doctor for fallback consultation fee
    const [doctor] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
      .limit(1);

    // 3. AI Structured Extraction
    let extraction: VisitExtraction;

    if (audioBase64 && mimeType) {
      const audioRes = await this.llmClient.generateStructuredFromAudio(
        {
          organizationId,
          channel: "WEB_COPILOT",
          actorRole,
          actorId: actorUserId,
          task: "doctor_dictation_extract",
          audioBase64,
          mimeType,
          systemPrompt: DOCTOR_DICTATION_PROMPT_V1,
          userPrompt:
            "Extract complete clinical consultation details into structured JSON adhering to the VisitExtraction schema.",
          timeoutMs: 45000,
        },
        VisitExtractionSchema
      );
      extraction = audioRes.data as unknown as VisitExtraction;
    } else if (text && text.trim().length > 0) {
      const textRes = await this.llmClient.generateStructured(
        {
          organizationId,
          channel: "WEB_COPILOT",
          actorRole,
          actorId: actorUserId,
          task: "doctor_dictation_extract",
          systemPrompt: DOCTOR_DICTATION_PROMPT_V1,
          userPrompt: text.trim(),
          timeoutMs: 35000,
        },
        VisitExtractionSchema
      );
      extraction = textRes.data as unknown as VisitExtraction;
    } else {
      throw new Error("Either audioBase64 or text input is required for clinical dictation.");
    }

    const patientDetails = DictationOrchestrator.sanitizePatientDetails(extraction.patientDetails);

    // 4. Prepare billable items with mandatory Consultation Tariff check
    const billableItems: ExtractedBillableItem[] = [...(extraction.billableItems || [])];

    const hasConsultationItem = billableItems.some((b) =>
      /consult|opd|visit|checkup|doctor fee/i.test(b.spokenServiceName)
    );

    if (!hasConsultationItem) {
      const [tariff] = await db
        .select()
        .from(serviceTariffs)
        .where(
          and(
            eq(serviceTariffs.organizationId, organizationId),
            eq(serviceTariffs.isActive, true),
            sql`(${serviceTariffs.name} ILIKE '%consultation%' OR ${serviceTariffs.category} ILIKE '%consultation%' OR ${serviceTariffs.category} = 'opd')`
          )
        )
        .limit(1);

      if (tariff) {
        billableItems.unshift({
          spokenServiceName: tariff.name,
          quantity: 1,
          customAmountIfStated: null,
          confidence: 1.0,
        });
      } else {
        const docFee = doctor?.consultationFee ? parseFloat(doctor.consultationFee) : 500;
        billableItems.unshift({
          spokenServiceName: "Doctor OPD Consultation",
          quantity: 1,
          customAmountIfStated: docFee,
          confidence: 1.0,
        });
      }
    }

    const draftInvoiceNotes = extraction.diagnosis
      ? `OPD Visit - Provisional Diagnosis: ${extraction.diagnosis}`
      : null;

    // 5A. Unbound Mode (No patient selected yet): Ground items without creating orphan DB rows
    if (!patient) {
      const [groundedMedicines, groundedBillableItems] = await Promise.all([
        PrescriptionDomainService.groundExtractionMedicines(organizationId, extraction.medicines),
        BillingDomainService.groundBillableItems(organizationId, billableItems),
      ]);

      const allergyAlerts = DictationOrchestrator.checkAllergies(
        patientDetails.allergies || [],
        groundedMedicines
      );

      return {
        extraction,
        patientDetails,
        prescription: null,
        invoice: null,
        draftInvoiceNotes,
        requiresPatientBinding: true,
        allergyAlerts,
        groundedMedicines,
        groundedBillableItems,
      };
    }

    // 5B. Bound Mode: Persist DRAFT Prescription + Allergy Cross-Check + DRAFT Invoice
    const prescription = await PrescriptionDomainService.createDraftPrescription({
      organizationId,
      doctorId,
      patientId: patient.id,
      appointmentId: appointmentId || null,
      rawTranscript: extraction.transcript,
      extraction,
    });

    const groundedMedicines = (prescription.itemsJson || []) as GroundedPrescriptionItem[];

    const patientAllergies = (patient.allergies as string[]) || [];
    const allergyAlerts = DictationOrchestrator.checkAllergies(patientAllergies, groundedMedicines);

    if (allergyAlerts.length > 0) {
      await db
        .update(prescriptions)
        .set({
          itemsJson: groundedMedicines as any,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(prescriptions.organizationId, organizationId),
            eq(prescriptions.id, prescription.id)
          )
        );
    }

    const invoice = await BillingDomainService.createDraftInvoiceFromItems({
      organizationId,
      patientId: patient.id,
      appointmentId: appointmentId || null,
      items: billableItems,
      billerUserId: actorUserId,
      invoiceType: "opd",
      notes: draftInvoiceNotes ?? undefined,
    });

    const groundedBillableItems = (invoice.items || []) as unknown as GroundedInvoiceItem[];

    return {
      extraction,
      patientDetails,
      prescription,
      invoice,
      draftInvoiceNotes,
      requiresPatientBinding: false,
      allergyAlerts,
      groundedMedicines,
      groundedBillableItems,
    };
  }
}

export const defaultDictationOrchestrator = new DictationOrchestrator();
