import { resolveChoice } from "./workup-choices";

/**
 * Reads and fills the ordinary inputs of the page or pop-up that is open, for screens that
 * have no command of their own. It only types into boxes. Pressing Save, Send or Delete is
 * always left to the person.
 */

export interface EvaScreenField {
  id: string;
  label: string;
  type: "text" | "long_text" | "number" | "date" | "time" | "choice" | "checkbox";
  value: string;
  options?: string[];
}

export interface EvaScreen {
  title: string;
  isPopup: boolean;
  fields: EvaScreenField[];
}

export interface EvaScreenFill {
  id?: string;
  label: string;
  value: string;
}

type FieldElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export interface EvaScreenSnapshot {
  screen: EvaScreen;
  elements: Map<string, FieldElement>;
}

const MAX_FIELDS = 60;
const MAX_OPTIONS = 40;
const SKIPPED_TYPES = new Set([
  "password", "file", "hidden", "submit", "button", "reset", "image", "color", "range",
]);
const SECRET = /password|passcode|\botp\b|secret|token|api.?key|\bpin\b(?!\s*code)/i;
/** Contact and identity values are not needed to fill a form, so they are not sent. */
const PERSONAL = /phone|mobile|whatsapp|e-?mail|aadhaa?r|abha|\bpan\b/i;

/** Date boxes here are a text box, with the browser's own date input laid over its icon. */
const TYPED_DATE = /^dd.mm.yyyy$/i;

function isDateOverlay(el: FieldElement): boolean {
  return (
    el.type === "date" &&
    Array.from(el.parentElement?.querySelectorAll("input") ?? []).some((other) =>
      TYPED_DATE.test(other.placeholder)
    )
  );
}

const squeeze = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

function isVisible(el: HTMLElement): boolean {
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
}

function ownText(label: Element): string {
  // A label can wrap its input, so only text outside form controls counts.
  const copy = label.cloneNode(true) as Element;
  copy.querySelectorAll("input, select, textarea, button, svg").forEach((n) => n.remove());
  return squeeze(copy.textContent);
}

function tableLabel(el: FieldElement): string {
  const cell = el.closest("td");
  const row = cell?.closest("tr");
  const table = row?.closest("table");
  if (!cell || !row || !table) return "";
  const column = squeeze(table.querySelectorAll("thead th")[cell.cellIndex]?.textContent);
  const first = row.cells[0] === cell ? "" : squeeze(row.cells[0]?.textContent);
  return [first, column].filter(Boolean).join(" ");
}

function labelOf(el: FieldElement, root: Element): string {
  const linked = el.labels && el.labels.length > 0 ? ownText(el.labels[0]) : "";
  if (linked) return linked;
  const aria = squeeze(el.getAttribute("aria-label"));
  if (aria) return aria;
  const labelledBy = el.getAttribute("aria-labelledby");
  const named = labelledBy ? squeeze(document.getElementById(labelledBy)?.textContent) : "";
  if (named) return named;

  // Most forms here put a plain <label> above the input, inside the same small block.
  let block: Element | null = el.parentElement;
  for (let depth = 0; block && block !== root && depth < 4; depth++, block = block.parentElement) {
    const labels = Array.from(block.querySelectorAll("label")).filter((l) => ownText(l));
    if (labels.length > 1) break;
    if (labels.length === 1) {
      const text = ownText(labels[0]);
      const hint = squeeze(el.getAttribute("placeholder"));
      const siblings = block.querySelectorAll("input, select, textarea").length;
      return siblings > 1 && hint ? `${text} (${hint})` : text;
    }
  }
  return tableLabel(el) || squeeze(el.getAttribute("placeholder")) || squeeze(el.name);
}

function fieldType(el: FieldElement): EvaScreenField["type"] | null {
  if (el instanceof HTMLSelectElement) return "choice";
  if (el instanceof HTMLTextAreaElement) return "long_text";
  if (SKIPPED_TYPES.has(el.type)) return null;
  if (el.type === "checkbox") return "checkbox";
  if (el.type === "radio") return null;
  if (el.type === "number") return "number";
  if (el.type === "date") return "date";
  if (el.type === "time") return "time";
  if (TYPED_DATE.test(el.placeholder)) return "date";
  return "text";
}

/** The pop-up in front, or the page itself. */
function currentRoot(): { root: HTMLElement; isPopup: boolean } | null {
  const popups = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"]')
  );
  if (popups.length > 0) return { root: popups[popups.length - 1], isPopup: true };
  // A page with several forms marks the one that commands are for.
  const main =
    document.querySelector<HTMLElement>("[data-eva-screen]") ?? document.querySelector("main");
  return main ? { root: main, isPopup: false } : null;
}

