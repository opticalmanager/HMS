import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { getOrSetCache } from "@/lib/server-cache";
import {
  clinicalFormTemplates,
  type FormCategory,
  type FormSectionDef,
} from "@/db/schema/forms";

export interface DefaultFormTemplateSeed {
  slug: string;
  category: FormCategory;
  conditionKey: string;
  title: string;
  shortTitle: string;
  version: string;
  description: string;
  linkedAppointmentTypeCodes: string[];
  requiresSignature: boolean;
  requiresGuardianIfMinor: boolean;
  sections: FormSectionDef[];
}

const SATISFACTION_SURVEY_SECTION: FormSectionDef = {
  id: "satisfaction",
  title: "Satisfaction of Care Survey",
  description: "Please rate your experience (1 = Minimum, 5 = Maximum).",
  type: "rating_scale_1_5",
  required: true,
  items: [
    { id: "front_office", label: "Front office staff behaviour." },
    { id: "response_time", label: "Response time from staff when a message was left by telephone." },
    { id: "doctor_comm", label: "The way your doctor communicated with you." },
    { id: "queries_answered", label: "Were all your queries answered by the doctor?" },
    { id: "clinician_behaviour", label: "Behaviour of clinician." },
    { id: "overall_clinician", label: "Your overall experience with your clinician." },
    { id: "wait_time", label: "How often are you kept waiting for therapy from the given time slot?" },
    { id: "hygiene", label: "Environment and hygiene of the clinic." },
    { id: "vt_experience", label: "Experience with vision therapy." },
    { id: "procedure_understanding", label: "Understanding of therapeutic procedures to perform therapy." },
  ],
};

const CONTINUE_THERAPY_SECTION: FormSectionDef = {
  id: "continuation",
  title: "Continuation of Therapy",
  type: "radio_choice",
  required: true,
  items: [
    { id: "YES", label: "Yes — I would like to continue therapy" },
    { id: "NO", label: "No — I would like to discontinue therapy" },
  ],
};

const FOLLOWUP_NOTES_SECTION: FormSectionDef = {
  id: "followup_meta",
  title: "Session Details & Remarks",
  type: "text_fields",
  fields: [
    { id: "follow_up_number", label: "Follow-up Number", placeholder: "e.g., 1, 2, 3", type: "text" },
    { id: "sessions_completed", label: "Sessions Completed", placeholder: "e.g., 10", type: "text" },
    {
      id: "continuation_reason",
      label: "Reasons to Continue / Discontinue Therapy or Additional Feedback",
      placeholder: "Share any observations or concerns...",
      type: "textarea",
    },
  ],
};

const LEGAL_PRIVACY_SECTION = (label = "Rehabilitation"): FormSectionDef => ({
  id: "legal_consent",
  title: "Legal Consent, Confidentiality & Fee Terms",
  type: "acknowledgement_list",
  required: true,
  items: [
    {
      id: "photo_video_doc",
      label: `I consent to the documentation of my ${label} procedures through photographs, videos, and clinical records for educational, research, and clinical analysis purposes. My confidentiality will be maintained and I will not receive financial compensation.`,
      required: true,
    },
    {
      id: "anonymized_data",
      label:
        "I agree that anonymized data may be used in publications, training materials, or presentations for non-commercial purposes while keeping the patient's identity strictly confidential.",
      required: true,
    },
    {
      id: "non_refundable_fees",
      label:
        "I understand that all fees paid towards therapy/rehabilitation are non-refundable and any future adjustments or additional evaluations may incur further costs.",
      required: true,
    },
    {
      id: "read_and_understood",
      label:
        "I acknowledge that I have read and understood all terms stated in this informed consent form, and all questions regarding risks, benefits, and expected outcomes have been answered to my satisfaction.",
      required: true,
    },
  ],
});

const REFERRAL_DETAILS_SECTION: FormSectionDef = {
  id: "referral",
  title: "Medical Referral Details",
  type: "text_fields",
  fields: [
    { id: "referred_by", label: "Referred By (Doctor / Clinic)", placeholder: "Name if referred" },
    {
      id: "ophthalmologist_name",
      label: "Previous Ophthalmologist / Specialist Name & Location (if consulted)",
      placeholder: "Optional",
    },
  ],
};

