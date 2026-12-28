"use client";

import * as React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Plus, Trash2, Users, ShieldCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";

type PatientAgentMode = "DISABLED" | "BETA_ALLOWLIST" | "OPEN";

interface BetaPhoneEntry {
  phone: string;
  label?: string | null;
  addedAt: string;
}

export function PatientBetaAccessCard() {
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [mode, setMode] = React.useState<PatientAgentMode>("BETA_ALLOWLIST");
  const [betaPhones, setBetaPhones] = React.useState<BetaPhoneEntry[]>([]);
  const [newPhone, setNewPhone] = React.useState("");
  const [newLabel, setNewLabel] = React.useState("");

  React.useEffect(() => {
    let active = true;
    fetch("/api/crm/whatsapp/beta-access", { cache: "no-store" })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active || !ok || !json.success) return;
        setMode(json.mode || "BETA_ALLOWLIST");
        setBetaPhones(Array.isArray(json.betaPhones) ? json.betaPhones : []);
      })
      .catch(() => {
        // Non-blocking on initial render
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const persistConfig = async (nextMode: PatientAgentMode, nextPhones: BetaPhoneEntry[], successMsg: string) => {
    setSaving(true);
    try {
      const res = await fetch("/api/crm/whatsapp/beta-access", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: nextMode, betaPhones: nextPhones }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to update patient beta access.");
        return false;
      }
      setMode(json.mode);
      setBetaPhones(Array.isArray(json.betaPhones) ? json.betaPhones : nextPhones);
      toast.success(successMsg);
      return true;
    } catch {
      toast.error("Network error while saving patient beta access.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleModeChange = (nextMode: PatientAgentMode) => {
    void persistConfig(nextMode, betaPhones, `Patient AI access mode set to ${nextMode}.`);
  };

  const handleAddBetaPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPhone.trim();
    if (!trimmed) {
      toast.error("Enter a 10-digit or country-code WhatsApp number.");
      return;
    }
    const nextList: BetaPhoneEntry[] = [
      ...betaPhones,
      {
        phone: trimmed,
        label: newLabel.trim() || null,
        addedAt: new Date().toISOString(),
      },
    ];
    const ok = await persistConfig(mode, nextList, "Beta tester number added.");
    if (ok) {
      setNewPhone("");
      setNewLabel("");
    }
  };

  const handleRemoveBetaPhone = (phoneToRemove: string) => {
    const nextList = betaPhones.filter((entry) => entry.phone !== phoneToRemove);
    void persistConfig(mode, nextList, `Removed ${phoneToRemove} from patient beta.`);
  };

  return (
    <Card>
      <CardHeader className="pb-3 border-b border-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4 text-[#2563EB]" />
              Patient AI & Beta Allowlist (Hermes Public Booking)
            </CardTitle>
            <CardDescription>
              Control which normal patient WhatsApp numbers can ask clinic queries and book appointments
            </CardDescription>
          </div>
          <Badge
            variant={mode === "DISABLED" ? "secondary" : "success"}
            className="gap-1"
          >
            <ShieldCheck className="h-3 w-3" />
            {mode === "BETA_ALLOWLIST"
              ? `Beta (${betaPhones.length} Allowed)`
              : mode === "OPEN"
              ? "Open to All Patients"
              : "Disabled"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {(
            [
              {
                value: "BETA_ALLOWLIST",
                title: "Beta Allowlist Only",
                desc: "Only listed test patient numbers can query & book.",
              },
              {
                value: "OPEN",
                title: "Open to All Patients",
                desc: "Any patient messaging your bot can query & book.",
              },
              {
                value: "DISABLED",
                title: "Disabled",
                desc: "Block public patient booking API access.",
              },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              disabled={loading || saving}
              onClick={() => handleModeChange(option.value)}
              className={`text-left rounded-lg border p-3 transition-colors ${
                mode === option.value
                  ? "border-[#2563EB] bg-blue-50/70"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <div className="text-xs font-semibold text-slate-900">{option.title}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{option.desc}</div>
            </button>
          ))}
        </div>

        <form onSubmit={handleAddBetaPhone} className="flex flex-col sm:flex-row gap-2">
          <Input
            placeholder="Patient WhatsApp (e.g. 9876543210 or 919876543210)"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            disabled={loading || saving}
            className="sm:flex-1"
          />
          <Input
            placeholder="Tester name / note (optional)"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            disabled={loading || saving}
            className="sm:w-56"
          />
          <Button
            type="submit"
            disabled={loading || saving}
            className="bg-[#2563EB] hover:bg-blue-700 text-white shrink-0"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
            ) : (
              <Plus className="h-4 w-4 mr-1.5" />
            )}
            Add Beta Number
          </Button>
        </form>

        <div className="rounded-lg border border-slate-200 divide-y divide-slate-100">
          {loading ? (
            <div className="p-4 text-xs text-slate-400">Loading beta allowlist...</div>
          ) : betaPhones.length === 0 ? (
            <div className="p-4 text-xs text-slate-500">
              No beta patient numbers added yet. Add a WhatsApp number above to test patient booking in Beta mode.
            </div>
          ) : (
            betaPhones.map((entry) => (
              <div
                key={entry.phone}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-xs font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                    +{entry.phone}
                  </span>
                  {entry.label && (
                    <span className="text-xs text-slate-600 truncate">{entry.label}</span>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={saving}
                  onClick={() => handleRemoveBetaPhone(entry.phone)}
                  className="text-red-600 hover:text-red-700 hover:bg-red-50 h-7 px-2"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
