"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Phone, UserCheck, UserPlus, ArrowRight, Users } from "lucide-react";

export interface SharedPhonePatientCandidate {
  id: string;
  uhid: string;
  fullName: string;
  phone: string;
  gender?: string | null;
  age?: number | null;
  dateOfBirth?: string | null;
}

interface SharedPhonePromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phone: string;
  patients: SharedPhonePatientCandidate[];
  mode: "booking" | "registration";
  onSelectExisting: (patient: SharedPhonePatientCandidate) => void;
  onRegisterNewWithSamePhone: () => void;
}

export function SharedPhonePromptDialog({
  open,
  onOpenChange,
  phone,
  patients,
  mode,
  onSelectExisting,
  onRegisterNewWithSamePhone,
}: SharedPhonePromptDialogProps) {
  const formattedPhone = phone.replace(/\D/g, "").slice(-10);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-5 rounded-2xl border-slate-200/90 shadow-2xl">
        <DialogHeader className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-blue-50 border border-blue-200/80 text-[#2563EB] flex items-center justify-center shrink-0">
              <Users className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-sm font-bold text-slate-900">
                Mobile Number Already Registered
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                <Phone className="h-3 w-3 text-slate-400" />
                <span className="font-mono font-semibold text-slate-700">
                  {formattedPhone || phone}
                </span>
                <span>is linked to {patients.length} existing record(s).</span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-2.5 pt-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Select Existing Patient
          </div>

          <div className="max-h-52 overflow-y-auto space-y-2 pr-0.5">
            {patients.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectExisting(p)}
                className="w-full text-left p-3 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-blue-50/70 hover:border-blue-300 transition-all flex items-center justify-between gap-3 group cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-white border border-slate-200 text-[#2563EB] flex items-center justify-center shrink-0 group-hover:bg-[#2563EB] group-hover:text-white group-hover:border-[#2563EB] transition-colors">
                    <UserCheck className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {p.fullName}
                      </span>
                      <Badge variant="outline" className="text-[10px] font-mono bg-white">
                        {p.uhid}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-slate-500 capitalize mt-0.5">
                      {p.gender || "Patient"}
                      {p.age !== undefined && p.age !== null ? ` • ${p.age}y` : ""}
                      {p.dateOfBirth ? ` • DOB: ${p.dateOfBirth}` : ""}
                    </div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] shrink-0">
                  {mode === "booking" ? "Book" : "Use"}
                  <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </button>
            ))}
          </div>

          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
              <span className="bg-white px-2 text-slate-400 font-semibold">Or</span>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={onRegisterNewWithSamePhone}
            className="w-full h-10 justify-between border-emerald-200 bg-emerald-50/60 hover:bg-emerald-100/70 hover:border-emerald-300 text-emerald-800 text-xs font-semibold rounded-xl cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-emerald-600" />
              <span>Register Another Person with Same Number</span>
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-emerald-600" />
          </Button>
          <p className="text-[10px] text-slate-400 text-center leading-relaxed">
            Multiple family members can share one mobile number as long as each has a different full name.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
