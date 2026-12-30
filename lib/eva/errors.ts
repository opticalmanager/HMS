export function isBusyError(err: unknown): boolean {
  const text = err instanceof Error ? err.message : "";
  return /\b(503|429)\b|unavailable|overload|high demand|resource_exhausted/i.test(text);
}

/** What went wrong, in words for the person speaking. Provider errors are raw JSON. */
export function describeEvaError(err: unknown): string {
  const text = err instanceof Error ? err.message : "";
  if (isBusyError(err)) {
    return "The AI service is busy right now. Please try again in a moment.";
  }
  if (/timed? ?out|timeout|abort/i.test(text)) {
    return "That took too long. Please try again.";
  }
  if (!text || /[{<]|fetch failed|api key/i.test(text) || text.length > 200) {
    return "Eva AI could not finish that. Please try again.";
  }
  return text;
}
