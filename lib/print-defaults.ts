export const VISUAL_EYEZ_LOGO_URL = "/logos/visual-eyez.png";
export const RE_VISION_LOGO_URL = "/logos/re-vision.png";
export const LEGACY_DUMMY_LOGO_URL = "/assets/print/clinic-logo.svg";

export const BILLING_PRINT_TEMPLATE_TYPES = new Set<PrintTemplateType>([
  "opd_billing",
  "opd_deposit",
  "opd_receipt",
]);

export function resolveTemplateLogoUrl(
  templateType: PrintTemplateType,
  rawHeaderImageUrl?: string | null,
  entityLogoUrl?: string | null
): string | null {
  const isBilling = BILLING_PRINT_TEMPLATE_TYPES.has(templateType);
  const cleanedRaw =
    rawHeaderImageUrl === LEGACY_DUMMY_LOGO_URL ? VISUAL_EYEZ_LOGO_URL : rawHeaderImageUrl;

  if (isBilling) {
    if (entityLogoUrl) return entityLogoUrl;
    if (cleanedRaw === null) return null;
    return cleanedRaw || VISUAL_EYEZ_LOGO_URL;
  }

  // Non-billing templates (OPD, Case Paper/Case Study, Consent, IPD, Lab):
  // always use Visual Eyez logo unless staff explicitly uploaded a custom non-dummy image
  if (cleanedRaw && cleanedRaw !== LEGACY_DUMMY_LOGO_URL) {
    return cleanedRaw;
  }
  return VISUAL_EYEZ_LOGO_URL;
}

export const PRINT_TEMPLATE_TYPES = [
  "opd_treatment",
  "opd_case_paper",
  "opd_consent_form",
  "ipd_document",
  "ipd_treatment",
  "ipd_initial_assessment",
  "lab_order",
  "opd_billing",
  "opd_deposit",
  "opd_receipt",
  "thermal_print",
] as const;

export type PrintTemplateType = (typeof PRINT_TEMPLATE_TYPES)[number];

export interface PrintTemplateVariableDef {
  key: string;
  token: string;
  label: string;
  category: "patient" | "doctor" | "visit" | "billing" | "clinic";
  defaultSample: string;
}

