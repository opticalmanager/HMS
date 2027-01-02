# Apex HMS — Clinical Ergonomics & Print Rules

## 1. Enter-as-Tab Industrial Keyboard Navigation

In busy hospital reception counters and OPD triage rooms, switching between keyboard and mouse introduces severe fatigue and halves patient processing speed.

Apex HMS introduces the **Enter-as-Tab** utility (`utils/form-navigation.ts`):
- Pressing **`Enter`** on any form input automatically advances focus to the next logical interactive field.
- The input text in the newly focused element is automatically selected for rapid overwrite.
- Multi-line textareas preserve newline entry unless explicitly overridden with `data-enter-next="true"`.
- Hidden or disabled elements (`display: none`, `tabindex="-1"`, `disabled`) are automatically bypassed.
- Reaching the final field or submit button executes form submission.

---

## 2. Global Command Palette (`Ctrl+K`) & Smart Sidebar Toggle (`Ctrl+B`)

Doctors and staff can press **`Ctrl+K`** (or `Cmd+K` on macOS) from anywhere in the application to open the unified search spotlight:
- Instant jump to any of the 12 clinical modules.
- Search patients by UHID, Mobile Number, or Full Name.
- Look up doctors by department or specialization.

Staff can also press **`Ctrl+B`** (or `Cmd+B` on macOS) or click the chevron toggle button directly in the Sidebar header to minimize or maximize the navigation sidebar at will:
- Sidebar remains fully available and open (`w-64`) by default across all clinical workflows including OPD.
- When maximized, the OPD clinical desk features clean, proportionate card layouts, single-line status strips, and a permanently docked bottom action bar.
- Doctors who desire maximum screen width can toggle the navigation panel to compact icon mode (`w-16`) or expand it back instantly.

---

## 3. In-Memory ICD-10 Diagnostic Search

Searching external API endpoints for diagnosis codes during live patient consultation introduces unpredictable latency.
Apex HMS includes a pre-indexed in-memory dictionary of frequently diagnosed conditions in Indian clinical practice (`utils/icd10.ts`):
- Zero network round-trips.
- Autocompletes within 1ms.
- Pre-maps codes to official WHO ICD-10 classifications and categories.

---

## 4. Shorthand Clinical Dose Frequency Parser (`1-0-1 5d`)

Doctors write medical prescriptions at maximum velocity using shorthand medical notations. Apex HMS provides an instant deterministic parser (`utils/dose-parser.ts`):
- `1-0-1 5d`: Morning: 1, Afternoon: 0, Night: 1 for 5 days -> auto-calculates 10 tablets.
- `1-1-1 3d`: Morning: 1, Afternoon: 1, Night: 1 for 3 days -> auto-calculates 9 tablets.
- `1-0-0 30d`: Once daily in morning for 30 days -> auto-calculates 30 tablets.
- `0-0-1 10d`: Once daily at bedtime for 10 days -> auto-calculates 10 tablets.
- Standard medical acronyms: `TDS 5d` (15 tabs), `BD 7d` (14 tabs), `OD 10d` (10 tabs), `QID 3d` (12 tabs), `SOS` (as needed).
- Automatically calculates total dispensation quantity and populates the instructions field.

---

## 5. 1-Click Clinical Regimen Cloner

Common acute and chronic disease protocols can be cloned with a single click in `/opd`:
- **Essential HTN Regimen**: Telmisartan 40mg + Amlodipine 5mg
- **Type 2 Diabetes Regimen**: Metformin 500mg SR + Glimepiride 1mg
- **Acute URTI / Viral Regimen**: Paracetamol 500mg + Amoxicillin 500mg + Cetirizine 10mg
- **GERD / Gastritis Regimen**: Pantoprazole 40mg + Sucralfate Syrup

---

## 6. `@media print` Layout Unconstraining

Web application dashboards typically utilize `h-screen overflow-hidden` layouts with fixed sidebars. Attempting to print documents from such shells results in clipped pages and cut-off tables.

Apex HMS enforces strict print CSS rules in `app/globals.css`:
```css
@media print {
  /* Suppress UI controls, sidebar, topbar, and notifications */
  aside, header, nav, .no-print, [data-sonner-toaster] {
    display: none !important;
  }

  /* Unconstrain parent containers to allow multi-page document flow */
  html, body, main, div[class*="overflow-hidden"], div[class*="h-screen"] {
    display: block !important;
    height: auto !important;
    overflow: visible !important;
  }

  /* Page margins and A4 letterhead preservation */
  @page {
    size: A4 portrait;
    margin: 12mm 15mm;
  }
}
```

---

## 7. What may be kept in the browser

Clinic data lives on the server. The browser may keep only:

- **Preferences** of one person on one device, such as a period filter, print format or the place of the EVA button.
- **Caches** that a page shows first and refreshes at once (`lib/client-swr.ts`), cleared on sign-out.
- **The id of the open EVA conversation** (`sessionStorage`, one browser tab), so that a refresh goes on with it, and whether it was put away. Its content is on the server.
- **Unsent edits** of OPD forms and prescriptions (`utils/opd-workup-cache.ts`), until the server confirms them.

A form that must survive a lost connection uses `DraftSync` (`lib/drafts/draft-sync.ts`). A list that other people change uses `useKeepFresh`. Never show sample values when data is missing: show that it is missing.

---

## 8. Layout of the OPD workup forms

All specialty forms (Refraction, History Sheet, Orthoptics, Myopia, RGP, Soft and Scleral lens) are built from `components/opd/workups/ClinicalGrid.tsx`. General OPD keeps its own printed-pad layout.

- **Eye measurements go in a table** (`ClinicalGrid`): the right eye (OD, blue) is always above the left (OS, indigo), with OU below when it is measured. Units stand in the heading, not in every box.
- **SPH, CYL and AXIS have fixed widths** (`power-columns.ts`), so that stacked tables line up. Free width goes to remarks.
- **Notes start at one line and grow** as they are typed (`area`).
- **Short answers such as Yes / No are one click** (`choices`). Longer lists are drop-downs that also take any typed value.
- **A grey cell** means that the measurement does not exist for that row.
- **Enter keeps what was typed.** A drop-down suggestion is taken only when it was picked with the arrow keys or the mouse. Never pre-select a suggestion: an axis of 17 must not become 170.
- **Placeholders are never clinical values.** "No Known Allergies" in grey looks like a recorded answer.
- **Saving is only in the bottom action bar.** A form has no save button of its own; "Reset form" asks first.
- `tests/opd-form-layout.test.ts` checks that every box stores into a real field of the eye it is labelled with, and `tests/eva-forms.test.ts` that no stored field is missing from its form.

### Rows that are filled by clicking
A list on a form (for example Investigations) has no Add button. Clicking a row opens its list of suggestions, Enter moves to the next row, one empty row always waits at the end, and a duplicate is refused with a message. Each named row can be removed.

---

## Page State Across Navigation

Pages keep their view with `usePageState` (`hooks/usePageState.ts`), which works like `useState` and is held per browser tab, user, clinic and centre.

- Save only record IDs, dates, tabs and filters. Never save patient names or phone numbers.
- Text a person typed uses `{ memoryOnly: true }`.
- Dates and the patient being seen use `{ daily: true }`.
- Address parameters take priority over saved state.
