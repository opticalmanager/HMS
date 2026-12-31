import type { AllergySeverity, AllergyType } from "@/types/hms";

/**
 * `patients.allergies` is a list of plain texts that the patient page, printouts, reports and
 * the AI already read. The details from the OPD pop-up are kept inside that text, for example
 * "Penicillin (drug, severe: facial swelling)", so no reader has to change.
 */
export interface AllergyDetails {
  allergen: string;
  allergyType?: AllergyType;
  severity?: AllergySeverity;
  reaction?: string;
}

const DETAILS = /^(.+?) \((drug|food|environmental|contact), (mild|moderate|severe)(?:: (.*))?\)$/i;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function formatAllergy(details: AllergyDetails): string {
  const allergen = oneLine(details.allergen);
  if (!details.allergyType || !details.severity) return allergen;
  const reaction = oneLine(details.reaction ?? "");
  return `${allergen} (${details.allergyType}, ${details.severity}${reaction ? `: ${reaction}` : ""})`;
}

export function parseAllergy(text: string): AllergyDetails {
  const match = DETAILS.exec(text.trim());
  if (!match) return { allergen: text.trim() };
  return {
    allergen: match[1],
    allergyType: match[2].toLowerCase() as AllergyType,
    severity: match[3].toLowerCase() as AllergySeverity,
    ...(match[4] ? { reaction: match[4] } : {}),
  };
}

/** Entries such as "None" or "No known allergies" say that there is nothing to warn about. */
export function isRealAllergy(text: string): boolean {
  return Boolean(text.trim()) && !/^(none|nil|nka|nkda|n\/a|no\b.*)$/i.test(text.trim());
}

export function isSameAllergen(a: string, b: string): boolean {
  return parseAllergy(a).allergen.toLowerCase() === parseAllergy(b).allergen.toLowerCase();
}

/** Adds entries to a list. A substance that is already listed keeps its first entry. */
export function addAllergies(existing: string[], added: string[]): string[] {
  const result = [...existing];
  for (const entry of added.map(oneLine).filter(Boolean)) {
    if (!result.some((known) => isSameAllergen(known, entry))) result.push(entry);
  }
  return result.length > existing.length && result.some(isRealAllergy)
    ? result.filter(isRealAllergy)
    : result;
}

/** Common drug groups, so that an allergy to one member also warns about the others. */
const DRUG_GROUPS: Record<string, string[]> = {
  penicillin: ["amoxicillin", "ampicillin", "augmentin", "cloxacillin", "piperacillin", "penicillin"],
  amoxicillin: ["amoxicillin", "augmentin", "moxikind", "novamox", "penicillin"],
  sulfa: ["sulfamethoxazole", "bactrim", "septran", "sulfa", "sulfonamide", "sulfacetamide"],
  aspirin: ["aspirin", "acetylsalicylic", "ecosprin", "disprin"],
  paracetamol: ["paracetamol", "acetaminophen", "dolo", "crocin", "calpol", "pacimol"],
  cephalosporin: ["cefixime", "ceftriaxone", "cefuroxime", "cefpodoxime", "cephalexin"],
  fluoroquinolone: ["ciprofloxacin", "ofloxacin", "levofloxacin", "norfloxacin", "moxifloxacin", "gatifloxacin"],
  nsaid: ["ibuprofen", "diclofenac", "naproxen", "aceclofenac", "ketorolac", "mefenamic", "nepafenac", "bromfenac", "flurbiprofen"],
};

/** The listed allergens that a medicine, known by any of `names`, may conflict with. */
export function findAllergyConflicts(
  allergies: string[] | null | undefined,
  names: Array<string | null | undefined>
): string[] {
  const drugs = names.map((n) => (n ?? "").toLowerCase().trim()).filter(Boolean);
  if (drugs.length === 0) return [];
  return (allergies ?? [])
    .filter(isRealAllergy)
    .map((entry) => parseAllergy(entry).allergen)
    .filter((allergen) => {
      const wanted = allergen.toLowerCase();
      if (drugs.some((drug) => drug.includes(wanted))) return true;
      return Object.entries(DRUG_GROUPS).some(
        ([group, members]) =>
          (wanted.includes(group) || members.some((m) => wanted.includes(m))) &&
          drugs.some((drug) => members.some((m) => drug.includes(m)))
      );
    });
}

/** Reads a comma separated box. Commas inside brackets belong to the entry. */
export function splitListText(text: string): string[] {
  return text
    .split(/,(?![^(]*\))/)
    .map(oneLine)
    .filter(Boolean);
}