export const TEMPLATE_VARIABLES: PrintTemplateVariableDef[] = [
  { key: "patientName", token: "{{patientName}}", label: "Patient Full Name", category: "patient", defaultSample: "PIHA A A" },
  { key: "firstName", token: "{{firstName}}", label: "First Name", category: "patient", defaultSample: "PIHA" },
  { key: "middleName", token: "{{middleName}}", label: "Middle Name", category: "patient", defaultSample: "A" },
  { key: "lastName", token: "{{lastName}}", label: "Last Name", category: "patient", defaultSample: "A" },
  { key: "title", token: "{{title}}", label: "Salutation / Title", category: "patient", defaultSample: "MS." },
  { key: "age", token: "{{age}}", label: "Age", category: "patient", defaultSample: "26 DAY" },
  { key: "gender", token: "{{gender}}", label: "Gender", category: "patient", defaultSample: "F" },
  { key: "dob", token: "{{dob}}", label: "DOB", category: "patient", defaultSample: "02/12/2026" },
  { key: "uhid", token: "{{uhid}}", label: "MRD", category: "patient", defaultSample: "CA-12" },
  { key: "phone", token: "{{mobileNumber}}", label: "Mobile Number", category: "patient", defaultSample: "9856478521" },
  { key: "guardianName", token: "{{guardianName}}", label: "Guardian / Kin Name", category: "patient", defaultSample: "Kamlesh Bhai" },
  { key: "kinRelation", token: "{{kinRelation}}", label: "Kin Relation", category: "patient", defaultSample: "Father" },
  { key: "kinPhone", token: "{{kinPhone}}", label: "Kin Contact", category: "patient", defaultSample: "8888888888" },
  { key: "bloodGroup", token: "{{bloodGroup}}", label: "Blood Group", category: "patient", defaultSample: "A+" },
  { key: "abhaNumber", token: "{{abhaNumber}}", label: "ABHA Number", category: "patient", defaultSample: "91-4582-9012-3314" },
  { key: "abhaAddress", token: "{{abhaAddress}}", label: "ABHA Address", category: "patient", defaultSample: "piha.a@abdm" },
  { key: "address", token: "{{address}}", label: "Address", category: "patient", defaultSample: "Lal Darwaja, Surat, Gujarat, India" },
  { key: "city", token: "{{city}}", label: "City", category: "patient", defaultSample: "Surat" },
  { key: "weight", token: "{{weight}}", label: "Weight", category: "visit", defaultSample: "50 kg" },
  { key: "appointmentNo", token: "{{appointmentNo}}", label: "Appointment No.", category: "visit", defaultSample: "APT-1042" },
  { key: "tokenNo", token: "{{tokenNo}}", label: "Token No.", category: "visit", defaultSample: "TKN-012" },
  { key: "date", token: "{{date}}", label: "Date", category: "visit", defaultSample: "02/12/2026" },
  { key: "time", token: "{{time}}", label: "Time", category: "visit", defaultSample: "21:10:37" },
  { key: "department", token: "{{department}}", label: "Department", category: "visit", defaultSample: "OPD" },
  { key: "referredBy", token: "{{referredBy}}", label: "Referred By", category: "visit", defaultSample: "Dr. Dhiren Patel" },
  { key: "shelterId", token: "{{shelterId}}", label: "Shelter ID", category: "visit", defaultSample: "w-1" },
  { key: "ipdNo", token: "{{ipdNo}}", label: "IPD No.", category: "visit", defaultSample: "IPD-123456" },
  { key: "ward", token: "{{ward}}", label: "Ward", category: "visit", defaultSample: "General Ward" },
  { key: "bedNo", token: "{{bedNo}}", label: "Bed No.", category: "visit", defaultSample: "General/B-1" },
  { key: "doctorName", token: "{{doctorName}}", label: "Doctor Name", category: "doctor", defaultSample: "Dr. John Snow" },
  { key: "doctorDegree", token: "{{doctorDegree}}", label: "Doctor Degree", category: "doctor", defaultSample: "MBBS" },
  { key: "doctorSpecialty", token: "{{doctorSpeciality}}", label: "Doctor Speciality", category: "doctor", defaultSample: "Consultant Optometry & Ophthalmology" },
  { key: "doctorRegNo", token: "{{regNo}}", label: "Reg. No.", category: "doctor", defaultSample: "MBBSS-00000" },
  { key: "payerName", token: "{{payerName}}", label: "Payer Name", category: "billing", defaultSample: "Healthray" },
  { key: "insurance", token: "{{insurance}}", label: "Insurance", category: "billing", defaultSample: "Reliance Health Insurance" },
  { key: "billNo", token: "{{billNumber}}", label: "Bill / Receipt No.", category: "billing", defaultSample: "A-35" },
  { key: "billAmount", token: "{{billAmount}}", label: "Bill Amount", category: "billing", defaultSample: "345.00" },
  { key: "operatorName", token: "{{operatorName}}", label: "Operator Name", category: "billing", defaultSample: "Dr. John Snow" },
  { key: "clinicName", token: "{{clinicName}}", label: "Clinic Name", category: "clinic", defaultSample: "Visual Eyez India: RE-Vision Optometry" },
  { key: "clinicAddress", token: "{{clinicAddress}}", label: "Clinic Address", category: "clinic", defaultSample: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India" },
  { key: "clinicPhone", token: "{{clinicPhone}}", label: "Clinic Contact", category: "clinic", defaultSample: "9205240505" },
];

export interface SelectFieldDef {
  key: string;
  label: string;
  variable: string;
}

export const SELECT_FIELD_ITEMS: SelectFieldDef[] = [
  { key: "firstName", label: "First Name", variable: "{{firstName}}" },
  { key: "middleName", label: "Middle Name", variable: "{{middleName}}" },
  { key: "lastName", label: "Last Name", variable: "{{lastName}}" },
  { key: "age", label: "Age", variable: "{{age}}" },
  { key: "dob", label: "DOB", variable: "{{dob}}" },
  { key: "gender", label: "Gender", variable: "{{gender}}" },
  { key: "title", label: "Title", variable: "{{title}}" },
  { key: "guardianName", label: "Guardian Name", variable: "{{guardianName}}" },
  { key: "abhaNumber", label: "Abha Number", variable: "{{abhaNumber}}" },
  { key: "abhaAddress", label: "Abha Address", variable: "{{abhaAddress}}" },
  { key: "phone", label: "Mobile Number", variable: "{{mobileNumber}}" },
  { key: "uhid", label: "MRD", variable: "{{uhid}}" },
  { key: "appointmentNo", label: "Appointment No.", variable: "{{appointmentNo}}" },
  { key: "weight", label: "Weight", variable: "{{weight}}" },
  { key: "doctorName", label: "Doctor Name", variable: "{{doctorName}}" },
  { key: "doctorDegree", label: "Doctor Degree", variable: "{{doctorDegree}}" },
  { key: "doctorSpeciality", label: "Doctor Speciality", variable: "{{doctorSpeciality}}" },
  { key: "regNo", label: "Reg. No.", variable: "{{regNo}}" },
  { key: "address", label: "Address", variable: "{{address}}" },
  { key: "city", label: "City", variable: "{{city}}" },
  { key: "payerName", label: "Payer Name", variable: "{{payerName}}" },
  { key: "insurance", label: "Insurance", variable: "{{insurance}}" },
  { key: "tokenNo", label: "Token No.", variable: "{{tokenNo}}" },
  { key: "referredBy", label: "Referred By", variable: "{{referredBy}}" },
  { key: "shelterId", label: "Shelter Id", variable: "{{shelterId}}" },
  { key: "billNumber", label: "Bill Number", variable: "{{billNumber}}" },
  { key: "billAmount", label: "Bill Amount", variable: "{{billAmount}}" },
];

export const DISPLAY_OPTION_FLAGS = [
  { key: "displaySystemGenerateUhid", label: "Display System Generate MRD." },
  { key: "displayAppointmentDate", label: "Display Appointment Date." },
  { key: "displayBmiBuilt", label: "Display BMI Built." },
  { key: "displayAppointmentTime", label: "Display Appointment Time." },
  { key: "displayInstruction", label: "Display Instruction" },
  { key: "displayAppointmentReason", label: "Display Appointment Reason" },
  { key: "displaySignature", label: "Display Signature" },
  { key: "displayVitalMultiLine", label: "Display Vital Detail In Multi-line." },
  { key: "displayInvestigationHistoryTable", label: "Display Investigation History in Table." },
  { key: "displayVaccineStatus", label: "Display vaccine status" },
  { key: "displayRxTiming", label: "Display Rx timing" },
  { key: "displayMedicineUnit", label: "Display Medicine Unit" },
  { key: "displayPatientDetailsInColumns", label: "Display Patient Detail in Columns." },
  { key: "displayPatientImage", label: "Display Patient Image" },
  { key: "displayMenuTitles", label: "Display Menu Titles." },
  { key: "reserveHeaderSpace", label: "Reserve Header Space" },
  { key: "displayPageBorder", label: "Display Page Border" },
  { key: "displayAntenatalSheetTable", label: "Display Antenatal Sheet in Table." },
] as const;

export interface PrintTemplateCustomConfig {
  printerName?: string;
  pageNumber?: number;
  footerImageHeight?: string;
  displaySystemGenerateUhid?: boolean;
  displayAppointmentDate?: boolean;
  displayBmiBuilt?: boolean;
  displayAppointmentTime?: boolean;
  displayInstruction?: boolean;
  displayAppointmentReason?: boolean;
  displayVitalMultiLine?: boolean;
  displayInvestigationHistoryTable?: boolean;
  displayVaccineStatus?: boolean;
  displayRxTiming?: boolean;
  displayMedicineUnit?: boolean;
  displayPatientImage?: boolean;
  displayMenuTitles?: boolean;
  reserveHeaderSpace?: boolean;
  displayPageBorder?: boolean;
  displayAntenatalSheetTable?: boolean;
  labelOrder?: string[];
  editableTexts?: Record<string, string>;
  sampleValues?: Record<string, string>;
  [key: string]: unknown;
}

export interface PrintSettingsConfig {
  title?: string;
  pageSize?: "A4" | "A5" | "3in";
  marginTop?: string;
  marginBottom?: string;
  marginLeft?: string;
  marginRight?: string;
  columnType?: "single" | "double";
  columnWidth?: number; // 10 to 90 %
  fontSize?: number; // 8 to 15 pt
  lineSpacing?: number; // 0 to 10 pt
  fontFamily?: string;
  displayHeader?: boolean;
  displayFooter?: boolean;
  includeLogo?: boolean;
  displayDoctorDetails?: boolean;
  displaySignature?: boolean;
  patientKinSignature?: boolean;
  displayBarcode?: boolean;
  displayDateTime?: boolean;
  displayVitals?: boolean;
  displayPatientDetailsInColumns?: boolean;
  headerHeight?: string;
  headerImageUrl?: string | null;
  footerImageUrl?: string | null;
  footerText?: string;
  billHeader?: string;
  receiptHeader?: string;
  depositHeader?: string;
  refundHeader?: string;
  displayOperatorName?: boolean;
  displayHsnCode?: boolean;
  displayGstNumber?: boolean;
  hsnCodeLabel?: string;
  printOrder?: string[];
  visibleFields?: Record<string, boolean>;
  customConfig?: PrintTemplateCustomConfig;
}

export interface DefaultPrintConfig {
  templateType: PrintTemplateType;
  title: string;
  pageSize: "A4" | "A5" | "3in";
  marginTop: string;
  marginBottom: string;
  marginLeft: string;
  marginRight: string;
  columnType: "single" | "double";
  columnWidth: number;
  fontSize: number;
  lineSpacing: number;
  fontFamily: string;
  displayHeader: boolean;
  displayFooter: boolean;
  includeLogo: boolean;
  displayDoctorDetails: boolean;
  displaySignature: boolean;
  patientKinSignature: boolean;
  displayBarcode: boolean;
  displayDateTime: boolean;
  displayVitals: boolean;
  displayPatientDetailsInColumns: boolean;
  headerHeight: string;
  headerImageUrl: string | null;
  footerImageUrl: string | null;
  footerText: string;
  billHeader: string;
  receiptHeader: string;
  depositHeader: string;
  refundHeader: string;
  displayOperatorName: boolean;
  displayHsnCode: boolean;
  displayGstNumber: boolean;
  hsnCodeLabel: string;
  printOrder: string[];
  visibleFields: Record<string, boolean>;
  customConfig: PrintTemplateCustomConfig;
}

export const DEFAULT_LABEL_ORDER: string[] = [
  "firstName",
  "middleName",
  "lastName",
  "age",
  "dob",
  "gender",
  "uhid",
  "phone",
  "doctorName",
  "address",
];

const BASE_VISIBLE_FIELDS: Record<string, boolean> = {
  firstName: true,
  middleName: true,
  lastName: true,
  age: true,
  dob: true,
  gender: true,
  title: false,
  guardianName: false,
  abhaNumber: false,
  abhaAddress: false,
  phone: true,
  uhid: true,
  appointmentNo: false,
  weight: false,
  doctorName: false,
  doctorDegree: false,
  doctorSpeciality: false,
  regNo: false,
  address: false,
  city: false,
  payerName: false,
  insurance: false,
  tokenNo: false,
  referredBy: false,
  shelterId: false,
  billNumber: false,
  billAmount: false,
  patientName: true,
  vitals: true,
  complaints: true,
  diagnosis: true,
  clinicalFindings: true,
  rx: true,
  investigations: true,
  advice: true,
  followUp: true,
  examination: true,
  vaccine: true,
};

const BASE_CUSTOM_CONFIG: PrintTemplateCustomConfig = {
  printerName: "",
  pageNumber: 1,
  footerImageHeight: "1.25",
  displaySystemGenerateUhid: false,
  displayAppointmentDate: false,
  displayBmiBuilt: false,
  displayAppointmentTime: true,
  displayInstruction: false,
  displayAppointmentReason: false,
  displayVitalMultiLine: false,
  displayInvestigationHistoryTable: false,
  displayVaccineStatus: true,
  displayRxTiming: false,
  displayMedicineUnit: false,
  displayPatientImage: false,
  displayMenuTitles: false,
  reserveHeaderSpace: false,
  displayPageBorder: false,
  displayAntenatalSheetTable: false,
  labelOrder: DEFAULT_LABEL_ORDER,
  editableTexts: {},
  sampleValues: {},
};

export const DEFAULT_PRINT_CONFIGS: Record<PrintTemplateType, DefaultPrintConfig> = {
  opd_treatment: {
    templateType: "opd_treatment",
    title: "OPD Treatment",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "single",
    columnWidth: 50,
    fontSize: 12,
    lineSpacing: 4,
    fontFamily: "Calibri",
    displayHeader: true,
    displayFooter: true,
    includeLogo: true,
    displayDoctorDetails: false,
    displaySignature: true,
    patientKinSignature: false,
    displayBarcode: false,
    displayDateTime: true,
    displayVitals: false,
    displayPatientDetailsInColumns: false,
    headerHeight: "1.25",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: "/assets/print/clinic-footer-branches.svg",
    footerText: "Kindly correlate clinically. Not for medico-legal purpose.",
    billHeader: "OPD Bill",
    receiptHeader: "OPD Receipt",
    depositHeader: "OPD Deposit",
    refundHeader: "OPD Refund",
    displayOperatorName: true,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN Code",
    printOrder: ["vaccine", "complaints", "diagnosis", "clinicalFindings", "rx", "investigations", "followUp", "examination"],
    visibleFields: { ...BASE_VISIBLE_FIELDS },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      editableTexts: {
        clinicName: "Visual Eyez India: RE-Vision Optometry",
        clinicAddress: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India",
        clinicPhone: "9205240505",
        vaccineTitle: "Vaccine",
        complaintsLabel: "Complaints:",
        diagnosisLabel: "Diagnosis:",
        rxTitle: "Rx",
        investigationsTitle: "Investigation Test",
        followUpTemplate: "Your next follow-up is on {{followUpDate}} at {{followUpTime}} with {{followUpDoctor}}.",
        examinationTitle: "Examination",
        signatoryName: "Dr. Varun Raman",
      },
      sampleValues: {
        patientName: "PIHA A A",
        age: "26 DAY",
        gender: "F",
        uhid: "CA-12",
        phone: "9856478521",
        date: "02/12/2026",
        time: "21:10:37",
        complaints: "Bodyache (Body Pain) | Common Cold | Fever",
        diagnosis: "Aerophobia | Angioneurotic edema",
        investigationLine: "VITAMIN B-12: Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
        followUpDate: "02/12/2026",
        followUpTime: "",
        followUpDoctor: "Dr. John Snow",
        systematicExam: "Chest auscultation - AEBE | Abdomen Inspection shape - Obese",
        generalExam: "Joint - Muscular wasting above joint | Nasal septum - Deviation | Skin eruption - Papules",
      },
    },
  },
  opd_case_paper: {
    templateType: "opd_case_paper",
    title: "OPD Case Paper",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "single",
    columnWidth: 50,
    fontSize: 11,
    lineSpacing: 3,
    fontFamily: "Calibri",
    displayHeader: true,
    displayFooter: true,
    includeLogo: true,
    displayDoctorDetails: true,
    displaySignature: true,
    patientKinSignature: false,
    displayBarcode: true,
    displayDateTime: true,
    displayVitals: true,
    displayPatientDetailsInColumns: false,
    headerHeight: "1.25",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: null,
    footerText: "",
    billHeader: "OPD Bill",
    receiptHeader: "OPD Receipt",
    depositHeader: "OPD Deposit",
    refundHeader: "OPD Refund",
    displayOperatorName: true,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN Code",
    printOrder: ["patientDetails", "vitals", "barcode", "signatory"],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      doctorName: true,
      doctorDegree: true,
      doctorSpeciality: true,
      referredBy: true,
      address: true,
      weight: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: false,
      editableTexts: {
        bannerLeftTitle: "Rajeev Prasad",
        bannerLeftSubtitle: "MCOptom, M.Opt, FLVPEI (Low Vision), BHMS (BU)",
        bannerLeftDesc: "Consultant - Behavioral Optometry, Low Vision & Neuro Optometric Rehabilitation, Myopia Management, Specialty Contact Lens, Vision Therapy and Sports Vision",
        bannerRightTitle: "VISUAL EYEZ",
        bannerRightSubtitle: "COMPLETE VISION & EYE CARE SOLUTIONS",
        bannerRightTagline: "CLEAR VISION  |  BRIGHTER TOMORROWS",
        vitalsTitle: "Vital Signs:",
        printedByPrefix: "Printed By:",
        printedByEntity: "Visual Eyez",
        signatoryDoctor: "Consulting Doctor",
        signatoryLabel: "AUTHORIZED SIGNATORY",
      },
      sampleValues: {
        patientName: "Mr. Rahul Pravin Sharma",
        age: "26 Day",
        gender: "F",
        uhid: "2741",
        dob: "02/12/2026",
        address: "Lal Darwaja, Surat, Gujarat, India",
        referredBy: "Dr. Dhiren Patel",
        date: "02/12/2026",
        time: "21:04:56",
        weight: "50 kg",
        temperature: "96 Axillary (Armpit)",
        bp: "120 / 80 Sitting",
        pulse: "52",
        respRate: "52",
      },
    },
  },
  opd_consent_form: {
    templateType: "opd_consent_form",
    title: "OPD Consent Form",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "single",
    columnWidth: 50,
    fontSize: 11,
    lineSpacing: 4,
    fontFamily: "Calibri",
    displayHeader: true,
    displayFooter: true,
    includeLogo: true,
    displayDoctorDetails: false,
    displaySignature: true,
    patientKinSignature: true,
    displayBarcode: false,
    displayDateTime: true,
    displayVitals: false,
    displayPatientDetailsInColumns: false,
    headerHeight: "1.25",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: null,
    footerText: "",
    billHeader: "OPD Bill",
    receiptHeader: "OPD Receipt",
    depositHeader: "OPD Deposit",
    refundHeader: "OPD Refund",
    displayOperatorName: false,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN Code",
    printOrder: ["header", "patientDetails", "declaration", "signatures"],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      guardianName: true,
      doctorName: true,
      address: true,
      payerName: true,
      referredBy: true,
      bloodGroup: true,
      kinRelation: true,
      kinPhone: true,
      payerType: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: false,
      editableTexts: {
        clinicName: "Visual Eyez India: RE-Vision Optometry",
        clinicAddress: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India",
        clinicPhone: "9205240505",
        documentBannerTitle: "OPD Consent Form",
        declarationHeading: "Declaration",
        declarationParagraph1:
          "Above Category has been opted by me and all expenses involved in the course of treatment during admission have been explained to me. We agree to make all the payments before discharge as per policy of the Hospital. In case I/we change from lower to higher category, I/We undertake to pay the changes as per higher category from the date of Admission. Also I shall be responsible for whatever money or valuables I bring to the hospital and keep the same entirely at my own risk. In Case, authorization for cashless service is not received from the medical insurance company/empanelled company/TPA sponsored on time, I/We hereby undertake to clear my dues before discharge.",
        declarationParagraph2:
          "I/We hereby give consent to the hospital for carrying out treatment of my patient including medical examination, investigations, medical treatment, vaccination, and immunizations, to the use of medical information for research purpose and insurance coverage.",
        signatoryLabel: "AUTHORISED SIGNATORY",
      },
      sampleValues: {
        patientName: "MS. PIHA A A",
        age: "26 DAY",
        gender: "F",
        uhid: "PAA1",
        phone: "9856478521",
        dob: "02/12/2026",
        date: "02/12/2026",
        time: "21:05:14",
        doctorName: "Dr. John Show",
        payerName: "Healthray",
        address: "Lal Darawaja- surat, Gujarat, India",
        referredBy: "Dr. Dhiren Patel",
        bloodGroup: "A+",
        guardianName: "Kamlesh Bhai",
        kinRelation: "Father",
        kinPhone: "8888888888",
        payerType: "CASHLESS",
      },
    },
  },
  ipd_document: {
    templateType: "ipd_document",
    title: "IPD Document",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "single",
    columnWidth: 50,
    fontSize: 11,
    lineSpacing: 3,
    fontFamily: "Calibri",
    displayHeader: false,
    displayFooter: true,
    includeLogo: false,
    displayDoctorDetails: true,
    displaySignature: true,
    patientKinSignature: false,
    displayBarcode: false,
    displayDateTime: true,
    displayVitals: false,
    displayPatientDetailsInColumns: true,
    headerHeight: "1.0",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: null,
    footerText: "",
    billHeader: "IPD Bill",
    receiptHeader: "IPD Receipt",
    depositHeader: "IPD Deposit",
    refundHeader: "IPD Refund",
    displayOperatorName: true,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN Code",
    printOrder: [
      "patientDetails",
      "diagnosis",
      "symptoms",
      "clinicalHistory",
      "investigations",
      "conditionOnDischarge",
      "adviceOnDischarge",
      "treatments",
      "notes",
      "operationDetails",
      "mediclaimDetails",
      "vaccination",
    ],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      guardianName: true,
      doctorName: true,
      address: true,
      payerName: true,
      insurance: true,
      referredBy: true,
      ipdNo: true,
      bedNo: true,
      ward: true,
      doa: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: true,
      editableTexts: {
        documentBannerTitle: "IPD CASE PAPER",
        page2BannerTitle: "IPD VACCINATION",
        diagnosisLabel: "Diagnosis :",
        symptomsLabel: "Symptoms :",
        clinicalHistoryLabel: "Clinical History :",
        investigationLabel: "Investigation :",
        conditionOnDischargeLabel: "Condition On Discharge :",
        adviceOnDischargeLabel: "Advice On Discharge :",
        treatmentsLabel: "Treatments :",
        notesLabel: "Notes :",
        operationDetailsTitle: "Operation Details",
        mediclaimDetailsTitle: "Mediclaim Details",
      },
      sampleValues: {
        uhid: "JP-2",
        patientName: "MR JAIMIN R PRAJAPATI",
        guardianName: "RAMESH",
        doa: "02/12/2026 21:07:52",
        referredBy: "JAIMIN SHAH",
        address: "VANZAVAD STREET NO 1, JUNAGADH, SURAT, GUJARAT, INDIA",
        ipdNo: "IPD-123456",
        ipdShortNo: "IP-2",
        age: "10Y",
        gender: "MALE",
        wardBed: "WARD / 123",
        doctorName: "Consulting Doctor",
        payerName: "Ramesh Patel",
        insurance: "Reliance Health Insurance",
        phone: "+91 7069151580",
        diagnosisText: "Mrs Smith presented to A&E with worsening shortness of breath and ankle swelling.",
        symptomsText:
          "Blood tests revealed a raised BNP. An ECG showed evidence of left-ventricular hypertrophy and echocardiography revealed grossly impaired ventricular function (ejection fraction 35%). A chest X-ray demonstrated bilateral pleural effusions, with evidence of upper lobe diversion.",
        clinicalHistoryText:
          "Mrs Smith was reviewed by the Cardiology team who confirmed a diagnosis of congestive heart failure. Diabetes: type 1, type 2, steroid-induced, gestational Myocardial infarction: NSTEMI, STEMI Pneumonia: bacterial, viral.",
        investigationText: "Mrs Smith presented to A&E with worsening shortness of breath and ankle swelling.",
        conditionOnDischargeText:
          "This section must include all operations or procedures that the patient underwent: date of procedure(s): the date the procedure(s) was/were performed procedure: the procedure performed (e.g. laparoscopic appendectomy).",
        adviceOnDischargeText:
          "Mrs Smith was reviewed by the Cardiology team who confirmed a diagnosis of congestive heart failure. Diabetes: type 1, type 2, steroid-induced, gestational Myocardial infarction: NSTEMI, STEMI Pneumonia: bacterial, viral.",
        treatmentsText: "Mrs Smith presented to A&E with worsening shortness of breath and ankle swelling.",
        notesText: "Blood tests revealed a raised BNP.",
      },
    },
  },
  ipd_treatment: {
    templateType: "ipd_treatment",
    title: "IPD Treatment",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "double",
    columnWidth: 32,
    fontSize: 10,
    lineSpacing: 3,
    fontFamily: "Calibri",
    displayHeader: true,
    displayFooter: true,
    includeLogo: true,
    displayDoctorDetails: true,
    displaySignature: true,
    patientKinSignature: false,
    displayBarcode: false,
    displayDateTime: true,
    displayVitals: true,
    displayPatientDetailsInColumns: true,
    headerHeight: "1.25",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: null,
    footerText: "Visual Eyez",
    billHeader: "IPD Bill",
    receiptHeader: "IPD Receipt",
    depositHeader: "IPD Deposit",
    refundHeader: "IPD Refund",
    displayOperatorName: false,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN Code",
    printOrder: ["complaints", "vitals", "investigations", "diagnosis", "rx"],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      doctorName: true,
      doctorDegree: true,
      regNo: true,
      address: true,
      shelterId: true,
      ipdNo: true,
      bedNo: true,
      ward: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: false,
      editableTexts: {
        clinicName: "Visual Eyez India: RE-Vision Optometry",
        clinicAddress: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India",
        clinicPhone: "9205240505",
        admittedLabel: "Admitted Date & Time :",
        complaintsLabel: "Complains of:",
        vitalsTitle: "Vital Signs",
        investigationsTitle: "Investigation Test",
        diagnosisLabel: "Diagnosis:",
        rxTitle: "Rx",
        qtyHeader: "QTY",
        signatoryName: "Visual Eyez",
      },
      sampleValues: {
        patientName: "PIHA A A",
        age: "26 DAY",
        gender: "F",
        uhid: "PAA1",
        phone: "9856478521",
        date: "02/12/2026",
        time: "21:08:13",
        admittedDateTime: "02/12/2026 21:08:13",
        address: "Second Floor, Lal Darwaja, Surat, Gujarat, India",
        shelterId: "w-1",
        bedNo: "General/B-1",
        ipdNo: "123",
        ward: "General Ward",
        doctorName: "Dr. John Snow",
        doctorDegree: "MBBS",
        doctorRegNo: "MBBSS-00000",
        weight: "50 kg",
        temperature: "96 Axillary (Armpit)",
        bp: "120 / 80 Sitting",
        pulse: "52",
        respRate: "52",
        complaints: "Bodyache (Body Pain) | Common Cold | Fever",
        investigationLine: "VITAMIN B-12: Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
        diagnosis: "Aerophobia | Angioneurotic edema",
      },
    },
  },
  ipd_initial_assessment: {
    templateType: "ipd_initial_assessment",
    title: "IPD Initial Assessment",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "double",
    columnWidth: 32,
    fontSize: 10,
    lineSpacing: 3,
    fontFamily: "Calibri",
    displayHeader: true,
    displayFooter: true,
    includeLogo: true,
    displayDoctorDetails: true,
    displaySignature: true,
    patientKinSignature: false,
    displayBarcode: false,
    displayDateTime: true,
    displayVitals: true,
    displayPatientDetailsInColumns: true,
    headerHeight: "1.25",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: null,
    footerText: "Visual Eyez",
    billHeader: "IPD Bill",
    receiptHeader: "IPD Receipt",
    depositHeader: "IPD Deposit",
    refundHeader: "IPD Refund",
    displayOperatorName: false,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN Code",
    printOrder: ["complaints", "vitals", "investigations", "diagnosis", "rx"],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      doctorName: true,
      doctorDegree: true,
      regNo: true,
      address: true,
      shelterId: true,
      ipdNo: true,
      bedNo: true,
      ward: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: false,
      editableTexts: {
        clinicName: "Visual Eyez India: RE-Vision Optometry",
        clinicAddress: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India",
        clinicPhone: "",
        documentBannerTitle: "Initial Assessment",
        complaintsLabel: "Complains of:",
        vitalsTitle: "Vital Signs",
        investigationsTitle: "Investigation Test",
        diagnosisLabel: "Diagnosis:",
        rxTitle: "Rx",
        qtyHeader: "QTY",
        signatoryName: "Visual Eyez",
      },
      sampleValues: {
        patientName: "PIHA A A",
        age: "26 DAY",
        gender: "F",
        uhid: "PAA1",
        phone: "9856478521",
        date: "02/12/2026",
        time: "21:08:31",
        address: "Second Floor, Lal Darwaja, Surat, Gujarat, India",
        shelterId: "w-1",
        bedNo: "General/B-1",
        ipdNo: "123",
        ward: "General Ward",
        doctorName: "Dr. John Snow",
        doctorDegree: "MBBS",
        doctorRegNo: "MBBSS-00000",
        weight: "50 kg",
        temperature: "96 Axillary (Armpit)",
        bp: "120 / 80 Sitting",
        pulse: "52",
        respRate: "52",
        complaints: "Bodyache (Body Pain) | Common Cold | Fever",
        investigationLine: "VITAMIN B-12: Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
        diagnosis: "Aerophobia | Angioneurotic edema",
      },
    },
  },
  lab_order: {
    templateType: "lab_order",
    title: "Lab/Pharmacy Order",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "single",
    columnWidth: 50,
    fontSize: 11,
    lineSpacing: 3,
    fontFamily: "Calibri",
    displayHeader: true,
    displayFooter: true,
    includeLogo: true,
    displayDoctorDetails: true,
    displaySignature: true,
    patientKinSignature: false,
    displayBarcode: false,
    displayDateTime: true,
    displayVitals: false,
    displayPatientDetailsInColumns: true,
    headerHeight: "1.25",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: null,
    footerText: "",
    billHeader: "Lab Bill",
    receiptHeader: "Lab Receipt",
    depositHeader: "Lab Deposit",
    refundHeader: "Lab Refund",
    displayOperatorName: true,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "SAC Code",
    printOrder: ["patientDetails", "admissionMeta", "orderTable", "preparedBy"],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      doctorName: true,
      doctorDegree: true,
      regNo: true,
      address: true,
      shelterId: true,
      ipdNo: true,
      bedNo: true,
      ward: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: false,
      editableTexts: {
        clinicName: "Visual Eyez India: RE-Vision Optometry",
        clinicAddress: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India",
        clinicPhone: "9205240505",
        documentBannerTitle: "LAB/PHARMACY ORDER",
        admittedLabel: "Admitted Date & Time :",
        totalPriceLabel: "TOTAL PRICE",
        preparedByTitle: "Prepared By",
        preparedByEntity: "Visual Eyez",
      },
      sampleValues: {
        patientName: "PIHA A A",
        age: "26 DAY",
        gender: "F",
        uhid: "CA-12",
        phone: "9856478521",
        date: "02/12/2026",
        time: "21:08:50",
        admittedDateTime: "02/12/2026 21:08:50",
        address: "Second Floor, Lal Darwaja, Surat, Gujarat, India",
        shelterId: "w-1",
        bedNo: "General/B-1",
        ipdNo: "IR-12",
        ward: "General Ward",
        doctorName: "Dr. John Snow",
        doctorDegree: "MBBS",
        doctorRegNo: "MBBSS-00000",
      },
    },
  },
  opd_billing: {
    templateType: "opd_billing",
    title: "OPD Bill",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "single",
    columnWidth: 50,
    fontSize: 11,
    lineSpacing: 3,
    fontFamily: "Calibri",
    displayHeader: true,
    displayFooter: true,
    includeLogo: true,
    displayDoctorDetails: false,
    displaySignature: true,
    patientKinSignature: false,
    displayBarcode: true,
    displayDateTime: true,
    displayVitals: false,
    displayPatientDetailsInColumns: true,
    headerHeight: "1.25",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: null,
    footerText: "",
    billHeader: "OPD BILL",
    receiptHeader: "OPD RECEIPT",
    depositHeader: "OPD DEPOSIT PAYMENT",
    refundHeader: "OPD REFUND",
    displayOperatorName: true,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN/SAC",
    printOrder: ["header", "billBanner", "patientMeta", "itemsTable", "totals", "signatory", "operatorBarcode"],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      doctorName: true,
      address: true,
      billNumber: true,
      billAmount: true,
      department: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: false,
      editableTexts: {
        clinicName: "Visual Eyez India: RE-Vision Optometry",
        clinicAddress: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India",
        clinicContactLine: "PIN: 201301 | CONTACT NO: 9205240505",
        documentBannerTitle: "OPD BILL",
        inAccOfLabel: "In Acc. Of :",
        billNoLabel: "Bill NO :",
        billDateLabel: "Bill Date :",
        departmentLabel: "Department :",
        billedAmountLabel: "Billed Amount(₹)",
        payableAmountLabel: "Total Payable Amount(₹)",
        paidAmountLabel: "Paid Amount(₹)",
        forClinicText: "For, Visual eyez india: re-vision optometry",
        signatoryLabel: "AUTHORIZED SIGNATORY",
        operatorLabel: "OPERATOR NAME:",
      },
      sampleValues: {
        patientName: "Mr. Rahul Pravin Sharma",
        age: "26 Day",
        gender: "F",
        uhid: "2741",
        doctorName: "Consulting Doctor",
        address: "Lal Darwaja, Surat, Gujarat, India",
        billNo: "A-35",
        date: "02/12/2026",
        time: "21:09:13",
        department: "OPD",
        operatorName: "Dr. John Snow",
        amountInWords: "₹THREE HUNDRED FORTY FIVE ONLY",
      },
    },
  },
  opd_deposit: {
    templateType: "opd_deposit",
    title: "OPD Deposit",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "single",
    columnWidth: 50,
    fontSize: 11,
    lineSpacing: 3,
    fontFamily: "Calibri",
    displayHeader: true,
    displayFooter: true,
    includeLogo: true,
    displayDoctorDetails: true,
    displaySignature: true,
    patientKinSignature: false,
    displayBarcode: false,
    displayDateTime: true,
    displayVitals: false,
    displayPatientDetailsInColumns: true,
    headerHeight: "1.25",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: null,
    footerText: "",
    billHeader: "OPD BILL",
    receiptHeader: "OPD RECEIPT",
    depositHeader: "OPD DEPOSIT PAYMENT",
    refundHeader: "OPD REFUND",
    displayOperatorName: true,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN/SAC",
    printOrder: ["header", "depositBanner", "patientMeta", "depositTable", "paymentMode", "signatory", "operator"],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      doctorName: true,
      doctorDegree: true,
      regNo: true,
      address: true,
      billNumber: true,
      billAmount: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: false,
      editableTexts: {
        clinicName: "Visual Eyez India: RE-Vision Optometry",
        clinicAddress: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India",
        clinicContactLine: "PIN: 201301 | CONTACT NO: 9205240505",
        documentBannerTitle: "OPD DEPOSIT PAYMENT",
        inAccOfLabel: "In Acc. Of :",
        receiptNoLabel: "Receipt No :",
        receiptDateLabel: "Receipt Date :",
        receivedAmountLabel: "RECEIVED AMOUNT(₹)",
        paymentModeLabel: "Payment Mode:",
        forClinicText: "For, Visual eyez india: re-vision optometry",
        signatoryLabel: "AUTHORIZED SIGNATORY",
        operatorLabel: "OPERATOR NAME:",
      },
      sampleValues: {
        patientName: "Mr. Rahul Pravin Sharma",
        age: "26 Day",
        gender: "F",
        uhid: "2741",
        doctorName: "Consulting Doctor",
        address: "Lal Darwaja, Surat, Gujarat, India",
        receiptNo: "A-40",
        date: "02/12/2026",
        time: "21:10:03",
        depositAmount: "100.00",
        depositAmountWords: "ONE HUNDRED ONLY",
        depositBy: "John Snow",
        paymentMode: "Card",
        operatorName: "Dr. John Snow",
        headerDoctorName: "Dr. John Snow",
        doctorDegree: "MBBS",
        doctorRegNo: "MBBSS-00000",
      },
    },
  },
  opd_receipt: {
    templateType: "opd_receipt",
    title: "OPD Receipt",
    pageSize: "A4",
    marginTop: "0.25",
    marginBottom: "0.25",
    marginLeft: "0.25",
    marginRight: "0.25",
    columnType: "single",
    columnWidth: 50,
    fontSize: 11,
    lineSpacing: 3,
    fontFamily: "Calibri",
    displayHeader: true,
    displayFooter: true,
    includeLogo: true,
    displayDoctorDetails: false,
    displaySignature: true,
    patientKinSignature: false,
    displayBarcode: true,
    displayDateTime: true,
    displayVitals: false,
    displayPatientDetailsInColumns: true,
    headerHeight: "1.25",
    headerImageUrl: "/logos/visual-eyez.png",
    footerImageUrl: null,
    footerText: "",
    billHeader: "OPD BILL",
    receiptHeader: "OPD RECEIPT",
    depositHeader: "OPD DEPOSIT PAYMENT",
    refundHeader: "OPD REFUND",
    displayOperatorName: true,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN/SAC",
    printOrder: ["header", "receiptBanner", "patientMeta", "receivedLine", "itemsTable", "totals", "signatory", "operatorBarcode"],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      doctorName: true,
      address: true,
      billNumber: true,
      billAmount: true,
      department: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: false,
      editableTexts: {
        clinicName: "Visual Eyez India: RE-Vision Optometry",
        clinicAddress: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India",
        clinicContactLine: "PIN: 201301 | CONTACT NO: 9205240505",
        documentBannerTitle: "OPD RECEIPT",
        inAccOfLabel: "In Acc. Of :",
        receiptNoLabel: "Receipt No :",
        receiptDateLabel: "Receipt Date :",
        departmentLabel: "Department :",
        receivedIntroTemplate: "Received with thanks, amount of {{receivedAmount}} ₹. towards the following:",
        invoicePrefix: "Invoice:",
        billedAmountLabel: "Billed Amount(₹)",
        payableAmountLabel: "Total Payable Amount(₹)",
        paidAmountLabel: "Paid Amount(₹)",
        paymentModeLabel: "Payment Mode:",
        forClinicText: "For, Visual Eyez India: RE-Vision Optometry",
        signatoryLabel: "AUTHORIZED SIGNATORY",
        operatorLabel: "OPERATOR NAME:",
      },
      sampleValues: {
        patientName: "Mr. Rahul Pravin Sharma",
        age: "26 Day",
        gender: "F",
        uhid: "2741",
        doctorName: "Consulting Doctor",
        address: "Lal Darwaja, Surat, Gujarat, India",
        receiptNo: "A-40",
        invoiceNo: "J-109",
        receivedAmount: "100",
        date: "02/12/2026",
        time: "21:09:47",
        department: "OPD",
        paymentMode: "CASH",
        amountInWords: "₹THREE HUNDRED FORTY FIVE ONLY",
        operatorName: "Dr. John Snow",
      },
    },
  },
  thermal_print: {
    templateType: "thermal_print",
    title: "Thermal Print (80mm)",
    pageSize: "3in",
    marginTop: "0.1",
    marginBottom: "0.1",
    marginLeft: "0.1",
    marginRight: "0.1",
    columnType: "single",
    columnWidth: 100,
    fontSize: 10,
    lineSpacing: 2,
    fontFamily: "Arial",
    displayHeader: true,
    displayFooter: true,
    includeLogo: false,
    displayDoctorDetails: true,
    displaySignature: false,
    patientKinSignature: false,
    displayBarcode: false,
    displayDateTime: true,
    displayVitals: false,
    displayPatientDetailsInColumns: false,
    headerHeight: "0.75",
    headerImageUrl: null,
    footerImageUrl: null,
    footerText: "",
    billHeader: "OPD BILL",
    receiptHeader: "OPD RECEIPT",
    depositHeader: "OPD DEPOSIT",
    refundHeader: "OPD REFUND",
    displayOperatorName: true,
    displayHsnCode: false,
    displayGstNumber: false,
    hsnCodeLabel: "HSN",
    printOrder: ["header", "patientSummary", "items", "totals", "amountWords", "operator"],
    visibleFields: {
      ...BASE_VISIBLE_FIELDS,
      doctorName: true,
      billNumber: true,
      billAmount: true,
    },
    customConfig: {
      ...BASE_CUSTOM_CONFIG,
      displayVaccineStatus: false,
      editableTexts: {
        documentBannerTitle: "OPD BILL",
        billedAmountLabel: "Billed Amount(₹)",
        totalDiscountLabel: "Total Discount(₹)",
        totalTaxLabel: "Total Tax(₹)",
        payableAmountLabel: "Total Payable Amount(₹)",
        paidAmountLabel: "Paid Amount(₹)",
        netPayableLabel: "Net Payable(₹)",
        operatorLabel: "OPERATOR NAME:",
      },
      sampleValues: {
        patientName: "MR. RAHUL PRAVIN SHARMA",
        age: "26 Day",
        gender: "F",
        uhid: "2741",
        doctorName: "Consulting Doctor",
        date: "02/12/2026",
        department: "OPD",
        billNo: "A-35",
        totalDiscount: "100.00",
        totalTax: "100.00",
        paidAmount: "45.00",
        netPayable: "300.00",
        amountInWords: "(₹) THREE HUNDRED FORTY FIVE ONLY",
        operatorName: "Dr. John Snow",
      },
    },
  },
};

