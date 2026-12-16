"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  Globe,
  CalendarClock,
  Pencil,
  AlertCircle,
} from "lucide-react";
import {
  DoctorAvailabilityWorkspace,
  type AvailabilityBranch,
} from "@/components/doctors/DoctorAvailabilityWorkspace";

interface DoctorMeta {
  id: string;
  fullName: string;
  roleTitle: string | null;
  specialty: string;
  primaryBranchId: string | null;
}

export default function DoctorAvailabilityPage() {
  const params = useParams<{ id: string }>();
  const doctorId = params?.id;

  const [doctor, setDoctor] = useState<DoctorMeta | null>(null);
  const [role, setRole] = useState<string>("");
  const [branches, setBranches] = useState<AvailabilityBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDoctorMeta = useCallback(async () => {
    if (!doctorId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/doctors/${doctorId}`, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Failed to load doctor");
      }
      const data = await res.json();
      setDoctor(data.doctor);
      setRole(data.role || "");
      setBranches(data.branches || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load doctor");
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  useEffect(() => {
    loadDoctorMeta();
  }, [loadDoctorMeta]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />
        <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (error || !doctor) {
    return (
      <div className="space-y-4">
        <Link
          href="/staff"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to All Doctors
        </Link>
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error || "Doctor not found"}</span>
        </div>
      </div>
    );
  }

  const canManage = role === "owner" || role === "admin" || role === "doctor";

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/staff/doctors/${doctorId}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Doctor Control Center
            </Link>
            <Link
              href="/staff"
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              All Doctors
            </Link>
          </div>
          <h1 className="text-lg font-bold text-slate-900">
            {doctor.fullName} — Time Slots &amp; Availability
          </h1>
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Globe className="h-3.5 w-3.5 text-blue-600" />
            Single Source of Truth: Changes here sync instantly across Appointment
            Booking, Walk-In &amp; Hermes WhatsApp Agent.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/staff/doctors/${doctorId}?tab=schedule`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <CalendarClock className="h-3.5 w-3.5 text-blue-600" />
            Weekly Slots
          </Link>
          <Link
            href={`/staff/doctors/${doctorId}?tab=profile`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="h-3.5 w-3.5 text-slate-600" />
            Edit Profile
          </Link>
          <Link
            href="/appointments"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Calendar className="h-3.5 w-3.5" />
            Book Appointment
          </Link>
        </div>
      </div>

      <DoctorAvailabilityWorkspace
        doctorId={doctor.id}
        branches={branches}
        defaultBranchId={doctor.primaryBranchId || branches[0]?.id || ""}
        canManage={canManage}
      />
    </div>
  );
}
