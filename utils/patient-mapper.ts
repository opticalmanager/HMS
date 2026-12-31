import type { Patient } from "@/types/hms";

/** A patient as `/api/crm/patients/:id` returns it. */
export interface PatientRow {
  id: string;
  organizationId?: string | null;
  branchId?: string | null;
  uhid: string | null;
  fullName: string;
  gender: string | null;
  age: number | null;
  dateOfBirth: string | null;
  phone: string | null;
  phoneE164: string | null;
  email: string | null;
  address: string | null;
  city?: string | null;
  bloodGroup: string | null;
  allergies: string[] | null;
  chronicConditions: string[] | null;
  referralSource?: string | null;
  referringDoctorName?: string | null;
  specialRequirements?: string | null;
  communicationConsent?: boolean | null;
  createdAt: string;
  updatedAt?: string | null;
}

export function mapPatientRowToUi(row: PatientRow): Patient {
  return {
    id: row.id,
    uhid: row.uhid || "",
    organizationId: row.organizationId || "",
    branchId: row.branchId || "",
    fullName: row.fullName,
    gender: (row.gender as Patient["gender"]) || "other",
    dateOfBirth: row.dateOfBirth || undefined,
    age: row.age ?? undefined,
    phone: row.phone || row.phoneE164 || "",
    email: row.email || undefined,
    address: row.address || undefined,
    bloodGroup: (row.bloodGroup as Patient["bloodGroup"]) || undefined,
    referralSource: row.referralSource || undefined,
    referringDoctorName: row.referringDoctorName || undefined,
    specialRequirements: row.specialRequirements || undefined,
    communicationConsent: row.communicationConsent ?? undefined,
    allergies: row.allergies || undefined,
    chronicConditions: row.chronicConditions || undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt || row.createdAt,
  };
}
