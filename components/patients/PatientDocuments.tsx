"use client";

import * as React from "react";
import { AlertCircle, ExternalLink, FileText, Image as ImageIcon, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { documentUrl, usePatientDocuments } from "@/hooks/usePatientDocuments";
import {
  DOCUMENT_ACCEPT,
  formatFileSize,
  MAX_DOCUMENT_BYTES,
  PATIENT_DOCUMENT_CATEGORIES,
  type PatientDocumentCategory,
} from "@/lib/patient-documents";

interface PatientDocumentsProps {
  patientId: string;
  /** The visit the document belongs to, when it is added from one. */
  appointmentId?: string | null;
  /** Shows the saved documents first, with adding behind a button. */
  listFirst?: boolean;
}

const LABEL = "text-[11px] font-medium text-slate-600 block mb-1";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lists the documents on a patient's record and adds new ones. */
export function PatientDocuments({ patientId, appointmentId = null, listFirst = false }: PatientDocumentsProps) {
  const { documents, loadError, add, remove } = usePatientDocuments(patientId);
  const [file, setFile] = React.useState<File | null>(null);
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<PatientDocumentCategory>("lab");
  const [notes, setNotes] = React.useState("");
  const [isAdding, setIsAdding] = React.useState(!listFirst);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  /** The document whose removal is waiting for a second click. */
  const [removing, setRemoving] = React.useState<string | null>(null);

  const chooseFile = (chosen: File | undefined) => {
    if (!chosen) return;
    setProblem(null);
    // Photos are made smaller before sending. Other files are sent as they are.
    if (!chosen.type.startsWith("image/") && chosen.size > MAX_DOCUMENT_BYTES) {
      setProblem(
        `${chosen.name} is ${formatFileSize(chosen.size)}. The limit is ${formatFileSize(MAX_DOCUMENT_BYTES)}.`
      );
      return;
    }
    if (!title.trim() || title === file?.name) setTitle(chosen.name);
    setFile(chosen);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!file) {
      setProblem("Choose a file first.");
      return;
    }
    setBusy(true);
    setProblem(null);
    const saved = await add({
      file,
      title,
      category,
      notes,
      appointmentId: appointmentId && UUID_RE.test(appointmentId) ? appointmentId : null,
    });
    setBusy(false);
    if (!saved.ok) {
      setProblem(saved.error ?? null);
      return;
    }
    toast.success(
      saved.alreadySaved
        ? "This file is already on the patient's record"
        : "Document saved to the patient's record"
    );
    setFile(null);
    setTitle("");
    setNotes("");
    if (listFirst) setIsAdding(false);
  };

  const handleRemove = async (id: string) => {
    if (removing !== id) {
      setRemoving(id);
      return;
    }
    setBusy(true);
    setProblem((await remove(id)).error ?? null);
    setRemoving(null);
    setBusy(false);
  };

  return (
    <div className="space-y-3.5 text-xs">
      {listFirst && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-600">Reports, scans and prescriptions from other clinics.</p>
          <Button
            type="button"
            size="sm"
            variant={isAdding ? "outline" : "default"}
            aria-expanded={isAdding}
            className="max-md:h-11"
            onClick={() => {
              setIsAdding((open) => !open);
              setProblem(null);
            }}
          >
            {!isAdding && <Upload />}
            {isAdding ? "Close" : "Add document"}
          </Button>
        </div>
      )}
      {isAdding && (
      <form
        onSubmit={handleSave}
        className={cn("space-y-3", listFirst && "rounded-xl border border-slate-200 bg-slate-50 p-3.5")}
      >
        <div className="relative rounded-lg border-2 border-dashed border-slate-300 p-4 text-center transition-colors hover:bg-slate-50/50">
          <input
            key={file ? "chosen" : "empty"}
            type="file"
            aria-label="Choose a document"
            accept={DOCUMENT_ACCEPT}
            onChange={(e) => chooseFile(e.target.files?.[0])}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
          <div className="pointer-events-none flex flex-col items-center gap-1">
            <Upload className="h-5 w-5 text-slate-400" />
            <span className="break-all text-xs font-semibold text-slate-700">
              {file ? `${file.name} (${formatFileSize(file.size)})` : "Click or drag a document here"}
            </span>
            <span className="text-[11px] text-slate-500">
              PDF, PNG, JPG, WebP or DICOM, up to {formatFileSize(MAX_DOCUMENT_BYTES)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label>
            <span className={LABEL}>Document name</span>
            <Input
              required
              maxLength={200}
              placeholder="e.g. Corneal topography"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-9 text-[13px]"
            />
          </label>
          <label>
            <span className={LABEL}>Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as PatientDocumentCategory)}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-[13px] text-slate-800"
            >
              {Object.entries(PATIENT_DOCUMENT_CATEGORIES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-end gap-2">
          <label className="flex-1">
            <span className={LABEL}>Findings or notes</span>
            <Input
              maxLength={1000}
              placeholder="e.g. Left eye steepening noted"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="h-9 text-[13px]"
            />
          </label>
          <Button
            type="submit"
            size="sm"
            disabled={busy || !file}
            className="h-9 gap-1.5 bg-blue-600 text-xs text-white hover:bg-blue-700"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Save to record
          </Button>
        </div>
      </form>
      )}

      {(problem || loadError) && (
        <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-rose-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {problem || loadError}
        </p>
      )}

      {documents === null ? (
        !loadError && <p className="text-slate-500">Loading documents…</p>
      ) : documents.length === 0 ? (
        <p className="text-slate-500">No documents on this patient&apos;s record yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-slate-200">
          {documents.map((doc) => (
            <li key={doc.id} className="flex items-center gap-2.5 py-2">
              {doc.mimeType.startsWith("image/") ? (
                <ImageIcon className="h-4 w-4 shrink-0 text-slate-400" />
              ) : (
                <FileText className="h-4 w-4 shrink-0 text-slate-400" />
              )}
              <div className="min-w-0 flex-1">
                <a
                  href={documentUrl(doc.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1 font-semibold text-blue-700 hover:underline"
                >
                  <span className="truncate">{doc.title}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                <p className="text-[11px] text-slate-500">
                  {[
                    PATIENT_DOCUMENT_CATEGORIES[doc.category] ?? doc.category,
                    formatFileSize(doc.sizeBytes),
                    new Date(doc.createdAt).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    }),
                    doc.uploadedByName,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {doc.notes && <p className="text-[11px] text-slate-700">{doc.notes}</p>}
              </div>
              {doc.canRemove && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  aria-label={`Remove ${doc.title}`}
                  onClick={() => handleRemove(doc.id)}
                  onBlur={() => setRemoving(null)}
                  className="h-8 shrink-0 gap-1 border-slate-200 text-xs text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {removing === doc.id && "Remove?"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
