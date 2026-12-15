"use client";

import * as React from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { normalizePhoneE164 } from "@/lib/phone";
import { handleEnterNavigation } from "@/utils/form-navigation";
import {
  UserRound,
  Phone,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Search,
  UserCheck,
  Loader2,
  X,
  ChevronDown,
  ChevronUp,
  Plus,
} from "lucide-react";
import { DateInputDDMMYYYY } from "@/components/ui/date-input-ddmmyyyy";

export interface DraftPatientFormValue {
  fullName: string;
  phone: string;
  gender: "" | "male" | "female" | "other";
  age: string;
  dateOfBirth: string;
  email: string;
  bloodGroup: string;
  address: string;
  city: string;
  pincode: string;
  allergies: string[];
  chronicConditions: string[];
  emergencyContactName: string;
  emergencyContactPhone: string;
  referralSource: string;
  referringDoctorName: string;
}

export const EMPTY_DRAFT_PATIENT_FORM: DraftPatientFormValue = {
  fullName: "",
  phone: "",
  gender: "",
  age: "",
  dateOfBirth: "",
  email: "",
  bloodGroup: "",
  address: "",
  city: "",
  pincode: "",
  allergies: [],
  chronicConditions: [],
  emergencyContactName: "",
  emergencyContactPhone: "",
  referralSource: "",
  referringDoctorName: "",
};

export interface AiExtractedPatientFlags {
  fullName: boolean;
  phone: boolean;
  gender: boolean;
  age: boolean;
  dateOfBirth?: boolean;
  email?: boolean;
  bloodGroup?: boolean;
  address?: boolean;
  city?: boolean;
  pincode?: boolean;
  allergies?: boolean;
  chronicConditions?: boolean;
  emergencyContactName?: boolean;
  emergencyContactPhone?: boolean;
  referralSource?: boolean;
  referringDoctorName?: boolean;
}

export interface PatientDraftValidation {
  isValid: boolean;
  missingCount: number;
  errors: {
    fullName?: string;
    phone?: string;
    gender?: string;
    age?: string;
  };
}

export function validateDraftPatientForm(value: DraftPatientFormValue): PatientDraftValidation {
  const errors: PatientDraftValidation["errors"] = {};

  if (!value.fullName || value.fullName.trim().length < 2) {
    errors.fullName = "Patient full name is required (min 2 characters).";
  }

  if (!value.phone || !value.phone.trim()) {
    errors.phone = "Mobile number is required.";
  } else if (normalizePhoneE164(value.phone) === null) {
    errors.phone = "Enter a valid 10-digit Indian or E.164 mobile number.";
  }

  if (value.gender !== "male" && value.gender !== "female" && value.gender !== "other") {
    errors.gender = "Please select patient gender.";
  }

  if (value.age && value.age.trim() !== "") {
    const parsedAge = Number(value.age);
    if (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120) {
      errors.age = "Age must be 0–120.";
    }
  }

  const missingCount = [errors.fullName, errors.phone, errors.gender].filter(Boolean).length;

  return {
    isValid: Object.keys(errors).length === 0,
    missingCount,
    errors,
  };
}

export interface PatientDraftDetailsCardRef {
  focusFirstInvalid: () => void;
}

interface PatientDraftDetailsCardProps {
  value: DraftPatientFormValue;
  onChange: (next: DraftPatientFormValue) => void;
  aiExtractedFlags: AiExtractedPatientFlags;
  showErrors: boolean;
  onLinkExistingPatient: (patientId: string) => Promise<void>;
  isBinding?: boolean;
}

interface LookupPatientMatch {
  id: string;
  fullName: string;
  uhid: string;
  phone: string;
  gender: string;
  age?: number | null;
}

export const PatientDraftDetailsCard = React.forwardRef<
  PatientDraftDetailsCardRef,
  PatientDraftDetailsCardProps
