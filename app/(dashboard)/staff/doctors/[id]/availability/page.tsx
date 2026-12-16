"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CalendarClock,
  Pencil,
  AlertCircle,
} from "lucide-react";
import {
  DoctorAvailabilityWorkspace,
  type AvailabilityBranch,
} from "@/components/doctors/DoctorAvailabilityWorkspace";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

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
    void loadDoctorMeta();
  }, [loadDoctorMeta]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <Skeleton className="h-96 rounded-xl lg:col-span-8" />
          <Skeleton className="h-96 rounded-xl lg:col-span-4" />
        </div>
      </div>
    );
  }

  if (error || !doctor) {
    return (
      <div className="space-y-4">
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-slate-600">
          <Link href="/staff">
            <ArrowLeft className="h-3.5 w-3.5" />
            All Doctors
          </Link>
        </Button>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/80 p-4 text-xs font-medium text-rose-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error || "Doctor not found"}</span>
          </div>
          <Button variant="outline" size="xs" onClick={() => void loadDoctorMeta()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const canManage = role === "owner" || role === "admin" || role === "doctor";

  return (
    <div className="space-y-5">
      {/* Clean Page Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Link
              href={`/staff/doctors/${doctorId}`}
              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Doctor Profile
            </Link>
            <span className="text-slate-300">/</span>
            <Link href="/staff" className="hover:text-slate-800">
              Doctors
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              {doctor.fullName}
            </h1>
            {doctor.specialty && (
              <Badge variant="secondary">{doctor.specialty}</Badge>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Manage date-wise time slots, leave ranges, and unavailability blocks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={`/staff/doctors/${doctorId}?tab=schedule`}>
              <CalendarClock className="h-3.5 w-3.5" />
              Weekly Schedule
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/staff/doctors/${doctorId}?tab=profile`}>
              <Pencil className="h-3.5 w-3.5" />
              Edit Profile
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/appointments">
              <Calendar className="h-3.5 w-3.5" />
              Book Appointment
            </Link>
          </Button>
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
