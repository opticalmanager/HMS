"use client";

import * as React from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { TemplatePreviewModal } from "@/components/whatsapp/TemplatePreviewModal";
import { PatientBetaAccessCard } from "@/components/whatsapp/PatientBetaAccessCard";
import type { WhatsAppLogItem } from "@/services/clinical-store";
import {
  MessageSquare,
  Send,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  Eye,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Settings,
  Building2,
  Webhook,
} from "lucide-react";

type OutboxStatus = "PENDING" | "PROCESSING" | "SENT" | "FAILED" | "FAILED_PERMANENT";

interface OutboxRow {
  id: string;
  organizationId: string;
  eventType: string;
  payloadJson: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastError: string | null;
  externalMessageId: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface BranchSender {
  id: string;
  branchCode: string;
  name: string;
  wabaPhoneNumber: string | null;
  phone: string | null;
  isPrimary: boolean;
}

interface HermesConfig {
  broadcastWebhookUrl: string | null;
  hasBroadcastApiKey: boolean;
  wabaId: string | null;
  isConfigured: boolean;
}

interface OutboxApiResponse {
  success: boolean;
  clinicId: string;
  role: string;
  hermesConfig: HermesConfig;
  branches: BranchSender[];
  counts: {
    pending: number;
    sent: number;
    failed: number;
  };
  outbox: OutboxRow[];
  error?: string;
}

type TestTemplateName =
  | "prescription_ready_v1"
  | "appointment_confirmation_v1"
  | "bill_receipt_v1"
  | "appointment_reminder_2h";

function readStringField(
  payload: Record<string, unknown>,
  keys: string[],
  fallback = "—"
): string {
  for (const key of keys) {
    const val = payload[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      return String(val);
    }
  }
  return fallback;
}

function formatOutboxTimestamp(isoString: string | null | undefined): string {
  if (!isoString) return "—";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toPreviewMessage(row: OutboxRow): WhatsAppLogItem {
  const payload = row.payloadJson ?? {};
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v === null || v === undefined) continue;
    params[k] = typeof v === "string" ? v : JSON.stringify(v);
  }
  if (params.appointmentDate && params.timeSlot && !params.dateTime) {
    params.dateTime = `${params.appointmentDate} ${params.timeSlot}`;
  }
  if (params.tokenNumber && !params.token) {
    params.token = params.tokenNumber;
  }

  return {
    id: row.id,
    recipientPhone: readStringField(payload, [
      "recipientPhone",
      "patientPhone",
      "phone",
      "mobile",
    ]),
    patientName: readStringField(payload, ["patientName", "name"], "Patient"),
    templateName: row.eventType,
    status: row.status === "SENT" ? "delivered" : row.status === "FAILED" || row.status === "FAILED_PERMANENT" ? "failed" : "sent",
    timestamp: formatOutboxTimestamp(row.sentAt || row.createdAt),
    errorReason: row.lastError ?? undefined,
    params,
  };
}

