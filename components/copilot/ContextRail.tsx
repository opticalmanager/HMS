"use client";

import * as React from "react";
import {
  Users,
  Search,
  AlertTriangle,
  UserCheck,
  UserPlus,
  Stethoscope,
  CheckCircle2,
  ChevronDown,
  X,
  Loader2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { QuickPatientRegistrationModal } from "@/components/appointments/QuickPatientRegistrationModal";

interface QueueItem {
  id: string;
  tokenNumber: number;
  status: string;
  timeSlot: string;
  priority: string;
  chiefComplaints?: string | null;
  patientId: string;
  patientName: string;
  patientUhid: string;
  patientPhone: string;
  patientAge?: number | null;
  patientGender: string;
  patientAllergies?: string[] | null;
  doctorId: string;
  doctorName?: string | null;
}

interface DoctorItem {
  id: string;
  fullName: string;
  specialty: string;
  consultationFee: string;
  userId?: string | null;
}

interface SelectedPatient {
  id: string;
  fullName: string;
  uhid: string;
  gender: string;
  age?: number | null;
  phone: string;
  bloodGroup?: string | null;
  allergies?: string[] | null;
  chronicConditions?: string[] | null;
}

interface ContextRailProps {
  doctors: DoctorItem[];
  selectedDoctorId: string;
  onSelectDoctor: (docId: string) => void;
  queue: QueueItem[];
  selectedPatient: SelectedPatient | null;
  onSelectPatient: (patientId: string, appointmentId?: string) => void;
  isLoading?: boolean;
}

export function ContextRail({
  doctors,
  selectedDoctorId,
  onSelectDoctor,
  queue,
  selectedPatient,
  onSelectPatient,
  isLoading = false,
}: ContextRailProps) {
  const [searchQuery, setSearchQuery] = React.useState("");
  const [directoryResults, setDirectoryResults] = React.useState<SelectedPatient[]>([]);
  const [isSearchingDirectory, setIsSearchingDirectory] = React.useState(false);
  const [isRegisterOpen, setIsRegisterOpen] = React.useState(false);
  const [showInactiveQueue, setShowInactiveQueue] = React.useState(false);

  // Filter in-memory today's appointment queue
  const filteredQueue = queue.filter(
    (q) =>
      q.patientName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      q.patientUhid?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      q.tokenNumber.toString().includes(searchQuery)
  );

  const INACTIVE_STATUSES = new Set(["completed", "cancelled", "no_show"]);
  const activeQueue = filteredQueue.filter((q) => !INACTIVE_STATUSES.has(q.status));
  const inactiveQueue = filteredQueue.filter((q) => INACTIVE_STATUSES.has(q.status));

  // Live async clinic patient directory search (walk-ins / any registered patient)
  const hasDirectoryQuery = searchQuery.trim().length >= 2;
  const visibleDirectoryResults = hasDirectoryQuery ? directoryResults : [];
  const visibleIsSearching = hasDirectoryQuery && isSearchingDirectory;

  React.useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingDirectory(true);
      try {
        const res = await fetch(`/api/crm/patients?query=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const data = await res.json();
        const pts = (data.patients || []) as SelectedPatient[];
        // Filter out patients that already appear in today's active queue
        const queuePatientIds = new Set(queue.map((item) => item.patientId));
        setDirectoryResults(pts.filter((p) => !queuePatientIds.has(p.id)));
      } catch (err) {
        console.error("Directory search error:", err);
      } finally {
        setIsSearchingDirectory(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery, queue]);

  const activeDoctor = doctors.find((d) => d.id === selectedDoctorId) || doctors[0];

  const patientAllergies = (selectedPatient?.allergies as string[]) || [];
  const patientChronic = (selectedPatient?.chronicConditions as string[]) || [];

  return (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-full sm:w-72 shrink-0 select-none overflow-hidden text-xs">
      {/* 1. Active Doctor Selector Strip */}
      <div className="p-3 border-b border-slate-200 bg-slate-50/80">
        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
          Active Consulting Doctor
        </label>
        <div className="relative">
          <select
            value={selectedDoctorId}
            onChange={(e) => onSelectDoctor(e.target.value)}
            className="w-full h-8 pl-8 pr-7 text-xs font-semibold rounded-md border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#2563EB] cursor-pointer appearance-none"
          >
            {doctors.length === 0 ? (
              <option value="">No Active Doctors in Clinic</option>
            ) : (
              <>
                <option value="all">All Doctors (Full Clinic Queue)</option>
                {doctors.map((doc) => {
                  const cleanDocName = doc.fullName.replace(/^(Dr\.?\s*)+/i, "");
                  const docLabel = `Dr. ${cleanDocName}`;
                  return (
                    <option key={doc.id} value={doc.id}>
                      {docLabel} ({doc.specialty || "General"})
                    </option>
                  );
                })}
              </>
            )}
          </select>
          <Stethoscope className="h-4 w-4 text-[#2563EB] absolute left-2.5 top-2 pointer-events-none" />
          <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
        </div>
      </div>

      {/* 2. Selected Patient Snapshot Card */}
      <div className="p-3 border-b border-slate-200 bg-white">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            Active Patient
          </span>
          {selectedPatient && (
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="text-[9px] font-mono py-0 h-4 bg-blue-50 text-[#2563EB] border-blue-200">
                {selectedPatient.uhid}
              </Badge>
              <button
                type="button"
                onClick={() => onSelectPatient("", undefined)}
                className="text-slate-400 hover:text-slate-700 p-0.5 rounded cursor-pointer"
                title="Deselect patient"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {selectedPatient ? (
          <div className="space-y-2">
            <div>
              <h3 className="font-bold text-sm text-slate-900 leading-tight">
                {selectedPatient.fullName}
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {selectedPatient.age ? `${selectedPatient.age} Yrs` : "N/A"} •{" "}
                <span className="capitalize">{selectedPatient.gender}</span> • Phone: {selectedPatient.phone}
                {selectedPatient.bloodGroup && ` • ${selectedPatient.bloodGroup}`}
              </p>
            </div>

            {/* Red Allergy Alert Badge (Mandatory Clinical Safety Guardrail) */}
            {patientAllergies.length > 0 ? (
              <div className="p-2 rounded-md bg-rose-50 border border-rose-200 text-rose-800">
                <div className="flex items-center gap-1 font-bold text-[10px] uppercase tracking-wide text-rose-700">
                  <AlertTriangle className="h-3 w-3 text-rose-600 shrink-0" />
                  <span>Documented Allergies:</span>
                </div>
                <div className="flex flex-wrap gap-1 mt-1">
                  {patientAllergies.map((allergy, i) => (
                    <span
                      key={i}
                      className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-200/80 text-rose-900"
                    >
                      {allergy}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[10px] text-emerald-700 bg-emerald-50 px-2 py-1 rounded">
                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                <span>No known drug allergies on record</span>
              </div>
            )}

            {patientChronic.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {patientChronic.map((cond, i) => (
                  <span
                    key={i}
                    className="px-1.5 py-0.2 rounded text-[9px] bg-slate-100 text-slate-600 border border-slate-200"
                  >
                    {cond}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="py-1.5 text-slate-500 text-[11px] leading-relaxed">
            Dictate directly anytime, or select a patient from the queue below.
          </div>
        )}
      </div>

      {/* 3. Searchable OPD Queue & Directory for Today */}
      <div className="p-2.5 border-b border-slate-100 bg-slate-50/50">
        <div className="relative">
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search patient name, phone, UHID..."
            className="h-7 text-xs pl-7 bg-white"
          />
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2 top-2 pointer-events-none" />
          {visibleIsSearching && (
            <Loader2 className="h-3.5 w-3.5 text-[#2563EB] animate-spin absolute right-2 top-2" />
          )}
        </div>
      </div>

      {/* 4. Section Strip with Count & Single Register Action */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-slate-100/70 border-b border-slate-200/60 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
        <span>Active OPD Queue ({activeQueue.length})</span>
        <button
          type="button"
          onClick={() => setIsRegisterOpen(true)}
          className="text-[#2563EB] hover:underline font-bold text-[10px] flex items-center gap-1 cursor-pointer"
        >
          <UserPlus className="h-3 w-3" />
          Register
        </button>
      </div>

      {/* 5. Patient Queue & Directory List */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
        {/* Active OPD Queue Items */}
        {activeQueue.map((item) => {
          const isSelected = selectedPatient?.id === item.patientId;
          const hasAllergies = (item.patientAllergies || []).length > 0;
          const statusStyle =
            item.status === "in_consultation"
              ? { badge: "bg-amber-50 text-amber-800 border-amber-200/80", dot: "bg-amber-500" }
              : item.status === "arrived"
              ? { badge: "bg-emerald-50 text-emerald-800 border-emerald-200/80", dot: "bg-emerald-500" }
              : { badge: "bg-blue-50/80 text-[#2563EB] border-blue-200/70", dot: "bg-[#2563EB]" };

          return (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                isSelected
                  ? onSelectPatient("", undefined)
                  : onSelectPatient(item.patientId, item.id)
              }
              title={isSelected ? "Click to deselect patient" : `Select ${item.patientName}`}
              className={cn(
                "w-full text-left p-2.5 rounded-xl transition-all duration-150 flex items-start gap-2.5 cursor-pointer active:scale-[0.98]",
                isSelected
                  ? "bg-blue-50/90 border border-[#2563EB] shadow-2xs ring-2 ring-[#2563EB]/15"
                  : "bg-white hover:bg-slate-50 border border-slate-200/60 hover:border-slate-300/80"
              )}
            >
              <div
                className={cn(
                  "h-6 w-6 rounded-lg flex items-center justify-center font-bold text-[11px] tabular-nums shrink-0 mt-0.5 transition-colors",
                  isSelected
                    ? "bg-[#2563EB] text-white shadow-2xs"
                    : "bg-slate-100 text-slate-700"
                )}
              >
                {item.tokenNumber}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-slate-900 truncate">
                    {item.patientName}
                  </span>
                  <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                    {item.timeSlot}
                  </span>
                </div>

                <div className="flex items-center flex-wrap gap-1.5 mt-1">
                  <span className="text-[10px] font-mono text-slate-400 truncate">
                    {item.patientUhid}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.5 rounded-full border uppercase tracking-wide",
                      statusStyle.badge
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", statusStyle.dot)} />
                    {item.status.replace("_", " ")}
                  </span>
                  {hasAllergies && (
                    <span className="text-[9px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded-full border border-rose-200">
                      Allergy
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}

        {/* Collapsible Completed / Cancelled Section */}
        {inactiveQueue.length > 0 && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setShowInactiveQueue((v) => !v)}
              className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[10px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100/80 transition-colors cursor-pointer"
            >
              <span className="uppercase tracking-wider">
                Completed &amp; Cancelled ({inactiveQueue.length})
              </span>
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 text-slate-400 transition-transform duration-200",
                  showInactiveQueue && "rotate-180"
                )}
              />
            </button>

            {(showInactiveQueue || searchQuery.trim().length > 0) && (
              <div className="mt-1 space-y-1 animate-in fade-in duration-150">
                {inactiveQueue.map((item) => {
                  const isSelected = selectedPatient?.id === item.patientId;
                  const isCompleted = item.status === "completed";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        isSelected
                          ? onSelectPatient("", undefined)
                          : onSelectPatient(item.patientId, item.id)
                      }
                      className={cn(
                        "w-full text-left p-2 rounded-lg transition-all duration-150 flex items-start gap-2 cursor-pointer",
                        isSelected
                          ? "bg-blue-50/80 border border-[#2563EB]/60"
                          : "opacity-70 hover:opacity-100 hover:bg-slate-50 border border-transparent"
                      )}
                    >
                      <div className="h-5 w-5 rounded bg-slate-100 text-slate-500 flex items-center justify-center font-semibold text-[10px] tabular-nums shrink-0 mt-0.5">
                        {item.tokenNumber}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-medium text-slate-700 truncate">
                            {item.patientName}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {item.timeSlot}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] font-mono text-slate-400 truncate">
                            {item.patientUhid}
                          </span>
                          <span
                            className={cn(
                              "text-[9px] font-semibold px-1.5 py-0.2 rounded-full uppercase",
                              isCompleted
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-500"
                            )}
                          >
                            {item.status.replace("_", " ")}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Async Directory Results (Walk-in Consultations without today's appointment) */}
        {visibleDirectoryResults.length > 0 && (
          <div className="pt-2">
            <div className="px-2 py-1 text-[9px] font-bold text-slate-500 uppercase tracking-wider bg-slate-50 rounded flex items-center justify-between mb-1">
              <span>Clinic Directory ({visibleDirectoryResults.length})</span>
              <span className="text-slate-400 font-normal">Walk-in</span>
            </div>
            {visibleDirectoryResults.map((patient) => {
              const isSelected = selectedPatient?.id === patient.id;
              return (
                <button
                  key={patient.id}
                  type="button"
                  onClick={() =>
                    isSelected
                      ? onSelectPatient("", undefined)
                      : onSelectPatient(patient.id, undefined)
                  }
                  title={isSelected ? "Click to deselect patient" : `Select ${patient.fullName}`}
                  className={cn(
                    "w-full text-left p-2 rounded-lg transition-all duration-150 flex items-start gap-2 cursor-pointer mb-1 active:scale-[0.99]",
                    isSelected
                      ? "bg-blue-50/90 border border-[#2563EB] shadow-xs ring-1 ring-[#2563EB]/20"
                      : "hover:bg-slate-50 border border-transparent"
                  )}
                >
                  <div className="h-6 w-6 rounded bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    <UserCheck className="h-3.5 w-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-slate-900 truncate">
                        {patient.fullName}
                      </span>
                      <span className="text-[9px] font-semibold text-[#2563EB] bg-blue-50 px-1 rounded">
                        Walk-in
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-500 truncate">
                      <span>{patient.uhid}</span>
                      <span>•</span>
                      <span>{patient.phone}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Empty States */}
        {filteredQueue.length === 0 && directoryResults.length === 0 && (
          <div className="py-8 px-3 text-center space-y-2.5">
            <div className="h-8 w-8 rounded-full bg-slate-100 mx-auto flex items-center justify-center text-slate-400">
              <Users className="h-4 w-4" />
            </div>
            {searchQuery.trim().length >= 2 ? (
              <>
                <p className="text-slate-500 text-xs">
                  No patient found matching &quot;{searchQuery}&quot;.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsRegisterOpen(true)}
                  className="h-7 text-xs bg-[#2563EB] hover:bg-blue-700 text-white gap-1 mx-auto cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Register &quot;{searchQuery}&quot;
                </Button>
              </>
            ) : (
              <p className="text-slate-400 text-xs">
                {searchQuery ? "No matching patients in queue." : "No appointments scheduled for today."}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Embedded Quick Patient Registration Modal */}
      <QuickPatientRegistrationModal
        open={isRegisterOpen}
        onOpenChange={setIsRegisterOpen}
        onPatientCreated={(newPatient) => {
          onSelectPatient(newPatient.id, undefined);
        }}
      />
    </div>
  );
}
