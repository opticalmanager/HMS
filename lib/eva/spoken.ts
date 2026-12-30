/** The speaker said to change something, so a filled field may be replaced. */
export function asksForChange(spokenText?: string | null): boolean {
  return /\b(?<!no )(change|correct|replace|update) (?!in\b)|\binstead of\b/i.test(spokenText ?? "");
}

const SAYS_NO =
  /\b(no|not|non|none|nil|never|nothing|neither|nor|without|denie[sd]|absent|negative|free|zero|0|nahi|nahin|nahee|nai|koi)\b|n['’]t\b|नहीं|नही|कोई/i;

/**
 * Leaves out "None" and "Absent" when the speaker said nothing negative. The AI sometimes
 * picks them for a choice it is unsure about, and on a record they mean "checked, not there".
 */
export function dropUnspokenNone<T>(value: T, spokenText?: string | null): T {
  if (!spokenText || SAYS_NO.test(spokenText)) return value;
  const clean = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(clean);
    if (!v || typeof v !== "object") return v;
    return Object.fromEntries(
      Object.entries(v)
        .filter(([, x]) => !(typeof x === "string" && /^\s*(none|absent|nil)\s*$/i.test(x)))
        .map(([k, x]) => [k, clean(x)])
    );
  };
  return clean(value) as T;
}
