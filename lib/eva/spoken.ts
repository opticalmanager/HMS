/** The speaker said to change something, so a filled field may be replaced. */
export function asksForChange(spokenText?: string | null): boolean {
  return /\b(?<!no )(change|correct|replace|update) (?!in\b)|\binstead of\b/i.test(spokenText ?? "");
}
