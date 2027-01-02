"use client";

import * as React from "react";
import {
  RotateCcw,
  SlidersHorizontal,
  Search,
  X,
  Clock,
  Phone,
  User,
  CheckCircle2,
  Stethoscope,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  CalendarPlus,
  Send,
  Receipt,
  AlertCircle,
  BellRing,
  Pencil,
  Loader2,
} from "lucide-react";
import { useStaffNotifications } from "@/hooks/useStaffNotifications";
import { getNotificationKind } from "@/lib/notifications/presentation";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatSessionLabel, formatSlot12h } from "@/utils/appointment-time";
import { getAppointmentStatusMeta } from "@/utils/appointment-status";
import type { Appointment, AppointmentStatus } from "@/types/hms";
import { toast } from "sonner";

interface AppointmentQueueDrawerProps {
  selectedDate: string;
  appointments: Appointment[];
  selectedDoctorId?: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenBooking: () => void;
  onStatusTransition?: (aptId: string, newStatus: AppointmentStatus) => void;
  onSelectAppointment?: (apt: Appointment) => void;
  onEditAppointment?: (apt: Appointment) => void;
  onReferToOpd?: (apt: Appointment) => void;
}

export function AppointmentQueueDrawer({
  selectedDate,
  appointments,
  selectedDoctorId = "all",
  collapsed,
  onToggleCollapse,
  onOpenBooking,
  onStatusTransition,
  onSelectAppointment,
  onEditAppointment,
  onReferToOpd,
}: AppointmentQueueDrawerProps) {
  const [activeTab, setActiveTab] = React.useState<"appointments" | "followups">("appointments");
  const [search, setSearch] = React.useState("");
  const [activeStatusFilter, setActiveStatusFilter] = React.useState<string>("all");
  const [filterMenuOpen, setFilterMenuOpen] = React.useState(false);
  const [priorityFilter, setPriorityFilter] = React.useState<string>("all");
  const [sendingWhatsAppId, setSendingWhatsAppId] = React.useState<string | null>(null);

  const handleSendWhatsApp = async (apt: Appointment) => {
    if (sendingWhatsAppId) return;
    setSendingWhatsAppId(apt.id);
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_appointment_update",
          appointmentId: apt.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.delivered) {
        toast.success(`WhatsApp notification sent to ${apt.patientName}`);
      } else if (res.ok && !data.delivered) {
        toast.warning(data.error || "WhatsApp notification queued in outbox.");
      } else {
        toast.error(data.error || "Failed to send WhatsApp notification");
      }
    } catch {
      toast.error("Network error while sending WhatsApp notification");
    } finally {
      setSendingWhatsAppId(null);
    }
  };

  // Filter appointments for the selected date
  const { notifications } = useStaffNotifications({ enableStream: false });
  const calledByApptId = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const n of notifications) {
      if (n.isRead || !n.appointmentId) continue;
      if (getNotificationKind(n) !== "cabin_call") continue;
      if (n.metadataJson?.appointmentDate && n.metadataJson.appointmentDate !== selectedDate) {
        continue;
      }
      if (!map.has(n.appointmentId)) {
        map.set(n.appointmentId, n.senderName || n.metadataJson?.doctorName || "Doctor");
      }
    }
    return map;
  }, [notifications, selectedDate]);

  const dateAppointments = React.useMemo(() => {
    return appointments.filter((a) => {
      const matchesDate = a.appointmentDate === selectedDate;
      const matchesDoctor = selectedDoctorId === "all" || a.doctorId === selectedDoctorId;
      const matchesTab =
        activeTab === "appointments"
          ? true
          : a.appointmentType === "follow_up" || a.appointmentTypeCategory === "FOLLOW_UP";

      return matchesDate && matchesDoctor && matchesTab;
    });
  }, [appointments, selectedDate, selectedDoctorId, activeTab]);

  // Compute live counter badge numbers
  const counts = React.useMemo(() => {
    const total = dateAppointments.length;
    const waiting = dateAppointments.filter((a) => a.status === "arrived").length;
    const engaged = dateAppointments.filter((a) => a.status === "in_consultation").length;
    const done = dateAppointments.filter((a) => a.status === "completed").length;
    return { total, waiting, engaged, done };
  }, [dateAppointments]);

  // Apply search and status filter to the visible list
  const filteredList = React.useMemo(() => {
    return dateAppointments.filter((a) => {
      const matchesStatus =
        activeStatusFilter === "all" || a.status === activeStatusFilter;

      const matchesPriority =
        priorityFilter === "all" || a.priority === priorityFilter;

      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        a.patientName?.toLowerCase().includes(q) ||
        a.patientPhone?.includes(q) ||
        a.patientUhid?.toLowerCase().includes(q) ||
        a.doctorName?.toLowerCase().includes(q) ||
        String(a.tokenNumber).includes(q);

      return matchesStatus && matchesPriority && matchesSearch;
    });
  }, [dateAppointments, activeStatusFilter, priorityFilter, search]);

  const handleStatusChange = async (aptId: string, newStatus: AppointmentStatus) => {
    if (onStatusTransition) {
      onStatusTransition(aptId, newStatus);
      return;
    }
    try {
      const res = await fetch(`/api/crm/appointments/${aptId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update appointment status");
      }
      window.dispatchEvent(new Event("hms-appointments-updated"));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to update status");
    }
  };

  if (collapsed) {
    return (
      <div className="hidden lg:flex w-10 bg-white border-r border-slate-200 flex-col items-center py-3 select-none">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onToggleCollapse}
          className="h-8 w-8 p-0 text-slate-500 hover:text-slate-900 mb-4 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          title="Expand Queue Drawer"
          aria-label="Expand appointment queue drawer"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="text-[11px] font-bold text-slate-500 tracking-wider uppercase rotate-90 whitespace-nowrap mt-12 cursor-pointer hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
          aria-label={`Expand appointment queue, ${counts.total} appointments`}
        >
          Appointment Queue ({counts.total})
        </button>
      </div>
    );
  }

  return (
    <div className="w-full lg:w-80 bg-white border border-slate-200 lg:border-0 lg:border-r rounded-xl lg:rounded-none flex flex-col h-full overflow-hidden select-none">
      {/* Drawer Top Header: Tabs & Quick Action Controls */}
      <div className="p-3 border-b border-slate-200">
        <div className="flex items-center justify-between">
          {/* Appointment vs Follow Up Tabs */}
          <div className="flex items-center gap-1" role="tablist" aria-label="Queue roster filter">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "appointments"}
              onClick={() => setActiveTab("appointments")}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                activeTab === "appointments"
                  ? "bg-blue-50 text-[#2563EB]"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Appointment
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "followups"}
              onClick={() => setActiveTab("followups")}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                activeTab === "followups"
                  ? "bg-blue-50 text-[#2563EB]"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Follow up
            </button>
          </div>

          {/* Action Icons: Refresh, Filter, Collapse */}
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSearch("")}
              className="h-7 w-7 p-0 text-slate-500 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              title="Refresh Roster"
              aria-label="Clear queue search"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>

            <div className="relative">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setFilterMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={filterMenuOpen}
                aria-label="Filter queue by priority"
                className={`h-7 w-7 p-0 focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  priorityFilter !== "all" ? "text-[#2563EB] bg-blue-50" : "text-slate-500 hover:text-slate-900"
                }`}
                title="Filter Priority"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </Button>

              {filterMenuOpen && (
                <div
                  role="menu"
                  aria-label="Priority filter"
                  className="absolute right-0 top-8 z-30 w-44 bg-white rounded-xl shadow-lg border border-slate-200 p-1.5 text-xs"
                >
                  <span className="block px-2 pt-1 pb-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Priority Filter
                  </span>
                  {[
                    { value: "all", label: "All Priorities", tone: "text-slate-700 font-semibold" },
                    { value: "normal", label: "Normal Routine", tone: "text-slate-600" },
                    { value: "urgent", label: "Urgent Priority", tone: "text-amber-700" },
                    { value: "emergency", label: "Emergency Priority", tone: "text-rose-700" },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={priorityFilter === opt.value}
                      onClick={() => {
                        setPriorityFilter(opt.value);
                        setFilterMenuOpen(false);
                      }}
                      className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-[#2563EB] ${opt.tone} ${
                        priorityFilter === opt.value ? "bg-slate-50" : ""
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onToggleCollapse}
              className="h-7 w-7 p-0 text-slate-400 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              title="Collapse Drawer"
              aria-label="Collapse appointment queue drawer"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Status Counter Pills Row */}
        <div className="grid grid-cols-4 gap-1.5 mt-2.5">
          {[
            {
              key: "all",
              label: "Today",
              count: counts.total,
              active: "bg-slate-800 text-white border-slate-800 shadow-xs",
              idle: "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100",
            },
            {
              key: "arrived",
              label: "Waiting",
              count: counts.waiting,
              active: "bg-amber-500 text-white border-amber-500 shadow-xs",
              idle: "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100",
            },
            {
              key: "in_consultation",
              label: "Engaged",
              count: counts.engaged,
              active: "bg-blue-600 text-white border-blue-600 shadow-xs",
              idle: "bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100",
            },
            {
              key: "completed",
              label: "Done",
              count: counts.done,
              active: "bg-emerald-600 text-white border-emerald-600 shadow-xs",
              idle: "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100",
            },
          ].map((pill) => (
            <button
              key={pill.key}
              type="button"
              aria-pressed={activeStatusFilter === pill.key}
              onClick={() => setActiveStatusFilter(pill.key)}
              className={`p-1.5 rounded-lg border text-center transition-all focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                activeStatusFilter === pill.key ? pill.active : pill.idle
              }`}
            >
              <span className="block text-[10px] uppercase font-semibold">{pill.label}</span>
              <span className="block text-sm font-extrabold leading-tight tabular-nums">
                {pill.count}
              </span>
            </button>
          ))}
        </div>

        {/* Live Search Input */}
        <div className="relative mt-2.5">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Appointment..."
            aria-label="Search appointments in queue"
            className="pl-8 pr-7 h-8 text-xs bg-slate-50 border-slate-200"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Appointment Cards List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {filteredList.length === 0 ? (
          <div className="text-center py-12 px-4">
            <div className="w-12 h-12 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center mx-auto mb-2 text-slate-300">
              <Clock className="h-6 w-6" />
            </div>
            <div className="text-xs font-bold text-slate-700">No appointment available.</div>
            <p className="text-[11px] text-slate-400 mt-0.5">There is no data available to display.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenBooking}
              className="mt-3 text-xs gap-1 border-blue-200 text-[#2563EB] hover:bg-blue-50"
            >
              <CalendarPlus className="h-3 w-3" /> Book First Appointment
            </Button>
          </div>
        ) : (
          filteredList.map((apt) => {
            const meta = getAppointmentStatusMeta(apt.status);
            return (
            <div
              key={apt.id}
              className={`p-3 rounded-xl border text-xs transition-all relative ${meta.block}`}
            >
              {/* Card Top: Token # & Time */}
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono font-bold text-xs text-[#2563EB] bg-blue-100/70 px-1.5 py-0.5 rounded">
                    #{apt.tokenNumber}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0 text-[10px] font-semibold ${meta.chip}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
                    {meta.label}
                  </span>
                  {formatSessionLabel(apt) && (
                    <Badge
                      variant="outline"
                      className="text-[10px] py-0 bg-indigo-50 text-indigo-700 border-indigo-200 font-semibold"
                    >
                      {formatSessionLabel(apt)}
                    </Badge>
                  )}
                  {calledByApptId.has(apt.id) && (
                    <span
                      title={`Called to cabin by ${calledByApptId.get(apt.id)}`}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-900 animate-pulse"
                    >
                      <BellRing className="h-2.5 w-2.5 text-amber-700" />
                      Called to Cabin
                    </span>
                  )}
                </div>

                <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1 tabular-nums">
                  <Clock className="h-3 w-3 text-slate-400" />
                  {formatSlot12h(apt.timeSlot)}
                </div>
              </div>

              {/* Patient Info */}
              <div className="font-bold text-slate-900 text-xs">
                {apt.patientName}
              </div>
              <div className="text-[11px] text-slate-500 font-mono">
                {apt.patientUhid} • {apt.patientPhone}
              </div>

              {/* Doctor Info */}
              <div className="text-[11px] text-slate-600 mt-1 flex items-center gap-1">
                <Stethoscope className="h-3 w-3 text-slate-400" />
                <span className="font-medium">{apt.doctorName}</span>
                <span className="text-slate-400">({apt.department})</span>
              </div>

              {/* Complaint snippet if any */}
              {apt.chiefComplaints && (
                <div className="text-[10px] text-slate-500 italic mt-1 line-clamp-1 bg-slate-50 px-1.5 py-0.5 rounded">
                  {apt.chiefComplaints}
                </div>
              )}

              {/* 1-Click Action Buttons */}
              <div className="flex items-center justify-between pt-2 mt-2 border-t border-slate-200/80">
                {apt.status === "pending_approval" && (
                  <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                    Awaiting Doctor Approval
                  </span>
                )}

                {apt.status === "scheduled" && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleStatusChange(apt.id, "arrived")}
                    className="h-6 text-[10px] bg-amber-600 hover:bg-amber-700 text-white px-2 rounded focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    Confirm Arrival
                  </Button>
                )}

                {apt.status === "arrived" && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleStatusChange(apt.id, "in_consultation")}
                    className="h-6 text-[10px] bg-blue-600 hover:bg-blue-700 text-white px-2 rounded focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    Call to Cabin
                  </Button>
                )}

                {apt.status === "in_consultation" && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      if (onSelectAppointment) {
                        onSelectAppointment(apt);
                      } else {
                        void handleStatusChange(apt.id, "completed");
                      }
                    }}
                    className="h-6 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white px-2 rounded focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    <CheckCircle2 className="h-3 w-3 mr-1" /> Complete
                  </Button>
                )}

                {apt.status === "completed" && (
                  <span className="text-[10px] font-semibold text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Consultation Done
                  </span>
                )}

                {/* Secondary Actions */}
                <div className="flex items-center gap-1">
                  {onReferToOpd &&
                    apt.status !== "pending_approval" &&
                    apt.status !== "cancelled" &&
                    apt.status !== "no_show" && (
                      <button
                        type="button"
                        onClick={() => onReferToOpd(apt)}
                        className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded cursor-pointer focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                        title="Refer to OPD"
                        aria-label={`Refer ${apt.patientName} to OPD`}
                      >
                        <Stethoscope className="h-3.5 w-3.5" />
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => {
                      if (onEditAppointment) {
                        onEditAppointment(apt);
                      } else if (onSelectAppointment) {
                        onSelectAppointment(apt);
                      }
                    }}
                    className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded cursor-pointer focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    title="Edit Appointment & Patient Details"
                    aria-label={`Edit appointment for ${apt.patientName}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <a
                    href={`/billing?patientId=${apt.patientId}`}
                    className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    title="Generate Bill"
                    aria-label={`Generate bill for ${apt.patientName}`}
                  >
                    <Receipt className="h-3.5 w-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleSendWhatsApp(apt)}
                    disabled={sendingWhatsAppId === apt.id}
                    className="p-1 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    title="Send WhatsApp Appointment Update"
                    aria-label={`Send WhatsApp update to ${apt.patientName}`}
                  >
                    {sendingWhatsAppId === apt.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
            );
          })
        )}
      </div>
    </div>
  );
}