export default function WhatsAppPage() {
  const [data, setData] = React.useState<OutboxApiResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);

  const [phone, setPhone] = React.useState("");
  const [patientName, setPatientName] = React.useState("");
  const [doctorName, setDoctorName] = React.useState("");
  const [template, setTemplate] = React.useState<TestTemplateName>("appointment_confirmation_v1");
  const [branchId, setBranchId] = React.useState<string>("");

  const [sending, setSending] = React.useState(false);
  const [dispatchingPending, setDispatchingPending] = React.useState(false);
  const [retryingId, setRetryingId] = React.useState<string | null>(null);

  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = React.useState("");
  const [filterStatus, setFilterStatus] = React.useState<"all" | "SENT" | "PENDING" | "FAILED">("all");
  const [previewMsg, setPreviewMsg] = React.useState<WhatsAppLogItem | null>(null);

  const loadOutbox = React.useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    }
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", { cache: "no-store" });
      const json = (await res.json()) as OutboxApiResponse;
      if (!res.ok || !json.success) {
        setFeedback({
          type: "error",
          text: json.error || "Unable to load Hermes WhatsApp outbox status.",
        });
        return;
      }
      setData(json);
      setBranchId((prev) => {
        if (prev && json.branches.some((b) => b.id === prev)) return prev;
        const preferred =
          json.branches.find((b) => b.wabaPhoneNumber && b.isPrimary) ||
          json.branches.find((b) => b.wabaPhoneNumber) ||
          json.branches[0];
        return preferred?.id ?? "";
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while loading Hermes WhatsApp gateway state.",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    fetch("/api/crm/whatsapp/outbox", { cache: "no-store" })
      .then((res) => res.json().then((json: OutboxApiResponse) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok || !json.success) {
          setFeedback({
            type: "error",
            text: json.error || "Unable to load Hermes WhatsApp outbox status.",
          });
          return;
        }
        setData(json);
        const preferred =
          json.branches.find((b) => b.wabaPhoneNumber && b.isPrimary) ||
          json.branches.find((b) => b.wabaPhoneNumber) ||
          json.branches[0];
        setBranchId(preferred?.id ?? "");
      })
      .catch(() => {
        if (!active) return;
        setFeedback({
          type: "error",
          text: "Network error while loading Hermes WhatsApp gateway state.",
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSendTest = async () => {
    if (!phone.trim() || !patientName.trim()) {
      setFeedback({
        type: "error",
        text: "Recipient mobile number and patient name are required.",
      });
      return;
    }
    setSending(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_test",
          recipientPhone: phone.trim(),
          patientName: patientName.trim(),
          templateName: template,
          branchId: branchId || null,
          doctorName: doctorName.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: string;
        event?: OutboxRow;
      };
      if (res.ok && json.success) {
        setFeedback({
          type: "success",
          text: `Dispatched via Hermes (${json.event?.eventType ?? template})${
            json.event?.externalMessageId ? ` — ID: ${json.event.externalMessageId}` : ""
          }.`,
        });
      } else {
        setFeedback({
          type: "error",
          text:
            json.error ||
            json.event?.lastError ||
            "Hermes dispatch failed. Verify your Hermes webhook URL and HMAC key.",
        });
      }
      await loadOutbox(true);
    } catch {
      setFeedback({
        type: "error",
        text: "Failed to contact /api/crm/whatsapp/outbox.",
      });
    } finally {
      setSending(false);
    }
  };

  const handleDispatchPending = async () => {
    setDispatchingPending(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "dispatch_pending" }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: string;
        dispatch?: { picked: number; sent: number; failed: number; permanentFailed: number };
      };
      if (res.ok && json.success && json.dispatch) {
        setFeedback({
          type: json.dispatch.failed > 0 || json.dispatch.permanentFailed > 0 ? "error" : "success",
          text: `Outbox sweep complete: picked ${json.dispatch.picked}, sent ${json.dispatch.sent}, failed ${
            json.dispatch.failed + json.dispatch.permanentFailed
          }.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: json.error || "Unable to dispatch pending outbox events.",
        });
      }
      await loadOutbox(true);
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while dispatching pending outbox events.",
      });
    } finally {
      setDispatchingPending(false);
    }
  };

  const handleRetryRow = async (outboxId: string) => {
    setRetryingId(outboxId);
    setFeedback(null);
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", outboxId }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: string;
        event?: OutboxRow;
      };
      if (res.ok && json.success) {
        setFeedback({
          type: "success",
          text: `Retried via Hermes successfully${
            json.event?.externalMessageId ? ` (ID: ${json.event.externalMessageId})` : ""
          }.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: json.error || json.event?.lastError || "Retry via Hermes failed.",
        });
      }
      await loadOutbox(true);
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while retrying notification.",
      });
    } finally {
      setRetryingId(null);
    }
  };

  const outboxRows = data?.outbox ?? [];
  const branches = data?.branches ?? [];
  const hermesConfig = data?.hermesConfig;
  const branchesWithWaba = branches.filter((b) => Boolean(b.wabaPhoneNumber?.trim()));

  const filteredLogs = outboxRows.filter((row) => {
    const payload = row.payloadJson ?? {};
    const patient = readStringField(payload, ["patientName", "name"], "").toLowerCase();
    const recPhone = readStringField(
      payload,
      ["recipientPhone", "patientPhone", "phone", "mobile"],
      ""
    ).toLowerCase();
    const branchCode = readStringField(payload, ["branchCode", "senderBranchCode"], "").toLowerCase();
    const q = searchQuery.trim().toLowerCase();

    const matchesSearch =
      !q ||
      patient.includes(q) ||
      recPhone.includes(q) ||
      row.eventType.toLowerCase().includes(q) ||
      branchCode.includes(q) ||
      (row.externalMessageId ?? "").toLowerCase().includes(q);

    const matchesFilter =
      filterStatus === "all" ||
      (filterStatus === "SENT" && row.status === "SENT") ||
      (filterStatus === "PENDING" && (row.status === "PENDING" || row.status === "PROCESSING")) ||
      (filterStatus === "FAILED" &&
        (row.status === "FAILED" || row.status === "FAILED_PERMANENT"));

    return matchesSearch && matchesFilter;
  });

  const renderStatusBadge = (row: OutboxRow) => {
    switch (row.status) {
      case "SENT":
        return (
          <Badge variant="success" className="gap-1">
            <CheckCircle2 className="h-3 w-3" /> Sent
          </Badge>
        );
      case "PENDING":
      case "PROCESSING":
        return (
          <Badge variant="warning" className="gap-1">
            <Clock className="h-3 w-3" /> {row.status === "PROCESSING" ? "Sending" : "Pending"}
          </Badge>
        );
      case "FAILED":
      case "FAILED_PERMANENT":
        return (
          <Badge variant="destructive" className="gap-1" title={row.lastError ?? undefined}>
            <XCircle className="h-3 w-3" />{" "}
            {row.status === "FAILED_PERMANENT" ? "Perm Failed" : "Failed"}
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Hermes WhatsApp Gateway & Automation
          </h1>
          <p className="text-sm text-slate-500">
            All clinical notifications, appointment alerts, and test dispatches are routed through your clinic&apos;s configured Hermes WhatsApp integration.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {hermesConfig?.isConfigured ? (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-md text-xs font-semibold text-emerald-700">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Hermes Webhook Connected
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-md text-xs font-semibold text-amber-800">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Hermes Webhook Not Configured
            </div>
          )}
          <Button variant="outline" size="sm" asChild>
            <Link href="/settings/clinic">
              <Settings className="h-3.5 w-3.5 mr-1.5" /> Configure Hermes
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadOutbox(true)}
            disabled={refreshing}
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-emerald-600" />
          ) : (
            <XCircle className="h-4 w-4 mt-0.5 shrink-0 text-red-600" />
          )}
          <span className="flex-1">{feedback.text}</span>
          <button
            type="button"
            className="text-xs font-semibold opacity-70 hover:opacity-100"
            onClick={() => setFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Hermes Integration Summary Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Hermes Broadcast Webhook
            </span>
            <Webhook className="h-4 w-4 text-blue-600" />
          </div>
          <div
            className="font-mono text-xs font-semibold text-slate-900 truncate"
            title={hermesConfig?.broadcastWebhookUrl ?? undefined}
          >
            {loading
              ? "Loading..."
              : hermesConfig?.broadcastWebhookUrl || "Not configured in Clinic Settings"}
          </div>
          <div className="flex items-center justify-between text-xs">
            <span
              className={
                hermesConfig?.hasBroadcastApiKey
                  ? "text-emerald-600 font-medium"
                  : "text-amber-600 font-medium"
              }
            >
              {hermesConfig?.hasBroadcastApiKey
                ? "HMAC-SHA256 Signed Secret Active"
                : "No HMAC Broadcast Key Set"}
            </span>
            {hermesConfig?.wabaId && (
              <span className="font-mono text-[11px] text-slate-500">
                WABA: {hermesConfig.wabaId}
              </span>
            )}
          </div>
        </Card>

        <Card className="p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Branch WABA Senders
            </span>
            <Building2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-sm font-bold text-slate-900">
            {loading
              ? "Loading..."
              : `${branchesWithWaba.length} / ${branches.length} Branches Linked`}
          </div>
          <div className="text-xs text-slate-500 truncate">
            {branchesWithWaba.length > 0
              ? branchesWithWaba
                  .map((b) => `${b.branchCode}: ${b.wabaPhoneNumber}`)
                  .join(" • ")
              : "Set branch WhatsApp numbers in System Settings -> Branches"}
          </div>
        </Card>

        <Card className="p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Outbox Dispatch Queue
            </span>
            <MessageSquare className="h-4 w-4 text-blue-600" />
          </div>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <span className="text-emerald-700">Sent: {data?.counts.sent ?? 0}</span>
            <span className="text-amber-700">Pending: {data?.counts.pending ?? 0}</span>
            <span className="text-red-700">Failed: {data?.counts.failed ?? 0}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              {data?.counts.pending
                ? `${data.counts.pending} queued event(s) waiting`
                : "All queued events processed"}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs px-2.5"
              onClick={handleDispatchPending}
              disabled={dispatchingPending || !hermesConfig?.isConfigured}
            >
              {dispatchingPending ? "Dispatching..." : "Dispatch Pending"}
            </Button>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Outbox Dispatches Table */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Recent Hermes Dispatches</CardTitle>
              <CardDescription>
                Live webhook outbox deliveries sent through your Hermes WhatsApp gateway
              </CardDescription>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <Input
                  placeholder="Search patient, phone, event..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 h-8 text-xs w-[210px]"
                />
              </div>
              <select
                value={filterStatus}
                onChange={(e) =>
                  setFilterStatus(e.target.value as "all" | "SENT" | "PENDING" | "FAILED")
                }
                className="h-8 rounded-md border border-slate-200 px-2 text-xs text-slate-700 bg-white"
              >
                <option value="all">All Status</option>
                <option value="SENT">Sent</option>
                <option value="PENDING">Pending</option>
                <option value="FAILED">Failed</option>
              </select>
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="p-3.5 font-semibold">Patient</th>
                  <th className="p-3.5 font-semibold">Recipient</th>
                  <th className="p-3.5 font-semibold">Hermes Event</th>
                  <th className="p-3.5 font-semibold">Time</th>
                  <th className="p-3.5 font-semibold">Status</th>
                  <th className="p-3.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400 text-sm">
                      Loading Hermes outbox events...
                    </td>
                  </tr>
                ) : filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400 text-sm">
                      No WhatsApp outbox events match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((row) => {
                    const payload = row.payloadJson ?? {};
                    const patName = readStringField(payload, ["patientName", "name"], "Clinic Event");
                    const recPhone = readStringField(
                      payload,
                      ["recipientPhone", "patientPhone", "phone", "mobile"],
                      "—"
                    );
                    const bCode = readStringField(
                      payload,
                      ["branchCode", "senderBranchCode"],
                      ""
                    );
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="p-3.5 font-semibold text-slate-900">{patName}</td>
                        <td className="p-3.5 font-mono text-xs text-slate-600">{recPhone}</td>
                        <td className="p-3.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-xs text-[#2563EB] bg-blue-50 px-2 py-0.5 rounded">
                              {row.eventType}
                            </span>
                            {bCode && (
                              <span className="text-[10px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                                {bCode}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5 text-xs text-slate-500 whitespace-nowrap">
                          {formatOutboxTimestamp(row.sentAt || row.createdAt)}
                        </td>
                        <td className="p-3.5">
                          <div className="space-y-1">
                            {renderStatusBadge(row)}
                            {row.externalMessageId && (
                              <div className="font-mono text-[10px] text-slate-500 truncate max-w-[140px]">
                                {row.externalMessageId}
                              </div>
                            )}
                            {row.lastError && row.status !== "SENT" && (
                              <div
                                className="text-[10px] text-red-600 truncate max-w-[160px]"
                                title={row.lastError}
                              >
                                {row.lastError}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setPreviewMsg(toPreviewMessage(row))}
                            >
                              <Eye className="h-3.5 w-3.5 mr-1" /> Preview
                            </Button>
                            {row.status !== "SENT" && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={retryingId === row.id || !hermesConfig?.isConfigured}
                                onClick={() => void handleRetryRow(row.id)}
                              >
                                <RefreshCw
                                  className={`h-3 w-3 mr-1 ${
                                    retryingId === row.id ? "animate-spin" : ""
                                  }`}
                                />
                                {retryingId === row.id ? "Sending..." : "Retry"}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* Live Hermes WhatsApp Dispatcher */}
        <Card className="h-fit">
          <CardHeader className="pb-3 border-b border-slate-100">
            <CardTitle className="text-base flex items-center gap-2">
              <Send className="h-4 w-4 text-[#2563EB]" />
              Live Hermes WhatsApp Dispatch
            </CardTitle>
            <CardDescription>
              Enqueue & immediately dispatch a signed webhook event to Hermes
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Sender Branch / WABA Number
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm text-slate-900 shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2563EB]"
              >
                {branches.length === 0 ? (
                  <option value="">Clinic Default Hermes Account</option>
                ) : (
                  branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.wabaPhoneNumber || "Default WABA"})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Recipient Mobile Number
              </label>
              <Input
                placeholder="e.g. 9876543210 or +919876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Patient Name</label>
              <Input
                placeholder="e.g. Gaurav Sharma"
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Doctor Name (Optional)
              </label>
              <Input
                placeholder="e.g. Dr. Rajeev Menon"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Notification Template / Event
              </label>
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value as TestTemplateName)}
                className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm text-slate-900 shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2563EB]"
              >
                <option value="appointment_confirmation_v1">
                  appointment_confirmation_v1 (appointment.confirmed)
                </option>
                <option value="prescription_ready_v1">
                  prescription_ready_v1 (prescription.approved)
                </option>
                <option value="bill_receipt_v1">
                  bill_receipt_v1 (payment.received)
                </option>
                <option value="appointment_reminder_2h">
                  appointment_reminder_2h (appointment.reminder_2h)
                </option>
              </select>
            </div>

            <Button
              variant="default"
              className="w-full bg-[#2563EB] hover:bg-blue-700 text-white"
              onClick={() => void handleSendTest()}
              disabled={sending || !hermesConfig?.isConfigured}
            >
              <Send className="h-4 w-4 mr-1.5" />
              {sending ? "Sending via Hermes..." : "Send via Hermes"}
            </Button>

            {!hermesConfig?.isConfigured && !loading && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2.5">
                Configure your Hermes Broadcast Webhook URL in{" "}
                <Link href="/settings/clinic" className="underline font-semibold">
                  System Settings &rarr; Clinic Profile
                </Link>{" "}
                before sending messages.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Patient AI Beta Access Control */}
      <PatientBetaAccessCard />

      {/* Message Preview Modal */}
      <TemplatePreviewModal
        open={Boolean(previewMsg)}
        onOpenChange={(open) => !open && setPreviewMsg(null)}
        message={previewMsg}
      />
    </div>
  );
}
