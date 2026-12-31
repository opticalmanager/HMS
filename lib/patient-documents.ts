/** What may be attached to a patient's record. Shared by the pop-up and the server. */

export const PATIENT_DOCUMENT_CATEGORIES = {
  lab: "Lab Diagnostic Report",
  radiology: "Radiology / Ophthalmic Scan",
  prescription: "External Prescription",
  clinical_photo: "Clinical Photo / Biomicroscopy",
  other: "General Medical Record",
} as const;

export type PatientDocumentCategory = keyof typeof PATIENT_DOCUMENT_CATEGORIES;

/** Next.js cuts request bodies at 10 MB, and the form fields need some of that. */
export const MAX_DOCUMENT_BYTES = 9 * 1024 * 1024;

export const DOCUMENT_ACCEPT = "application/pdf,image/png,image/jpeg,image/webp,.dcm";

export interface PatientDocument {
  id: string;
  appointmentId: string | null;
  title: string;
  category: PatientDocumentCategory;
  notes: string | null;
  mimeType: string;
  sizeBytes: number;
  uploadedByName: string | null;
  createdAt: string;
  canRemove: boolean;
}

/**
 * The type of a file by its content. The name and the type sent by the browser prove nothing,
 * and a web page renamed to .pdf must never be opened from the clinic's own address.
 */
export function detectDocumentType(bytes: Uint8Array): string | null {
  const text = (start: number, length: number) =>
    String.fromCharCode(...bytes.subarray(start, start + length));
  if (text(0, 5) === "%PDF-") return "application/pdf";
  if (bytes[0] === 0x89 && text(1, 3) === "PNG") return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP") return "image/webp";
  if (text(128, 4) === "DICM") return "application/dicom";
  return null;
}

export function formatFileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
