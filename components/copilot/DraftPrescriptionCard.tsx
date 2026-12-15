"use client";

import * as React from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Pill,
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Clock,
  Activity,
  Sparkles,
  X,
} from "lucide-react";
import type { GroundedPrescriptionItem } from "@/services/domain/prescription-service";
import type { PrescriptionTherapyItem } from "@/db/schema/prescriptions";

interface DraftPrescriptionCardProps {
  prescriptionId?: string;
  chiefComplaint: string;
  onChangeChiefComplaint: (val: string) => void;
  symptoms: string[];
  onChangeSymptoms: (symptoms: string[]) => void;
  diagnosis: string;
  onChangeDiagnosis: (val: string) => void;
  followUpDays: number | null;
  onChangeFollowUpDays: (val: number | null) => void;
  followUpInstructions?: string;
  onChangeFollowUpInstructions?: (val: string) => void;
  clinicalAdvice?: string;
  onChangeClinicalAdvice?: (val: string) => void;
  items: GroundedPrescriptionItem[];
  onChangeItems: (items: GroundedPrescriptionItem[]) => void;
  therapies: PrescriptionTherapyItem[];
  onChangeTherapies: (therapies: PrescriptionTherapyItem[]) => void;
  readOnly?: boolean;
}

export function DraftPrescriptionCard({
  prescriptionId,
  chiefComplaint,
  onChangeChiefComplaint,
  symptoms,
  onChangeSymptoms,
  diagnosis,
  onChangeDiagnosis,
  followUpDays,
  onChangeFollowUpDays,
  followUpInstructions = "",
  onChangeFollowUpInstructions,
  clinicalAdvice = "",
  onChangeClinicalAdvice,
  items,
  onChangeItems,
  therapies,
  onChangeTherapies,
  readOnly = false,
}: DraftPrescriptionCardProps) {
  const [symptomDraft, setSymptomDraft] = React.useState("");

  const handleAddSymptom = () => {
    const clean = symptomDraft.trim();
    if (!clean) return;
    if (!symptoms.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      onChangeSymptoms([...symptoms, clean]);
    }
    setSymptomDraft("");
  };

  const handleRemoveSymptom = (sym: string) => {
    onChangeSymptoms(symptoms.filter((s) => s !== sym));
  };

  const handleItemChange = (
    index: number,
    field: keyof GroundedPrescriptionItem,
    value: string | number
  ) => {
    const updated = [...items];
    updated[index] = { ...updated[index], [field]: value };
    if (field === "dosage" || field === "durationDays") {
      const hasMissingDosage = !updated[index].dosage || updated[index].dosage.trim() === "";
      const hasMissingDuration = !updated[index].durationDays || updated[index].durationDays <= 0;
      if (!hasMissingDosage && !hasMissingDuration && updated[index].matchScore >= 0.45) {
        updated[index].needsReview = false;
      }
    }
    onChangeItems(updated);
  };

  const handleRemoveItem = (index: number) => {
    onChangeItems(items.filter((_, idx) => idx !== index));
  };

  const handleAddItem = () => {
    const newItem: GroundedPrescriptionItem = {
      spokenName: "New Medicine",
      brandName: "New Medicine",
      genericName: null,
      medicineMasterId: null,
      strength: null,
      dosage: "1 tab",
      frequency: "1-0-1",
      durationDays: 5,
      instructions: "After food",
      confidence: 1.0,
      matchScore: 1.0,
      needsReview: false,
    };
    onChangeItems([...items, newItem]);
  };

  const handleAddTherapy = () => {
    onChangeTherapies([
      ...therapies,
      {
        therapyName: "",
        frequency: "Daily",
        duration: "2 weeks",
        instructions: "",
      },
    ]);
  };

  const handleTherapyChange = (
    index: number,
    field: keyof PrescriptionTherapyItem,
    value: string
  ) => {
    const updated = [...therapies];
    updated[index] = { ...updated[index], [field]: value };
    onChangeTherapies(updated);
  };

  const handleRemoveTherapy = (index: number) => {
    onChangeTherapies(therapies.filter((_, idx) => idx !== index));
  };

  return (
    <Card className="border border-slate-200 shadow-2xs bg-white mb-4">
      <CardHeader className="py-2.5 px-4 border-b border-slate-100 bg-slate-50/60 flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Pill className="h-4 w-4 text-[#2563EB]" />
          <CardTitle className="text-xs font-bold text-slate-800 tracking-wide uppercase">
            1. Clinical Assessment, Symptoms, Rx &amp; Therapies
          </CardTitle>
          {prescriptionId && (
            <Badge
              variant="outline"
              className="text-[10px] font-mono py-0 h-4 bg-slate-100 text-slate-600 border-slate-200"
            >
              Rx #{prescriptionId.slice(0, 8)}
            </Badge>
          )}
        </div>
        {!readOnly && (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddTherapy}
              className="h-7 text-xs gap-1 border-slate-200 hover:border-indigo-600 hover:text-indigo-700 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              Add Therapy
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddItem}
              className="h-7 text-xs gap-1 border-slate-200 hover:border-[#2563EB] hover:text-[#2563EB] cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              Add Drug
            </Button>
          </div>
        )}
      </CardHeader>

      <CardContent className="p-4 space-y-4">
        {/* Row 1: Chief Complaint, Diagnosis, Follow-Up Days */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block">
              Chief Complaint
            </label>
            <Input
              value={chiefComplaint}
              onChange={(e) => onChangeChiefComplaint(e.target.value)}
              placeholder="Primary reason for visit..."
              className="h-8 text-xs bg-slate-50/50"
              disabled={readOnly}
            />
          </div>

          <div className="md:col-span-5 space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block">
              Provisional Diagnosis
            </label>
            <Input
              value={diagnosis}
              onChange={(e) => onChangeDiagnosis(e.target.value)}
              placeholder="Clinical diagnosis..."
              className="h-8 text-xs font-semibold text-blue-900 bg-blue-50/30 border-blue-200 focus-visible:ring-blue-400"
              disabled={readOnly}
            />
          </div>

          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block">
              Follow-Up (Days)
            </label>
            <div className="relative">
              <Input
                type="number"
                min={0}
                max={365}
                value={followUpDays ?? ""}
                onChange={(e) =>
                  onChangeFollowUpDays(e.target.value ? parseInt(e.target.value, 10) : null)
                }
                placeholder="Days"
                className="h-8 text-xs pl-7"
                disabled={readOnly}
              />
              <Clock className="h-3.5 w-3.5 text-slate-400 absolute left-2 top-2 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Row 2: Multiple Symptoms Tag Builder */}
        <div className="space-y-2 bg-slate-50/60 border border-slate-200/80 rounded-xl p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-blue-600" />
              Patient Symptoms ({symptoms.length})
            </span>
            {!readOnly && (
              <span className="text-[10px] text-slate-400">
                Type symptom &amp; press Enter to add multiple
              </span>
            )}
          </div>

          {!readOnly && (
            <div className="flex gap-1.5">
              <Input
                value={symptomDraft}
                onChange={(e) => setSymptomDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSymptom();
                  }
                }}
                placeholder="Add symptom (e.g. Blurred distance vision, Eye strain, Headache)..."
                className="h-8 text-xs bg-white"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddSymptom}
                className="h-8 px-3 text-xs gap-1 bg-white"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </div>
          )}

          {symptoms.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {symptoms.map((sym) => (
                <span
                  key={sym}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-800 border border-blue-200"
                >
                  <span>{sym}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSymptom(sym)}
                      className="text-blue-500 hover:text-rose-600 cursor-pointer"
                      aria-label={`Remove symptom ${sym}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400 italic">No symptoms added.</p>
          )}
        </div>

        {/* Row 3: Grounded Medicines Table */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
              Prescribed Medicines ({items.length})
            </span>
            <span className="text-[11px] text-slate-400">
              Grounded against clinic <strong className="font-mono text-slate-600">medicine_master</strong>
            </span>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
                  <th className="py-2 px-3 w-8">#</th>
                  <th className="py-2 px-3 min-w-[200px]">Drug &amp; Generic Formulation</th>
                  <th className="py-2 px-2.5 w-24">Dosage</th>
                  <th className="py-2 px-2.5 w-28">Frequency</th>
                  <th className="py-2 px-2.5 w-24">Duration</th>
                  <th className="py-2 px-3 min-w-[160px]">Instructions</th>
                  <th className="py-2 px-2.5 w-24 text-center">Grounding</th>
                  {!readOnly && <th className="py-2 px-2 w-10 text-center"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-5 text-center text-slate-400 italic">
                      No medicines prescribed yet. Dictate or click &quot;+ Add Drug&quot;.
                    </td>
                  </tr>
                ) : (
                  items.map((item, idx) => (
                    <tr
                      key={idx}
                      className={
                        item.needsReview
                          ? "bg-amber-50/40 hover:bg-amber-50/60"
                          : "hover:bg-slate-50/50"
                      }
                    >
                      <td className="py-2 px-3 text-slate-400 font-semibold">{idx + 1}</td>
                      <td className="py-2 px-3">
                        <Input
                          value={item.brandName || item.spokenName}
                          onChange={(e) => handleItemChange(idx, "brandName", e.target.value)}
                          className="h-7 text-xs font-bold text-slate-900 border-transparent hover:border-slate-300 focus:border-[#2563EB] bg-transparent p-1"
                          disabled={readOnly}
                        />
                        {item.genericName && (
                          <span className="text-[10px] text-slate-500 italic block px-1">
                            Salt: {item.genericName} {item.strength || ""}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2.5">
                        <Input
                          value={item.dosage}
                          onChange={(e) => handleItemChange(idx, "dosage", e.target.value)}
                          placeholder="e.g. 650mg"
                          className="h-7 text-xs border-slate-200 bg-white px-2"
                          disabled={readOnly}
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <select
                          value={item.frequency}
                          onChange={(e) => handleItemChange(idx, "frequency", e.target.value)}
                          className="h-7 w-full rounded border border-slate-200 bg-white text-xs px-1 text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
                          disabled={readOnly}
                        >
                          <option value="1-0-1">1-0-1 (BD)</option>
                          <option value="1-0-0">1-0-0 (OD Morn)</option>
                          <option value="0-0-1">0-0-1 (OD Night)</option>
                          <option value="1-1-1">1-1-1 (TDS)</option>
                          <option value="OD">OD (Once daily)</option>
                          <option value="BD">BD (Twice daily)</option>
                          <option value="TDS">TDS (Thrice daily)</option>
                          <option value="QID">QID (Four times)</option>
                          <option value="SOS">SOS (As needed)</option>
                          <option value="HS">HS (At bedtime)</option>
                        </select>
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-1">
                          <Input
                            type="number"
                            min={1}
                            max={365}
                            value={item.durationDays}
                            onChange={(e) =>
                              handleItemChange(
                                idx,
                                "durationDays",
                                parseInt(e.target.value, 10) || 1
                              )
                            }
                            className="h-7 text-xs border-slate-200 bg-white w-14 px-2"
                            disabled={readOnly}
                          />
                          <span className="text-[11px] text-slate-500">d</span>
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        <Input
                          value={item.instructions || ""}
                          onChange={(e) => handleItemChange(idx, "instructions", e.target.value)}
                          placeholder="e.g. After food"
                          className="h-7 text-xs border-slate-200 bg-white px-2"
                          disabled={readOnly}
                        />
                      </td>
                      <td className="py-2 px-2.5 text-center">
                        {item.needsReview ? (
                          <Badge
                            variant="outline"
                            className="text-[9px] font-semibold bg-amber-100 text-amber-800 border-amber-300 gap-1 py-0 h-5"
                          >
                            <AlertCircle className="h-3 w-3" />
                            Review
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="text-[9px] font-semibold bg-emerald-50 text-emerald-700 border-emerald-200 gap-1 py-0 h-5"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Matched
                          </Badge>
                        )}
                      </td>
                      {!readOnly && (
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Remove drug"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Row 4: Therapies / Exercises / Procedures */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              Therapies, Exercises &amp; Procedures ({therapies.length})
            </span>
          </div>

          {therapies.length > 0 ? (
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
                    <th className="py-2 px-3 w-8">#</th>
                    <th className="py-2 px-3 min-w-[180px]">Therapy / Exercise / Procedure</th>
                    <th className="py-2 px-2.5 w-32">Frequency / Schedule</th>
                    <th className="py-2 px-2.5 w-28">Duration</th>
                    <th className="py-2 px-3 min-w-[160px]">Instructions</th>
                    {!readOnly && <th className="py-2 px-2 w-10 text-center"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {therapies.map((t, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/50">
                      <td className="py-2 px-3 text-slate-400 font-semibold">{idx + 1}</td>
                      <td className="py-2 px-3">
                        <Input
                          value={t.therapyName}
                          onChange={(e) =>
                            handleTherapyChange(idx, "therapyName", e.target.value)
                          }
                          placeholder="e.g. Pencil Push-ups, Occlusion Patching"
                          className="h-7 text-xs font-semibold border-slate-200 bg-white px-2"
                          disabled={readOnly}
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <Input
                          value={t.frequency || ""}
                          onChange={(e) =>
                            handleTherapyChange(idx, "frequency", e.target.value)
                          }
                          placeholder="e.g. 2 hrs/day"
                          className="h-7 text-xs border-slate-200 bg-white px-2"
                          disabled={readOnly}
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <Input
                          value={t.duration || ""}
                          onChange={(e) =>
                            handleTherapyChange(idx, "duration", e.target.value)
                          }
                          placeholder="e.g. 4 weeks"
                          className="h-7 text-xs border-slate-200 bg-white px-2"
                          disabled={readOnly}
                        />
                      </td>
                      <td className="py-2 px-3">
                        <Input
                          value={t.instructions || ""}
                          onChange={(e) =>
                            handleTherapyChange(idx, "instructions", e.target.value)
                          }
                          placeholder="Specific therapy guidance..."
                          className="h-7 text-xs border-slate-200 bg-white px-2"
                          disabled={readOnly}
                        />
                      </td>
                      {!readOnly && (
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveTherapy(idx)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Remove therapy"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400 italic">
              No therapies prescribed. Dictate a therapy or click &quot;+ Add Therapy&quot;.
            </p>
          )}
        </div>

        {/* Row 5: Clinical Advice & Follow-up Instructions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block">
              Clinical Advice / Precautions
            </label>
            <Input
              value={clinicalAdvice}
              onChange={(e) => onChangeClinicalAdvice?.(e.target.value)}
              placeholder="e.g. Reduce screen time, wear UV protection glasses..."
              className="h-8 text-xs bg-slate-50/50"
              disabled={readOnly}
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block">
              Follow-Up Instructions / Red Flags
            </label>
            <Input
              value={followUpInstructions}
              onChange={(e) => onChangeFollowUpInstructions?.(e.target.value)}
              placeholder="e.g. Return immediately if vision worsens or redness increases"
              className="h-8 text-xs bg-slate-50/50"
              disabled={readOnly}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