export const DEFAULT_FORM_TEMPLATES: DefaultFormTemplateSeed[] = [
  // =========================================================================
  // 7 INFORMED CONSENT FORMS (extracted from clinic .docx templates)
  // =========================================================================
  {
    slug: "consent-asd-adhd",
    category: "CONSENT",
    conditionKey: "asd",
    title: "Informed Consent Form — Autism Spectrum Disorder (ASD) & ADHD",
    shortTitle: "ASD / ADHD Consent",
    version: "1.0",
    description: "Vision therapy & neuro-optometric rehabilitation consent for ASD and ADHD.",
    linkedAppointmentTypeCodes: ["ASD", "ADHD", "ASD_ADHD"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      {
        id: "overview",
        title: "Consent for Vision Therapy & Rehabilitation",
        type: "prose",
        paragraphs: [
          "I hereby consent for myself / my child / dependent to undergo Optometric Vision Therapy at Visual Eyez under the supervision of Dr. Rajeev Prasad.",
          "I understand that this Neuro-Optometric Rehabilitation process is intended to enhance visual function, visual-motor integration, and sensory-visual processing, and does not involve surgery.",
        ],
      },
      {
        id: "profile",
        title: "Neurodevelopmental & Visual Profile (tick all that apply)",
        type: "checkbox_group",
        items: [
          { id: "asd", label: "Autism Spectrum Disorder (ASD)" },
          { id: "adhd", label: "Attention-Deficit/Hyperactivity Disorder (ADHD)" },
          { id: "combined", label: "Combined ASD & ADHD" },
          { id: "bvd", label: "Binocular Vision Dysfunction / Convergence Insufficiency" },
          { id: "oculomotor", label: "Oculomotor Dysfunction (Tracking / Saccadic deficits)" },
          { id: "processing", label: "Visual-Spatial / Visual Processing Disorder" },
          { id: "sensory_overload", label: "Sensory-Visual Hypersensitivity / Overload" },
        ],
      },
      {
        id: "acknowledgements",
        title: "Understanding & Acknowledgements",
        type: "acknowledgement_list",
        required: true,
        items: [
          {
            id: "fluctuation",
            label:
              "Visual and sensory responses may fluctuate over time due to underlying neurodevelopmental factors, fatigue, or sensory overload.",
            required: true,
          },
          {
            id: "individualized",
            label:
              "Therapy techniques will be individualized to accommodate attention span, sensory sensitivities, and communication styles.",
            required: true,
          },
          {
            id: "tools_costs",
            label:
              "Therapy may require adjustments, extensions, or specialized tools (e.g., yoked prisms, tinted lenses, syntonics), and any additional costs will be my responsibility.",
            required: true,
          },
          {
            id: "not_cure",
            label:
              "Vision Therapy is intended to improve functional visual efficiency, comfort, and processing rather than solely 20/20 eyesight, and it is not a standalone cure for ASD or ADHD.",
            required: true,
          },
          {
            id: "spectacles",
            label:
              "Vision Therapy may not eliminate the need for spectacles, prisms, or contact lenses.",
            required: true,
          },
        ],
      },
      {
        id: "therapies_history",
        title: "Ongoing Therapies & Sensory Accommodations",
        type: "checkbox_group",
        items: [
          { id: "ot", label: "Occupational Therapy (OT)" },
          { id: "slp", label: "Speech & Language Therapy (SLP)" },
          { id: "aba", label: "Behavioral Therapy (ABA / CBT / Play Therapy)" },
          { id: "iep", label: "Special Education / IEP Accommodations" },
          { id: "pt", label: "Physical Therapy (PT)" },
        ],
      },
      {
        id: "accommodations_notes",
        title: "Communication, Medications & Triggers",
        type: "text_fields",
        fields: [
          { id: "medications", label: "Current Medications", placeholder: "Stimulants, non-stimulants, sleep aids, etc.", type: "textarea" },
          { id: "sensory_triggers", label: "Known Sensory Triggers", placeholder: "Bright lights, loud noises, touch near face..." },
          { id: "calming_strategies", label: "Preferred Calming Strategies / Reinforcers", placeholder: "Optional" },
        ],
      },
      {
        id: "primary_concerns",
        title: "Primary Visual Concerns",
        type: "checkbox_group",
        items: [
          { id: "eye_contact", label: "Poor Eye Contact / Lateral (Side) Glancing" },
          { id: "stimming", label: "Visual Stimming" },
          { id: "attention", label: "Short Attention Span / Distractibility during visual tasks" },
          { id: "photophobia", label: "Light Sensitivity (Photophobia)" },
          { id: "reading", label: "Difficulty with Reading / Skipping Lines" },
          { id: "coordination", label: "Poor Hand-Eye Coordination / Clumsiness" },
          { id: "strabismus", label: "Eye Turn (Strabismus) or Double Vision" },
          { id: "overwhelm", label: "Visual Overwhelm in crowded environments" },
        ],
      },
      LEGAL_PRIVACY_SECTION("therapy"),
      REFERRAL_DETAILS_SECTION,
    ],
  },

  {
    slug: "consent-vision-rehabilitation",
    category: "CONSENT",
    conditionKey: "low_vision",
    title: "Informed Consent Form — Vision Rehabilitation (Low Vision)",
    shortTitle: "Vision Rehab Consent",
    version: "1.0",
    description: "Consent for low vision & functional vision rehabilitation therapy.",
    linkedAppointmentTypeCodes: ["LOW_VISION", "VISION_REHAB", "REHABILITATION"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      {
        id: "overview",
        title: "Consent for Vision Rehabilitation",
        type: "prose",
        paragraphs: [
          "I hereby consent to undergo Vision Rehabilitation at Visual Eyez under the supervision of Dr. Rajeev Prasad. This therapy is designed to enhance my functional vision and quality of life by maximizing the use of my remaining vision.",
          "I understand that this Rehabilitation process is intended to enhance my visual function and does not involve surgery.",
        ],
      },
      {
        id: "diagnosis_info",
        title: "Previous Diagnosis Information",
        type: "text_fields",
        fields: [
          { id: "disease_name", label: "Disease Name (as diagnosed by any previous doctor)", placeholder: "If applicable" },
          { id: "diagnosis_time", label: "Time / Year of Diagnosis", placeholder: "e.g., 2023" },
        ],
      },
      {
        id: "acknowledgements",
        title: "Understanding & Acknowledgements",
        type: "acknowledgement_list",
        required: true,
        items: [
          { id: "vision_change", label: "My vision may change over time due to my underlying condition or brain injury.", required: true },
          { id: "adjustments", label: "Therapy may require adjustments; any additional costs will be my responsibility.", required: true },
          { id: "quality_not_quantity", label: "Vision Rehabilitation is intended to improve my quality of vision rather than just quantity.", required: true },
          { id: "expectations", label: "I understand that Visual Eyez is not responsible if the results differ from my expectations.", required: true },
          { id: "spectacles", label: "Vision Rehabilitation will not eliminate my need for spectacles or contact lenses.", required: true },
        ],
      },
      {
        id: "symptoms_head",
        title: "Visual Symptoms — Head, Eye Movements & Light Sensitivity",
        type: "checkbox_group",
        items: [
          { id: "touching_eyes", label: "Frequent touching, poking, or rubbing of eyes" },
          { id: "unusual_head_pos", label: "Unusual head positions or frequent head turning" },
          { id: "frowning", label: "Constant/frequent frowning, blinking, or squinting" },
          { id: "bright_light", label: "Blinks or shields eyes in bright light / avoids sunlight" },
          { id: "curtains", label: "Turns off lights or draws curtains when indoors" },
          { id: "light_dark", label: "Struggles transitioning between dark and bright areas" },
        ],
      },
      LEGAL_PRIVACY_SECTION("Rehabilitation"),
      REFERRAL_DETAILS_SECTION,
    ],
  },

  {
    slug: "consent-myopia-management",
    category: "CONSENT",
    conditionKey: "myopia",
    title: "Informed Consent Form — Myopia Management",
    shortTitle: "Myopia Consent",
    version: "1.4",
    description: "Parent/Guardian informed consent for Ortho-K, myopia control spectacles, vision therapy & lifestyle modifications.",
    linkedAppointmentTypeCodes: ["MYOPIA", "MYOPIA_MANAGEMENT", "ORTHOK"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      {
        id: "overview",
        title: "Purpose of Myopia Management",
        type: "prose",
        paragraphs: [
          "I (Patient / Parent / Guardian) consent to participate in Myopia Management at Visual Eyez under the supervision of Dr. Rajeev Prasad. This program is designed to help slow the progression of myopia (nearsightedness) using evidence-based, non-surgical treatments.",
        ],
      },
      {
        id: "options",
        title: "Proposed Treatment Options (tick all that apply)",
        type: "checkbox_group",
        items: [
          { id: "orthok", label: "Orthokeratology (overnight contact lenses)" },
          { id: "spectacles", label: "Multifocal or Myopia Control Spectacles" },
          { id: "vision_therapy", label: "Vision Therapy" },
          { id: "lifestyle", label: "Lifestyle & Environmental Modifications (outdoor activity, reduced screen time)" },
        ],
      },
      {
        id: "acknowledgements",
        title: "Expected Outcomes, Risks & Parent/Guardian Declaration",
        type: "acknowledgement_list",
        required: true,
        items: [
          {
            id: "not_cure",
            label:
              "I understand that Myopia Management is not a cure for myopia. It is intended to slow down progression, results are not guaranteed, and they vary by individual.",
            required: true,
          },
          {
            id: "long_term",
            label:
              "The program may require long-term follow-ups, treatment adjustments, and regular eye exams, which may incur additional fees.",
            required: true,
          },
          {
            id: "orthok_hygiene",
            label:
              "If Ortho-K lenses are prescribed, proper care, handling, and hygiene are critical to prevent infections. Effects are temporary and require nightly wear.",
            required: true,
          },
          {
            id: "consistent_wear",
            label:
              "Myopia control spectacles must be worn consistently as prescribed, and Vision Therapy requires regular attendance plus home practice.",
            required: true,
          },
          {
            id: "accurate_history",
            label:
              "I confirm that I have provided accurate and complete medical, ocular, and family history information.",
            required: true,
          },
          {
            id: "fda_note",
            label:
              "I understand that while these treatments are used for vision correction, only some are approved specifically to slow myopia progression, and monitoring every 6 months is recommended.",
            required: true,
          },
        ],
      },
      {
        id: "family_history",
        title: "Family History of Myopia",
        type: "radio_choice",
        items: [
          { id: "none", label: "Neither parent myopic (Low risk)" },
          { id: "one", label: "One myopic parent (3x risk — Medium risk)" },
          { id: "two", label: "Two myopic parents (6x risk — High risk)" },
        ],
      },
      LEGAL_PRIVACY_SECTION("Myopia Management"),
      REFERRAL_DETAILS_SECTION,
    ],
  },

  {
    slug: "consent-nsbva-adult",
    category: "CONSENT",
    conditionKey: "nsbva_adult",
    title: "Informed Consent Form — NSBVA (Adult)",
    shortTitle: "NSBVA Adult Consent",
    version: "1.0",
    description: "Optometric vision therapy consent for Non-Strabismic Binocular Vision Anomalies (Adults).",
    linkedAppointmentTypeCodes: ["NSBVA", "NSBVA_ADULT", "VISION_THERAPY", "BV"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      {
        id: "overview",
        title: "Consent for Optometric Vision Therapy (NSBVA)",
        type: "prose",
        paragraphs: [
          "I hereby consent to undergo Optometric Vision Therapy at Visual Eyez under the supervision of Dr. Rajeev Prasad to address Non-Strabismic Binocular Vision Anomalies (convergence insufficiency, accommodative dysfunction, and binocular coordination problems).",
          "Therapy aims to improve eye teaming and focusing ability, enhancing visual comfort and efficiency in everyday tasks.",
        ],
      },
      {
        id: "acknowledgements",
        title: "Expectations, Duration & Risks",
        type: "acknowledgement_list",
        required: true,
        items: [
          { id: "disease_change", label: "My vision may change over time due to my condition.", required: true },
          { id: "adjustments", label: "Therapy may require adjustments and any additional costs will be my responsibility.", required: true },
          { id: "quality", label: "Vision Therapy is intended to improve my quality of vision rather than just quantity, and complete resolution is not guaranteed.", required: true },
          { id: "side_effects", label: "Mild and temporary side effects such as eye fatigue, discomfort, or slight dizziness may occur during therapy.", required: true },
          { id: "spectacles", label: "Vision Therapy will not eliminate my need for spectacles or contact lenses.", required: true },
          { id: "attendance", label: "Progress depends on consistent attendance, prescribed home activities, and regular follow-up visits.", required: true },
        ],
      },
      {
        id: "primary_concerns",
        title: "Primary Concern for Consultation (tick all that apply)",
        type: "checkbox_group",
        items: [
          { id: "blurred", label: "Blurred Vision" },
          { id: "double", label: "Double Vision" },
          { id: "eye_turn", label: "Eye Turn (Strabismus)" },
          { id: "depth", label: "Poor Depth Perception" },
          { id: "coordination", label: "Difficulty with Eye Coordination" },
          { id: "headaches", label: "Frequent Headaches" },
        ],
      },
      {
        id: "symptoms",
        title: "Current Adult Visual Symptoms (tick any you experience)",
        type: "checkbox_group",
        items: [
          { id: "headache", label: "Headache when using eyes" },
          { id: "near_blur", label: "Blurry vision or difficulty focusing at close range (reading / mobile)" },
          { id: "soreness", label: "Soreness or redness in eyes" },
          { id: "head_tilt", label: "Tilting head or rotating books / phones" },
          { id: "rereading", label: "Repeating the same line or word when reading" },
          { id: "distance_est", label: "Difficulty accurately estimating distances" },
          { id: "tearing", label: "Unconscious tearing when using eyes" },
          { id: "focus_shift", label: "Difficulty shifting focus between far and near" },
          { id: "neck_back", label: "Neck or back pain/discomfort during visual tasks" },
        ],
      },
      {
        id: "history",
        title: "Treatment & Surgical History",
        type: "text_fields",
        fields: [
          { id: "patch_history", label: "Previous use of eye patches (frequency & duration)", placeholder: "If applicable" },
          { id: "current_rx", label: "Current Spectacle Prescription (RE / LE)", placeholder: "Optional" },
          { id: "surgery_history", label: "Past eye muscle surgery / procedures", placeholder: "If applicable" },
        ],
      },
      LEGAL_PRIVACY_SECTION("Vision Therapy"),
      REFERRAL_DETAILS_SECTION,
    ],
  },

  {
    slug: "consent-nsbva-children",
    category: "CONSENT",
    conditionKey: "nsbva_children",
    title: "Informed Consent Form — NSBVA (Children)",
    shortTitle: "NSBVA Children Consent",
    version: "1.0",
    description: "Parent/Guardian informed consent for pediatric Non-Strabismic Binocular Vision Anomalies.",
    linkedAppointmentTypeCodes: ["NSBVA_CHILDREN", "PEDIATRIC_VT", "ORTHOPTICS"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      {
        id: "overview",
        title: "Consent for Pediatric Optometric Vision Therapy (NSBVA)",
        type: "prose",
        paragraphs: [
          "I hereby consent for my child to undergo Optometric Vision Therapy at Visual Eyez under the supervision of Dr. Rajeev Prasad to address Non-Strabismic Binocular Vision Anomalies (convergence insufficiency, accommodative dysfunction, and binocular coordination problems).",
          "Therapy aims to improve eye teaming and focusing ability, enhancing visual comfort and efficiency in everyday reading, learning, and play.",
        ],
      },
      {
        id: "acknowledgements",
        title: "Expectations, Duration & Risks",
        type: "acknowledgement_list",
        required: true,
        items: [
          { id: "disease_change", label: "My child's vision may change over time due to their condition.", required: true },
          { id: "adjustments", label: "Therapy may require adjustments and any additional costs will be my responsibility.", required: true },
          { id: "quality", label: "Vision Therapy is intended to improve quality of vision rather than just quantity, and complete resolution is not guaranteed.", required: true },
          { id: "side_effects", label: "Mild and temporary side effects such as eye fatigue, discomfort, or slight dizziness may occur during therapy.", required: true },
          { id: "spectacles", label: "Vision Therapy will not eliminate the need for spectacles or contact lenses.", required: true },
          { id: "attendance", label: "Progress depends on consistent attendance, prescribed home activities, and regular follow-up visits.", required: true },
        ],
      },
      {
        id: "primary_concerns",
        title: "Primary Concern for Consultation (tick all that apply)",
        type: "checkbox_group",
        items: [
          { id: "blurred", label: "Blurred Vision" },
          { id: "double", label: "Double Vision" },
          { id: "eye_turn", label: "Eye Turn (Strabismus)" },
          { id: "depth", label: "Poor Depth Perception" },
          { id: "coordination", label: "Difficulty with Eye Coordination" },
          { id: "headaches", label: "Frequent Headaches" },
        ],
      },
      {
        id: "symptoms",
        title: "Visual Symptoms (for Children)",
        type: "checkbox_group",
        items: [
          { id: "headache", label: "Gets a headache when looking at things" },
          { id: "blur", label: "Words or images become blurry when reading or looking at phone" },
          { id: "sore_eyes", label: "Sore or red bloodshot eyes after playing or reading" },
          { id: "head_tilt", label: "Tilts head or turns book/paper to read comfortably" },
          { id: "skipping", label: "Re-reads the same line or misses a line when reading" },
          { id: "depth", label: "Difficulty judging distances while playing with toys" },
          { id: "tearing", label: "Eyes often shed tears when looking at things" },
          { id: "board_book", label: "Difficulty shifting focus between blackboard and textbook" },
          { id: "neck_back", label: "Neck or back soreness during homework/reading" },
        ],
      },
      {
        id: "history",
        title: "Treatment & Surgical History",
        type: "text_fields",
        fields: [
          { id: "patch_history", label: "Previous use of eye patches (frequency & duration)", placeholder: "If applicable" },
          { id: "current_rx", label: "Current Spectacle Prescription (RE / LE)", placeholder: "Optional" },
          { id: "surgery_history", label: "Past eye muscle surgery / procedures", placeholder: "If applicable" },
        ],
      },
      LEGAL_PRIVACY_SECTION("Vision Therapy"),
      REFERRAL_DETAILS_SECTION,
    ],
  },

  {
    slug: "consent-tbi-abi",
    category: "CONSENT",
    conditionKey: "tbi",
    title: "Informed Consent Form — Traumatic / Acquired Brain Injury (TBI/ABI)",
    shortTitle: "TBI / ABI Consent",
    version: "2.0",
    description: "Neuro-optometric rehabilitation consent for Traumatic Brain Injury (TBI) & Acquired Brain Injury (ABI).",
    linkedAppointmentTypeCodes: ["TBI", "ABI", "BRAIN_INJURY", "CONCUSSION"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      {
        id: "overview",
        title: "Consent for Neuro-Optometric Rehabilitation (TBI / ABI)",
        type: "prose",
        paragraphs: [
          "I hereby consent to undergo Neuro-Optometric Rehabilitation for Brain Injury (TBI/ABI) at Visual Eyez under the supervision of Dr. Rajeev Prasad. This therapy targets visual deficits associated with Traumatic or Acquired Brain Injury and is intended to improve functional vision and quality of life.",
          "I understand that this Rehabilitation process does not involve surgery.",
        ],
      },
      {
        id: "acknowledgements",
        title: "Understanding & Acknowledgements",
        type: "acknowledgement_list",
        required: true,
        items: [
          { id: "vision_change", label: "My vision may change over time due to my brain injury.", required: true },
          { id: "adjustments", label: "Therapy may require adjustments and any additional costs will be my responsibility.", required: true },
          { id: "quality", label: "Neuro-Optometric Rehabilitation is intended to improve my quality of vision rather than just quantity.", required: true },
          { id: "expectations", label: "I understand that Visual Eyez is not responsible if the results differ from my expectations.", required: true },
          { id: "spectacles", label: "Neuro-Optometric Rehabilitation will not eliminate my need for spectacles or contact lenses.", required: true },
        ],
      },
      {
        id: "injury_details",
        title: "Injury / Medical History",
        type: "text_fields",
        fields: [
          { id: "injury_date", label: "Date of Injury / Accident", type: "date" },
          { id: "last_exam_date", label: "Date of Last Eye Exam", type: "date" },
          { id: "current_rx", label: "Current Glasses Prescription (RE / LE)", placeholder: "Include prism details if any" },
        ],
      },
      {
        id: "injury_type",
        title: "Type of Injury / Event (tick all that apply)",
        type: "checkbox_group",
        items: [
          { id: "mva", label: "Motor vehicle accident" },
          { id: "fall", label: "Fall" },
          { id: "blow", label: "Blow to head" },
          { id: "stroke", label: "Stroke" },
          { id: "aneurysm", label: "Aneurysm" },
          { id: "hemorrhage", label: "Hemorrhage" },
          { id: "industrial", label: "Industrial accident" },
          { id: "other", label: "Other medical / toxic / medication-related event" },
        ],
      },
      {
        id: "head_area",
        title: "Part of Head Affected (tick all that apply)",
        type: "checkbox_group",
        items: [
          { id: "forehead", label: "Forehead" },
          { id: "right", label: "Right side" },
          { id: "left", label: "Left side" },
          { id: "back", label: "Back of head" },
          { id: "top", label: "Top of head" },
          { id: "face", label: "Face" },
        ],
      },
      {
        id: "open_closed",
        title: "Head Injury Classification",
        type: "radio_choice",
        items: [
          { id: "open", label: "Open Head Injury (bleeding)" },
          { id: "closed", label: "Closed Head Injury (non-bleeding)" },
          { id: "unsure", label: "Not sure / Medical event" },
        ],
      },
      LEGAL_PRIVACY_SECTION("Rehabilitation"),
      REFERRAL_DETAILS_SECTION,
    ],
  },

  {
    slug: "consent-visual-snow",
    category: "CONSENT",
    conditionKey: "vss",
    title: "Informed Consent Form — Visual Snow Syndrome (VSS)",
    shortTitle: "VSS Consent",
    version: "1.0",
    description: "Assessment and rehabilitation consent for Visual Snow Syndrome (VSS) management.",
    linkedAppointmentTypeCodes: ["VSS", "VISUAL_SNOW"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      {
        id: "overview",
        title: "Consent Agreement — Visual Snow Syndrome (VSS)",
        type: "prose",
        paragraphs: [
          "I hereby consent to undergo assessment and rehabilitation for Visual Snow Syndrome (VSS) at Visual Eyez under the supervision of Dr. Rajeev Prasad.",
          "The rehabilitation process is aimed at managing symptoms and improving quality of life rather than providing a cure, and may include visual therapy, neurological consultation, and lifestyle/environmental adjustments.",
        ],
      },
      {
        id: "acknowledgements",
        title: "Understanding & Acknowledgements",
        type: "acknowledgement_list",
        required: true,
        items: [
          { id: "scope", label: "I consent to undergo assessment and treatment for VSS, understanding the scope, limitations, and goals of rehabilitation, and my right to withdraw consent at any time.", required: true },
          { id: "fluctuate", label: "Symptoms may fluctuate due to environmental factors or underlying conditions.", required: true },
          { id: "relief_not_cure", label: "Rehabilitation focuses on symptom relief but may not fully resolve Visual Snow Syndrome, and results may vary.", required: true },
          { id: "discomfort", label: "The initial rehabilitation process may cause mild discomfort, fatigue, or temporary visual disturbances.", required: true },
          { id: "spectacles", label: "Rehabilitation may not eliminate the need for glasses, filters, or contact lenses if required.", required: true },
        ],
      },
      {
        id: "vss_symptoms",
        title: "Primary & Secondary VSS Symptoms Present (tick all that apply)",
        type: "checkbox_group",
        items: [
          { id: "visual_snow", label: "Visual Snow (persistent grainy/static-like disturbance)" },
          { id: "palinopsia", label: "Palinopsia (afterimages or motion trails)" },
          { id: "entoptic", label: "Entoptic Imagery (floaters, moving dots)" },
          { id: "photosensitivity", label: "Photosensitivity (sensitivity to bright lights)" },
          { id: "nyctalopia", label: "Nyctalopia (reduced night/low-light vision)" },
          { id: "photopsia", label: "Photopsia (flashes or flickers of light)" },
          { id: "migraine", label: "Migraine / intense headaches" },
          { id: "phonophobia", label: "Phonophobia / Hyperacusis (sound sensitivity)" },
        ],
      },
      LEGAL_PRIVACY_SECTION("Rehabilitation"),
      REFERRAL_DETAILS_SECTION,
    ],
  },

  // =========================================================================
  // 6 FOLLOW-UP & SATISFACTION SURVEY FORMS (extracted from clinic .docx)
  // =========================================================================
  {
    slug: "followup-amblyopia",
    category: "FOLLOW_UP",
    conditionKey: "amblyopia",
    title: "Follow-Up Form — Amblyopia",
    shortTitle: "Amblyopia Follow-Up",
    version: "8.0",
    description: "Post-session satisfaction survey and symptom change tracker for Amblyopia therapy.",
    linkedAppointmentTypeCodes: ["AMBLYOPIA"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      SATISFACTION_SURVEY_SECTION,
      {
        id: "symptoms",
        title: "Changes in Severity of Symptoms (tick symptoms improved or changed)",
        description: "Note percentage improvement (0% to 100%) in remarks below if desired.",
        type: "checkbox_group",
        items: [
          { id: "blur", label: "Blurred or Distorted Vision during reading or close work" },
          { id: "double_vision", label: "Double Vision or overlapping images" },
          { id: "eye_strain", label: "Eye Strain or Fatigue after visual tasks" },
          { id: "headaches", label: "Headaches related to visual tasks" },
          { id: "depth", label: "Poor Depth Perception (3D effect)" },
          { id: "peripheral", label: "Reduced Peripheral Awareness" },
          { id: "head_tilt", label: "Tilting or Turning the Head when focusing" },
          { id: "covering_eye", label: "Covering or Closing One Eye when reading" },
          { id: "reading_close", label: "Holding Reading Material Close to the eyes" },
          { id: "rubbing", label: "Frequent Rubbing or Squeezing of the Eyes" },
          { id: "skipping", label: "Skipping or Re-Reading Lines when reading" },
          { id: "hand_eye", label: "Hand-Eye Coordination (catching ball, writing)" },
          { id: "dizziness", label: "Dizziness or Motion Sickness" },
        ],
      },
      CONTINUE_THERAPY_SECTION,
      FOLLOWUP_NOTES_SECTION,
    ],
  },

  {
    slug: "followup-vision-rehabilitation",
    category: "FOLLOW_UP",
    conditionKey: "low_vision",
    title: "Follow-Up Form — Vision Rehabilitation (Low Vision)",
    shortTitle: "Vision Rehab Follow-Up",
    version: "1.0",
    description: "Satisfaction survey and functional improvement checklist for Vision Rehabilitation.",
    linkedAppointmentTypeCodes: ["LOW_VISION", "VISION_REHAB"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      SATISFACTION_SURVEY_SECTION,
      {
        id: "symptoms",
        title: "Functional Improvement Areas (tick areas noticed / improved)",
        type: "checkbox_group",
        items: [
          { id: "head_eye", label: "Head & Eye Movements (rubbing eyes, head tilt, frowning/squinting)" },
          { id: "light_glare", label: "Light & Glare sensitivity (shielding eyes, sunlight avoidance)" },
          { id: "mobility", label: "Movement & Mobility (hesitation at steps, bumping into objects)" },
          { id: "recognition", label: "Objects & Recognition (recognizing faces, locating objects in front)" },
          { id: "misc", label: "Social Participation, TV distance & self-care activities" },
        ],
      },
      CONTINUE_THERAPY_SECTION,
      FOLLOWUP_NOTES_SECTION,
    ],
  },

  {
    slug: "followup-nsbva-adult",
    category: "FOLLOW_UP",
    conditionKey: "nsbva_adult",
    title: "Follow-Up Form — NSBVA (Adult)",
    shortTitle: "NSBVA Adult Follow-Up",
    version: "1.0",
    description: "Satisfaction survey and adult symptom improvement tracking for NSBVA therapy.",
    linkedAppointmentTypeCodes: ["NSBVA", "NSBVA_ADULT"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      SATISFACTION_SURVEY_SECTION,
      {
        id: "symptoms",
        title: "Symptom Improvement Checklist (tick symptoms improved since last visit)",
        type: "checkbox_group",
        items: [
          { id: "headache", label: "Headache when using eyes" },
          { id: "near_blur", label: "Blurred Vision at Close Range (reading / mobile)" },
          { id: "soreness", label: "Eye Soreness / Redness" },
          { id: "head_tilt", label: "Head Tilting / Rotating Objects" },
          { id: "rereading", label: "Re-Reading Lines / Words" },
          { id: "distance", label: "Distance Estimation" },
          { id: "tearing", label: "Unconscious Tearing" },
          { id: "focus_shift", label: "Focus Adaptation (far ↔ near)" },
          { id: "neck_back", label: "Neck / Back Pain" },
          { id: "dry_eyes", label: "Dry Eyes / Foreign Body Sensation" },
          { id: "squinting", label: "Squinting" },
          { id: "drowsiness", label: "Drowsiness while using eyes" },
          { id: "concentration", label: "Concentration" },
          { id: "glare", label: "Light Sensitivity / Glare" },
        ],
      },
      CONTINUE_THERAPY_SECTION,
      FOLLOWUP_NOTES_SECTION,
    ],
  },

  {
    slug: "followup-nsbva-children",
    category: "FOLLOW_UP",
    conditionKey: "nsbva_children",
    title: "Follow-Up Form — NSBVA (Children)",
    shortTitle: "NSBVA Children Follow-Up",
    version: "1.0",
    description: "Satisfaction survey and pediatric symptom improvement tracking for NSBVA therapy.",
    linkedAppointmentTypeCodes: ["NSBVA_CHILDREN", "PEDIATRIC_VT"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      SATISFACTION_SURVEY_SECTION,
      {
        id: "symptoms",
        title: "Child Symptom Improvement Checklist (tick symptoms improved since last visit)",
        type: "checkbox_group",
        items: [
          { id: "headaches", label: "Headaches when looking at things" },
          { id: "blur", label: "Blurred Vision while reading or using phone" },
          { id: "soreness", label: "Eye Soreness / Redness after reading or play" },
          { id: "head_tilt", label: "Head Tilting / Positioning" },
          { id: "line_skipping", label: "Line Skipping / Re-Reading" },
          { id: "depth", label: "Depth Perception during play" },
          { id: "watering", label: "Eye Watering / Tearing" },
          { id: "focus_shift", label: "Focus Adjustment (blackboard ↔ textbook)" },
          { id: "neck_back", label: "Neck / Back Soreness during homework" },
          { id: "dry_eyes", label: "Dry Eyes / Foreign Body Sensation" },
          { id: "squinting", label: "Squinting" },
          { id: "fatigue", label: "Fatigue / Sleepiness / Dizziness" },
          { id: "concentration", label: "Concentration while reading / studying" },
          { id: "light_sensitivity", label: "Light Sensitivity / Glare" },
          { id: "memory", label: "Memory / Forgetfulness" },
        ],
      },
      CONTINUE_THERAPY_SECTION,
      FOLLOWUP_NOTES_SECTION,
    ],
  },

  {
    slug: "followup-tbi-abi",
    category: "FOLLOW_UP",
    conditionKey: "tbi",
    title: "Follow-Up Form — TBI / ABI / Concussion",
    shortTitle: "TBI / ABI Follow-Up",
    version: "1.0",
    description: "Satisfaction survey and symptom severity improvement tracker for TBI/ABI rehabilitation.",
    linkedAppointmentTypeCodes: ["TBI", "ABI", "BRAIN_INJURY", "CONCUSSION"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      SATISFACTION_SURVEY_SECTION,
      {
        id: "visual_symptoms",
        title: "Section 1: Visual Symptoms Improved",
        type: "checkbox_group",
        items: [
          { id: "eye_ache", label: "Eyes ache / Eyestrain" },
          { id: "eye_movement", label: "Difficulty or pain moving eyes" },
          { id: "red_dry", label: "Redness, burning, watery or itchy eyes" },
          { id: "brightness", label: "Brightness / fluorescent light sensitivity" },
          { id: "motion_sickness", label: "Motion sickness / car sickness" },
          { id: "headaches", label: "Headaches" },
          { id: "blurred", label: "Blurred vision / difficulty changing focus" },
          { id: "double", label: "Double vision / eye turn" },
          { id: "patterns", label: "Movement of objects / patterned surfaces bothersome" },
        ],
      },
      {
        id: "reading_symptoms",
        title: "Section 2: Reading, Concentration & Functional Symptoms Improved",
        type: "checkbox_group",
        items: [
          { id: "head_moves", label: "Head moves / loses words or lines when reading" },
          { id: "words_jump", label: "Words jump or move around" },
          { id: "attention", label: "Short attention span / discomfort reading" },
          { id: "peripheral", label: "Difficulty with peripheral vision" },
          { id: "depth", label: "Reduced depth perception" },
          { id: "flashes", label: "Tunnel vision / flashes of light" },
        ],
      },
      CONTINUE_THERAPY_SECTION,
      FOLLOWUP_NOTES_SECTION,
    ],
  },

  {
    slug: "followup-visual-snow",
    category: "FOLLOW_UP",
    conditionKey: "vss",
    title: "Follow-Up Form — Visual Snow Syndrome (VSS)",
    shortTitle: "VSS Follow-Up",
    version: "1.0",
    description: "Satisfaction survey and VSS symptom progress tracker.",
    linkedAppointmentTypeCodes: ["VSS", "VISUAL_SNOW"],
    requiresSignature: true,
    requiresGuardianIfMinor: true,
    sections: [
      SATISFACTION_SURVEY_SECTION,
      {
        id: "symptoms",
        title: "Changes in VSS Symptom Severity (tick symptoms changed/improved)",
        type: "checkbox_group",
        items: [
          { id: "visual_snow", label: "Visual Snow (grainy / static disturbance)" },
          { id: "palinopsia", label: "Palinopsia (afterimages / motion trails)" },
          { id: "entoptic", label: "Entoptic Imagery (floaters / moving dots)" },
          { id: "photosensitivity", label: "Photosensitivity" },
          { id: "nyctalopia", label: "Nyctalopia (low-light / night vision)" },
          { id: "photopsia", label: "Photopsia (flashes / flickers)" },
          { id: "migraine", label: "Migraine" },
          { id: "phonophobia", label: "Phonophobia / Hyperacusis" },
          { id: "allodynia", label: "Cutaneous Allodynia" },
          { id: "reading", label: "Skipping or Re-Reading Lines" },
          { id: "hand_eye", label: "Hand-Eye Coordination / Depth Judgment" },
          { id: "dizziness", label: "Dizziness or Motion Sickness" },
        ],
      },
      CONTINUE_THERAPY_SECTION,
      FOLLOWUP_NOTES_SECTION,
    ],
  },
];