/**
 * Normalizes either a Drizzle PrintSettingsEntity (*Json fields) or a DefaultPrintConfig
 * into a unified DefaultPrintConfig merged with factory defaults.
 */
export function normalizePrintConfig(
  templateType: PrintTemplateType,
  raw?: Partial<PrintSettingsConfig> & {
    printOrderJson?: string[] | null;
    visibleFieldsJson?: Record<string, boolean> | null;
    customConfigJson?: Record<string, unknown> | null;
  }
): DefaultPrintConfig {
  const base = DEFAULT_PRINT_CONFIGS[templateType] || DEFAULT_PRINT_CONFIGS.opd_treatment;
  if (!raw) {
    return JSON.parse(JSON.stringify(base)) as DefaultPrintConfig;
  }

  const rawPrintOrder = raw.printOrder ?? raw.printOrderJson;
  const rawVisibleFields = raw.visibleFields ?? raw.visibleFieldsJson;
  const rawCustom = (raw.customConfig ?? raw.customConfigJson) as PrintTemplateCustomConfig | undefined;

  return {
    ...base,
    ...raw,
    templateType,
    pageSize: (raw.pageSize as "A4" | "A5" | "3in") || base.pageSize,
    columnType: (raw.columnType as "single" | "double") || base.columnType,
    headerImageUrl: resolveTemplateLogoUrl(templateType, raw.headerImageUrl ?? base.headerImageUrl),
    footerImageUrl: raw.footerImageUrl !== undefined ? raw.footerImageUrl : base.footerImageUrl,
    printOrder: (() => {
      const saved =
        Array.isArray(rawPrintOrder) && rawPrintOrder.length > 0
          ? rawPrintOrder
          : base.printOrder;
      if (templateType === "opd_treatment" && !saved.includes("clinicalFindings")) {
        return [...saved, "clinicalFindings"];
      }
      return saved;
    })(),
    visibleFields: {
      ...base.visibleFields,
      ...(rawVisibleFields || {}),
    },
    customConfig: {
      ...base.customConfig,
      ...(rawCustom || {}),
      editableTexts: {
        ...(base.customConfig.editableTexts || {}),
        ...(rawCustom?.editableTexts || {}),
      },
      sampleValues: {
        ...(base.customConfig.sampleValues || {}),
        ...(rawCustom?.sampleValues || {}),
      },
    },
  };
}