export function readScreen(): EvaScreenSnapshot | null {
  const current = currentRoot();
  if (!current) return null;
  const { root, isPopup } = current;
  const elements = new Map<string, FieldElement>();
  const fields: EvaScreenField[] = [];

  for (const el of root.querySelectorAll<FieldElement>("input, textarea, select")) {
    if (fields.length >= MAX_FIELDS) break;
    if (el.disabled || ("readOnly" in el && el.readOnly) || !isVisible(el) || isDateOverlay(el)) continue;
    const type = fieldType(el);
    if (!type) continue;
    // On a page a checkbox can act at once, such as a setting. In a pop-up it waits for Save.
    if (type === "checkbox" && !isPopup) continue;
    const label = labelOf(el, root).slice(0, 100);
    if (!label || SECRET.test(`${label} ${el.name} ${el.autocomplete}`)) continue;

    const raw =
      el instanceof HTMLSelectElement
        ? squeeze(el.selectedOptions[0]?.textContent)
        : type === "checkbox"
          ? (el as HTMLInputElement).checked
            ? "on"
            : "off"
          : el.value;
    const isPersonal = el.type === "tel" || el.type === "email" || PERSONAL.test(label);
    const id = `f${fields.length + 1}`;
    elements.set(id, el);
    fields.push({
      id,
      label,
      type,
      value: isPersonal && raw ? "(filled)" : raw.slice(0, 200),
      ...(el instanceof HTMLSelectElement
        ? {
            options: Array.from(el.options)
              .map((o) => squeeze(o.textContent).slice(0, 80))
              .filter(Boolean)
              .slice(0, MAX_OPTIONS),
          }
        : {}),
    });
  }

  const heading = root.querySelector("h1, h2, h3");
  return {
    screen: { title: squeeze(heading?.textContent).slice(0, 120), isPopup, fields },
    elements,
  };
}

/** React tracks the value itself, so it has to be set the way the browser sets it. */
function setNativeValue(el: FieldElement, value: string): void {
  const proto = Object.getPrototypeOf(el) as object;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function flash(el: HTMLElement): void {
  el.animate(
    [{ boxShadow: "0 0 0 3px rgba(99,102,241,0.55)" }, { boxShadow: "0 0 0 3px rgba(99,102,241,0)" }],
    { duration: 5000, easing: "ease-in" }
  );
}

const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const nextFrame = () => pause(30);

/** The field with this label, or the only one whose label contains it. */
export function findByLabel(fields: EvaScreenField[], label: string): EvaScreenField | undefined {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const wanted = plain(label);
  if (!wanted) return undefined;
  const exact = fields.filter((f) => plain(f.label) === wanted);
  if (exact.length > 0) return exact.length === 1 ? exact[0] : undefined;
  const close = fields.filter((f) => plain(f.label).includes(wanted));
  return close.length === 1 ? close[0] : undefined;
}

export async function fillScreen(
  snapshot: EvaScreenSnapshot | null,
  fills: EvaScreenFill[],
  overwrite: boolean
): Promise<{ filled: string[]; problems: string[] }> {
  const filled: string[] = [];
  const problems: string[] = [];

  for (const fill of fills) {
    const known = snapshot?.screen.fields.find((f) => f.id === fill.id);
    let el = known ? snapshot?.elements.get(known.id) : undefined;
    let field = known;
    if (!el?.isConnected) {
      // The page redrew this input, or it appears with a pop-up that is still opening.
      const waitUntil = Date.now() + (filled.length > 0 || problems.length > 0 ? 300 : 2000);
      do {
        const fresh = readScreen();
        field = fresh ? findByLabel(fresh.screen.fields, known?.label ?? fill.label) : undefined;
        el = field ? fresh?.elements.get(field.id) : undefined;
        if (!el) await pause(100);
      } while (!el && Date.now() < waitUntil);
    }
    const name = field?.label ?? fill.label;
    if (!el || !field) {
      problems.push(`I could not find "${name}" on this screen.`);
      continue;
    }
    if (el.disabled) {
      problems.push(`"${name}" cannot be changed right now.`);
      continue;
    }

    if (field.type === "checkbox") {
      const box = el as HTMLInputElement;
      const on = /^(on|yes|true|tick|ticked|checked|enable|enabled)$/i.test(fill.value.trim());
      if (box.checked !== on) box.click();
      filled.push(name);
      flash(box);
      await nextFrame();
      continue;
    }

    if (el instanceof HTMLSelectElement) {
      const options = Array.from(el.options);
      const match = resolveChoice(fill.value, options.map((o) => squeeze(o.textContent)));
      const option = options.find((o) => match !== undefined && squeeze(o.textContent) === match);
      if (!option) {
        problems.push(`"${name}" has no choice "${fill.value}".`);
        continue;
      }
      setNativeValue(el, option.value);
      filled.push(name);
      flash(el);
      await nextFrame();
      continue;
    }

    const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fill.value.trim());
    const value =
      isoDate && el instanceof HTMLInputElement && TYPED_DATE.test(el.placeholder)
        ? `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`
        : fill.value.trim();
    const current = el.value.trim();
    if (!overwrite && value && current && current !== value && field.type !== "date" && field.type !== "time") {
      problems.push(`"${name}" already has "${current.slice(0, 60)}". Say "change it" to replace it.`);
      continue;
    }
    setNativeValue(el, value);
    await nextFrame();
    if (el.isConnected && value && el.value.trim() === "") {
      problems.push(`"${name}" did not accept "${value}".`);
      continue;
    }
    filled.push(name);
    flash(el);
  }
  return { filled, problems };
}
