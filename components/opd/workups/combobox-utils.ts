export type ComboOption = string | { value: string; label: string };

export interface NormalizedComboOption {
  value: string;
  label: string;
}

export function normalizeComboOptions(
  options: readonly ComboOption[]
): NormalizedComboOption[] {
  return options.map((opt) =>
    typeof opt === "string"
      ? { value: opt, label: opt }
      : { value: opt.value, label: opt.label }
  );
}

/**
 * Filters and ranks combobox recommendations by user query:
 * - Empty query (or `showAll = true`) returns all options.
 * - Case-insensitive prefix matches rank before substring matches.
 */
export function filterComboOptions(
  options: readonly ComboOption[],
  query: string,
  showAll = false
): NormalizedComboOption[] {
  const normalized = normalizeComboOptions(options);
  const q = query.trim().toLowerCase();
  if (showAll || !q) return normalized;

  const prefixMatches: NormalizedComboOption[] = [];
  const substringMatches: NormalizedComboOption[] = [];

  for (const item of normalized) {
    const valLower = item.value.toLowerCase();
    const labelLower = item.label.toLowerCase();
    if (valLower.startsWith(q) || labelLower.startsWith(q)) {
      prefixMatches.push(item);
    } else if (valLower.includes(q) || labelLower.includes(q)) {
      substringMatches.push(item);
    }
  }

  return [...prefixMatches, ...substringMatches];
}
