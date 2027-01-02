"use client";

import * as React from "react";
import type { PrintSettingsConfig, PrintTemplateType } from "@/db/schema/print-settings";
import type { PrintTemplateCustomConfig } from "@/lib/print-defaults";
import {
  DEFAULT_PRINT_CONFIGS,
  VISUAL_EYEZ_LOGO_URL,
  normalizePrintConfig,
  resolveTemplateLogoUrl,
} from "@/lib/print-defaults";
import { EditableSampleVar, EditableText } from "@/components/print/InlineEditable";
import { amountInWordsINR } from "@/utils/formatting";
import { cn } from "@/lib/utils";

export interface MockPrintData {
  clinicName?: string;
  clinicTagline?: string;
  clinicAddress?: string;
  clinicPhone?: string;
  clinicEmail?: string;
  doctorName?: string;
  doctorDegree?: string;
  doctorSpecialty?: string;
  doctorRegNo?: string;
  uhid?: string;
  patientName?: string;
  age?: number | string;
  gender?: string;
  dob?: string;
  phone?: string;
  address?: string;
  bloodGroup?: string;
  guardianName?: string;
  kinRelation?: string;
  kinPhone?: string;
  referredBy?: string;
  payerName?: string;
  payerType?: string;
  tokenNo?: string;
  date?: string;
  time?: string;
  billNo?: string;
  receiptNo?: string;
  invoiceNo?: string;
  ipdNo?: string;
  bedNo?: string;
  ward?: string;
  operatorName?: string;
  vitals?: {
    bp?: string;
    pulse?: string;
    spo2?: string;
    temp?: string;
    weight?: string;
    height?: string;
    respRate?: string;
  };
  complaints?: string[];
  diagnosis?: string;
  medicines?: Array<{
    name: string;
    type?: string;
    dosage?: string;
    frequency?: string;
    timing?: string;
    duration?: string;
    instructions?: string;
    quantity?: string;
  }>;
  investigations?: string[];
  advice?: string[];
  followUp?: string;
  billingItems?: Array<{
    srNo: number;
    description: string;
    hsn: string;
    qty: number;
    rate: number;
    discount: number;
    gstRate?: number;
    taxable?: number;
    tax?: number;
    amount: number;
  }>;
  paidAmount?: number;
  balanceDue?: number;
  paymentStatus?: string;
  paymentMode?: string;
  invoiceNotes?: string;
  paymentTransactions?: Array<{
    receiptNumber: string;
    amount: number;
    paymentMode: string;
    transactionReference?: string | null;
    paymentTimestamp: string;
  }>;
  vaccines?: Array<{
    date: string;
    name: string;
    status: string;
    ageGroup?: string;
    brand?: string;
    givenReason?: string;
    givenDate?: string;
    dueDate?: string;
  }>;
  labOrders?: Array<{
    srNo: number;
    reportType: string;
    report: string;
    note: string;
    price: number;
  }>;
  allergies?: string[];
  therapies?: Array<{
    therapyName: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }>;
  workupSummary?: string;
  causeLabel?: string;
  clinicalFindings?: Array<{ label: string; value: string }>;
  workupForms?: PrintableWorkupForm[];
  billingEntity?: {
    name: string;
    legalName?: string | null;
    logoUrl?: string | null;
    gstin?: string | null;
    stateCode?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    bannerTitle?: string | null;
    isGstEnabled?: boolean;
  };
}

const SAMPLE_CLINIC_NAME = "Visual Eyez India: RE-Vision Optometry";
const SAMPLE_CLINIC_PHONE = "9205240505";

export interface PrintableWorkupSectionItem {
  id: string;
  label: string;
  value: string;
}

export interface PrintableWorkupSection {
  id: string;
  title: string;
  kind: "table" | "kv" | "text";
  columns?: string[];
  rows?: string[][];
  items?: PrintableWorkupSectionItem[];
  text?: string;
  badges?: string[];
}

export interface PrintableWorkupForm {
  reason: string;
  title: string;
  shortLabel: string;
  summary?: string;
  findings: Array<{ label: string; value: string }>;
  sections?: PrintableWorkupSection[];
  complaints?: string[];
  diagnosis?: string;
  advice?: string[];
  investigations?: string[];
  therapies?: Array<{
    therapyName: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }>;
  followUp?: string;
}

export const DEFAULT_MOCK_PRINT_DATA: MockPrintData = {
  clinicName: SAMPLE_CLINIC_NAME,
  clinicTagline: "Complete Vision & Eye Care Solutions",
  clinicAddress: "Complete Vision & Eye Care Solutions, Noida, Uttar Pradesh, India",
  clinicPhone: "9205240505",
  clinicEmail: "care@visualeyez.in",
  doctorName: "Dr. John Snow",
  doctorDegree: "MBBS",
  doctorSpecialty: "Consultant Optometry & Ophthalmology",
  doctorRegNo: "MBBSS-00000",
  uhid: "CA-12",
  patientName: "PIHA A A",
  age: "26 DAY",
  gender: "F",
  phone: "9856478521",
  address: "Lal Darwaja, Surat, Gujarat, India",
  date: "02/12/2026",
  time: "21:10:37",
  billNo: "A-35",
  receiptNo: "A-40",
  invoiceNo: "J-109",
  ipdNo: "IPD-123456",
  bedNo: "General/B-1",
  ward: "General Ward",
  operatorName: "Dr. John Snow",
  vitals: {
    bp: "120 / 80 Sitting",
    pulse: "52",
    spo2: "99% on RA",
    temp: "96 Axillary (Armpit)",
    weight: "50 kg",
    height: "174 cm",
    respRate: "52",
  },
  complaints: ["Bodyache (Body Pain)", "Common Cold", "Fever"],
  diagnosis: "Aerophobia | Angioneurotic edema",
  medicines: [
    {
      name: "TAB.Cyproheptadine",
      type: "Tablet",
      dosage: "1-0-0",
      frequency: "1-0-0",
      duration: "",
      instructions: "",
      quantity: "2",
    },
    {
      name: "SYP.Dabur active antacid",
      type: "Syrup",
      dosage: "3-1-1",
      frequency: "3-1-1",
      duration: "2 Month",
      instructions: "2 Month",
      quantity: "---",
    },
  ],
  investigations: [
    "VITAMIN B-12: Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
  ],
  advice: [
    "Follow 20-20-20 rule: Every 20 mins, look at an object 20 feet away for 20 seconds",
  ],
  followUp: "02/12/2026",
  billingItems: [
    { srNo: 1, description: "Consultation charges", hsn: "999312", qty: 1, rate: 100.0, discount: 0, tax: 0, amount: 100.0 },
    { srNo: 2, description: "Other fees", hsn: "999315", qty: 1, rate: 200.0, discount: 5, tax: 0, amount: 195.0 },
    { srNo: 3, description: "Administration fees", hsn: "999315", qty: 1, rate: 50.0, discount: 0, tax: 0, amount: 50.0 },
  ],
  vaccines: [
    { date: "15/01/2024", name: "Brand A (BCG)", status: "Given", ageGroup: "Birth", brand: "-", givenReason: "Given By Other", givenDate: "02/12/2026", dueDate: "-" },
    { date: "15/01/2024", name: "OPV", status: "Given", ageGroup: "10 Years+", brand: "-", givenReason: "-", givenDate: "-", dueDate: "-" },
    { date: "20/02/2024", name: "Brand B (DPT)", status: "Due", ageGroup: "6 Months", brand: "-", givenReason: "-", givenDate: "-", dueDate: "02/12/2026" },
    { date: "20/03/2024", name: "HIB 2", status: "Due", ageGroup: "10 Weeks", brand: "-", givenReason: "-", givenDate: "-", dueDate: "02/12/2026" },
  ],
  labOrders: [
    { srNo: 1, reportType: "XRAY", report: "MANDBLE (AP)", note: "---", price: 130.0 },
    { srNo: 2, reportType: "XRAY", report: "ABDOMEN", note: "---", price: 100.0 },
    { srNo: 3, reportType: "XRAY", report: "KNEE JOINT (AP)", note: "---", price: 900.0 },
  ],
};

export interface PrintoutEngineProps {
  templateType: PrintTemplateType;
  config: Partial<PrintSettingsConfig>;
  data?: Partial<MockPrintData>;
  zoom?: number;
  id?: string;
  className?: string;
  editable?: boolean;
  showVariables?: boolean;
  activePage?: number | "all";
  onEditableTextChange?: (key: string, value: string) => void;
  onSampleValueChange?: (key: string, value: string) => void;
  onFieldFocus?: (target: { kind: "text" | "sample"; key: string }) => void;
}