>(function PatientDraftDetailsCard(
  {
    value,
    onChange,
    aiExtractedFlags,
    showErrors,
    onLinkExistingPatient,
    isBinding = false,
  },
  ref
) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const nameInputRef = React.useRef<HTMLInputElement | null>(null);
  const phoneInputRef = React.useRef<HTMLInputElement | null>(null);
  const genderGroupRef = React.useRef<HTMLDivElement | null>(null);

  const [phoneMatch, setPhoneMatch] = React.useState<LookupPatientMatch | null>(null);
  const [isLookingUpPhone, setIsLookingUpPhone] = React.useState(false);

  const [showLinkSearch, setShowLinkSearch] = React.useState(false);
  const [linkQuery, setLinkQuery] = React.useState("");
  const [linkResults, setLinkResults] = React.useState<LookupPatientMatch[]>([]);
  const [isSearchingExisting, setIsSearchingExisting] = React.useState(false);

  const hasExtendedData = Boolean(
    value.dateOfBirth ||
      value.email ||
      value.bloodGroup ||
      value.address ||
      value.city ||
      value.pincode ||
      value.allergies.length > 0 ||
      value.chronicConditions.length > 0 ||
      value.emergencyContactName ||
      value.emergencyContactPhone ||
      value.referralSource ||
      value.referringDoctorName
  );
  const [showExtended, setShowExtended] = React.useState(false);
  const [allergyDraft, setAllergyDraft] = React.useState("");
  const [conditionDraft, setConditionDraft] = React.useState("");

  React.useEffect(() => {
    if (hasExtendedData) {
      void Promise.resolve().then(() => setShowExtended(true));
    }
  }, [hasExtendedData]);

  const validation = React.useMemo(() => validateDraftPatientForm(value), [value]);
  const normalizedPhone = React.useMemo(() => normalizePhoneE164(value.phone), [value.phone]);

  React.useImperativeHandle(
    ref,
    () => ({
      focusFirstInvalid: () => {
        containerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        if (validation.errors.fullName) {
          nameInputRef.current?.focus();
        } else if (validation.errors.phone) {
          phoneInputRef.current?.focus();
        } else if (validation.errors.gender) {
          const firstRadio = genderGroupRef.current?.querySelector("button") as HTMLButtonElement | null;
          firstRadio?.focus();
        }
      },
    }),
    [validation.errors]
  );

  // Live returning-patient detection when a valid mobile number is present
  React.useEffect(() => {
    if (!normalizedPhone) {
      setPhoneMatch(null);
      setIsLookingUpPhone(false);
      return;
    }

    let cancelled = false;
    setIsLookingUpPhone(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/crm/patients/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone: normalizedPhone,
            fullName: value.fullName || undefined,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.isReturning && data.patient) {
          setPhoneMatch(data.patient);
        } else if (!cancelled) {
          setPhoneMatch(null);
        }
      } catch {
        if (!cancelled) setPhoneMatch(null);
      } finally {
        if (!cancelled) setIsLookingUpPhone(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [normalizedPhone, value.fullName]);

  // Inline existing patient directory search
  React.useEffect(() => {
    if (!showLinkSearch) return;
    const q = linkQuery.trim();
    if (q.length < 2) {
      setLinkResults([]);
      setIsSearchingExisting(false);
      return;
    }

    let cancelled = false;
    setIsSearchingExisting(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/crm/patients?query=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) {
          setLinkResults((data.patients || []).slice(0, 6));
        }
      } catch {
        if (!cancelled) setLinkResults([]);
      } finally {
        if (!cancelled) setIsSearchingExisting(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showLinkSearch, linkQuery]);

  const updateField = <K extends keyof DraftPatientFormValue>(
    key: K,
    fieldVal: DraftPatientFormValue[K]
  ) => {
    onChange({ ...value, [key]: fieldVal });
  };

  return (
    <div ref={containerRef} data-form-container="true">
      <Card
        className={cn(
          "border shadow-2xs bg-white transition-colors",
          showErrors && !validation.isValid
            ? "border-rose-300 ring-1 ring-rose-200"
            : !validation.isValid
            ? "border-amber-200"
            : "border-emerald-200"
        )}
      >
        <CardHeader
          className={cn(
            "py-2.5 px-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2",
            showErrors && !validation.isValid
              ? "bg-rose-50/70 border-rose-200"
              : !validation.isValid
              ? "bg-amber-50/60 border-amber-200/80"
              : "bg-emerald-50/50 border-emerald-200/80"
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            <UserRound
              className={cn(
                "h-4 w-4 shrink-0",
                showErrors && !validation.isValid
                  ? "text-rose-600"
                  : !validation.isValid
                  ? "text-amber-600"
                  : "text-emerald-600"
              )}
            />
            <CardTitle className="text-xs font-bold text-slate-900 tracking-wide uppercase">
              Patient Details
            </CardTitle>

            {validation.isValid ? (
              <Badge
                variant="outline"
                className="text-[10px] py-0 h-5 bg-emerald-100/80 text-emerald-800 border-emerald-300 gap-1 font-semibold"
              >
                <CheckCircle2 className="h-3 w-3" />
                Ready
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className={cn(
                  "text-[10px] py-0 h-5 gap-1 font-semibold",
                  showErrors
                    ? "bg-rose-100 text-rose-800 border-rose-300"
                    : "bg-amber-100 text-amber-800 border-amber-300"
                )}
              >
                <AlertCircle className="h-3 w-3" />
                {validation.missingCount} Required
              </Badge>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowLinkSearch((v) => !v)}
            disabled={isBinding}
            className="h-7 text-[11px] gap-1.5 bg-white border-slate-200 text-slate-700 hover:border-[#2563EB] hover:text-[#2563EB] cursor-pointer self-start sm:self-auto"
          >
            {showLinkSearch ? <X className="h-3 w-3" /> : <Search className="h-3 w-3" />}
            {showLinkSearch ? "Close Search" : "Link Existing Patient"}
          </Button>
        </CardHeader>

        <CardContent className="p-3.5 sm:p-4 space-y-3">
          {/* Optional Inline Existing Patient Search */}
          {showLinkSearch && (
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 animate-in fade-in-50 duration-150">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                <Input
                  value={linkQuery}
                  onChange={(e) => setLinkQuery(e.target.value)}
                  placeholder="Search registered patient by name, mobile, or UHID..."
                  className="h-8 pl-8 text-xs bg-white"
                  autoFocus
                />
                {isSearchingExisting && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB] absolute right-2.5 top-2.5" />
                )}
              </div>

              {linkQuery.trim().length >= 2 && (
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-200/70 bg-white rounded-md border border-slate-200">
                  {linkResults.length === 0 && !isSearchingExisting ? (
                    <div className="p-2.5 text-[11px] text-slate-500 text-center">
                      No registered patients match &quot;{linkQuery.trim()}&quot;. Fill the form below to register as walk-in.
                    </div>
                  ) : (
                    linkResults.map((pt) => (
                      <button
                        key={pt.id}
                        type="button"
                        disabled={isBinding}
                        onClick={() => onLinkExistingPatient(pt.id)}
                        className="w-full px-3 py-2 text-left hover:bg-blue-50/70 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {pt.fullName}{" "}
                            <span className="font-mono text-[10px] text-[#2563EB] font-normal">
                              ({pt.uhid})
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {pt.phone} • <span className="capitalize">{pt.gender}</span>
                            {pt.age != null ? ` • ${pt.age} Yrs` : ""}
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-[#2563EB] shrink-0 flex items-center gap-1">
                          <UserCheck className="h-3.5 w-3.5" />
                          Link
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* Patient Form Grid (Enter-as-Tab enabled) */}
          <div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-start"
            onKeyDown={(e) => handleEnterNavigation(e, { container: containerRef.current })}
          >
            {/* 1. Patient Full Name * */}
            <div className="lg:col-span-4 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <label
                  htmlFor="copilot-patient-name"
                  className="text-[11px] font-semibold text-slate-700 flex items-center gap-1"
                >
                  <span>Patient Full Name</span>
                  <span className="text-rose-600 font-bold" aria-hidden="true">
                    *
                  </span>
                </label>
                {aiExtractedFlags.fullName && value.fullName.trim() && (
                  <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200">
                    <Sparkles className="h-2.5 w-2.5" />
                    AI Filled
                  </span>
                )}
              </div>
              <Input
                id="copilot-patient-name"
                ref={nameInputRef}
                value={value.fullName}
                onChange={(e) => updateField("fullName", e.target.value)}
                placeholder="Enter full name (e.g. Rajesh Kumar)"
                aria-required="true"
                aria-invalid={showErrors && Boolean(validation.errors.fullName)}
                className={cn(
                  "h-9 text-[13px]",
                  showErrors && validation.errors.fullName
                    ? "border-rose-500 bg-rose-50/30 focus-visible:ring-rose-500"
                    : !value.fullName.trim()
                    ? "border-amber-300/90 bg-amber-50/20"
                    : "border-slate-200"
                )}
              />
              {showErrors && validation.errors.fullName && (
                <p className="text-[10px] font-medium text-rose-600">{validation.errors.fullName}</p>
              )}
            </div>

            {/* 2. Mobile Number * */}
            <div className="lg:col-span-4 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <label
                  htmlFor="copilot-patient-phone"
                  className="text-[11px] font-semibold text-slate-700 flex items-center gap-1"
                >
                  <span>Mobile Number</span>
                  <span className="text-rose-600 font-bold" aria-hidden="true">
                    *
                  </span>
                </label>
                {aiExtractedFlags.phone && value.phone.trim() ? (
                  <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200">
                    <Sparkles className="h-2.5 w-2.5" />
                    AI Filled
                  </span>
                ) : normalizedPhone ? (
                  <span className="text-[9px] font-mono font-semibold text-emerald-700">
                    {normalizedPhone}
                  </span>
                ) : null}
              </div>
              <div className="relative">
                <Phone className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                <Input
                  id="copilot-patient-phone"
                  ref={phoneInputRef}
                  type="tel"
                  value={value.phone}
                  onChange={(e) => updateField("phone", e.target.value)}
                  placeholder="10-digit mobile (e.g. 9876543210)"
                  aria-required="true"
                  aria-invalid={showErrors && Boolean(validation.errors.phone)}
                  className={cn(
                    "h-9 text-[13px] pl-8",
                    showErrors && validation.errors.phone
                      ? "border-rose-500 bg-rose-50/30 focus-visible:ring-rose-500"
                      : !value.phone.trim()
                      ? "border-amber-300/90 bg-amber-50/20"
                      : "border-slate-200"
                  )}
                />
                {isLookingUpPhone && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB] absolute right-2.5 top-2.5" />
                )}
              </div>
              {showErrors && validation.errors.phone && (
                <p className="text-[10px] font-medium text-rose-600">{validation.errors.phone}</p>
              )}
            </div>

            {/* 3. Gender * */}
            <div className="lg:col-span-3 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-slate-700 flex items-center gap-1">
                  <span>Gender</span>
                  <span className="text-rose-600 font-bold" aria-hidden="true">
                    *
                  </span>
                </span>
                {aiExtractedFlags.gender && value.gender && (
                  <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200">
                    <Sparkles className="h-2.5 w-2.5" />
                    AI Filled
                  </span>
                )}
              </div>
              <div
                ref={genderGroupRef}
                role="radiogroup"
                aria-label="Patient gender"
                className={cn(
                  "grid grid-cols-3 gap-1 p-0.5 rounded-lg border h-9",
                  showErrors && validation.errors.gender
                    ? "border-rose-500 bg-rose-50/30"
                    : !value.gender
                    ? "border-amber-300/90 bg-amber-50/20"
                    : "border-slate-200 bg-slate-50"
                )}
              >
                {(
                  [
                    { id: "male", label: "Male" },
                    { id: "female", label: "Female" },
                    { id: "other", label: "Other" },
                  ] as const
                ).map((opt) => {
                  const selected = value.gender === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => updateField("gender", opt.id)}
                      className={cn(
                        "rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center justify-center",
                        selected
                          ? "bg-[#2563EB] text-white shadow-2xs"
                          : "text-slate-600 hover:text-slate-900 hover:bg-white/80"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {showErrors && validation.errors.gender && (
                <p className="text-[10px] font-medium text-rose-600">{validation.errors.gender}</p>
              )}
            </div>

            {/* 4. Age (Optional) */}
            <div className="lg:col-span-1 space-y-1">
              <label
                htmlFor="copilot-patient-age"
                className="text-[11px] font-semibold text-slate-700 block truncate"
              >
                Age
              </label>
              <Input
                id="copilot-patient-age"
                type="number"
                min={0}
                max={120}
                value={value.age}
                onChange={(e) => updateField("age", e.target.value)}
                placeholder="Yrs"
                className={cn(
                  "h-9 text-[13px] px-2",
                  showErrors && validation.errors.age ? "border-rose-500" : "border-slate-200"
                )}
              />
              {showErrors && validation.errors.age && (
                <p className="text-[10px] font-medium text-rose-600">{validation.errors.age}</p>
              )}
            </div>
          </div>

          {/* Returning Patient Match Suggestion Banner */}
          {phoneMatch && (
            <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs animate-in fade-in-50 duration-150">
              <div className="flex items-center gap-2 text-blue-900">
                <UserCheck className="h-4 w-4 text-[#2563EB] shrink-0" />
                <span>
                  Existing patient found for <strong>{phoneMatch.phone}</strong>:{" "}
                  <strong>{phoneMatch.fullName}</strong>{" "}
                  <span className="font-mono text-[11px] text-blue-700">({phoneMatch.uhid})</span>
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={isBinding}
                onClick={() => onLinkExistingPatient(phoneMatch.id)}
                className="h-7 text-[11px] bg-[#2563EB] hover:bg-blue-700 text-white gap-1 cursor-pointer"
              >
                {isBinding ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <UserCheck className="h-3 w-3" />
                )}
                Use Existing &amp; Check Allergies
              </Button>
            </div>
          )}

          {/* Extended Patient Profile (Auto-expands when dictated) */}
          <div className="border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={() => setShowExtended((v) => !v)}
              className="flex items-center justify-between w-full text-left text-[11px] font-bold text-slate-600 hover:text-slate-900 py-1 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <span>Extended Patient Details (DOB, Address, Allergies, History, Emergency & Referral)</span>
                {hasExtendedData && (
                  <Badge className="text-[10px] bg-blue-50 text-blue-700 border border-blue-200">
                    Populated
                  </Badge>
                )}
              </span>
              {showExtended ? (
                <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              )}
            </button>

            {showExtended && (
              <div className="mt-3 space-y-3 bg-slate-50/70 border border-slate-200/80 rounded-xl p-3">
                {/* Demographics & Contact */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Date of Birth
                    </label>
                    <DateInputDDMMYYYY
                      value={value.dateOfBirth}
                      onChange={(iso) => updateField("dateOfBirth", iso)}
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Email Address
                    </label>
                    <Input
                      type="email"
                      value={value.email}
                      onChange={(e) => updateField("email", e.target.value)}
                      placeholder="patient@example.com"
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Blood Group
                    </label>
                    <select
                      value={value.bloodGroup}
                      onChange={(e) => updateField("bloodGroup", e.target.value)}
                      className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
                    >
                      <option value="">Select...</option>
                      {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Address */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-6 space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Address / Locality
                    </label>
                    <Input
                      value={value.address}
                      onChange={(e) => updateField("address", e.target.value)}
                      placeholder="House/Flat, Sector, Street..."
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="sm:col-span-4 space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      City
                    </label>
                    <Input
                      value={value.city}
                      onChange={(e) => updateField("city", e.target.value)}
                      placeholder="City"
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Pincode
                    </label>
                    <Input
                      value={value.pincode}
                      onChange={(e) => updateField("pincode", e.target.value)}
                      placeholder="PIN"
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                </div>

                {/* Allergies & Chronic Conditions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-rose-700 block">
                      Known Allergies
                    </label>
                    <div className="flex gap-1.5">
                      <Input
                        value={allergyDraft}
                        onChange={(e) => setAllergyDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && allergyDraft.trim()) {
                            e.preventDefault();
                            const item = allergyDraft.trim();
                            if (!value.allergies.includes(item)) {
                              updateField("allergies", [...value.allergies, item]);
                            }
                            setAllergyDraft("");
                          }
                        }}
                        placeholder="Add allergy (e.g. Penicillin, Sulfa)"
                        className="h-8 text-xs bg-white"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const item = allergyDraft.trim();
                          if (item && !value.allergies.includes(item)) {
                            updateField("allergies", [...value.allergies, item]);
                          }
                          setAllergyDraft("");
                        }}
                        className="h-8 px-2.5 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {value.allergies.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {value.allergies.map((a) => (
                          <span
                            key={a}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200"
                          >
                            {a}
                            <button
                              type="button"
                              onClick={() =>
                                updateField(
                                  "allergies",
                                  value.allergies.filter((x) => x !== a)
                                )
                              }
                              className="hover:text-rose-900 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Chronic Conditions / History
                    </label>
                    <div className="flex gap-1.5">
                      <Input
                        value={conditionDraft}
                        onChange={(e) => setConditionDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && conditionDraft.trim()) {
                            e.preventDefault();
                            const item = conditionDraft.trim();
                            if (!value.chronicConditions.includes(item)) {
                              updateField("chronicConditions", [...value.chronicConditions, item]);
                            }
                            setConditionDraft("");
                          }
                        }}
                        placeholder="Add condition (e.g. Diabetes, Hypertension)"
                        className="h-8 text-xs bg-white"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const item = conditionDraft.trim();
                          if (item && !value.chronicConditions.includes(item)) {
                            updateField("chronicConditions", [...value.chronicConditions, item]);
                          }
                          setConditionDraft("");
                        }}
                        className="h-8 px-2.5 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {value.chronicConditions.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {value.chronicConditions.map((c) => (
                          <span
                            key={c}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200"
                          >
                            {c}
                            <button
                              type="button"
                              onClick={() =>
                                updateField(
                                  "chronicConditions",
                                  value.chronicConditions.filter((x) => x !== c)
                                )
                              }
                              className="hover:text-amber-950 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Emergency & Referral */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Emergency Contact
                    </label>
                    <Input
                      value={value.emergencyContactName}
                      onChange={(e) => updateField("emergencyContactName", e.target.value)}
                      placeholder="Guardian / relative name"
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Emergency Phone
                    </label>
                    <Input
                      value={value.emergencyContactPhone}
                      onChange={(e) => updateField("emergencyContactPhone", e.target.value)}
                      placeholder="Phone"
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Referral Source
                    </label>
                    <select
                      value={value.referralSource}
                      onChange={(e) => updateField("referralSource", e.target.value)}
                      className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
                    >
                      <option value="">Default (Walk-In)</option>
                      <option value="WALK_IN">Walk-In</option>
                      <option value="WHATSAPP">WhatsApp</option>
                      <option value="PHONE">Phone Call</option>
                      <option value="GOOGLE">Google</option>
                      <option value="DOCTOR_REFERRAL">Doctor Referral</option>
                      <option value="WEBSITE">Website</option>
                      <option value="JUSTDIAL">JustDial</option>
                      <option value="SOCIAL_MEDIA">Social Media</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700 block">
                      Referring Doctor
                    </label>
                    <Input
                      value={value.referringDoctorName}
                      onChange={(e) => updateField("referringDoctorName", e.target.value)}
                      placeholder="Dr. Name (if referred)"
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
});

PatientDraftDetailsCard.displayName = "PatientDraftDetailsCard";
