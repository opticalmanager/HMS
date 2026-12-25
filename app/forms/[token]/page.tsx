"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  Phone,
  ShieldCheck,
} from "lucide-react";
import {
  ClinicalFormRenderer,
  type ClinicalFormSubmitData,
} from "@/components/forms/ClinicalFormRenderer";
import { Card, CardContent } from "@/components/ui/card";
import { BrandLogo } from "@/components/ui/brand-logo";
import type { FormCategory, FormSectionDef } from "@/db/schema/forms";

interface PublicFormPayload {
  status: "PENDING" | "SUBMITTED" | "EXPIRED" | "REVOKED";
  clinicName: string;
  clinicLogoUrl: string | null;
  clinicPhone: string | null;
  patientFirstName: string;
  isMinor: boolean;
  requiresGuardianIfMinor: boolean;
  doctorName: string | null;
  appointmentDate: string | null;
  expiresAt: string;
  signedAt: string | null;
  signerName: string | null;
  template: {
    id: string;
    category: FormCategory;
    conditionKey: string;
    title: string;
    shortTitle: string;
    version: string;
    description: string;
    requiresSignature: boolean;
    sections: FormSectionDef[];
  };
}

export default function PublicClinicalFormPage() {
  const params = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const token = params?.token;
  const kioskMode = searchParams.get("kiosk") === "1";

  const [data, setData] = useState<PublicFormPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);

  const loadForm = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/forms/${token}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || "Unable to open this form link.");
      }
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load form.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadForm();
  }, [loadForm]);

  const handleSubmit = async (formPayload: ClinicalFormSubmitData) => {
    if (!token) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`/api/public/forms/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formPayload),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || "Submission failed. Please check all required fields.");
      }
      setSubmittedAt(body.signedAt || new Date().toISOString());
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Unable to submit form.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#EDF1F6] flex flex-col items-center justify-center p-6">
        <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
        <p className="mt-3 text-xs font-medium text-slate-600">Loading your form securely…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#EDF1F6] flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-slate-200 text-center">
          <CardContent className="p-8 space-y-3">
            <AlertCircle className="h-10 w-10 text-rose-500 mx-auto" />
            <h1 className="text-base font-semibold text-slate-900">
              {error?.toLowerCase().includes("in-clinic")
                ? "In-Clinic Form Only"
                : "Link Unavailable"}
            </h1>
            <p className="text-xs text-slate-600">
              {error || "This link is invalid or has been replaced by a newer link."}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#EDF1F6] pb-12">
      {/* Minimal Clinic Header */}
      <header className="sticky top-0 z-20 border-b border-[#C1CCD9] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {data.clinicLogoUrl ? (
              <img
                src={data.clinicLogoUrl}
                alt={data.clinicName}
                className="h-8 w-8 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0"
              />
            ) : (
              <BrandLogo size="sm" />
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{data.clinicName}</p>
              <p className="text-[11px] text-slate-500 truncate">
                {data.doctorName ? `With ${data.doctorName}` : "Digital Clinical Form"}
                {data.appointmentDate ? ` · ${data.appointmentDate}` : ""}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 shrink-0">
            <ShieldCheck className="h-3 w-3" />
            Secure
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-3.5 sm:px-4 pt-5">
        {submittedAt || data.status === "SUBMITTED" ? (
          <Card className="border-emerald-200 bg-white text-center">
            <CardContent className="p-8 space-y-3">
              <CheckCircle2 className="h-12 w-12 text-emerald-600 mx-auto" />
              <h1 className="text-lg font-semibold text-slate-900">
                Thank you, {data.patientFirstName}!
              </h1>
              <p className="text-xs sm:text-sm text-slate-600">
                Your <strong>{data.template.shortTitle}</strong> has been securely submitted and
                saved to your clinic record.
              </p>
              {(submittedAt || data.signedAt) && (
                <p className="text-[11px] text-slate-500 tabular-nums">
                  Recorded on{" "}
                  {new Date(submittedAt || data.signedAt!).toLocaleString("en-IN")}
                </p>
              )}
              <p className="text-[11px] text-slate-400 pt-2">
                You may safely close this page now.
              </p>
            </CardContent>
          </Card>
        ) : data.status === "EXPIRED" || data.status === "REVOKED" ? (
          <Card className="border-amber-200 bg-white text-center">
            <CardContent className="p-8 space-y-3">
              <Clock className="h-10 w-10 text-amber-500 mx-auto" />
              <h1 className="text-base font-semibold text-slate-900">
                {data.status === "EXPIRED" ? "This link has expired" : "Link replaced or inactive"}
              </h1>
              <p className="text-xs text-slate-600">
                Please ask {data.clinicName} to send you a fresh link on WhatsApp.
              </p>
              {data.clinicPhone && (
                <a
                  href={`tel:${data.clinicPhone}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Phone className="h-3.5 w-3.5" />
                  Call {data.clinicPhone}
                </a>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700">
              Hello <strong>{data.patientFirstName}</strong>, please review and complete the form
              below before your visit.
            </div>
            <ClinicalFormRenderer
              title={data.template.title}
              category={data.template.category}
              version={data.template.version}
              sections={data.template.sections}
              isMinor={data.isMinor}
              requiresGuardianIfMinor={data.requiresGuardianIfMinor}
              defaultPatientName={data.patientFirstName}
              kioskMode={kioskMode}
              submitting={submitting}
              submitError={submitError}
              onSubmit={handleSubmit}
            />
          </div>
        )}
      </main>
    </div>
  );
}