/**
 * Idempotently seeds all 13 default Consent & Follow-Up form templates for an organization.
 * Existing clinic customizations (linkedAppointmentTypeCodes, isActive) are never overwritten.
 */
export async function ensureDefaultFormTemplates(organizationId: string): Promise<void> {
  await getOrSetCache(`clinic:${organizationId}:form_templates_seeded`, 10 * 60_000, async () => {
    const existing = await db
      .select({ slug: clinicalFormTemplates.slug })
      .from(clinicalFormTemplates)
      .where(eq(clinicalFormTemplates.organizationId, organizationId));

    const existingSlugs = new Set(existing.map((e) => e.slug));
    const missing = DEFAULT_FORM_TEMPLATES.filter((t) => !existingSlugs.has(t.slug));

    if (missing.length === 0) return true;

    await db
      .insert(clinicalFormTemplates)
      .values(
        missing.map((t) => ({
          organizationId,
          slug: t.slug,
          category: t.category,
          conditionKey: t.conditionKey,
          title: t.title,
          shortTitle: t.shortTitle,
          version: t.version,
          description: t.description,
          sectionsJson: t.sections,
          linkedAppointmentTypeCodes: t.linkedAppointmentTypeCodes,
          requiresSignature: t.requiresSignature,
          requiresGuardianIfMinor: t.requiresGuardianIfMinor,
          isActive: true,
        }))
      )
      .onConflictDoNothing({
        target: [clinicalFormTemplates.organizationId, clinicalFormTemplates.slug],
      });
    return true;
  });
}

export async function getClinicTemplateBySlug(organizationId: string, slug: string) {
  const [row] = await db
    .select()
    .from(clinicalFormTemplates)
    .where(
      and(
        eq(clinicalFormTemplates.organizationId, organizationId),
        eq(clinicalFormTemplates.slug, slug)
      )
    )
    .limit(1);
  return row ?? null;
}
