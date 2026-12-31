"use client";

import * as React from "react";
import { toast } from "sonner";
import { AppointmentBookingModal } from "@/components/appointments/AppointmentBookingModal";
import { DoctorBreakBlockModal } from "@/components/appointments/DoctorBreakBlockModal";
import { EditAppointmentModal } from "@/components/appointments/EditAppointmentModal";
import { EnquiryForm } from "@/components/appointments/EnquiryForm";
import { QuickPatientRegistrationModal } from "@/components/appointments/QuickPatientRegistrationModal";
import { PatientEditDialog } from "@/components/patients/PatientEditDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { invalidateSwrCache } from "@/lib/client-swr";
import type { DoctorBreak } from "@/lib/doctor-breaks";
import { evaStoreActions, useEvaOpenForm } from "@/lib/eva/eva-store";
import { EVA_FORM_LABELS, type EvaFormRequest } from "@/lib/eva/form-request";
import type { Appointment } from "@/types/hms";
import { getLocalDateStr, mapDbAppointmentToUi } from "@/utils/appointment-time";
import { mapPatientRowToUi, type PatientRow } from "@/utils/patient-mapper";

type FormOf<K extends EvaFormRequest["form"]> = Extract<EvaFormRequest, { form: K }>;

interface FormProps<K extends EvaFormRequest["form"]> {
  request: FormOf<K>;
  onClose: () => void;
  /** After the person saved the form. */
  onSaved: (record?: { patientId?: string; appointmentId?: string }) => void;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json().catch(() => ({}))) as T & { success?: boolean; error?: string };
  if (!res.ok || !data.success) throw new Error(data.error || "It could not be loaded.");
  return data;
}

/** Loads what a form needs before it opens. A form that cannot load says why and closes. */
function useFormData<T>(form: EvaFormRequest["form"], load: () => Promise<T>, onClose: () => void) {
  const [data, setData] = React.useState<T | null>(null);
  const [args] = React.useState({ form, load, onClose });
  React.useEffect(() => {
    let isCurrent = true;
    args
      .load()
      .then((loaded) => isCurrent && setData(loaded))
      .catch((err: unknown) => {
        if (!isCurrent) return;
        const reason = err instanceof Error ? err.message : "";
        toast.error(`The ${EVA_FORM_LABELS[args.form]} form did not open. ${reason}`.trim());
        args.onClose();
      });
    return () => {
      isCurrent = false;
    };
  }, [args]);
  return data;
}

/** Tells every open page that records changed, so that lists and queues load again. */
function announceChange() {
  invalidateSwrCache();
  for (const name of ["hms-appointments-updated", "hms-patients-updated", "hms-enquiries-updated"]) {
    window.dispatchEvent(new Event(name));
  }
}

const loadPatient = (id: string) =>
  getJson<{ patient: PatientRow }>(`/api/crm/patients/${encodeURIComponent(id)}`).then(
    (data) => data.patient
  );

function RegisterPatient({ request, onClose, onSaved }: FormProps<"register_patient">) {
  const [seed] = React.useState(() => ({ ...request, nonce: crypto.randomUUID() }));
  return (
    <QuickPatientRegistrationModal
      open
      onOpenChange={(open) => !open && onClose()}
      aiSeed={seed}
      onPatientCreated={(patient) => onSaved({ patientId: patient.id })}
    />
  );
}

function EditPatient({ request, onClose, onSaved }: FormProps<"edit_patient">) {
  const patient = useFormData(request.form, () => loadPatient(request.patientId), onClose);
  return (
    <PatientEditDialog
      patient={patient}
      prefill={request}
      onClose={onClose}
      onSaved={() => {
        toast.success("Patient details saved.");
        onSaved({ patientId: request.patientId });
      }}
    />
  );
}

function BookAppointment({ request, onClose, onSaved }: FormProps<"book_appointment">) {
  const { patientId } = request;
  const loaded = useFormData(
    request.form,
    async () => ({ patient: patientId ? mapPatientRowToUi(await loadPatient(patientId)) : null }),
    onClose
  );
  if (!loaded) return null;
  return (
    <AppointmentBookingModal
      open
      onOpenChange={(open) => !open && onClose()}
      initialPatient={loaded.patient}
      newPatientSeed={patientId ? null : request}
      initialDate={request.date}
      initialDoctorId={request.doctorId}
      initialTimeSlot={request.timeSlot}
      initialChiefComplaints={request.chiefComplaints}
      onBookSuccess={(booked) => onSaved({ appointmentId: booked.id })}
    />
  );
}

