/**
 * Defense-in-depth SVG sanitizer for Kokonut SignaturePad output.
 * Allows strictly <svg>, <path>, and <circle> elements with numeric geometry
 * attributes only. Rejects scripts, event handlers, foreignObject, href, style, etc.
 */

const MAX_SVG_BYTES = 150_000;

const ALLOWED_SVG_TAG_REGEX =
  /^<svg\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"\s+viewBox="(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)"\s+fill="(#[0-9a-fA-F]{3,8})">([\s\S]*)<\/svg>$/;

const PATH_OR_CIRCLE_REGEX =
  /<path\s+d="([MLZmlz0-9.,\s\-]+)"\s*\/>|<circle\s+cx="(-?\d+(?:\.\d+)?)"\s+cy="(-?\d+(?:\.\d+)?)"\s+r="(\d+(?:\.\d+)?)"\s*\/>/g;

export interface SanitizeSvgResult {
  valid: boolean;
  svg?: string;
  error?: string;
}

export function sanitizeSignatureSvg(raw: unknown): SanitizeSvgResult {
  if (typeof raw !== "string") {
    return { valid: false, error: "Signature SVG must be a string." };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: "Signature is empty." };
  }

  if (trimmed.length > MAX_SVG_BYTES) {
    return { valid: false, error: "Signature exceeds maximum allowed size (150 KB)." };
  }

  // Fast reject dangerous substrings before regex parsing
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("<script") ||
    lower.includes("javascript:") ||
    lower.includes("foreignobject") ||
    lower.includes("onload") ||
    lower.includes("onerror") ||
    lower.includes("onclick") ||
    lower.includes("href=") ||
    lower.includes("<style") ||
    lower.includes("<image")
  ) {
    return { valid: false, error: "Signature contains disallowed SVG markup." };
  }

  const rootMatch = ALLOWED_SVG_TAG_REGEX.exec(trimmed);
  if (!rootMatch) {
    return { valid: false, error: "Signature SVG structure is invalid." };
  }

  const [, vbX, vbY, vbW, vbH, fill, inner] = rootMatch;
  const widthNum = Number(vbW);
  const heightNum = Number(vbH);
  if (!Number.isFinite(widthNum) || !Number.isFinite(heightNum) || widthNum <= 0 || heightNum <= 0) {
    return { valid: false, error: "Signature viewBox dimensions are invalid." };
  }

  // Rebuild inner markup strictly from validated <path> and <circle> tokens
  const rebuiltParts: string[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  PATH_OR_CIRCLE_REGEX.lastIndex = 0;

  while ((match = PATH_OR_CIRCLE_REGEX.exec(inner)) !== null) {
    const gap = inner.slice(cursor, match.index);
    if (gap.trim().length > 0) {
      return { valid: false, error: "Signature contains unexpected SVG elements." };
    }
    if (match[1] !== undefined) {
      rebuiltParts.push(`<path d="${match[1]}"/>`);
    } else if (match[2] !== undefined && match[3] !== undefined && match[4] !== undefined) {
      rebuiltParts.push(`<circle cx="${match[2]}" cy="${match[3]}" r="${match[4]}"/>`);
    }
    cursor = PATH_OR_CIRCLE_REGEX.lastIndex;
  }

  if (inner.slice(cursor).trim().length > 0) {
    return { valid: false, error: "Signature contains trailing invalid SVG content." };
  }

  if (rebuiltParts.length === 0) {
    return { valid: false, error: "Signature has no drawable strokes." };
  }

  const cleanSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" fill="${fill}">${rebuiltParts.join("")}</svg>`;
  return { valid: true, svg: cleanSvg };
}

/**
 * Converts a sanitized SVG string into a sandboxed data URL for rendering via <img>.
 * Never use dangerouslySetInnerHTML for user-submitted signatures.
 */
export function signatureSvgToDataUrl(svg: string | null | undefined): string | null {
  if (!svg || !svg.trim()) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}
