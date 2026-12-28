# Clinix — Historical Data Import CSV Templates (Appointments & OPD)

This folder contains structured CSV sheets matching every **Appointment** and **OPD** form in Clinix so staff can enter previous clinic records in Excel / Google Sheets for upload.

> **Important:** Row 2 in every CSV is a **SAMPLE row** showing the exact expected format. Overwrite Row 2 with real data (or delete Row 2 if unused) before importing.

---

## Upload & Entry Order (Relational Linking)

1. **Patients first** (`01_patients_registration.csv`) — assign each unique patient a `patient_ref_id` (e.g. `PAT-001`) and/or existing `uhid`, `phone`, `full_name`.
2. **Appointments & Leads** (`02_appointments.csv`, `03_enquiries_and_waitlist.csv`) — link to the patient via `patient_ref_id`, `patient_uhid`, or `patient_phone` + `patient_full_name`. Assign each visit a unique `appointment_ref_id` (e.g. `APT-001`).
3. **OPD Workup Forms** (`04` through `11`) — each visit gets a unique `record_ref_id` (e.g. `GEN-001`, `REF-001`, `CS-001`). Child/repeatable-row CSVs (`*b_*`, `*c_*`, etc.) reference that exact `record_ref_id`.
4. **OPD Prescriptions** (`12a_opd_prescriptions.csv` + `12b_opd_prescription_items.csv`) — linked via `rx_ref_id` and `appointment_ref_id`.

---

## Universal Formatting Rules

- **Dates:** `YYYY-MM-DD` (e.g. `2026-12-20`)
- **24-hour Times:** `HH:mm` (e.g. `09:40`, `14:30`)
- **Phone Numbers:** 10-digit Indian mobile (`9876543210`) or E.164 (`+919876543210`)
- **Booleans:** `true` or `false`
- **Multi-value lists in a single cell** (checklist/tags/investigations/allergies): separate with semicolons `;` (e.g. `DM;HTN;Surgery`)

---

## All Sheets Summary

| Category | File | Description |
|---|---|---|
| Appointments | `01_patients_registration.csv` | Quick Patient Registration & demographic intake |
| Appointments | `02_appointments.csv` | Standard & Therapy Station appointments + series sessions |
| Appointments | `03_enquiries_and_waitlist.csv` | Enquiries & Waitlist queue entries |
| OPD — General OPD | `04_opd_general_opd.csv` | General OPD sheet (history, investigations, unaided, aided PGP, Rx, exam, advice) |
| OPD — Refraction | `05a_opd_refraction.csv` | Refraction main sheet (VA RE/LE, FSR, GP, IV, remarks, diagnosis) |
| OPD — Refraction | `05b_opd_refraction_pgp_rows.csv` | Repeatable PGP lens entries per `record_ref_id` |
| OPD — Refraction | `05c_opd_refraction_retinoscopy_rows.csv` | Repeatable Retinoscopy Optical Cross blocks per `record_ref_id` |
| OPD — Case Sheet | `06a_opd_case_sheet.csv` | Case Sheet main (vitals/BMI/BP, HPI, allergies, assessments, exams) |
| OPD — Case Sheet | `06b_opd_case_sheet_complaints.csv` | Repeatable Chief Complaints rows (`RE` / `LE` / `BE`) |
| OPD — Case Sheet | `06c_opd_case_sheet_past_illness.csv` | Repeatable Past Illness rows |
| OPD — Case Sheet | `06d_opd_case_sheet_family_history.csv` | Repeatable Family History rows |
| OPD — Case Sheet | `06e_opd_case_sheet_surgeries.csv` | Repeatable Surgeries / Lasers rows |
| OPD — Orthoptics/BV | `07a_opd_orthoptics_bv.csv` | Orthoptics & Vision Therapy main sheet (BCVA, NPA, NPC, facilities, VTS, NRA/PRA) |
| OPD — Orthoptics/BV | `07b_opd_orthoptics_retinoscopy.csv` | Repeatable Orthoptics Retinoscopy entries per `record_ref_id` |
| OPD — Myopia Sheet | `08a_opd_myopia_case_sheet.csv` | Myopia Case Sheet main (onset, current Rx, strategy, family, lifestyle, RPR, Thorington) |
| OPD — Myopia Sheet | `08b_opd_myopia_spectacle_history.csv` | Repeatable historical spectacle power rows |
| OPD — Myopia Sheet | `08c_opd_myopia_axial_length.csv` | Repeatable axial length measurements (mm) |
| OPD — RGP Lens | `09a_opd_rgp_lens.csv` | RGP Lens fitting, over-refraction, acceptance, SE & final parameters |
| OPD — RGP Lens | `09b_opd_rgp_inserted_trials.csv` | Repeatable OD/OS inserted RGP trials |
| OPD — Scleral Lens | `10a_opd_scleral_lens.csv` | Scleral Lens wear/care history, acceptance, fitting & cornea notes |
| OPD — Scleral Lens | `10b_opd_scleral_parameter_trials.csv` | Repeatable OD/OS scleral parameter trials |
| OPD — Soft CL | `11a_opd_soft_contact_lens.csv` | Soft Contact Lens fitting, over-refraction, SE & final parameters |
| OPD — Soft CL | `11b_opd_soft_cl_inserted_trials.csv` | Repeatable OD/OS inserted soft CL trials |
| OPD — Prescription | `12a_opd_prescriptions.csv` | OPD Prescription header (diagnosis, symptoms, advice, follow-up) |
| OPD — Prescription | `12b_opd_prescription_items.csv` | Repeatable `MEDICINE` and `THERAPY` line items per `rx_ref_id` |

---

## Allowed Dropdown / Enum Values

- **`gender`**: `male`, `female`, `other`
- **`blood_group`**: `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`
- **`visit_type`**: `ON_CENTRE`, `TELECOMMUNICATION`
- **`booking_channel`**: `WEB`, `WHATSAPP`, `PHONE_IVR`, `WEBSITE`, `WALK_IN`, `GOOGLE`, `JUSTDIAL`, `SOCIAL_MEDIA`, `VOICE_DOGRAH`
- **`referral_source`**: `WALK_IN`, `WHATSAPP`, `PHONE`, `WEBSITE`, `GOOGLE`, `JUSTDIAL`, `DOCTOR_REFERRAL`, `SOCIAL_MEDIA`
- **`appointment status`**: `pending_approval`, `scheduled`, `arrived`, `in_consultation`, `completed`, `cancelled`, `no_show`
- **`priority`**: `normal`, `urgent`, `emergency`
- **`consultation status`**: `DRAFT`, `FINALIZED`
- **`va_unit`** (Refraction): `Meter`, `Feet`, `LogMAR`
- **`pgp_distance_type`** (Refraction): `Distance`, `Near`, `Bifocal`, `Progressive`
- **`nutritional_assessment`** (Case Sheet): `Malnourished`, `Normal`, `Obese`
- **`differently_abled`** (Case Sheet): `No`, `Yes`
- **`eye`** (Case Sheet / Trials): `RE`, `LE`, `BE` (or `OD` / `OS` for lens trials)
- **`prescription status`**: `DRAFT`, `APPROVED`
- **`item_type`** (Prescription items): `MEDICINE`, `THERAPY`