function EditAppointment({ request, onClose, onSaved }: FormProps<"edit_appointment">) {
  const appointment = useFormData<Appointment>(
    request.form,
    () =>
      getJson<{ appointment: Record<string, unknown> }>(
        `/api/crm/appointments/${encodeURIComponent(request.appointmentId)}`
      ).then((data) => mapDbAppointmentToUi(data.appointment)),
    onClose
  );
  return (
    <EditAppointmentModal
      open={appointment !== null}
      appointment={appointment}
      prefill={{ appointmentDate: request.date, timeSlot: request.timeSlot }}
      onOpenChange={(open) => !open && onClose()}
      onSaved={() => onSaved({ appointmentId: request.appointmentId })}
    />
  );
}

function BlockTime({ request, onClose, onSaved }: FormProps<"block_time">) {
  const { activeBranchId } = useActiveBranch();
  const day = request.startDate || getLocalDateStr();
  const loadBreaks = async () => {
    const query = new URLSearchParams({
      from: day,
      to: request.endDate && request.endDate > day ? request.endDate : day,
      ...(activeBranchId ? { branchId: activeBranchId } : {}),
    });
    return (await getJson<{ breaks: DoctorBreak[] }>(`/api/crm/schedules/breaks?${query}`)).breaks;
  };
  const loaded = useFormData(
    request.form,
    async () => {
      const [{ doctors }, breaks] = await Promise.all([
        getJson<{ doctors: Array<{ id: string; fullName: string; specialty?: string | null }> }>(
          `/api/crm/doctors${activeBranchId ? `?branchId=${encodeURIComponent(activeBranchId)}` : ""}`
        ),
        loadBreaks(),
      ]);
      return {
        breaks,
        doctors: doctors.map((d) => ({
          id: d.id,
          name: d.fullName.startsWith("Dr.") ? d.fullName : `Dr. ${d.fullName}`,
          dept: d.specialty || "General Medicine",
        })),
      };
    },
    onClose
  );
  const [changedBreaks, setChangedBreaks] = React.useState<DoctorBreak[] | null>(null);
  if (!loaded) return null;
  return (
    <DoctorBreakBlockModal
      open
      onOpenChange={(open) => !open && onClose()}
      selectedDate={day}
      doctors={loaded.doctors}
      breaks={changedBreaks ?? loaded.breaks}
      branchId={activeBranchId || null}
      seed={request}
      onChanged={async () => {
        onSaved();
        setChangedBreaks(await loadBreaks().catch(() => null));
      }}
    />
  );
}

function NewEnquiry({ request, onClose, onSaved }: FormProps<"new_enquiry">) {
  const { activeBranchId } = useActiveBranch();
  const branches = useFormData(
    request.form,
    () =>
      getJson<{ branches: Array<{ id: string; name: string; branchCode: string }> }>(
        "/api/crm/branches?activeOnly=true"
      ).then((data) => data.branches),
    onClose
  );
  if (!branches) return null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-base font-bold text-slate-900">New Enquiry</DialogTitle>
        </DialogHeader>
        <EnquiryForm
          isInDialog
          branches={branches}
          defaultBranchId={activeBranchId}
          seed={request}
          onCreated={() => {
            onSaved();
            onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Shows the built-in form that Eva was asked for, on whichever page the person is. Eva only
 * fills it in. The next requested form opens after this one is saved or closed.
 */
export function EvaFormHost() {
  const open = useEvaOpenForm();
  if (!open) return null;
  const { id, request } = open;
  const props = {
    onClose: () => evaStoreActions.closeForm(id),
    onSaved: (record: { patientId?: string; appointmentId?: string } = {}) => {
      evaStoreActions.markFormSaved(`popup:${id}`, record);
      announceChange();
    },
  };
  switch (request.form) {
    case "register_patient":
      return <RegisterPatient key={id} request={request} {...props} />;
    case "edit_patient":
      return <EditPatient key={id} request={request} {...props} />;
    case "book_appointment":
      return <BookAppointment key={id} request={request} {...props} />;
    case "edit_appointment":
      return <EditAppointment key={id} request={request} {...props} />;
    case "block_time":
      return <BlockTime key={id} request={request} {...props} />;
    case "new_enquiry":
      return <NewEnquiry key={id} request={request} {...props} />;
  }
}
