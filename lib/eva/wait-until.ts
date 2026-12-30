/** Resolves true as soon as `check` passes, or false when the time is up. */
export async function waitUntil(check: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => window.setTimeout(resolve, 40));
  }
  return true;
}
