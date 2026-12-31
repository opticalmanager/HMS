interface ErrorParts {
  text: string;
  code: string;
  isDatabase: boolean;
}

/** The error with the one that caused it. The database library hides the reason in `cause`. */
function partsOf(err: unknown): ErrorParts {
  const text = err instanceof Error ? err.message : "";
  const codeOf = (e: unknown) => {
    const code = (e as { code?: unknown } | null | undefined)?.code;
    return typeof code === "string" || typeof code === "number" ? String(code) : "";
  };
  const code = codeOf(err) || codeOf((err as { cause?: unknown } | null | undefined)?.cause);
  return { text, code, isDatabase: /^failed query/i.test(text) };
}

export function isBusyError(err: unknown): boolean {
  const { text, isDatabase } = partsOf(err);
  return !isDatabase && /\b(503|429)\b|unavailable|overload|high demand|resource_exhausted/i.test(text);
}

/**
 * What went wrong, in words for the person speaking. Errors of the AI service are raw JSON and
 * those of the database hold the query, so neither is ever shown.
 */
export function describeEvaError(err: unknown): string {
  const { text, code, isDatabase } = partsOf(err);
  if (isDatabase) {
    return "The clinic's records could not be reached for this. Please try again, and tell the clinic owner if it keeps happening.";
  }
  if (code === "AI_NOT_CONFIGURED" || /api.?key|permission_denied|unauthenticated/i.test(text)) {
    return "The AI service is not set up correctly, so I cannot work right now. Please tell the clinic owner.";
  }
  if (code === "AI_PROMPT_BLOCKED") {
    return "The safety check stopped that request. Please say it in other words.";
  }
  if (isBusyError(err)) {
    return /per.?day/i.test(text)
      ? "The AI service has reached its limit for today. The clinic owner can raise it in the Google AI plan."
      : "The AI service is busy right now. Please try again in a moment.";
  }
  if (/timed? ?out|timeout|abort/i.test(text)) {
    return "That took too long. Please try again.";
  }
  if (/fetch failed|econn|enotfound|socket/i.test(text)) {
    return "The AI service could not be reached. Please try again in a moment.";
  }
  if (/[{<]/.test(text)) {
    return "The AI service could not answer that. Please try again, or say it in other words.";
  }
  const isBug = err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError;
  if (!text || isBug || text.length > 200) {
    return "Something went wrong in the app, so I could not finish that. Please try again, and tell the clinic owner if it keeps happening.";
  }
  return text;
}

/** For logs. The message is left out, because it can hold names and phone numbers. */
export function evaErrorCode(err: unknown): string {
  const { code, isDatabase } = partsOf(err);
  const name = err instanceof Error ? err.name : "UnknownError";
  return [isDatabase ? "DATABASE" : name, code].filter(Boolean).join(":");
}