export function PrintoutEngine({
  templateType,
  config: rawConfig,
  data = {},
  zoom = 1,
  id = "printout-paper",
  className,
  editable = false,
  showVariables = false,
  activePage = "all",
  onEditableTextChange,
  onSampleValueChange,
  onFieldFocus,
}: PrintoutEngineProps) {
  const config = normalizePrintConfig(templateType, rawConfig);
  const custom: PrintTemplateCustomConfig = config.customConfig || {};
  const texts = custom.editableTexts || {};
  const samples = custom.sampleValues || {};
  const vf = config.visibleFields || {};

  const hasCustomData = Object.keys(data).length > 0;
  const mergedData: MockPrintData = hasCustomData
    ? { ...data }
    : { ...DEFAULT_MOCK_PRINT_DATA, ...data };

  // Helper to read editable text with fallback
  const t = (key: string, fallback: string): string => {
    return texts[key] !== undefined ? texts[key] : fallback;
  };

  // Helper to read sample variable value (prefers explicit runtime data when passed from modals)
  const s = (key: string, fallback: string): string => {
    if (hasCustomData) {
      const runtimeVal = (data as Record<string, unknown>)[key];
      if (runtimeVal !== undefined && runtimeVal !== null) {
        return String(runtimeVal);
      }
      return "";
    }
    return samples[key] !== undefined ? samples[key] : fallback;
  };

  // Clinic / Billing Entity identity: when printing real records, prefer active billing entity
  // snapshot first, then runtime clinic data, and never fall back to dummy clinic branding.
  const activeEntity = mergedData.billingEntity;
  const clinicNameValue = hasCustomData
    ? activeEntity?.name ||
      mergedData.clinicName ||
      (texts.clinicName && texts.clinicName !== SAMPLE_CLINIC_NAME ? texts.clinicName : "")
    : t("clinicName", activeEntity?.name || mergedData.clinicName || SAMPLE_CLINIC_NAME);
  const clinicAddressValue = hasCustomData
    ? activeEntity?.address || mergedData.clinicAddress || ""
    : t("clinicAddress", activeEntity?.address || mergedData.clinicAddress || "");
  const clinicPhoneValue = hasCustomData
    ? activeEntity?.phone ||
      mergedData.clinicPhone ||
      (texts.clinicPhone && texts.clinicPhone !== SAMPLE_CLINIC_PHONE ? texts.clinicPhone : "")
    : t("clinicPhone", activeEntity?.phone || mergedData.clinicPhone || SAMPLE_CLINIC_PHONE);
  const activeLogoSrc =
    resolveTemplateLogoUrl(templateType, config.headerImageUrl, activeEntity?.logoUrl) ||
    VISUAL_EYEZ_LOGO_URL;
  const activeGstin = activeEntity?.isGstEnabled ? activeEntity.gstin || null : null;

  const marginTop = config.marginTop ? `${config.marginTop}in` : "0.25in";
  const marginBottom = config.marginBottom ? `${config.marginBottom}in` : "0.25in";
  const marginLeft = config.marginLeft ? `${config.marginLeft}in` : "0.25in";
  const marginRight = config.marginRight ? `${config.marginRight}in` : "0.25in";

  const fontSize = config.fontSize || 11;
  const lineSpacing = config.lineSpacing !== undefined ? config.lineSpacing : 3;
  const fontFamily = config.fontFamily || "Calibri";
  const pageSize = config.pageSize || "A4";
  const columnType = config.columnType || "single";
  const columnWidth = Math.min(Math.max(config.columnWidth || 50, 10), 90);

  const isThermal = templateType === "thermal_print" || pageSize === "3in";
  const isDouble = columnType === "double" && !isThermal;

  const billingItems =
    mergedData.billingItems || (hasCustomData ? [] : DEFAULT_MOCK_PRINT_DATA.billingItems!);
  const grossTotal = billingItems.reduce((acc, it) => acc + it.rate * it.qty, 0);
  const discountTotal = billingItems.reduce((acc, it) => acc + (it.discount || 0), 0);
  const taxableTotal = billingItems.reduce(
    (acc, it) => acc + (it.taxable ?? Math.max(0, it.rate * it.qty - (it.discount || 0))),
    0
  );
  const taxTotal = billingItems.reduce((acc, it) => acc + (it.tax || 0), 0);
  const netTotal = billingItems.reduce((acc, it) => acc + it.amount, 0);
  const resolvedPaidAmount =
    mergedData.paidAmount !== undefined
      ? mergedData.paidAmount
      : hasCustomData
      ? netTotal
      : netTotal;
  const resolvedBalanceDue =
    mergedData.balanceDue !== undefined
      ? mergedData.balanceDue
      : Math.max(0, netTotal - resolvedPaidAmount);
  const resolvedPaymentStatus =
    mergedData.paymentStatus ||
    (resolvedBalanceDue <= 0 ? "paid" : resolvedPaidAmount > 0 ? "partially_paid" : "pending");
  const paymentTransactions = mergedData.paymentTransactions || [];

  const rawLabOrders =
    mergedData.labOrders ||
    (hasCustomData
      ? (mergedData.investigations || [])
          .filter(Boolean)
          .map((inv, idx) => ({
            srNo: idx + 1,
            reportType: "Investigation",
            report: inv,
            note: "—",
            price: 0,
          }))
      : DEFAULT_MOCK_PRINT_DATA.labOrders!);
  const labOrders = rawLabOrders;
  const labTotalPrice = labOrders.reduce((acc, it) => acc + it.price, 0);

  const pageDimensionStyle: React.CSSProperties = isThermal
    ? {
        width: "78mm",
        minHeight: "130mm",
        height: "auto",
        boxSizing: "border-box",
        padding: `${marginTop} ${marginRight} ${marginBottom} ${marginLeft}`,
        fontSize: `${fontSize}pt`,
        lineHeight: `${fontSize + lineSpacing}pt`,
        fontFamily,
      }
    : pageSize === "A5"
    ? {
        width: "148mm",
        minHeight: "210mm",
        height: "auto",
        boxSizing: "border-box",
        padding: `${marginTop} ${marginRight} ${marginBottom} ${marginLeft}`,
        fontSize: `${fontSize}pt`,
        lineHeight: `${fontSize + lineSpacing}pt`,
        fontFamily,
      }
    : {
        width: "210mm",
        minHeight: "297mm",
        height: "auto",
        boxSizing: "border-box",
        padding: `${marginTop} ${marginRight} ${marginBottom} ${marginLeft}`,
        fontSize: `${fontSize}pt`,
        lineHeight: `${fontSize + lineSpacing}pt`,
        fontFamily,
      };

  const paperFrameClass = cn(
    "bg-white text-slate-900 border border-slate-300 shadow-xl relative select-text h-auto self-start shrink-0 print:border-none print:shadow-none print:m-0 flex flex-col justify-between",
    custom.displayPageBorder && "ring-1 ring-inset ring-slate-800 border-slate-800",
    isThermal
      ? "print:w-[78mm] print:max-w-[78mm] print:mx-auto"
      : "print:w-full print:max-w-none print:min-h-0",
    className
  );

  // Interpolation map for template strings containing {{var}}
  const varMap: Record<string, string> = {
    patientName: s("patientName", mergedData.patientName || "PIHA A A"),
    firstName: s("firstName", "PIHA"),
    middleName: s("middleName", "A"),
    lastName: s("lastName", "A"),
    title: s("title", "MS."),
    age: s("age", String(mergedData.age || "26 DAY")),
    gender: s("gender", mergedData.gender || "F"),
    dob: s("dob", "02/12/2026"),
    uhid: s("uhid", mergedData.uhid || "CA-12"),
    mobileNumber: s("phone", mergedData.phone || "9856478521"),
    guardianName: s("guardianName", "Kamlesh Bhai"),
    kinRelation: s("kinRelation", "Father"),
    kinPhone: s("kinPhone", "8888888888"),
    bloodGroup: s("bloodGroup", "A+"),
    abhaNumber: s("abhaNumber", "91-4582-9012-3314"),
    abhaAddress: s("abhaAddress", "piha.a@abdm"),
    address: s("address", mergedData.address || "Lal Darwaja, Surat, Gujarat, India"),
    city: s("city", "Surat"),
    weight: s("weight", mergedData.vitals?.weight || "50 kg"),
    appointmentNo: s("appointmentNo", "APT-1042"),
    tokenNo: s("tokenNo", "TKN-012"),
    date: s("date", mergedData.date || "02/12/2026"),
    time: s("time", mergedData.time || "21:10:37"),
    department: s("department", "OPD"),
    referredBy: s("referredBy", "Dr. Dhiren Patel"),
    shelterId: s("shelterId", "w-1"),
    ipdNo: s("ipdNo", mergedData.ipdNo || "IPD-123456"),
    ward: s("ward", mergedData.ward || "General Ward"),
    bedNo: s("bedNo", mergedData.bedNo || "General/B-1"),
    doctorName: hasCustomData ? (mergedData.doctorName || "") : s("doctorName", mergedData.doctorName || "Dr. John Snow"),
    doctorDegree: hasCustomData ? (mergedData.doctorDegree || "") : s("doctorDegree", mergedData.doctorDegree || "MBBS"),
    doctorSpeciality: hasCustomData ? (mergedData.doctorSpecialty || "") : s("doctorSpecialty", mergedData.doctorSpecialty || "Consultant"),
    regNo: hasCustomData ? (mergedData.doctorRegNo || "") : s("doctorRegNo", mergedData.doctorRegNo || "MBBSS-00000"),
    payerName: s("payerName", "Healthray"),
    insurance: s("insurance", "Reliance Health Insurance"),
    billNumber: s("billNo", mergedData.billNo || "A-35"),
    billAmount: s("billAmount", netTotal.toFixed(2)),
    receiptNo: s("receiptNo", mergedData.receiptNo || "A-40"),
    invoiceNo: s("invoiceNo", mergedData.invoiceNo || "J-109"),
    receivedAmount: s("receivedAmount", "100"),
    followUpDate: s("followUpDate", mergedData.followUp || "02/12/2026"),
    followUpTime: s("followUpTime", ""),
    followUpDoctor: hasCustomData ? (mergedData.doctorName || "") : s("followUpDoctor", "Dr. John Snow"),
    operatorName: hasCustomData ? (mergedData.operatorName || "") : s("operatorName", mergedData.operatorName || "Dr. John Snow"),
    clinicName: clinicNameValue,
    clinicAddress: clinicAddressValue,
    clinicPhone: clinicPhoneValue,
  };

  // Shared Standard Header (used by most A4/A5 clinical & billing templates)
  const renderStandardHeader = (opts?: {
    showPinLine?: boolean;
    forceDoctorRight?: boolean;
    hideClinicNameWithLogo?: boolean;
    hideClinicPhone?: boolean;
  }) => {
    if (custom.reserveHeaderSpace) {
      return (
        <div
          style={{ height: `${parseFloat(config.headerHeight || "1.25")}in` }}
          className="border-b border-dashed border-slate-200 mb-3 flex items-center justify-center text-[8pt] text-slate-400"
        >
          {editable ? "Reserved Pre-Printed Header Space" : ""}
        </div>
      );
    }
    if (config.displayHeader === false) return null;

    const showDoctorRight = opts?.forceDoctorRight ?? config.displayDoctorDetails;
    const hasHeaderLogo = config.includeLogo !== false && Boolean(activeLogoSrc);
    const showClinicNameHeading = !(opts?.hideClinicNameWithLogo && hasHeaderLogo);

    return (
      <header className="pb-2.5 mb-2.5 border-b border-slate-400">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {hasHeaderLogo && (
              <img
                src={activeLogoSrc}
                alt={clinicNameValue || "Clinic Logo"}
                style={{ height: `${Math.round(parseFloat(config.headerHeight || "1.25") * 44)}px` }}
                className="object-contain shrink-0"
              />
            )}
            <div className="space-y-0.5">
              {showClinicNameHeading && (
                <div className="font-bold text-[13.5pt] leading-tight text-slate-950">
                  <EditableText
                    textKey="clinicName"
                    value={clinicNameValue}
                    editable={editable}
                    onChange={onEditableTextChange}
                    onFocusField={onFieldFocus}
                  />
                </div>
              )}
              <div className="text-[8.5pt] font-semibold text-slate-700 leading-snug max-w-md">
                <EditableText
                  textKey="clinicAddress"
                  value={clinicAddressValue}
                  editable={editable}
                  onChange={onEditableTextChange}
                  onFocusField={onFieldFocus}
                />
              </div>
              {!opts?.hideClinicPhone &&
                (opts?.showPinLine && !hasCustomData ? (
                  <div className="text-[8.5pt] font-bold text-slate-800">
                    <EditableText
                      textKey="clinicContactLine"
                      value={t("clinicContactLine", "PIN: 201301 | CONTACT NO: 9205240505")}
                      editable={editable}
                      onChange={onEditableTextChange}
                      onFocusField={onFieldFocus}
                    />
                  </div>
                ) : (
                  clinicPhoneValue && (
                    <div className="text-[8.5pt] font-bold text-slate-800">
                      <EditableText
                        textKey="clinicPhone"
                        value={clinicPhoneValue}
                        editable={editable}
                        onChange={onEditableTextChange}
                        onFocusField={onFieldFocus}
                      />
                    </div>
                  )
                ))}
              {activeGstin && (
                <div className="text-[8pt] font-mono font-bold text-slate-900">
                  GSTIN: {activeGstin}
                </div>
              )}
            </div>
          </div>

          {showDoctorRight && (!hasCustomData || Boolean(mergedData.doctorName || mergedData.doctorDegree || mergedData.doctorRegNo)) && (
            <div className="text-right text-[8.5pt] leading-snug shrink-0">
              {(!hasCustomData || Boolean(mergedData.doctorName)) && (
                <div className="font-bold text-slate-900">
                  <EditableSampleVar
                    sampleKey="doctorName"
                    variableToken="{{doctorName}}"
                    value={s("doctorName", mergedData.doctorName || "Dr. John Snow")}
                    editable={editable}
                    showVariables={showVariables}
                    onChange={onSampleValueChange}
                    onFocusField={onFieldFocus}
                  />
                </div>
              )}
              {(!hasCustomData || Boolean(mergedData.doctorDegree)) && (
                <div className="font-semibold text-slate-800">
                  <EditableSampleVar
                    sampleKey="doctorDegree"
                    variableToken="{{doctorDegree}}"
                    value={s("doctorDegree", mergedData.doctorDegree || "MBBS")}
                    editable={editable}
                    showVariables={showVariables}
                    onChange={onSampleValueChange}
                    onFocusField={onFieldFocus}
                  />
                </div>
              )}
              {(!hasCustomData || Boolean(mergedData.doctorRegNo)) && (
                <div className="font-semibold text-slate-700">
                  Reg. No. :{" "}
                  <EditableSampleVar
                    sampleKey="doctorRegNo"
                    variableToken="{{regNo}}"
                    value={s("doctorRegNo", mergedData.doctorRegNo || "MBBSS-00000")}
                    editable={editable}
                    showVariables={showVariables}
                    onChange={onSampleValueChange}
                    onFocusField={onFieldFocus}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </header>
    );
  };

  // Build selected patient display details for OPD Treatment / IPD Treatment / Assessment / Lab Order
  const renderPatientSummaryHeader = (defaultUhid: string, defaultTime: string) => {
    const showName = vf.firstName !== false || vf.middleName !== false || vf.lastName !== false || vf.patientName !== false;
    return (
      <section className="mb-2.5 pb-1.5 border-b border-slate-300 text-[8.5pt]">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-slate-700">
            <span className="font-bold text-[9.5pt] text-slate-950">
              {vf.title && (
                <span className="mr-1">
                  <EditableSampleVar
                    sampleKey="title"
                    variableToken="{{title}}"
                    value={s("title", "MS.")}
                    editable={editable}
                    showVariables={showVariables}
                    onChange={onSampleValueChange}
                    onFocusField={onFieldFocus}
                  />
                </span>
              )}
              {showName && (
                <EditableSampleVar
                  sampleKey="patientName"
                  variableToken="{{patientName}}"
                  value={s("patientName", mergedData.patientName || "PIHA A A")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              )}
              {(vf.age !== false || vf.gender !== false) && (
                <span className="ml-1 font-semibold text-[8.5pt] text-slate-800">
                  (
                  {vf.age !== false && (
                    <EditableSampleVar
                      sampleKey="age"
                      variableToken="{{age}}"
                      value={s("age", String(mergedData.age || "26 DAY"))}
                      editable={editable}
                      showVariables={showVariables}
                      onChange={onSampleValueChange}
                      onFocusField={onFieldFocus}
                    />
                  )}
                  {vf.age !== false && vf.gender !== false && " / "}
                  {vf.gender !== false && (
                    <EditableSampleVar
                      sampleKey="gender"
                      variableToken="{{gender}}"
                      value={s("gender", mergedData.gender || "F")}
                      editable={editable}
                      showVariables={showVariables}
                      onChange={onSampleValueChange}
                      onFocusField={onFieldFocus}
                    />
                  )}
                  )
                </span>
              )}
            </span>

            {vf.uhid !== false && (
              <span>
                | MRD:{" "}
                <EditableSampleVar
                  sampleKey="uhid"
                  variableToken="{{uhid}}"
                  value={s("uhid", defaultUhid)}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </span>
            )}
            {vf.phone !== false && (
              <>
                <span>|</span>
                <EditableSampleVar
                  sampleKey="phone"
                  variableToken="{{mobileNumber}}"
                  value={s("phone", mergedData.phone || "9856478521")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </>
            )}
            {(vf.dob !== false || custom.displayAppointmentDate) && (
              <>
                <span>|</span>
                <EditableSampleVar
                  sampleKey="date"
                  variableToken="{{date}}"
                  value={s("date", mergedData.date || "02/12/2026")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </>
            )}
            {vf.abhaNumber && (
              <>
                <span>| ABHA:</span>
                <EditableSampleVar
                  sampleKey="abhaNumber"
                  variableToken="{{abhaNumber}}"
                  value={s("abhaNumber", "91-4582-9012-3314")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </>
            )}
            {vf.abhaAddress && (
              <>
                <span>|</span>
                <EditableSampleVar
                  sampleKey="abhaAddress"
                  variableToken="{{abhaAddress}}"
                  value={s("abhaAddress", "piha.a@abdm")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </>
            )}
            {vf.tokenNo && (
              <>
                <span>| Token:</span>
                <EditableSampleVar
                  sampleKey="tokenNo"
                  variableToken="{{tokenNo}}"
                  value={s("tokenNo", "TKN-012")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </>
            )}
            {vf.appointmentNo && (
              <>
                <span>| Appt:</span>
                <EditableSampleVar
                  sampleKey="appointmentNo"
                  variableToken="{{appointmentNo}}"
                  value={s("appointmentNo", "APT-1042")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </>
            )}
            {vf.weight && templateType === "opd_treatment" && (
              <>
                <span>| Wt:</span>
                <EditableSampleVar
                  sampleKey="weight"
                  variableToken="{{weight}}"
                  value={s("weight", "50 kg")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </>
            )}
          </div>

          {custom.displayAppointmentTime !== false && config.displayDateTime !== false && (
            <div className="font-bold text-[9pt] text-slate-900 shrink-0">
              <EditableSampleVar
                sampleKey="time"
                variableToken="{{time}}"
                value={s("time", defaultTime)}
                editable={editable}
                showVariables={showVariables}
                onChange={onSampleValueChange}
                onFocusField={onFieldFocus}
              />
            </div>
          )}
        </div>

        {/* Extra optional grid when Display Patient Detail in Columns is checked */}
        {config.displayPatientDetailsInColumns && templateType === "opd_treatment" && (
          <div className="grid grid-cols-3 gap-x-4 gap-y-1 pt-1 text-[8pt] text-slate-700 border-t border-slate-200 mt-1">
            {vf.guardianName && (
              <div><span className="text-slate-500">Guardian: </span>{s("guardianName", "Kamlesh Bhai")}</div>
            )}
            {vf.address && (
              <div><span className="text-slate-500">Address: </span>{s("address", "Lal Darwaja, Surat")}</div>
            )}
            {vf.city && (
              <div><span className="text-slate-500">City: </span>{s("city", "Surat")}</div>
            )}
            {vf.referredBy && (
              <div><span className="text-slate-500">Referred By: </span>{s("referredBy", "Dr. Dhiren Patel")}</div>
            )}
            {vf.payerName && (
              <div><span className="text-slate-500">Payer: </span>{s("payerName", "Healthray")}</div>
            )}
            {vf.insurance && (
              <div><span className="text-slate-500">Insurance: </span>{s("insurance", "Reliance Health")}</div>
            )}
          </div>
        )}
      </section>
    );
  };

  // Multi-branch footer for OPD Treatment
  const renderOpdTreatmentFooter = () => {
    if (config.displayFooter === false) return null;
    const footerHeightIn = parseFloat(custom.footerImageHeight || "1.25");
    return (
      <footer className="mt-6 pt-3 page-break-inside-avoid">
        {config.displaySignature !== false && (
          <div className="flex justify-end mb-3">
            <div className="w-52 text-center pt-1">
              <div className="h-11" aria-hidden="true" />
              <div className="border-t border-slate-500 pt-1">
                <div className="font-bold text-[9pt] text-slate-900">
                  <EditableText
                    textKey="signatoryName"
                    value={
                      hasCustomData
                        ? mergedData.doctorName || "Consulting Doctor"
                        : t("signatoryName", "Dr. Varun Raman")
                    }
                    editable={editable}
                    onChange={onEditableTextChange}
                    onFocusField={onFieldFocus}
                  />
                </div>
                <div className="text-[7.5pt] font-medium uppercase tracking-wider text-slate-600">
                  <EditableText
                    textKey="signatorySubLabel"
                    value={t("signatorySubLabel", "Doctor Signature")}
                    editable={editable}
                    onChange={onEditableTextChange}
                    onFocusField={onFieldFocus}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
        {config.footerImageUrl !== null && (
          <div className="border-t border-slate-300 pt-2">
            <img
              src={config.footerImageUrl || "/assets/print/clinic-footer-branches.svg"}
              alt="Clinic Footer Branches"
              style={{ maxHeight: `${Math.round(footerHeightIn * 76)}px` }}
              className="w-full object-contain"
            />
          </div>
        )}
        {config.footerText && !config.footerImageUrl && (
          <p className="text-right text-[7.5pt] text-slate-600 italic border-t border-slate-300 pt-2">
            {config.footerText}
          </p>
        )}
      </footer>
    );
  };

  // ============================================================================
  // TEMPLATE 1: OPD TREATMENT (PDF 6 & Screenshots 1-4)
  // ============================================================================
  const renderOpdTreatment = () => {
    const vaccineList =
      mergedData.vaccines || (hasCustomData ? [] : DEFAULT_MOCK_PRINT_DATA.vaccines!);
    const medicineList =
      mergedData.medicines || (hasCustomData ? [] : DEFAULT_MOCK_PRINT_DATA.medicines!);
    const complaintsText = hasCustomData
      ? (mergedData.complaints || []).filter(Boolean).join(" | ")
      : s("complaints", (mergedData.complaints || []).join(" | "));
    const diagnosisText = hasCustomData
      ? mergedData.diagnosis || ""
      : s("diagnosis", mergedData.diagnosis || "");
    const investigationText = hasCustomData
      ? (mergedData.investigations || []).filter(Boolean).join(" | ")
      : s("investigationLine", (mergedData.investigations || []).join(" | "));
    const systematicExamText = s(
      "systematicExam",
      hasCustomData ? "" : "Chest auscultation - AEBE | Abdomen Inspection shape - Obese"
    );
    const generalExamText = s(
      "generalExam",
      hasCustomData
        ? ""
        : "Joint - Muscular wasting above joint | Nasal septum - Deviation | Skin eruption - Papules"
    );

    const therapyList = mergedData.therapies || [];
    const adviceList = (mergedData.advice || []).filter((a) => Boolean(a && a.trim()));
    const allergyList = (mergedData.allergies || []).filter((a) => Boolean(a && a.trim()));
    const findingsList = (mergedData.clinicalFindings || []).filter(
      (f) => f.label?.trim() && f.value?.trim()
    );
    const workupForms = (mergedData.workupForms || []).filter(
      (wf) => Boolean(wf.summary?.trim()) || wf.findings.length > 0
    );
    const workupText = (mergedData.workupSummary || "").trim();

    const renderStructuredWorkupSections = (
      sections?: PrintableWorkupSection[],
      summary?: string,
      findings?: Array<{ label: string; value: string }>
    ) => {
      if (sections && sections.length > 0) {
        return (
          <div className="space-y-2.5 pt-1">
            {sections.map((sec) => (
              <div key={sec.id} className="space-y-1 page-break-inside-avoid">
                <div className="text-[8pt] font-bold uppercase tracking-wide text-slate-800 border-b border-slate-200 pb-0.5">
                  {sec.title}
                </div>
                {sec.kind === "table" && sec.columns && sec.rows && sec.rows.length > 0 && (
                  <table
                    className={cn(
                      "w-full max-w-full border-collapse border border-slate-300",
                      sec.columns.length >= 7 ? "text-[7.25pt]" : "text-[8pt]"
                    )}
                  >
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-300 text-slate-900">
                        {sec.columns.map((col, idx) => (
                          <th
                            key={idx}
                            className={cn(
                              "border border-slate-300 text-left font-bold break-words",
                              sec.columns!.length >= 7 ? "px-1 py-0.5" : "px-1.5 py-1"
                            )}
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sec.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="border-b border-slate-200 last:border-b-0">
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={cn(
                                "border border-slate-200 align-top break-words",
                                sec.columns!.length >= 7 ? "px-1 py-0.5" : "px-1.5 py-1",
                                cIdx === 0 ? "font-semibold text-slate-900 bg-slate-50/50" : "text-slate-800 tabular-nums"
                              )}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {sec.kind === "kv" && sec.items && sec.items.length > 0 && (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[8pt]">
                    {sec.items.map((item) => (
                      <div
                        key={item.id}
                        className={cn(
                          "leading-snug",
                          item.value.length > 55 && "col-span-2"
                        )}
                      >
                        <span className="font-semibold text-slate-900">{item.label}: </span>
                        <span className="text-slate-800 whitespace-pre-line">{item.value}</span>
                      </div>
                    ))}
                  </div>
                )}
                {sec.kind === "text" && sec.text && (
                  <p className="text-[8pt] text-slate-800 whitespace-pre-line leading-relaxed">
                    {sec.text}
                  </p>
                )}
              </div>
            ))}
          </div>
        );
      }

      return (
        <>
          {summary?.trim() && (
            <p className="text-slate-800 whitespace-pre-line leading-relaxed">
              {summary.trim()}
            </p>
          )}
          {findings && findings.length > 0 && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-0.5">
              {findings.map((f, idx) => (
                <div key={idx} className="text-[8pt]">
                  <span className="font-bold text-slate-900">{f.label}: </span>
                  <span className="text-slate-800">{f.value}</span>
                </div>
              ))}
            </div>
          )}
        </>
      );
    };

    const sectionsMap: Record<string, React.ReactNode> = {
      allergies:
        allergyList.length > 0 && (
          <div
            key="allergies"
            className="rounded border border-rose-300 bg-rose-50/70 px-2.5 py-1.5 text-[8.5pt] text-rose-950"
          >
            <span className="font-bold uppercase tracking-wide text-rose-800 mr-1.5">
              Known Allergies:
            </span>
            <span className="font-semibold">{allergyList.join(" · ")}</span>
          </div>
        ),
      vaccine:
        custom.displayVaccineStatus !== false &&
        vaccineList.length > 0 && (
          <div key="vaccine" className="space-y-1">
            <h3 className="font-bold text-[9.5pt] text-slate-900">
              <EditableText
                textKey="vaccineTitle"
                value={t("vaccineTitle", "Vaccine")}
                editable={editable}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            </h3>
            <table className="w-full text-[8.5pt] border-collapse">
              <thead>
                <tr className="text-left font-bold text-slate-900">
                  <th className="py-0.5 w-24">Date</th>
                  <th className="py-0.5">Vaccine Name</th>
                  <th className="py-0.5 text-right w-20">Status</th>
                </tr>
              </thead>
              <tbody>
                {vaccineList.slice(0, 3).map((v, idx) => (
                  <tr key={idx} className="text-slate-800">
                    <td className="py-0.5">{v.date}</td>
                    <td className={cn("py-0.5", idx !== 1 && "font-bold")}>{v.name}</td>
                    <td className="py-0.5 text-right">{v.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      complaints:
        (!hasCustomData || Boolean(complaintsText.trim())) && (
          <div key="complaints" className="text-[9pt]">
            <span className="font-bold text-slate-950 mr-1.5">
              <EditableText
                textKey="complaintsLabel"
                value={t("complaintsLabel", "Complaints:")}
                editable={editable}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            </span>
            <EditableSampleVar
              sampleKey="complaints"
              variableToken="{{complaints}}"
              value={complaintsText}
              editable={editable}
              showVariables={showVariables}
              onChange={onSampleValueChange}
              onFocusField={onFieldFocus}
            />
          </div>
        ),
      diagnosis:
        (!hasCustomData || Boolean(diagnosisText.trim())) && (
          <div key="diagnosis" className="text-[9pt]">
            <span className="font-bold text-slate-950 mr-1.5">
              <EditableText
                textKey="diagnosisLabel"
                value={t("diagnosisLabel", "Diagnosis:")}
                editable={editable}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            </span>
            <EditableSampleVar
              sampleKey="diagnosis"
              variableToken="{{diagnosis}}"
              value={hasCustomData ? diagnosisText : s("diagnosis", mergedData.diagnosis || "Aerophobia | Angioneurotic edema")}
              editable={editable}
              showVariables={showVariables}
              onChange={onSampleValueChange}
              onFocusField={onFieldFocus}
            />
          </div>
        ),
      clinicalFindings:
        (!hasCustomData ||
          workupForms.length > 0 ||
          findingsList.length > 0 ||
          Boolean(workupText)) && (
          <div key="clinicalFindings" className="space-y-2 text-[8.5pt]">
            {workupForms.length > 0 ? (
              workupForms.map((form) => (
                <div
                  key={form.reason}
                  className="rounded border border-slate-300 bg-white p-2.5 space-y-1.5"
                >
                  <div className="font-bold text-[9.5pt] text-slate-950 border-b border-slate-300 pb-1">
                    {form.title}
                  </div>
                  {renderStructuredWorkupSections(form.sections, form.summary, form.findings)}
                </div>
              ))
            ) : (
              <>
                <div className="font-bold text-[9.5pt] text-slate-950">
                  {mergedData.causeLabel
                    ? `Clinical Workup & Findings (${mergedData.causeLabel})`
                    : "Clinical Workup & Findings"}
                </div>
                {workupText && (
                  <p className="text-slate-800 whitespace-pre-line leading-relaxed">
                    {workupText}
                  </p>
                )}
                {findingsList.length > 0 && (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                    {findingsList.map((f, idx) => (
                      <div key={idx} className="text-[8pt]">
                        <span className="font-bold text-slate-900">{f.label}: </span>
                        <span className="text-slate-800">{f.value}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        ),
      rx:
        (!hasCustomData || medicineList.length > 0) && (
          <div key="rx" className="space-y-1">
            <div className="font-bold text-[9.5pt] text-slate-950">
              <EditableText
                textKey="rxTitle"
                value={t("rxTitle", "Medicines (Rx)")}
                editable={editable}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            </div>
            <table className="w-full border-collapse border border-slate-500 text-[8.5pt]">
              <thead>
                <tr className="border-b border-slate-500 font-bold text-slate-900">
                  <th className="p-1 text-left w-8">No</th>
                  <th className="p-1 text-left">Name</th>
                  <th className="p-1 text-left w-24">Dose</th>
                  <th className="p-1 text-left">Details</th>
                  {custom.displayRxTiming && <th className="p-1 text-left w-24">Timing</th>}
                  {custom.displayMedicineUnit && <th className="p-1 text-left w-16">Unit</th>}
                  <th className="p-1 text-left w-20">Quantity</th>
                </tr>
              </thead>
              <tbody>
                {medicineList.map((m, idx) => (
                  <tr key={idx} className="border-b border-slate-300 last:border-b-0">
                    <td className="p-1">{idx + 1}</td>
                    <td className="p-1">{m.name}</td>
                    <td className="p-1">{[m.dosage, m.frequency].filter(Boolean).join(", ")}</td>
                    <td className="p-1">{[m.duration, m.instructions].filter(Boolean).join(", ")}</td>
                    {custom.displayRxTiming && <td className="p-1">{m.timing || ""}</td>}
                    {custom.displayMedicineUnit && <td className="p-1">{m.type || ""}</td>}
                    <td className="p-1">{m.quantity || "---"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      investigations:
        (!hasCustomData || Boolean(investigationText.trim())) && (
          <div key="investigations" className="space-y-1 text-[9pt]">
            <h4 className="font-bold text-[9.5pt] text-slate-950">
              <EditableText
                textKey="investigationsTitle"
                value={t("investigationsTitle", "Tests & Investigations")}
                editable={editable}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            </h4>
            {hasCustomData ? (
              <ul className="list-disc pl-4 space-y-0.5 text-[8.5pt] text-slate-900">
                {(mergedData.investigations || [])
                  .filter(Boolean)
                  .map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
              </ul>
            ) : (
              <div>
                <EditableSampleVar
                  sampleKey="investigationLine"
                  variableToken="{{investigations}}"
                  value={s("investigationLine", "OCT Macula (OU) | Visual Field / Perimetry (OU)")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </div>
            )}
          </div>
        ),
      followUp:
        (!hasCustomData || Boolean(mergedData.followUp)) && (
          <div key="followUp" className="text-[9pt] pt-1">
            <EditableText
              textKey="followUpTemplate"
              value={t("followUpTemplate", "Your next follow-up is on {{followUpDate}} at {{followUpTime}} with {{followUpDoctor}}.")}
              editable={editable}
              variables={varMap}
              onChange={onEditableTextChange}
              onFocusField={onFieldFocus}
            />
          </div>
        ),
      examination:
        (!hasCustomData || Boolean(systematicExamText.trim()) || Boolean(generalExamText.trim())) && (
          <div key="examination" className="space-y-0.5 text-[9pt] pt-1">
            <h4 className="font-bold text-[9.5pt] text-slate-950">
              <EditableText
                textKey="examinationTitle"
                value={t("examinationTitle", "Examination")}
                editable={editable}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            </h4>
            {(!hasCustomData || Boolean(systematicExamText.trim())) && (
              <div>
                <span className="font-bold">Systematic Examination : </span>
                <EditableSampleVar
                  sampleKey="systematicExam"
                  variableToken="{{systematicExam}}"
                  value={systematicExamText}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </div>
            )}
            {(!hasCustomData || Boolean(generalExamText.trim())) && (
              <div>
                <span className="font-bold">General Examination : </span>
                <EditableSampleVar
                  sampleKey="generalExam"
                  variableToken="{{generalExam}}"
                  value={generalExamText}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </div>
            )}
          </div>
        ),
      therapies:
        therapyList.length > 0 && (
          <div key="therapies" className="space-y-1">
            <div className="font-bold text-[9.5pt] text-slate-950">
              Therapies &amp; Exercises
            </div>
            <table className="w-full border-collapse border border-slate-400 text-[8.5pt]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-400 font-bold text-slate-900">
                  <th className="p-1 text-left w-8">No</th>
                  <th className="p-1 text-left">Therapy / Exercise</th>
                  <th className="p-1 text-left w-24">Frequency</th>
                  <th className="p-1 text-left w-24">Duration</th>
                  <th className="p-1 text-left">Instructions</th>
                </tr>
              </thead>
              <tbody>
                {therapyList.map((th, idx) => (
                  <tr key={idx} className="border-b border-slate-300 last:border-b-0">
                    <td className="p-1">{idx + 1}</td>
                    <td className="p-1 font-semibold">{th.therapyName}</td>
                    <td className="p-1">{th.frequency || "—"}</td>
                    <td className="p-1">{th.duration || "—"}</td>
                    <td className="p-1">{th.instructions || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      advice:
        adviceList.length > 0 && (
          <div key="advice" className="space-y-0.5 text-[8.5pt] pt-0.5">
            <div className="font-bold text-[9.5pt] text-slate-950">
              Clinical Advice &amp; Care Instructions
            </div>
            <ul className="list-disc pl-4 space-y-0.5 text-slate-800">
              {adviceList.map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ul>
          </div>
        ),
    };

    const baseOrder = config.printOrder || DEFAULT_PRINT_CONFIGS.opd_treatment.printOrder;
    const extraKeys = ["allergies", "clinicalFindings", "therapies", "advice"].filter(
      (k) => !baseOrder.includes(k)
    );
    const order = ["allergies", ...baseOrder.filter((k) => k !== "allergies"), ...extraKeys.filter((k) => k !== "allergies")];
    const orderedNodes = order
      .filter((key) => vf[key] !== false && sectionsMap[key])
      .map((key) => sectionsMap[key]);

    return (
      <div id={id} data-printout-paper style={pageDimensionStyle} className={paperFrameClass}>
        <div>
          {renderStandardHeader()}
          {renderPatientSummaryHeader(
            hasCustomData ? mergedData.uhid || "" : "CA-12",
            hasCustomData ? mergedData.time || "" : "21:10:37"
          )}
          {isDouble ? (
            <div className="flex gap-4 items-start">
              <div style={{ width: `${columnWidth}%` }} className="space-y-3 pr-3 border-r border-slate-300 shrink-0">
                {orderedNodes.slice(0, Math.ceil(orderedNodes.length / 2))}
              </div>
              <div style={{ width: `${100 - columnWidth}%` }} className="space-y-3 flex-1 min-w-0">
                {orderedNodes.slice(Math.ceil(orderedNodes.length / 2))}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">{orderedNodes}</div>
          )}
        </div>
        {renderOpdTreatmentFooter()}
      </div>
    );
  };

  // ============================================================================
  // TEMPLATE 2: OPD CASE PAPER (PDF 8 — Wide Banner + Vitals + Barcode)
  // ============================================================================
  const renderOpdCasePaper = () => {
    const rawAge = mergedData.age !== undefined && mergedData.age !== null && String(mergedData.age).trim() !== ""
      ? String(mergedData.age)
      : hasCustomData ? "—" : "26 Day";
    const rawGender = mergedData.gender && mergedData.gender.trim() ? mergedData.gender : hasCustomData ? "—" : "F";
    const ageGenderVal = hasCustomData ? `${rawAge} / ${rawGender}` : `${s("age", "26 Day")} / ${s("gender", "F")}`;

    const caseAllergies = (mergedData.allergies || []).filter((a) => Boolean(a && a.trim()));
    const caseComplaints = (mergedData.complaints || []).filter((c) => Boolean(c && c.trim()));
    const caseDiagnosis = (mergedData.diagnosis || "").trim();
    const caseMedicines = mergedData.medicines || [];
    const caseTherapies = mergedData.therapies || [];
    const caseAdvice = (mergedData.advice || []).filter((a) => Boolean(a && a.trim()));
    const caseFindings = (mergedData.clinicalFindings || []).filter(
      (f) => f.label?.trim() && f.value?.trim()
    );
    const caseWorkupForms = (mergedData.workupForms || []).filter(
      (wf) =>
        Boolean(wf.summary?.trim()) ||
        wf.findings.length > 0 ||
        Boolean(wf.sections && wf.sections.length > 0)
    );
    const renderCaseWorkupSections = (
      sections?: PrintableWorkupSection[],
      summary?: string,
      findings?: Array<{ label: string; value: string }>
    ) => {
      if (sections && sections.length > 0) {
        return (
          <div className="space-y-2.5 pt-1">
            {sections.map((sec) => (
              <div key={sec.id} className="space-y-1 page-break-inside-avoid">
                <div className="text-[8pt] font-bold uppercase tracking-wide text-slate-800 border-b border-slate-200 pb-0.5">
                  {sec.title}
                </div>
                {sec.kind === "table" && sec.columns && sec.rows && sec.rows.length > 0 && (
                  <table
                    className={cn(
                      "w-full max-w-full border-collapse border border-slate-300",
                      sec.columns.length >= 7 ? "text-[7.25pt]" : "text-[8pt]"
                    )}
                  >
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-300 text-slate-900">
                        {sec.columns.map((col, idx) => (
                          <th
                            key={idx}
                            className={cn(
                              "border border-slate-300 text-left font-bold break-words",
                              sec.columns!.length >= 7 ? "px-1 py-0.5" : "px-1.5 py-1"
                            )}
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sec.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="border-b border-slate-200 last:border-b-0">
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={cn(
                                "border border-slate-200 align-top break-words",
                                sec.columns!.length >= 7 ? "px-1 py-0.5" : "px-1.5 py-1",
                                cIdx === 0 ? "font-semibold text-slate-900 bg-slate-50/50" : "text-slate-800 tabular-nums"
                              )}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {sec.kind === "kv" && sec.items && sec.items.length > 0 && (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[8pt]">
                    {sec.items.map((item) => (
                      <div
                        key={item.id}
                        className={cn(
                          "leading-snug",
                          item.value.length > 55 && "col-span-2"
                        )}
                      >
                        <span className="font-semibold text-slate-900">{item.label}: </span>
                        <span className="text-slate-800 whitespace-pre-line">{item.value}</span>
                      </div>
                    ))}
                  </div>
                )}
                {sec.kind === "text" && sec.text && (
                  <p className="text-[8pt] text-slate-800 whitespace-pre-line leading-relaxed">
                    {sec.text}
                  </p>
                )}
              </div>
            ))}
          </div>
        );
      }

      return (
        <>
          {summary?.trim() && (
            <p className="text-slate-800 whitespace-pre-line leading-relaxed">
              {summary.trim()}
            </p>
          )}
          {findings && findings.length > 0 && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-0.5">
              {findings.map((f, idx) => (
                <div key={idx} className="text-[8pt]">
                  <span className="font-bold text-slate-900">{f.label}: </span>
                  <span className="text-slate-800">{f.value}</span>
                </div>
              ))}
            </div>
          )}
        </>
      );
    };
    const caseInvestigations = (mergedData.investigations || []).filter((i) =>
      Boolean(i && i.trim())
    );
    const caseWorkupSummary = (mergedData.workupSummary || "").trim();
    const hasAnyRealVitals = Boolean(
      mergedData.vitals?.weight ||
        mergedData.vitals?.temp ||
        mergedData.vitals?.bp ||
        mergedData.vitals?.pulse ||
        mergedData.vitals?.respRate ||
        mergedData.vitals?.spo2
    );

    return (
      <div id={id} data-printout-paper style={pageDimensionStyle} className={paperFrameClass}>
        <div>
          {/* Top Wide Banner Header */}
          {custom.reserveHeaderSpace ? (
            <div style={{ height: `${parseFloat(config.headerHeight || "1.25")}in` }} className="border-b border-dashed border-slate-300 mb-3" />
          ) : (
            config.displayHeader !== false && (
              <header className="mb-2 pb-2 border-b-2 border-sky-700/60">
                <div className="grid grid-cols-12 gap-4 items-center pb-2 border-b border-slate-300">
                  <div className="col-span-7 space-y-1">
                    <div className="text-[20pt] font-serif italic font-bold text-[#1e3a5f] leading-none">
                      <EditableText
                        textKey="bannerLeftTitle"
                        value={
                          hasCustomData
                            ? mergedData.doctorName ||
                              (texts.bannerLeftTitle && texts.bannerLeftTitle !== "Rajeev Prasad"
                                ? texts.bannerLeftTitle
                                : "")
                            : t("bannerLeftTitle", "Rajeev Prasad")
                        }
                        editable={editable}
                        onChange={onEditableTextChange}
                        onFocusField={onFieldFocus}
                      />
                    </div>
                    <div className="text-[8pt] font-bold text-[#2b4c7e]">
                      <EditableText
                        textKey="bannerLeftSubtitle"
                        value={t("bannerLeftSubtitle", "MCOptom, M.Opt, FLVPEI (Low Vision), BHMS (BU)")}
                        editable={editable}
                        onChange={onEditableTextChange}
                        onFocusField={onFieldFocus}
                      />
                    </div>
                    <div className="bg-slate-100/90 border border-slate-200 px-2 py-1 text-[7.5pt] text-[#2b4c7e] leading-snug">
                      <EditableText
                        textKey="bannerLeftDesc"
                        value={t(
                          "bannerLeftDesc",
                          "Consultant - Behavioral Optometry, Low Vision & Neuro Optometric Rehabilitation, Myopia Management, Specialty Contact Lens, Vision Therapy and Sports Vision"
                        )}
                        editable={editable}
                        multiline
                        rows={2}
                        onChange={onEditableTextChange}
                        onFocusField={onFieldFocus}
                      />
                    </div>
                  </div>

                  <div className="col-span-5 text-center border-l border-slate-300 pl-4 space-y-1">
                    {config.includeLogo !== false && (
                      <div className="flex justify-center">
                        <img
                          src={activeLogoSrc}
                          alt={clinicNameValue || "Visual Eyez Logo"}
                          className="h-10 object-contain"
                        />
                      </div>
                    )}
                    <div className="text-[16pt] font-semibold tracking-wider text-slate-900 leading-none">
                      <EditableText
                        textKey="bannerRightTitle"
                        value={
                          hasCustomData
                            ? mergedData.clinicName ||
                              (texts.bannerRightTitle && texts.bannerRightTitle !== "VISUAL EYEZ"
                                ? texts.bannerRightTitle
                                : "")
                            : t("bannerRightTitle", "VISUAL EYEZ")
                        }
                        editable={editable}
                        onChange={onEditableTextChange}
                        onFocusField={onFieldFocus}
                      />
                    </div>
                    <div className="text-[6.5pt] tracking-widest text-slate-600 font-semibold">
                      <EditableText
                        textKey="bannerRightSubtitle"
                        value={t("bannerRightSubtitle", "COMPLETE VISION & EYE CARE SOLUTIONS")}
                        editable={editable}
                        onChange={onEditableTextChange}
                        onFocusField={onFieldFocus}
                      />
                    </div>
                    <div className="text-[6.5pt] text-sky-700 font-semibold tracking-wide pt-0.5">
                      <EditableText
                        textKey="bannerRightTagline"
                        value={t("bannerRightTagline", "CLEAR VISION  |  BRIGHTER TOMORROWS")}
                        editable={editable}
                        onChange={onEditableTextChange}
                        onFocusField={onFieldFocus}
                      />
                    </div>
                  </div>
                </div>
              </header>
            )
          )}

          {/* Patient & Vitals Strip (Single compact row below header) */}
          {(vf.patientDetails !== false ||
            (config.displayVitals !== false && (!hasCustomData || hasAnyRealVitals))) && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[8.5pt] pb-2 border-b border-slate-500">
            {vf.patientDetails !== false && (
              <>
                <div className="flex items-center gap-1">
                  <span className="font-bold text-slate-900">Patient:</span>
                  <span className="font-semibold text-slate-950">
                    <EditableSampleVar sampleKey="patientName" variableToken="{{patientName}}" value={s("patientName", "Mr. Rahul Pravin Sharma")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                  </span>
                  <span className="text-slate-700">
                    (<EditableSampleVar sampleKey="age" variableToken="{{age}}/{{gender}}" value={ageGenderVal} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />)
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <span className="text-slate-400">|</span>
                  <span className="font-bold text-slate-900">MRD:</span>
                  <span className="font-mono font-semibold text-slate-900">
                    <EditableSampleVar sampleKey="uhid" variableToken="{{uhid}}" value={s("uhid", hasCustomData ? "—" : "2741")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                  </span>
                </div>

                {(!hasCustomData || Boolean(mergedData.phone)) && (
                  <div className="flex items-center gap-1">
                    <span className="text-slate-400">|</span>
                    <span className="font-bold text-slate-900">Ph:</span>
                    <span>{mergedData.phone || "—"}</span>
                  </div>
                )}

                {(!hasCustomData || Boolean(mergedData.dob)) && (
                  <div className="flex items-center gap-1">
                    <span className="text-slate-400">|</span>
                    <span className="font-bold text-slate-900">DOB:</span>
                    <EditableSampleVar sampleKey="dob" variableToken="{{dob}}" value={s("dob", "02/12/2026")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                  </div>
                )}

                {(!hasCustomData || Boolean(mergedData.address)) && (
                  <div className="flex items-center gap-1">
                    <span className="text-slate-400">|</span>
                    <span className="font-bold text-slate-900">Addr:</span>
                    <EditableSampleVar sampleKey="address" variableToken="{{address}}" value={s("address", hasCustomData ? "—" : "Lal Darwaja, Surat, Gujarat, India")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                  </div>
                )}

                {(!hasCustomData || Boolean(mergedData.referredBy)) && (
                  <div className="flex items-center gap-1">
                    <span className="text-slate-400">|</span>
                    <span className="font-bold text-slate-900">Ref:</span>
                    <EditableSampleVar sampleKey="referredBy" variableToken="{{referredBy}}" value={s("referredBy", "Dr. Dhiren Patel")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                  </div>
                )}
              </>
            )}

            {config.displayVitals !== false && (!hasCustomData || hasAnyRealVitals) && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {vf.patientDetails !== false && <span className="text-slate-400">|</span>}
                <span className="font-bold text-slate-900">
                  <EditableText textKey="vitalsTitle" value={t("vitalsTitle", "Vital Signs:")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                </span>
                {(!hasCustomData || mergedData.vitals?.weight) && (
                  <span><strong>Weight:</strong> <EditableSampleVar sampleKey="weight" variableToken="{{weight}}" value={hasCustomData ? (mergedData.vitals?.weight || "") : s("weight", "50 kg")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></span>
                )}
                {(!hasCustomData || mergedData.vitals?.temp) && (
                  <span><strong>Temp(F):</strong> <EditableSampleVar sampleKey="temperature" variableToken="{{temperature}}" value={hasCustomData ? (mergedData.vitals?.temp || "") : s("temperature", "96 Axillary (Armpit)")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></span>
                )}
                {(!hasCustomData || mergedData.vitals?.bp) && (
                  <span><strong>BP:</strong> <EditableSampleVar sampleKey="bp" variableToken="{{bp}}" value={hasCustomData ? (mergedData.vitals?.bp || "") : s("bp", "120 / 80 Sitting")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></span>
                )}
                {(!hasCustomData || mergedData.vitals?.pulse) && (
                  <span><strong>Pulse:</strong> <EditableSampleVar sampleKey="pulse" variableToken="{{pulse}}" value={hasCustomData ? (mergedData.vitals?.pulse || "") : s("pulse", "52")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></span>
                )}
                {(!hasCustomData || mergedData.vitals?.respRate) && (
                  <span><strong>RR:</strong> <EditableSampleVar sampleKey="respRate" variableToken="{{respRate}}" value={hasCustomData ? (mergedData.vitals?.respRate || "") : s("respRate", "52")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></span>
                )}
                {hasCustomData && mergedData.vitals?.spo2 && (
                  <span><strong>SpO2:</strong> {mergedData.vitals.spo2}</span>
                )}
              </div>
            )}
          </div>
          )}

          {/* Clinical Case Sheet Body (Allergies, Complaints, Diagnosis, Workup Summary, Rx, Therapies, Advice) */}
          {hasCustomData && (
            <div className="pt-3 space-y-2.5 text-[8.5pt] text-slate-900">
              {vf.allergies !== false && caseAllergies.length > 0 && (
                <div className="rounded border border-rose-300 bg-rose-50/70 px-2.5 py-1.5 text-rose-950">
                  <span className="font-bold uppercase tracking-wide text-rose-800 mr-1.5">
                    Known Allergies:
                  </span>
                  <span className="font-semibold">{caseAllergies.join(" · ")}</span>
                </div>
              )}

              {vf.complaints !== false && caseComplaints.length > 0 && (
                <div>
                  <span className="font-bold text-slate-950 mr-1.5">Chief Complaints:</span>
                  <span>{caseComplaints.join(" | ")}</span>
                </div>
              )}

              {vf.diagnosis !== false && caseDiagnosis && (
                <div>
                  <span className="font-bold text-slate-950 mr-1.5">Diagnosis:</span>
                  <span className="font-medium">{caseDiagnosis}</span>
                </div>
              )}

              {vf.clinicalFindings !== false &&
                (caseWorkupForms.length > 0 || Boolean(caseWorkupSummary) || caseFindings.length > 0) && (
                  <div className="space-y-3">
                    {caseWorkupForms.length > 0 ? (
                      caseWorkupForms.map((form) => (
                        <div
                          key={form.reason}
                          className="rounded border border-slate-300 bg-white p-3 space-y-2"
                        >
                          <div className="font-bold text-[9.5pt] text-slate-950 border-b border-slate-300 pb-1">
                            {form.title}
                          </div>
                          {renderCaseWorkupSections(form.sections, form.summary, form.findings)}
                        </div>
                      ))
                    ) : (
                      <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 space-y-1.5">
                        <div className="font-bold text-[9pt] text-slate-950">
                          {mergedData.causeLabel
                            ? `Clinical Workup & Findings (${mergedData.causeLabel})`
                            : "Clinical Workup & Case Summary"}
                        </div>
                        {caseWorkupSummary && (
                          <p className="text-slate-800 whitespace-pre-line leading-relaxed">
                            {caseWorkupSummary}
                          </p>
                        )}
                        {caseFindings.length > 0 && (
                          <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 border-t border-slate-200">
                            {caseFindings.map((f, idx) => (
                              <div key={idx} className="text-[8pt]">
                                <span className="font-bold text-slate-900">{f.label}: </span>
                                <span className="text-slate-800">{f.value}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

              {vf.investigations !== false && caseInvestigations.length > 0 && (
                <div>
                  <span className="font-bold text-slate-950 mr-1.5">Investigations:</span>
                  <span>{caseInvestigations.join(" | ")}</span>
                </div>
              )}

              {vf.medicines !== false && caseMedicines.length > 0 && (
                <div className="space-y-1">
                  <div className="font-bold text-[9pt] text-slate-950">Rx (Medications)</div>
                  <table className="w-full border-collapse border border-slate-400 text-[8pt]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-400 font-bold">
                        <th className="p-1 text-left w-7">No</th>
                        <th className="p-1 text-left">Medicine</th>
                        <th className="p-1 text-left w-20">Dose</th>
                        <th className="p-1 text-left w-20">Duration</th>
                        <th className="p-1 text-left">Instructions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {caseMedicines.map((m, idx) => (
                        <tr key={idx} className="border-b border-slate-300 last:border-b-0">
                          <td className="p-1">{idx + 1}</td>
                          <td className="p-1 font-semibold">{m.name}</td>
                          <td className="p-1">{[m.dosage, m.frequency].filter(Boolean).join(", ") || "—"}</td>
                          <td className="p-1">{m.duration || "—"}</td>
                          <td className="p-1">{m.instructions || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {vf.therapies !== false && caseTherapies.length > 0 && (
                <div className="space-y-1">
                  <div className="font-bold text-[9pt] text-slate-950">
                    Therapies &amp; Vision Exercises
                  </div>
                  <table className="w-full border-collapse border border-slate-400 text-[8pt]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-400 font-bold">
                        <th className="p-1 text-left w-7">No</th>
                        <th className="p-1 text-left">Therapy</th>
                        <th className="p-1 text-left w-20">Frequency</th>
                        <th className="p-1 text-left w-20">Duration</th>
                        <th className="p-1 text-left">Instructions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {caseTherapies.map((th, idx) => (
                        <tr key={idx} className="border-b border-slate-300 last:border-b-0">
                          <td className="p-1">{idx + 1}</td>
                          <td className="p-1 font-semibold">{th.therapyName}</td>
                          <td className="p-1">{th.frequency || "—"}</td>
                          <td className="p-1">{th.duration || "—"}</td>
                          <td className="p-1">{th.instructions || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {vf.advice !== false && caseAdvice.length > 0 && (
                <div>
                  <div className="font-bold text-[9pt] text-slate-950 mb-0.5">
                    Clinical Advice
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-800">
                    {caseAdvice.map((a, idx) => (
                      <li key={idx}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}

              {vf.followUp !== false && mergedData.followUp && (
                <div>
                  <span className="font-bold text-slate-950 mr-1.5">Follow-Up:</span>
                  <span>{mergedData.followUp}</span>
                </div>
              )}
            </div>
          )}

          {/* Barcode */}
          {config.displayBarcode !== false && (varMap.uhid || !hasCustomData) && (
            <div className="pt-2">
              {hasCustomData ? (
                <div className="inline-flex flex-col items-center">
                  <svg width="150" height="32" viewBox="0 0 150 32" className="text-slate-900">
                    {Array.from({ length: 30 }).map((_, idx) => {
                      const code = (varMap.uhid || "PAT").charCodeAt(idx % Math.max(1, (varMap.uhid || "PAT").length));
                      const w = (code + idx) % 3 === 0 ? 3 : (code + idx) % 2 === 0 ? 2 : 1;
                      return (
                        <rect key={idx} x={idx * 5} y={0} width={w} height={26} fill="currentColor" />
                      );
                    })}
                  </svg>
                  <span className="text-[7.5pt] font-mono tracking-widest text-slate-700">{varMap.uhid}</span>
                </div>
              ) : (
                <img src="/assets/print/barcode-sample.svg" alt="Patient Barcode" className="h-10 object-contain" />
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {config.displayFooter !== false && (
          <footer className="pt-4 flex items-end justify-between text-[8.5pt] page-break-inside-avoid">
            <div>
              <span className="font-bold">
                <EditableText textKey="printedByPrefix" value={t("printedByPrefix", "Printed By:")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />{" "}
              </span>
              <EditableText textKey="printedByEntity" value={hasCustomData ? (mergedData.clinicName || "") : t("printedByEntity", "Visual Eyez")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />{" "}
              <span>{s("date", "02/12/2026")}{!hasCustomData ? ` ${s("time", "21:04:56")}` : ""}</span>
            </div>
            {config.displaySignature !== false && (
              <div className="w-52 text-center uppercase">
                <div className="h-11" aria-hidden="true" />
                <div className="border-t border-slate-500 pt-1 space-y-0.5">
                  {(hasCustomData ? mergedData.doctorName : t("signatoryDoctor", "Consulting Doctor")) && (
                    <div className="font-semibold text-slate-900">
                      <EditableText
                        textKey="signatoryDoctor"
                        value={
                          hasCustomData
                            ? mergedData.doctorName || ""
                            : /akash\s+saliya/i.test(t("signatoryDoctor", ""))
                            ? "Consulting Doctor"
                            : t("signatoryDoctor", "Consulting Doctor")
                        }
                        editable={editable}
                        onChange={onEditableTextChange}
                        onFocusField={onFieldFocus}
                      />
                    </div>
                  )}
                  <div className="text-[7.5pt] font-medium tracking-wider text-slate-600">
                    <EditableText textKey="signatoryLabel" value={t("signatoryLabel", "AUTHORIZED SIGNATORY")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                  </div>
                </div>
              </div>
            )}
          </footer>
        )}
      </div>
    );
  };

  // ============================================================================
  // TEMPLATE 3: OPD CONSENT FORM (PDF 7)
  // ============================================================================
  const renderOpdConsentForm = () => {
    return (
      <div id={id} data-printout-paper style={pageDimensionStyle} className={paperFrameClass}>
        <div>
          {renderStandardHeader()}

          <div className="text-center font-bold text-[13pt] text-slate-950 py-1.5 border-b border-slate-400 mb-2">
            <EditableText
              textKey="documentBannerTitle"
              value={t("documentBannerTitle", "OPD Consent Form")}
              editable={editable}
              onChange={onEditableTextChange}
              onFocusField={onFieldFocus}
            />
          </div>

          <div className="flex items-baseline justify-between font-bold text-[9.5pt] text-slate-950 mb-1">
            <div>
              PATIENT NAME:{" "}
              <EditableSampleVar sampleKey="patientName" variableToken="{{patientName}}" value={s("patientName", "MS. PIHA A A")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />{" "}
              (GENDER: <EditableSampleVar sampleKey="age" variableToken="{{age}}" value={s("age", "26 DAY")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /> /{" "}
              <EditableSampleVar sampleKey="gender" variableToken="{{gender}}" value={s("gender", "F")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />)
            </div>
            <div className="text-[8.5pt]">
              {s("date", "02/12/2026")} {s("time", "21:05:14")}
            </div>
          </div>

          <div className="space-y-1 text-[8.5pt] text-slate-800 pb-3 border-b border-slate-500">
            <div>
              (MRD: <EditableSampleVar sampleKey="uhid" variableToken="{{uhid}}" value={s("uhid", "PAA1")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />) | Mobile:{" "}
              <EditableSampleVar sampleKey="phone" variableToken="{{mobileNumber}}" value={s("phone", "9856478521")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              {(!hasCustomData || Boolean(mergedData.dob)) && (
                <>
                  {" "}| DOB:{" "}
                  <EditableSampleVar sampleKey="dob" variableToken="{{dob}}" value={s("dob", "02/12/2026")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                </>
              )}
            </div>
            {(!hasCustomData || Boolean(mergedData.doctorName)) && (
              <div>Doctor Name: <EditableSampleVar sampleKey="doctorName" variableToken="{{doctorName}}" value={s("doctorName", "Dr. John Show")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            )}
            {(!hasCustomData || Boolean(mergedData.payerName)) && (
              <div>Payer Name : <EditableSampleVar sampleKey="payerName" variableToken="{{payerName}}" value={s("payerName", "Healthray")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            )}
            {(!hasCustomData || Boolean(mergedData.address)) && (
              <div>Address: <EditableSampleVar sampleKey="address" variableToken="{{address}}" value={s("address", "Lal Darawaja- surat, Gujarat, India")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            )}
            {(!hasCustomData || Boolean(mergedData.referredBy)) && (
              <div>Referred By: <EditableSampleVar sampleKey="referredBy" variableToken="{{referredBy}}" value={s("referredBy", "Dr. Dhiren Patel")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            )}
            {(!hasCustomData || Boolean(mergedData.bloodGroup)) && (
              <div>Blood Group: <EditableSampleVar sampleKey="bloodGroup" variableToken="{{bloodGroup}}" value={s("bloodGroup", "A+")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            )}
            {(!hasCustomData || Boolean(mergedData.guardianName)) && (
              <div>Kin Name: <EditableSampleVar sampleKey="guardianName" variableToken="{{guardianName}}" value={s("guardianName", "Kamlesh Bhai")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            )}
            {(!hasCustomData || Boolean(mergedData.kinRelation)) && (
              <div>Kin Relation: <EditableSampleVar sampleKey="kinRelation" variableToken="{{kinRelation}}" value={s("kinRelation", "Father")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            )}
            {(!hasCustomData || Boolean(mergedData.kinPhone)) && (
              <div>Kin No: <EditableSampleVar sampleKey="kinPhone" variableToken="{{kinPhone}}" value={s("kinPhone", "8888888888")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            )}
            {(!hasCustomData || Boolean(mergedData.payerType)) && (
              <div>Payer Type: <EditableSampleVar sampleKey="payerType" variableToken="{{payerType}}" value={s("payerType", "CASHLESS")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            )}
          </div>

          <div className="py-3 space-y-3">
            <h3 className="text-center font-bold text-[12pt] text-slate-950">
              <EditableText textKey="declarationHeading" value={t("declarationHeading", "Declaration")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
            </h3>
            <div className="text-[8.5pt] leading-relaxed text-slate-800">
              <EditableText
                textKey="declarationParagraph1"
                value={t(
                  "declarationParagraph1",
                  "Above Category has been opted by me and all expenses involved in the course of treatment during admission have been explained to me. We agree to make all the payments before discharge as per policy of the Hospital. In case I/we change from lower to higher category, I/We undertake to pay the changes as per higher category from the date of Admission. Also I shall be responsible for whatever money or valuables I bring to the hospital and keep the same entirely at my own risk. In Case, authorization for cashless service is not received from the medical insurance company/empanelled company/TPA sponsored on time, I/We hereby undertake to clear my dues before discharge."
                )}
                editable={editable}
                multiline
                rows={5}
                variables={varMap}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            </div>
            <div className="text-[8.5pt] leading-relaxed font-semibold text-slate-900">
              <EditableText
                textKey="declarationParagraph2"
                value={t(
                  "declarationParagraph2",
                  "I/We hereby give consent to the hospital for carrying out treatment of my patient including medical examination, investigations, medical treatment, vaccination, and immunizations, to the use of medical information for research purpose and insurance coverage."
                )}
                editable={editable}
                multiline
                rows={3}
                variables={varMap}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            </div>
          </div>

          {config.displaySignature !== false && (
            <div className="pt-8 flex items-end justify-between text-[8.5pt]">
              {config.patientKinSignature ? (
                <div className="border-t border-slate-400 pt-1 w-44">Patient / Kin Signature</div>
              ) : (
                <div />
              )}
              <div className="text-right font-medium text-slate-800 uppercase">
                <EditableText textKey="signatoryLabel" value={t("signatoryLabel", "AUTHORISED SIGNATORY")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  // ============================================================================
  // TEMPLATE 4: IPD DOCUMENT (PDF 5 — 2 Pages: IPD Case Paper + IPD Vaccination)
  // ============================================================================
  const renderIpdDocument = () => {
    const showPage1 = activePage === "all" || activePage === 1;
    const showPage2 = activePage === "all" || activePage === 2;

    const narrativeItems = [
      { key: "diagnosisText", labelKey: "diagnosisLabel", defaultLabel: "Diagnosis :", defaultText: "Mrs Smith presented to A&E with worsening shortness of breath and ankle swelling." },
      { key: "symptomsText", labelKey: "symptomsLabel", defaultLabel: "Symptoms :", defaultText: "Blood tests revealed a raised BNP. An ECG showed evidence of left-ventricular hypertrophy and echocardiography revealed grossly impaired ventricular function (ejection fraction 35%). A chest X-ray demonstrated bilateral pleural effusions, with evidence of upper lobe diversion." },
      { key: "clinicalHistoryText", labelKey: "clinicalHistoryLabel", defaultLabel: "Clinical History :", defaultText: "Mrs Smith was reviewed by the Cardiology team who confirmed a diagnosis of congestive heart failure. Diabetes: type 1, type 2, steroid-induced, gestational Myocardial infarction: NSTEMI, STEMI Pneumonia: bacterial, viral." },
      { key: "investigationText", labelKey: "investigationLabel", defaultLabel: "Investigation :", defaultText: "Mrs Smith presented to A&E with worsening shortness of breath and ankle swelling." },
      { key: "conditionOnDischargeText", labelKey: "conditionOnDischargeLabel", defaultLabel: "Condition On Discharge :", defaultText: "This section must include all operations or procedures that the patient underwent: date of procedure(s): the date the procedure(s) was/were performed procedure: the procedure performed (e.g. laparoscopic appendectomy)." },
      { key: "adviceOnDischargeText", labelKey: "adviceOnDischargeLabel", defaultLabel: "Advice On Discharge :", defaultText: "Mrs Smith was reviewed by the Cardiology team who confirmed a diagnosis of congestive heart failure. Diabetes: type 1, type 2, steroid-induced, gestational Myocardial infarction: NSTEMI, STEMI Pneumonia: bacterial, viral." },
      { key: "treatmentsText", labelKey: "treatmentsLabel", defaultLabel: "Treatments :", defaultText: "Mrs Smith presented to A&E with worsening shortness of breath and ankle swelling." },
      { key: "notesText", labelKey: "notesLabel", defaultLabel: "Notes :", defaultText: "Blood tests revealed a raised BNP." },
    ];

    return (
      <div className="space-y-6 print:space-y-0">
        {showPage1 && (
          <div id={id} data-printout-paper style={pageDimensionStyle} className={paperFrameClass}>
            <div className="space-y-2.5 text-[8.5pt]">
              {config.displayHeader && renderStandardHeader()}

              {/* Top 2-column Patient & IPD Grid */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 text-[8pt] pb-2 border-b border-slate-500">
                <div className="space-y-0.5">
                  <div className="grid grid-cols-[88px_1fr]"><span className="font-bold">MRD:</span><EditableSampleVar sampleKey="uhid" variableToken="{{uhid}}" value={s("uhid", "JP-2")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[88px_1fr]"><span className="font-bold">FULL NAME:</span><EditableSampleVar sampleKey="patientName" variableToken="{{patientName}}" value={s("patientName", "MR JAIMIN R PRAJAPATI")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[88px_1fr]"><span className="font-bold">GUARDIAN:</span><EditableSampleVar sampleKey="guardianName" variableToken="{{guardianName}}" value={s("guardianName", "RAMESH")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[88px_1fr]"><span className="font-bold">DOA:</span><EditableSampleVar sampleKey="doa" variableToken="{{doa}}" value={s("doa", "02/12/2026 21:07:52")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[88px_1fr]"><span className="font-bold">REF BY:</span><EditableSampleVar sampleKey="referredBy" variableToken="{{referredBy}}" value={s("referredBy", "JAIMIN SHAH")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[88px_1fr]"><span className="font-bold">ADDRESS:</span><EditableSampleVar sampleKey="address" variableToken="{{address}}" value={s("address", "VANZAVAD STREET NO 1, JUNAGADH, SURAT, GUJARAT, INDIA")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                </div>
                <div className="space-y-0.5">
                  <div className="grid grid-cols-[96px_1fr]"><span className="font-bold">IPD No:</span><EditableSampleVar sampleKey="ipdNo" variableToken="{{ipdNo}}" value={s("ipdNo", "IPD-123456")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[96px_1fr]"><span className="font-bold">AGE/GENDER:</span><span><EditableSampleVar sampleKey="age" variableToken="{{age}}" value={s("age", "10Y")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /> / <EditableSampleVar sampleKey="gender" variableToken="{{gender}}" value={s("gender", "MALE")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></span></div>
                  <div className="grid grid-cols-[96px_1fr]"><span className="font-bold">WARD / BED NO:</span><EditableSampleVar sampleKey="wardBed" variableToken="{{wardBed}}" value={s("wardBed", "WARD / 123")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[96px_1fr]"><span className="font-bold">DOCTOR NAME:</span><EditableSampleVar sampleKey="doctorName" variableToken="{{doctorName}}" value={s("doctorName", "Consulting Doctor")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[96px_1fr]"><span className="font-bold">PAYER:</span><EditableSampleVar sampleKey="payerName" variableToken="{{payerName}}" value={s("payerName", "Ramesh Patel")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[96px_1fr]"><span className="font-bold">INSURANCE:</span><EditableSampleVar sampleKey="insurance" variableToken="{{insurance}}" value={s("insurance", "Reliance Health Insurance")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  <div className="grid grid-cols-[96px_1fr]"><span className="font-bold">MOBILE NO:</span><EditableSampleVar sampleKey="phone" variableToken="{{mobileNumber}}" value={s("phone", "+91 7069151580")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                </div>
              </div>

              {/* Banner Title */}
              <div className="text-center font-bold text-[9.5pt] py-1 border-b border-slate-500">
                <EditableText textKey="documentBannerTitle" value={t("documentBannerTitle", "IPD CASE PAPER")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
              </div>

              <div className="flex justify-between text-[8pt] pb-1.5 border-b border-slate-500">
                <div><strong>FULL NAME:</strong> {s("patientName", "MR JAIMIN R PRAJAPATI")}</div>
                <div><strong>IPD NO:</strong> {s("ipdShortNo", "IP-2")}</div>
                <div><strong>MRD NO:</strong> {s("uhid", "JP-2")}</div>
              </div>

              {/* Narrative Clinical Sections */}
              <div className="space-y-2 text-[8pt]">
                {narrativeItems.map((item) => (
                  <div key={item.key} className="space-y-0.5">
                    <div className="font-bold text-slate-900">
                      <EditableText textKey={item.labelKey} value={t(item.labelKey, item.defaultLabel)} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                    </div>
                    <div className="pl-12 text-slate-800 leading-snug">
                      <EditableSampleVar
                        sampleKey={item.key}
                        variableToken={`{{${item.key}}}`}
                        value={s(item.key, item.defaultText)}
                        editable={editable}
                        showVariables={showVariables}
                        onChange={onSampleValueChange}
                        onFocusField={onFieldFocus}
                        inputClassName="w-full"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {!hasCustomData && (
                <>
              {/* Operation Details Table */}
              <div className="pt-2 space-y-1">
                <h4 className="font-bold text-[11pt] text-slate-950 border-t border-slate-500 pt-1.5">
                  <EditableText textKey="operationDetailsTitle" value={t("operationDetailsTitle", "Operation Details")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                </h4>
                <table className="w-full border-collapse border border-slate-400 text-[8pt]">
                  <thead>
                    <tr className="bg-slate-50 font-bold border-b border-slate-400">
                      <th className="p-1.5 border-r border-slate-400 text-left w-24">Date of Operation</th>
                      <th className="p-1.5 border-r border-slate-400 text-left">Name of Operation</th>
                      <th className="p-1.5 border-r border-slate-400 text-left">Surgeon</th>
                      <th className="p-1.5 border-r border-slate-400 text-left">Anaesthetist</th>
                      <th className="p-1.5 text-left">Anaesthesia</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="p-1.5 border-r border-slate-400">02/12/2026<br />21:07:52</td>
                      <td className="p-1.5 border-r border-slate-400">Heart Operation</td>
                      <td className="p-1.5 border-r border-slate-400">K.T.Varma</td>
                      <td className="p-1.5 border-r border-slate-400">Temp</td>
                      <td className="p-1.5">Temp</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Mediclaim Details Table */}
              <div className="pt-2 space-y-1">
                <h4 className="font-bold text-[11pt] text-slate-950 border-t border-slate-500 pt-1.5">
                  <EditableText textKey="mediclaimDetailsTitle" value={t("mediclaimDetailsTitle", "Mediclaim Details")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                </h4>
                <table className="w-full border-collapse border border-slate-400 text-[8pt]">
                  <thead>
                    <tr className="bg-slate-50 font-bold border-b border-slate-400">
                      <th className="p-1.5 border-r border-slate-400 text-left">Organization Name</th>
                      <th className="p-1.5 border-r border-slate-400 text-left">Insurance Name</th>
                      <th className="p-1.5 border-r border-slate-400 text-left">Policy Number</th>
                      <th className="p-1.5 border-r border-slate-400 text-left">PAYER Name</th>
                      <th className="p-1.5 border-r border-slate-400 text-left">Claim Number</th>
                      <th className="p-1.5 text-left">Mediclaim Card Number</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="p-1.5 border-r border-slate-400">LIC</td>
                      <td className="p-1.5 border-r border-slate-400">Life Insurance</td>
                      <td className="p-1.5 border-r border-slate-400">20156</td>
                      <td className="p-1.5 border-r border-slate-400">Mukesh Vora</td>
                      <td className="p-1.5 border-r border-slate-400">C-2015</td>
                      <td className="p-1.5">MC-5864</td>
                    </tr>
                  </tbody>
                </table>
              </div>
                </>
              )}
            </div>
          </div>
        )}

        {showPage2 && (
          <div style={pageDimensionStyle} className={cn(paperFrameClass, "print:break-before-page")}>
            <div className="space-y-3 text-[8.5pt]">
              <div className="border-t border-slate-500 pt-2 text-center font-bold text-[9.5pt]">
                <EditableText textKey="page2BannerTitle" value={t("page2BannerTitle", "IPD VACCINATION")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
              </div>

              <div className="flex justify-between text-[8pt] py-1 border-y border-slate-500">
                <div><strong>FULL NAME:</strong> {s("patientName", "MR JAIMIN R PRAJAPATI")}</div>
                <div><strong>IPD NO:</strong> {s("ipdShortNo", "IP-2")}</div>
                <div><strong>MRD NO:</strong> {s("uhid", "JP-2")}</div>
              </div>

              <table className="w-full border-collapse border border-slate-800 text-[8pt] text-center">
                <thead>
                  <tr className="font-bold border-b border-slate-800">
                    <th className="p-1.5 border-r border-slate-800">Vaccine Name</th>
                    <th className="p-1.5 border-r border-slate-800">Age Group</th>
                    <th className="p-1.5 border-r border-slate-800">Brand</th>
                    <th className="p-1.5 border-r border-slate-800">Given Reason</th>
                    <th className="p-1.5 border-r border-slate-800">Given Date</th>
                    <th className="p-1.5">Due Date</th>
                  </tr>
                </thead>
                <tbody>
                  {(mergedData.vaccines || (hasCustomData ? [] : DEFAULT_MOCK_PRINT_DATA.vaccines!)).map((v, idx) => (
                    <tr key={idx} className="border-b border-slate-800 last:border-b-0">
                      <td className="p-1.5 border-r border-slate-800">{v.name.includes("BCG") ? "BCG" : v.name.includes("DPT") ? "Influenza 2" : v.name === "OPV" ? "DT" : v.name}</td>
                      <td className="p-1.5 border-r border-slate-800">{v.ageGroup || "-"}</td>
                      <td className="p-1.5 border-r border-slate-800">{v.brand || "-"}</td>
                      <td className="p-1.5 border-r border-slate-800">{v.givenReason || "-"}</td>
                      <td className="p-1.5 border-r border-slate-800">{v.givenDate || "-"}</td>
                      <td className="p-1.5">{v.dueDate || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ============================================================================
  // TEMPLATE 5 & 6: IPD TREATMENT (PDF 4) & IPD INITIAL ASSESSMENT (PDF 3)
  // ============================================================================
  const renderIpdTwoColumnClinical = (isInitialAssessment: boolean) => {
    const leftPct = columnType === "double" ? columnWidth : 32;
    return (
      <div id={id} data-printout-paper style={pageDimensionStyle} className={paperFrameClass}>
        <div>
          {renderStandardHeader({ forceDoctorRight: true })}

          {isInitialAssessment && (
            <div className="text-center font-bold text-[10.5pt] text-slate-950 pb-1.5 mb-2 border-b border-slate-400">
              <EditableText
                textKey="documentBannerTitle"
                value={t("documentBannerTitle", "Initial Assessment")}
                editable={editable}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            </div>
          )}

          {renderPatientSummaryHeader("PAA1", isInitialAssessment ? "21:08:31" : "21:08:13")}

          {/* Admission / Address / Ward Grid */}
          <div className="grid grid-cols-2 gap-6 text-[8.5pt] pb-3 border-b border-slate-400 mb-3">
            <div className="space-y-1.5">
              {!isInitialAssessment && (
                <div className="grid grid-cols-[120px_1fr]">
                  <span className="font-bold">
                    <EditableText textKey="admittedLabel" value={t("admittedLabel", "Admitted Date & Time :")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                  </span>
                  <EditableSampleVar sampleKey="admittedDateTime" variableToken="{{admittedDateTime}}" value={s("admittedDateTime", "02/12/2026 21:08:13")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                </div>
              )}
              <div className={cn(!isInitialAssessment && "pl-[120px]")}>
                <EditableSampleVar sampleKey="address" variableToken="{{address}}" value={s("address", "Second Floor, Lal Darwaja, Surat, Gujarat, India")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
              <div className={cn(!isInitialAssessment && "pl-[120px]")}>
                <EditableSampleVar sampleKey="shelterId" variableToken="{{shelterId}}" value={s("shelterId", "w-1")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
            </div>

            <div className="space-y-1">
              <div><EditableSampleVar sampleKey="bedNo" variableToken="{{bedNo}}" value={s("bedNo", "General/B-1")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
              <div><EditableSampleVar sampleKey="ipdNo" variableToken="{{ipdNo}}" value={s("ipdNo", "123")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
              <div><EditableSampleVar sampleKey="ward" variableToken="{{ward}}" value={s("ward", "General Ward")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            </div>
          </div>

          {/* 2-Column Clinical Split */}
          <div className="flex items-stretch gap-4">
            {/* Left Column: Complaints, Vitals, Investigation, Diagnosis */}
            <div style={{ width: `${leftPct}%` }} className="pr-3 border-r border-slate-500 space-y-3 text-[8.5pt] shrink-0">
              {(!hasCustomData || Boolean(s("complaints", (mergedData.complaints || []).join(" | ")).trim())) && (
                <div>
                  <span className="font-bold">
                    <EditableText textKey="complaintsLabel" value={t("complaintsLabel", "Complains of:")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />{" "}
                  </span>
                  <EditableSampleVar sampleKey="complaints" variableToken="{{complaints}}" value={hasCustomData ? s("complaints", (mergedData.complaints || []).join(" | ")) : s("complaints", "Bodyache (Body Pain) | Common Cold | Fever")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                </div>
              )}

              {(!hasCustomData || Boolean(mergedData.vitals && Object.values(mergedData.vitals).some(Boolean))) && (
                <div className="space-y-0.5">
                  <div className="font-bold text-[9.5pt]">
                    <EditableText textKey="vitalsTitle" value={t("vitalsTitle", "Vital Signs")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                  </div>
                  {(!hasCustomData || mergedData.vitals?.weight) && (
                    <div><strong>Weight:-</strong> <EditableSampleVar sampleKey="weight" variableToken="{{weight}}" value={hasCustomData ? (mergedData.vitals?.weight || "") : s("weight", "50 kg")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  )}
                  {(!hasCustomData || mergedData.vitals?.temp) && (
                    <div><strong>Temperature(F):-</strong> <EditableSampleVar sampleKey="temperature" variableToken="{{temperature}}" value={hasCustomData ? (mergedData.vitals?.temp || "") : s("temperature", "96 Axillary (Armpit)")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  )}
                  {(!hasCustomData || mergedData.vitals?.bp) && (
                    <div><strong>Blood Pressure(mmHg):-</strong> <EditableSampleVar sampleKey="bp" variableToken="{{bp}}" value={hasCustomData ? (mergedData.vitals?.bp || "") : s("bp", "120 / 80 Sitting")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  )}
                  {(!hasCustomData || mergedData.vitals?.pulse) && (
                    <div><strong>Pulse(Beats/min):-</strong> <EditableSampleVar sampleKey="pulse" variableToken="{{pulse}}" value={hasCustomData ? (mergedData.vitals?.pulse || "") : s("pulse", "52")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  )}
                  {(!hasCustomData || mergedData.vitals?.respRate) && (
                    <div><strong>Resp. Rate(Breaths/min):-</strong> <EditableSampleVar sampleKey="respRate" variableToken="{{respRate}}" value={hasCustomData ? (mergedData.vitals?.respRate || "") : s("respRate", "52")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
                  )}
                </div>
              )}

              {(!hasCustomData || Boolean((mergedData.investigations || []).length > 0)) && (
                <div className="space-y-0.5">
                  <div className="font-bold text-[9.5pt]">
                    <EditableText textKey="investigationsTitle" value={t("investigationsTitle", "Investigation Test")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                  </div>
                  <EditableSampleVar sampleKey="investigationLine" variableToken="{{investigations}}" value={hasCustomData ? (mergedData.investigations || []).join(" | ") : s("investigationLine", "VITAMIN B-12: Lorem ipsum dolor sit amet, consectetur adipiscing elit.")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                </div>
              )}

              {(!hasCustomData || Boolean(s("diagnosis", mergedData.diagnosis || "").trim())) && (
                <div>
                  <span className="font-bold">
                    <EditableText textKey="diagnosisLabel" value={t("diagnosisLabel", "Diagnosis:")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />{" "}
                  </span>
                  <EditableSampleVar sampleKey="diagnosis" variableToken="{{diagnosis}}" value={hasCustomData ? s("diagnosis", mergedData.diagnosis || "") : s("diagnosis", "Aerophobia | Angioneurotic edema")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                </div>
              )}
            </div>

            {/* Right Column: Rx List */}
            <div className="flex-1 min-w-0 space-y-2.5 text-[8.5pt]">
              <div className="font-bold text-[10pt]">
                <EditableText textKey="rxTitle" value={t("rxTitle", "Rx")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
              </div>

              {hasCustomData ? (
                (mergedData.medicines || []).length > 0 ? (
                  (mergedData.medicines || []).map((m, idx) => (
                    <div key={idx} className="space-y-0.5">
                      <div className="flex justify-between font-bold text-slate-950">
                        <span>{idx + 1}. {m.name}</span>
                        <span>{m.quantity || ""}</span>
                      </div>
                      <div className="text-slate-700 pl-3">
                        {[m.dosage, m.frequency, m.timing, m.duration, m.instructions].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-slate-400 italic text-[8pt]">No medications prescribed</div>
                )
              ) : (
                [1, 2].map((num) => (
                  <div key={num} className="space-y-1">
                    <div className="flex justify-between font-bold text-slate-950">
                      <span>{num}.vial.Dynaford 100 mg/500 mg Injection</span>
                      <span>{t("qtyHeader", "QTY")}</span>
                    </div>
                    <div className="grid grid-cols-[90px_1fr_24px] gap-2 pl-2">
                      <span>1-2.25-5.5-6</span>
                      <span>after Noon - Flexon - Before Food - 4 - 7</span>
                      <span className="text-right">3</span>
                    </div>
                    {num === 1 && (
                      <div className="grid grid-cols-[90px_1fr_24px] gap-2 pl-2">
                        <span>1-0-1</span>
                        <span>10 a.m. - 12 p.m. - After Breakfast - On Wounds - STAT - BID - 2 Day(s)</span>
                        <span className="text-right">3</span>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {config.displayFooter !== false && (
            <div className="pt-8 text-right font-bold text-[9pt] text-slate-950">
              <EditableText textKey="signatoryName" value={hasCustomData ? (mergedData.doctorName || "") : t("signatoryName", "Visual Eyez")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
            </div>
          )}
        </div>
      </div>
    );
  };

  // ============================================================================
  // TEMPLATE 7: LAB / PHARMACY ORDER (PDF 2)
  // ============================================================================
  const renderLabOrder = () => {
    return (
      <div id={id} data-printout-paper style={pageDimensionStyle} className={paperFrameClass}>
        <div>
          {renderStandardHeader({ forceDoctorRight: true })}
          {renderPatientSummaryHeader(
            hasCustomData ? mergedData.tokenNo || "" : "CA-12",
            hasCustomData ? mergedData.time || "" : "21:08:50"
          )}

          {(!hasCustomData || Boolean(mergedData.ipdNo || mergedData.bedNo || mergedData.ward)) && (
            <div className="grid grid-cols-2 gap-6 text-[8.5pt] pb-3 border-b border-slate-400 mb-3">
            <div className="space-y-1">
              <div className="grid grid-cols-[120px_1fr]">
                <span className="font-bold">
                  <EditableText textKey="admittedLabel" value={t("admittedLabel", "Admitted Date & Time :")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                </span>
                <EditableSampleVar sampleKey="admittedDateTime" variableToken="{{admittedDateTime}}" value={s("admittedDateTime", "02/12/2026 21:08:50")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
              <div className="pl-[120px]">
                <EditableSampleVar sampleKey="address" variableToken="{{address}}" value={s("address", "Second Floor, Lal Darwaja, Surat, Gujarat, India")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
              <div className="pl-[120px]">
                <EditableSampleVar sampleKey="shelterId" variableToken="{{shelterId}}" value={s("shelterId", "w-1")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
            </div>
            <div className="space-y-1">
              <div><EditableSampleVar sampleKey="bedNo" variableToken="{{bedNo}}" value={s("bedNo", "General/B-1")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
              <div><EditableSampleVar sampleKey="ipdNo" variableToken="{{ipdNo}}" value={s("ipdNo", "IR-12")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
              <div><EditableSampleVar sampleKey="ward" variableToken="{{ward}}" value={s("ward", "General Ward")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} /></div>
            </div>
          </div>
          )}

          <h2 className="text-center font-bold text-[12pt] text-slate-950 my-3">
            <EditableText textKey="documentBannerTitle" value={t("documentBannerTitle", "LAB/PHARMACY ORDER")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
          </h2>

          <table className="w-full border-collapse border border-slate-500 text-[8.5pt]">
            <thead>
              <tr className="border-b border-slate-500 font-bold text-slate-900">
                <th className="p-1.5 border-r border-slate-400 text-left w-10">NO</th>
                <th className="p-1.5 border-r border-slate-400 text-left w-28">REPORT TYPE</th>
                <th className="p-1.5 border-r border-slate-400 text-left">REPORT</th>
                <th className="p-1.5 border-r border-slate-400 text-left w-28">NOTE</th>
                <th className="p-1.5 text-right w-24">PRICE</th>
              </tr>
            </thead>
            <tbody>
              {labOrders.map((row) => (
                <tr key={row.srNo} className="border-b border-slate-400">
                  <td className="p-1.5 border-r border-slate-400">{row.srNo}</td>
                  <td className="p-1.5 border-r border-slate-400">{row.reportType}</td>
                  <td className="p-1.5 border-r border-slate-400">{row.report}</td>
                  <td className="p-1.5 border-r border-slate-400">{row.note}</td>
                  <td className="p-1.5 text-right">{row.price.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end mt-0.5 text-[8.5pt]">
            <div className="w-64 bg-slate-100 border border-t-0 border-slate-400 flex justify-between px-2 py-1">
              <span className="font-bold">
                <EditableText textKey="totalPriceLabel" value={t("totalPriceLabel", "TOTAL PRICE")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
              </span>
              <span>{labTotalPrice.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
            </div>
          </div>

          {config.displayFooter !== false && (
            <div className="pt-4 space-y-1 text-[8.5pt] font-bold text-slate-950">
              <div><EditableText textKey="preparedByTitle" value={t("preparedByTitle", "Prepared By")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} /></div>
              <div><EditableText textKey="preparedByEntity" value={hasCustomData ? (mergedData.clinicName || "") : t("preparedByEntity", "Visual Eyez")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} /></div>
            </div>
          )}
        </div>
      </div>
    );
  };

  // ============================================================================
  // TEMPLATE 8, 9, 10: OPD BILL (PDF 1), OPD DEPOSIT (PDF 9), OPD RECEIPT (PDF 10)
  // ============================================================================
  const renderFinancialA4 = (kind: "bill" | "deposit" | "receipt") => {
    const defaultBanner =
      kind === "bill"
        ? activeEntity?.bannerTitle ||
          (activeEntity?.isGstEnabled ? "TAX INVOICE" : "OPD BILL")
        : kind === "deposit"
        ? "OPD DEPOSIT PAYMENT"
        : "OPD RECEIPT";
    const showGstColumns = activeEntity
      ? Boolean(activeEntity.isGstEnabled) || taxTotal > 0
      : true;

    return (
      <div id={id} data-printout-paper style={pageDimensionStyle} className={paperFrameClass}>
        <div className="space-y-3 text-[8.5pt]">
          {renderStandardHeader({
            showPinLine: true,
            forceDoctorRight: kind === "deposit",
            hideClinicNameWithLogo: true,
            hideClinicPhone: true,
          })}

          {/* Shaded Banner Box */}
          <div className="bg-slate-200/80 border border-slate-700 text-center font-bold text-[10.5pt] py-1.5 tracking-wide">
            {activeEntity?.bannerTitle && kind === "bill" ? (
              <span>{activeEntity.bannerTitle}</span>
            ) : (
              <EditableText
                textKey="documentBannerTitle"
                value={t("documentBannerTitle", defaultBanner)}
                editable={editable}
                onChange={onEditableTextChange}
                onFocusField={onFieldFocus}
              />
            )}
          </div>

          {/* Bordered 2-Column Metadata Box */}
          <div className="grid grid-cols-12 border border-slate-700 text-[8.5pt]">
            <div className="col-span-6 p-2 border-r border-slate-700 space-y-1">
              <div className="grid grid-cols-[95px_1fr]">
                <span className="font-bold">Patient Name :</span>
                <EditableSampleVar sampleKey="patientName" variableToken="{{patientName}}" value={s("patientName", "Mr. Rahul Pravin Sharma")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
              {(!hasCustomData || Boolean(mergedData.age || mergedData.gender)) && (
                <div className="grid grid-cols-[95px_1fr]">
                  <span className="font-bold">Age/Gender :</span>
                  <span>
                    {[
                      hasCustomData ? (mergedData.age ? String(mergedData.age) : "") : s("age", "26 Day"),
                      hasCustomData ? (mergedData.gender || "") : s("gender", "F"),
                    ]
                      .filter(Boolean)
                      .join(" / ")}
                  </span>
                </div>
              )}
              {(!hasCustomData || Boolean(mergedData.uhid)) && (
                <div className="grid grid-cols-[95px_1fr]">
                  <span className="font-bold">MRD :</span>
                  <EditableSampleVar sampleKey="uhid" variableToken="{{uhid}}" value={s("uhid", "2741")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                </div>
              )}
              {(!hasCustomData || Boolean(mergedData.doctorName)) && (
                <div className="grid grid-cols-[95px_1fr]">
                  <span className="font-bold">{t("inAccOfLabel", "In Acc. Of :")}</span>
                  <span className="font-bold">
                    <EditableSampleVar sampleKey="doctorName" variableToken="{{doctorName}}" value={s("doctorName", "Consulting Doctor")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                  </span>
                </div>
              )}
              {(!hasCustomData || Boolean(mergedData.address)) && (
                <div className="grid grid-cols-[95px_1fr]">
                  <span className="font-bold">Address :</span>
                  <EditableSampleVar sampleKey="address" variableToken="{{address}}" value={s("address", "Lal Darwaja, Surat, Gujarat, India")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                </div>
              )}
            </div>

            <div className="col-span-6 p-2 space-y-1">
              <div className="grid grid-cols-[95px_1fr]">
                <span className="font-bold">
                  {kind === "bill" ? t("billNoLabel", "Bill NO :") : t("receiptNoLabel", "Receipt No :")}
                </span>
                <EditableSampleVar
                  sampleKey={kind === "bill" ? "billNo" : "receiptNo"}
                  variableToken={kind === "bill" ? "{{billNumber}}" : "{{receiptNo}}"}
                  value={s(kind === "bill" ? "billNo" : "receiptNo", kind === "bill" ? "A-35" : "A-40")}
                  editable={editable}
                  showVariables={showVariables}
                  onChange={onSampleValueChange}
                  onFocusField={onFieldFocus}
                />
              </div>
              {kind === "receipt" && s("billNo", "") && (
                <div className="grid grid-cols-[95px_1fr]">
                  <span className="font-bold">{t("billNoLabel", "Bill NO :")}</span>
                  <span className="font-mono font-semibold text-slate-900">{s("billNo", "")}</span>
                </div>
              )}
              <div className="grid grid-cols-[95px_1fr]">
                <span className="font-bold">
                  {kind === "bill" ? t("billDateLabel", "Bill Date :") : t("receiptDateLabel", "Receipt Date :")}
                </span>
                <EditableSampleVar sampleKey="date" variableToken="{{date}}" value={s("date", "02/12/2026")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
              {kind !== "deposit" && (!hasCustomData || Boolean(s("department", ""))) && (
                <div className="grid grid-cols-[95px_1fr]">
                  <span className="font-bold">{t("departmentLabel", "Department :")}</span>
                  <EditableSampleVar sampleKey="department" variableToken="{{department}}" value={s("department", "OPD")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                </div>
              )}
              {kind !== "deposit" && hasCustomData && (
                <div className="grid grid-cols-[95px_1fr] items-center">
                  <span className="font-bold">Payment Status :</span>
                  <span className="font-bold uppercase">
                    {resolvedPaymentStatus === "paid" || resolvedBalanceDue <= 0
                      ? "PAID"
                      : resolvedPaymentStatus === "partially_paid" || resolvedPaidAmount > 0
                      ? "PARTIALLY PAID"
                      : "UNPAID / DUE"}
                  </span>
                </div>
              )}
            </div>
          </div>

          {kind === "receipt" && (
            <div className="space-y-2 pt-1">
              <div className="font-bold text-slate-900">
                <EditableText
                  textKey="receivedIntroTemplate"
                  value={t("receivedIntroTemplate", "Received with thanks, amount of {{receivedAmount}} ₹. towards the following:")}
                  editable={editable}
                  variables={varMap}
                  onChange={onEditableTextChange}
                  onFocusField={onFieldFocus}
                />
              </div>
              <div className="font-bold text-slate-900">
                {t("invoicePrefix", "Invoice:")}{" "}
                <EditableSampleVar sampleKey="invoiceNo" variableToken="{{invoiceNo}}" value={s("invoiceNo", "J-109")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
            </div>
          )}

          {/* Line Items Table */}
          {kind === "deposit" ? (
            <div>
              <table className="w-full border-collapse border border-slate-700 text-[8.5pt]">
                <thead>
                  <tr className="border-b border-slate-700 font-bold">
                    <th className="p-1.5 border-r border-slate-700 text-left">PARTICULARS</th>
                    <th className="p-1.5 text-right w-28">AMOUNT(₹)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-1.5 border-r border-slate-700">
                      DEPOSIT PAYMENT₹ ( <EditableSampleVar sampleKey="depositAmountWords" variableToken="{{amountInWords}}" value={s("depositAmountWords", "ONE HUNDRED ONLY")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />)<br />
                      (By {s("depositBy", "John Snow")}) {s("date", "02/12/2026")} {s("time", "21:10:03")}
                    </td>
                    <td className="p-1.5 text-right font-bold align-top">
                      <EditableSampleVar sampleKey="depositAmount" variableToken="{{billAmount}}" value={s("depositAmount", "100.00")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                    </td>
                  </tr>
                </tbody>
              </table>
              <div className="flex justify-end mt-1">
                <div className="w-72 bg-slate-100 flex justify-between px-2 py-1 text-[8.5pt]">
                  <span className="font-bold">{t("receivedAmountLabel", "RECEIVED AMOUNT(₹)")}</span>
                  <span className="font-bold">{s("depositAmount", "100.00")}</span>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <table className="w-full border-collapse border border-slate-700 text-[8pt]">
                <thead>
                  <tr className="border-b border-slate-700 bg-slate-50 font-bold">
                    <th className="p-1.5 border-r border-slate-700 text-left w-8">NO.</th>
                    <th className="p-1.5 border-r border-slate-700 text-left">PARTICULAR</th>
                    {config.displayHsnCode && <th className="p-1.5 border-r border-slate-700 text-center w-16">{config.hsnCodeLabel || "HSN"}</th>}
                    <th className="p-1.5 border-r border-slate-700 text-right w-10">QTY</th>
                    <th className="p-1.5 border-r border-slate-700 text-right w-16">RATE(₹)</th>
                    <th className="p-1.5 border-r border-slate-700 text-right w-16">DISC(₹)</th>
                    {showGstColumns && (
                      <>
                        <th className="p-1.5 border-r border-slate-700 text-right w-12">GST%</th>
                        <th className="p-1.5 border-r border-slate-700 text-right w-20">TAXABLE(₹)</th>
                        <th className="p-1.5 border-r border-slate-700 text-right w-16">TAX(₹)</th>
                      </>
                    )}
                    <th className="p-1.5 text-right w-20">TOTAL(₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {billingItems.map((it) => {
                    const lineTaxable =
                      it.taxable ?? Math.max(0, it.rate * it.qty - (it.discount || 0));
                    return (
                      <tr key={it.srNo} className="border-b border-slate-400 last:border-b-0">
                        <td className="p-1.5 border-r border-slate-700">{it.srNo}</td>
                        <td className="p-1.5 border-r border-slate-700 font-medium">{it.description}</td>
                        {config.displayHsnCode && <td className="p-1.5 border-r border-slate-700 text-center font-mono text-[7.5pt]">{it.hsn}</td>}
                        <td className="p-1.5 border-r border-slate-700 text-right tabular-nums">{it.qty}</td>
                        <td className="p-1.5 border-r border-slate-700 text-right tabular-nums">
                          {it.rate.toFixed(2)}
                        </td>
                        <td className="p-1.5 border-r border-slate-700 text-right tabular-nums">
                          {(it.discount || 0).toFixed(2)}
                        </td>
                        {showGstColumns && (
                          <>
                            <td className="p-1.5 border-r border-slate-700 text-right tabular-nums">
                              {(it.gstRate ?? 0)}%
                            </td>
                            <td className="p-1.5 border-r border-slate-700 text-right tabular-nums">
                              {lineTaxable.toFixed(2)}
                            </td>
                            <td className="p-1.5 border-r border-slate-700 text-right tabular-nums">
                              {(it.tax || 0).toFixed(2)}
                            </td>
                          </>
                        )}
                        <td className="p-1.5 text-right font-semibold tabular-nums">{it.amount.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="flex flex-wrap justify-between items-start gap-4 mt-2 page-break-inside-avoid">
                <div className="flex-1 min-w-[220px] text-[8pt] text-slate-700 space-y-1">
                  {mergedData.invoiceNotes && (
                    <div className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 rounded">
                      <span className="font-bold text-slate-800">Notes / GST Info: </span>
                      <span>{mergedData.invoiceNotes}</span>
                    </div>
                  )}
                </div>

                <div className="w-76 border border-slate-700 text-[8.5pt]">
                  <div className="bg-slate-50 flex justify-between px-2.5 py-1 border-b border-slate-300">
                    <span className="font-semibold">Gross Amount (₹)</span>
                    <span className="tabular-nums">{grossTotal.toFixed(2)}</span>
                  </div>
                  {discountTotal > 0 && (
                    <div className="flex justify-between px-2.5 py-1 border-b border-slate-300 text-emerald-800">
                      <span className="font-semibold">Total Discount (₹)</span>
                      <span className="tabular-nums">-{discountTotal.toFixed(2)}</span>
                    </div>
                  )}
                  {showGstColumns && (
                    <div className="flex justify-between px-2.5 py-1 border-b border-slate-300">
                      <span className="font-semibold">Taxable Value (₹)</span>
                      <span className="tabular-nums">{taxableTotal.toFixed(2)}</span>
                    </div>
                  )}
                  {taxTotal > 0 && (
                    <>
                      <div className="flex justify-between px-2.5 py-0.5 border-b border-slate-200 text-[8pt] text-slate-600">
                        <span>CGST (₹)</span>
                        <span className="tabular-nums">{(taxTotal / 2).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between px-2.5 py-0.5 border-b border-slate-300 text-[8pt] text-slate-600">
                        <span>SGST (₹)</span>
                        <span className="tabular-nums">{(taxTotal / 2).toFixed(2)}</span>
                      </div>
                    </>
                  )}
                  <div className="bg-slate-100 flex justify-between px-2.5 py-1 border-b border-slate-700">
                    <span className="font-bold">{t("payableAmountLabel", "Net Invoice Total (₹)")}</span>
                    <span className="font-bold tabular-nums">{netTotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between px-2.5 py-1 border-b border-slate-300 text-emerald-800">
                    <span className="font-bold">{t("paidAmountLabel", "Amount Paid (₹)")}</span>
                    <span className="font-bold tabular-nums">{resolvedPaidAmount.toFixed(2)}</span>
                  </div>
                  <div
                    className={`flex justify-between px-2.5 py-1 font-bold ${
                      resolvedBalanceDue > 0 ? "bg-amber-50 text-rose-800" : "bg-slate-50 text-slate-900"
                    }`}
                  >
                    <span>Balance Due (₹)</span>
                    <span className="tabular-nums">{resolvedBalanceDue.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* Payment Transactions & Receipt Ledger */}
              {hasCustomData && (
                <div className="mt-3 border border-slate-700 page-break-inside-avoid">
                  <div className="bg-slate-100 px-2.5 py-1 border-b border-slate-700 flex items-center justify-between text-[8pt] font-bold uppercase tracking-wide text-slate-800">
                    <span>Payment Transactions &amp; Settlement Ledger</span>
                    <span>
                      Paid: ₹{resolvedPaidAmount.toFixed(2)} | Due: ₹{resolvedBalanceDue.toFixed(2)}
                    </span>
                  </div>
                  {paymentTransactions.length === 0 ? (
                    <div className="px-2.5 py-2 text-[8pt] text-slate-600">
                      No payment received yet. Entire balance of{" "}
                      <span className="font-bold text-slate-900">
                        ₹{resolvedBalanceDue.toFixed(2)}
                      </span>{" "}
                      is due.
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-[8pt]">
                      <thead>
                        <tr className="border-b border-slate-400 bg-slate-50 font-semibold text-slate-700">
                          <th className="p-1.5 border-r border-slate-300 text-left">Receipt #</th>
                          <th className="p-1.5 border-r border-slate-300 text-left">Date &amp; Time</th>
                          <th className="p-1.5 border-r border-slate-300 text-left">Mode</th>
                          <th className="p-1.5 border-r border-slate-300 text-left">Reference / Txn ID</th>
                          <th className="p-1.5 text-right">Amount Paid (₹)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paymentTransactions.map((pt, idx) => (
                          <tr key={idx} className="border-b border-slate-300 last:border-b-0">
                            <td className="p-1.5 border-r border-slate-300 font-mono font-semibold">
                              {pt.receiptNumber}
                            </td>
                            <td className="p-1.5 border-r border-slate-300 tabular-nums">
                              {new Date(pt.paymentTimestamp).toLocaleString("en-IN")}
                            </td>
                            <td className="p-1.5 border-r border-slate-300 uppercase font-medium">
                              {pt.paymentMode}
                            </td>
                            <td className="p-1.5 border-r border-slate-300 font-mono">
                              {pt.transactionReference || "—"}
                            </td>
                            <td className="p-1.5 text-right font-bold tabular-nums">
                              {Number(pt.amount || 0).toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Amount in Words / Payment Mode / For Clinic / Signatory */}
          <div className="pt-2 space-y-3 page-break-inside-avoid">
            {kind !== "bill" && (
              <div className="flex justify-between items-baseline">
                <div>
                  <span className="font-bold">{t("paymentModeLabel", "Payment Mode:")} </span>
                  <EditableSampleVar sampleKey="paymentMode" variableToken="{{paymentMode}}" value={s("paymentMode", kind === "deposit" ? "Card" : "CASH")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
                </div>
                {kind === "deposit" && (
                  <div>
                    <EditableText textKey="forClinicText" value={hasCustomData ? `For, ${activeEntity?.name || clinicNameValue || "Clinic"}` : t("forClinicText", "For, Visual eyez india: re-vision optometry")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-between items-baseline gap-4">
              <div>
                {kind !== "deposit" && (
                  <EditableSampleVar
                    sampleKey="amountInWords"
                    variableToken="{{amountInWords}}"
                    value={
                      hasCustomData
                        ? amountInWordsINR(kind === "receipt" ? resolvedPaidAmount : netTotal)
                        : s("amountInWords", kind === "bill" ? "₹THREE HUNDRED FORTY FIVE ONLY" : "₹THREE HUNDRED FORTY FIVE ONLY")
                    }
                    editable={editable}
                    showVariables={showVariables}
                    onChange={onSampleValueChange}
                    onFocusField={onFieldFocus}
                  />
                )}
              </div>
              {kind !== "deposit" && (
                <div className="text-right shrink-0">
                  <EditableText
                    textKey="forClinicText"
                    value={hasCustomData ? `For, ${activeEntity?.name || clinicNameValue || "Clinic"}` : t("forClinicText", kind === "bill" ? "For, Visual eyez india: re-vision optometry" : "For, Visual Eyez India: RE-Vision Optometry")}
                    editable={editable}
                    onChange={onEditableTextChange}
                    onFocusField={onFieldFocus}
                  />
                </div>
              )}
            </div>

            {config.displaySignature !== false && (
              <div className="text-right pt-6 font-medium text-slate-900">
                <EditableText textKey="signatoryLabel" value={t("signatoryLabel", "AUTHORIZED SIGNATORY")} editable={editable} onChange={onEditableTextChange} onFocusField={onFieldFocus} />
              </div>
            )}

            {config.displayOperatorName !== false && (varMap.operatorName || !hasCustomData) && (
              <div className="text-[8.5pt]">
                <span className="font-bold">{t("operatorLabel", "OPERATOR NAME:")} </span>
                <EditableSampleVar sampleKey="operatorName" variableToken="{{operatorName}}" value={varMap.operatorName || (hasCustomData ? "" : "Dr. John Snow")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />{" "}
                [ {s("date", "02/12/2026")} {s("time", kind === "bill" ? "21:09:13" : kind === "deposit" ? "21:10:03" : "21:09:47")} ]
              </div>
            )}

            {config.displayBarcode !== false && kind !== "deposit" && (varMap.billNumber || !hasCustomData) && (
              <div className="pt-2">
                {hasCustomData ? (
                  <div className="inline-flex flex-col items-center">
                    <svg width="160" height="32" viewBox="0 0 160 32" className="text-slate-900">
                      {Array.from({ length: 32 }).map((_, idx) => {
                        const code = (varMap.billNumber || "INV").charCodeAt(idx % Math.max(1, (varMap.billNumber || "INV").length));
                        const w = (code + idx) % 3 === 0 ? 3 : (code + idx) % 2 === 0 ? 2 : 1;
                        return (
                          <rect key={idx} x={idx * 5} y={0} width={w} height={26} fill="currentColor" />
                        );
                      })}
                    </svg>
                    <span className="text-[7.5pt] font-mono tracking-widest text-slate-700">{varMap.billNumber}</span>
                  </div>
                ) : (
                  <img src="/assets/print/barcode-sample.svg" alt="Bill Barcode" className="h-10 object-contain" />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ============================================================================
  // TEMPLATE 11: THERMAL PRINT (PDF 11 — 80mm Receipt)
  // ============================================================================
  const renderThermalBill = () => {
    return (
      <div id={id} data-printout-paper style={pageDimensionStyle} className={paperFrameClass}>
        <div className="space-y-1.5 text-[8.5pt] font-sans">
          {(clinicNameValue || activeLogoSrc) && (
            <div className="text-center border-b border-dashed border-slate-400 pb-1.5 space-y-0.5">
              {config.includeLogo !== false && activeLogoSrc && (
                <img
                  src={activeLogoSrc}
                  alt={clinicNameValue || "Clinic Logo"}
                  className="h-7 w-auto mx-auto object-contain mb-0.5"
                />
              )}
              {clinicNameValue && (
                <div className="font-extrabold text-[9.5pt] uppercase leading-tight text-slate-950">
                  {clinicNameValue}
                </div>
              )}
              {clinicAddressValue && (
                <div className="text-[7pt] text-slate-600 leading-snug">
                  {clinicAddressValue}
                </div>
              )}
              {clinicPhoneValue && (
                <div className="text-[7pt] font-semibold text-slate-700">
                  Tel: {clinicPhoneValue}
                </div>
              )}
              {activeGstin && (
                <div className="text-[7pt] font-mono font-bold text-slate-900">
                  GSTIN: {activeGstin}
                </div>
              )}
            </div>
          )}

          <div className="text-center font-bold text-[11pt] border-b border-slate-800 pb-1">
            <EditableText
              textKey="documentBannerTitle"
              value={
                activeEntity?.bannerTitle ||
                (activeEntity?.isGstEnabled ? "TAX INVOICE" : t("documentBannerTitle", config.billHeader || "OPD BILL"))
              }
              editable={editable}
              onChange={onEditableTextChange}
              onFocusField={onFieldFocus}
            />
          </div>

          <div className="space-y-0.5 border-b border-slate-800 pb-1.5 text-[8.5pt]">
            <div className="grid grid-cols-[100px_1fr]">
              <span className="font-bold">PATIENT NAME:</span>
              <EditableSampleVar sampleKey="patientName" variableToken="{{patientName}}" value={s("patientName", "MR. RAHUL PRAVIN SHARMA")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
            </div>
            {(!hasCustomData || Boolean(mergedData.age || mergedData.gender)) && (
              <div className="grid grid-cols-[100px_1fr]">
                <span className="font-bold">AGE/GENDER:</span>
                <span>
                  {[
                    hasCustomData ? (mergedData.age ? String(mergedData.age) : "") : s("age", "26 Day"),
                    hasCustomData ? (mergedData.gender || "") : s("gender", "F"),
                  ]
                    .filter(Boolean)
                    .join(" / ")}
                </span>
              </div>
            )}
            {(!hasCustomData || Boolean(mergedData.uhid)) && (
              <div className="grid grid-cols-[100px_1fr]">
                <span className="font-bold">MRD:</span>
                <EditableSampleVar sampleKey="uhid" variableToken="{{uhid}}" value={s("uhid", "2741")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
            )}
            {(!hasCustomData || Boolean(mergedData.doctorName)) && (
              <div className="grid grid-cols-[100px_1fr]">
                <span className="font-bold">IN ACC. OF:</span>
                <EditableSampleVar sampleKey="doctorName" variableToken="{{doctorName}}" value={s("doctorName", "Consulting Doctor")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
            )}
            <div className="grid grid-cols-[100px_1fr]">
              <span className="font-bold">BILL DATE:</span>
              <EditableSampleVar sampleKey="date" variableToken="{{date}}" value={s("date", "02/12/2026")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
            </div>
            {(!hasCustomData || Boolean(s("department", ""))) && (
              <div className="grid grid-cols-[100px_1fr]">
                <span className="font-bold">DEPARTMENT:</span>
                <EditableSampleVar sampleKey="department" variableToken="{{department}}" value={s("department", "OPD")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
            )}
            <div className="grid grid-cols-[100px_1fr]">
              <span className="font-bold">BILL NO:</span>
              <EditableSampleVar sampleKey="billNo" variableToken="{{billNumber}}" value={s("billNo", "A-35")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
            </div>
            {hasCustomData && (
              <div className="grid grid-cols-[100px_1fr]">
                <span className="font-bold">STATUS:</span>
                <span className="font-bold uppercase">
                  {resolvedPaymentStatus === "paid" || resolvedBalanceDue <= 0
                    ? "PAID"
                    : resolvedPaymentStatus === "partially_paid" || resolvedPaidAmount > 0
                    ? "PARTIALLY PAID"
                    : "UNPAID / DUE"}
                </span>
              </div>
            )}
          </div>

          <table className="w-full text-[8pt] border-collapse">
            <thead>
              <tr className="font-bold border-b border-slate-300">
                <th className="py-1 text-left w-5">S.</th>
                <th className="py-1 text-left">Item</th>
                <th className="py-1 text-center w-8">Unit</th>
                <th className="py-1 text-right w-12">Rate</th>
                <th className="py-1 text-right w-10">Disc</th>
                <th className="py-1 text-right w-14">Amount</th>
              </tr>
            </thead>
            <tbody>
              {billingItems.map((b) => (
                <tr key={b.srNo} className="align-top">
                  <td className="py-0.5">{b.srNo}</td>
                  <td className="py-0.5">{b.description}</td>
                  <td className="py-0.5 text-center">{b.qty}</td>
                  <td className="py-0.5 text-right">{b.rate.toFixed(2)}</td>
                  <td className="py-0.5 text-right">{(b.discount || 0).toFixed(2)}</td>
                  <td className="py-0.5 text-right">{b.amount.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="space-y-0.5 text-[8pt] pt-1">
            <div className="bg-slate-100 flex justify-between px-1.5 py-1">
              <span className="font-bold">{t("billedAmountLabel", "Gross Amount(₹)")}</span>
              <span>{grossTotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between px-1.5 py-1">
              <span className="font-bold">{t("totalDiscountLabel", "Total Discount(₹)")}</span>
              <span>{hasCustomData ? discountTotal.toFixed(2) : s("totalDiscount", "100.00")}</span>
            </div>
            <div className="bg-slate-100 flex justify-between px-1.5 py-1">
              <span className="font-bold">{t("totalTaxLabel", "Total GST / Tax(₹)")}</span>
              <span>{hasCustomData ? taxTotal.toFixed(2) : s("totalTax", "100.00")}</span>
            </div>
            <div className="flex justify-between px-1.5 py-1">
              <span className="font-bold">{t("payableAmountLabel", "Net Invoice Total(₹)")}</span>
              <span className="font-bold">{netTotal.toFixed(2)}</span>
            </div>
            <div className="bg-slate-100 flex justify-between px-1.5 py-1">
              <span className="font-bold">{t("paidAmountLabel", "Paid Amount(₹)")}</span>
              <span className="font-bold">
                {hasCustomData ? resolvedPaidAmount.toFixed(2) : s("paidAmount", "45.00")}
              </span>
            </div>
            <div className="flex justify-between px-1.5 py-1">
              <span className="font-bold">{t("netPayableLabel", "Balance Due(₹)")}</span>
              <span className="font-bold">
                {hasCustomData
                  ? resolvedBalanceDue.toFixed(2)
                  : s("netPayable", grossTotal - discountTotal - 45 > 0 ? "300.00" : netTotal.toFixed(2))}
              </span>
            </div>
          </div>

          {hasCustomData && paymentTransactions.length > 0 && (
            <div className="border-t border-dashed border-slate-400 pt-1 text-[7.5pt] space-y-0.5">
              <div className="font-bold uppercase">Payment Transactions:</div>
              {paymentTransactions.map((pt, i) => (
                <div key={i} className="flex justify-between">
                  <span>
                    {pt.receiptNumber} ({pt.paymentMode.toUpperCase()})
                  </span>
                  <span className="font-semibold">₹{Number(pt.amount || 0).toFixed(2)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-dashed border-slate-400 pt-1.5 space-y-1 text-[8pt] page-break-inside-avoid">
            <div>
              <EditableSampleVar
                sampleKey="amountInWords"
                variableToken="{{amountInWords}}"
                value={
                  hasCustomData
                    ? amountInWordsINR(netTotal)
                    : s("amountInWords", "(₹) THREE HUNDRED FORTY FIVE ONLY")
                }
                editable={editable}
                showVariables={showVariables}
                onChange={onSampleValueChange}
                onFocusField={onFieldFocus}
              />
            </div>
            {config.displayOperatorName !== false && (varMap.operatorName || !hasCustomData) && (
              <div>
                <span className="font-bold">{t("operatorLabel", "OPERATOR NAME:")} </span>
                <EditableSampleVar sampleKey="operatorName" variableToken="{{operatorName}}" value={varMap.operatorName || (hasCustomData ? "" : "Dr. John Snow")} editable={editable} showVariables={showVariables} onChange={onSampleValueChange} onFocusField={onFieldFocus} />
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  let content: React.ReactNode;
  switch (templateType) {
    case "opd_treatment":
      content = renderOpdTreatment();
      break;
    case "opd_case_paper":
      content = renderOpdCasePaper();
      break;
    case "opd_consent_form":
      content = renderOpdConsentForm();
      break;
    case "ipd_document":
      content = renderIpdDocument();
      break;
    case "ipd_treatment":
      content = renderIpdTwoColumnClinical(false);
      break;
    case "ipd_initial_assessment":
      content = renderIpdTwoColumnClinical(true);
      break;
    case "lab_order":
      content = renderLabOrder();
      break;
    case "opd_billing":
      content = renderFinancialA4("bill");
      break;
    case "opd_deposit":
      content = renderFinancialA4("deposit");
      break;
    case "opd_receipt":
      content = renderFinancialA4("receipt");
      break;
    case "thermal_print":
      content = renderThermalBill();
      break;
    default:
      content = renderOpdTreatment();
  }

  const printPageSizeRule = isThermal
    ? "80mm auto"
    : pageSize === "A5"
    ? "A5 portrait"
    : "A4 portrait";
  const printPageMarginRule = isThermal ? "2mm" : pageSize === "A5" ? "8mm" : "10mm";

  return (
    <div
      data-print-zoom-wrapper
      style={
        zoom !== 1
          ? {
              zoom,
            }
          : undefined
      }
      className={cn("flex justify-center items-start h-auto self-start shrink-0 print:block print:transform-none", className)}
    >
      {zoom >= 0.25 && (
        <style media="print">{`@page { size: ${printPageSizeRule}; margin: ${printPageMarginRule}; } @media print { [data-printout-paper] { padding: 0 !important; width: 100% !important; min-height: 0 !important; } }`}</style>
      )}
      {content}
    </div>
  );
}
