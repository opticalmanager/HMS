"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Check,
  CheckCheck,
  ArrowRight,
  Stethoscope,
  User,
  Phone,
  CalendarClock,
  RefreshCw,
  Inbox,
  Sparkles,
  FlaskConical,
  Receipt,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { isTestOrderNotification, type TestOrderView } from "@/lib/opd/test-orders";
import {
  useStaffNotifications,
  type StaffNotificationItem,
} from "@/hooks/useStaffNotifications";

type FilterTab = "all" | "unread" | "pending" | "completed";

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function renderMessageWithMentions(message: string) {
  const parts = message.split(/(@[A-Za-z0-9._-]+(?:\s+[A-Za-z0-9._-]+)?)/g);
  return parts.map((part, idx) =>
    part.startsWith("@") ? (
      <span
        key={idx}
        className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/70 font-semibold text-xs"
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function testLabel({ status, isWithdrawn }: TestOrderView): { text: string; className: string } {
  if (isWithdrawn) {
    return { text: "Billed, no longer needed", className: "border-rose-200 bg-rose-50 text-rose-800" };
  }
  if (status === "BILLED") {
    return { text: "Billed", className: "border-emerald-200 bg-emerald-50 text-emerald-800" };
  }
  if (status === "CANCELLED") {
    return { text: "Cancelled", className: "border-slate-200 bg-slate-100 text-slate-500" };
  }
  return { text: "To bill", className: "border-amber-200 bg-amber-50 text-amber-900" };
}

/** The tests of a test order, with what has become of each. */
function OrderedTests({ tests }: { tests: TestOrderView[] }) {
  return (
    <ul className="sm:ml-9 mb-3 flex flex-wrap gap-1.5" aria-label="Ordered tests">
      {tests.map((test) => {
        const label = testLabel(test);
        return (
          <li
            key={test.id}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs",
              label.className
            )}
          >
            <FlaskConical className="h-3 w-3 shrink-0" />
            <span className={cn("font-semibold", test.status === "CANCELLED" && "line-through")}>
              {test.name}
            </span>
            <span className="text-[11px]">{label.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

export default function NotificationsPage() {
  const router = useRouter();
  const {
    notifications,
    unreadCount,
    loading,
    refresh,
    markAsRead,
    markAsActioned,
    markAllAsRead,
  } = useStaffNotifications();

  const [activeTab, setActiveTab] = React.useState<FilterTab>("all");
  const [refreshing, setRefreshing] = React.useState(false);

  const filtered = React.useMemo(() => {
    switch (activeTab) {
      case "unread":
        return notifications.filter((n) => !n.isRead);
      case "pending":
        return notifications.filter((n) => !n.isActioned);
      case "completed":
        return notifications.filter((n) => n.isActioned);
      default:
        return notifications;
    }
  }, [notifications, activeTab]);

  const pendingCount = React.useMemo(
    () => notifications.filter((n) => !n.isActioned).length,
    [notifications]
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const handleCarryForward = async (item: StaffNotificationItem) => {
    await markAsActioned(item.id);
    const targetPath = item.sourcePath || "/opd";
    router.push(targetPath);
  };

  /** The order is done when its tests are billed, not when the bill is opened. */
  const handleCreateBill = async (item: StaffNotificationItem) => {
    if (!item.isRead) await markAsRead(item.id, true);
    router.push(item.sourcePath);
  };

  const handleOpenInOpd = async (item: StaffNotificationItem) => {
    if (!item.isRead) {
      await markAsRead(item.id, true);
    }
    const params = new URLSearchParams();
    if (item.patientId) params.set("patientId", item.patientId);
    if (item.appointmentId) params.set("appointmentId", item.appointmentId);
    const qs = params.toString();
    router.push(qs ? `/opd?${qs}` : "/opd");
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-200/70 flex items-center justify-center shrink-0">
            <Bell className="h-5 w-5 text-blue-600" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                My Notifications & Handoffs
              </h1>
              {unreadCount > 0 && (
                <Badge className="bg-blue-600 text-white text-xs font-semibold">
                  {unreadCount} unread
                </Badge>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live Private Inbox
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Test orders for your branch, and @mentions of you from OPD, Prescriptions, Appointments & Billing.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="h-8 text-xs gap-1.5"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            Refresh
          </Button>
          {unreadCount > 0 && (
            <Button
              type="button"
              size="sm"
              onClick={() => void markAllAsRead()}
              className="h-8 text-xs gap-1.5 bg-slate-900 hover:bg-slate-800 text-white"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark All Read
            </Button>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 bg-white border border-slate-200/90 rounded-xl p-1.5 w-fit shadow-2xs">
        {(
          [
            { key: "all", label: "All", count: notifications.length },
            { key: "unread", label: "Unread", count: unreadCount },
            { key: "pending", label: "Pending Handoffs", count: pendingCount },
            {
              key: "completed",
              label: "Completed",
              count: notifications.length - pendingCount,
            },
          ] as Array<{ key: FilterTab; label: string; count: number }>
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer",
                active
                  ? "bg-blue-600 text-white shadow-2xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "px-1.5 py-0.2 rounded-full text-[10px]",
                  active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Notification List */}
      {loading && notifications.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl bg-white border border-slate-200 animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center shadow-2xs">
          <div className="h-12 w-12 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-3">
            <Inbox className="h-6 w-6 text-slate-400" />
          </div>
          <h2 className="text-sm font-bold text-slate-800">
            {activeTab === "all"
              ? "No notifications yet"
              : `No ${activeTab} notifications`}
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            When a doctor or staff member tags you using <span className="font-semibold">@YourName</span> in OPD, Prescriptions, Appointments, or Billing remarks, it will appear here instantly with full patient context.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const hasPatientContext = Boolean(
              item.patientName ||
                item.patientUhid ||
                item.patientPhone ||
                item.metadataJson?.doctorName ||
                item.metadataJson?.tokenNumber
            );
            const isOpdSource = item.sourcePath?.startsWith("/opd");
            const isTestOrder = isTestOrderNotification(item.metadataJson);
            const hasTestsToBill = item.tests?.some((test) => test.status === "ORDERED") ?? false;

            return (
              <div
                key={item.id}
                className={cn(
                  "bg-white rounded-2xl border p-4 sm:p-5 transition-all shadow-2xs",
                  !item.isRead
                    ? "border-blue-300 ring-1 ring-blue-100 bg-blue-50/15"
                    : "border-slate-200/90 hover:border-slate-300"
                )}
              >
                {/* Top Meta Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    {!item.isRead && (
                      <span
                        className="h-2.5 w-2.5 rounded-full bg-blue-600 shrink-0"
                        title="Unread"
                      />
                    )}
                    <div className="h-7 w-7 rounded-full bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center shrink-0">
                      {item.senderName.charAt(0).toUpperCase()}
                    </div>
                    <span className="text-sm font-bold text-slate-900 truncate">
                      {item.senderName}
                    </span>
                    <Badge
                      variant="outline"
                      className="text-[10px] uppercase tracking-wider font-semibold text-slate-600 border-slate-200 bg-slate-50"
                    >
                      {item.senderRole.replace(/_/g, " ")}
                    </Badge>
                    <Badge className="text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80">
                      {item.sourcePage}
                    </Badge>
                    {item.isActioned && (
                      <Badge className="text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 gap-1">
                        <Check className="h-2.5 w-2.5" />
                        {isTestOrder ? "Done" : "Carried Forward"}
                      </Badge>
                    )}
                  </div>

                  <span className="text-[11px] text-slate-400 font-medium shrink-0">
                    {formatRelativeTime(item.createdAt)}
                  </span>
                </div>

                {/* Message Body */}
                <p className="text-sm text-slate-800 leading-relaxed mb-3 pl-0 sm:pl-9">
                  {renderMessageWithMentions(item.message)}
                </p>

                {item.tests && item.tests.length > 0 && <OrderedTests tests={item.tests} />}

                {/* Ongoing Patient Context Card */}
                {hasPatientContext && (
                  <div className="sm:ml-9 mb-3.5 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3.5 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                    {item.patientName && (
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        <User className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                        <span>{item.patientName}</span>
                        {item.patientUhid && (
                          <span className="font-mono text-[11px] font-medium text-slate-500">
                            ({item.patientUhid})
                          </span>
                        )}
                      </div>
                    )}
                    {item.patientPhone && (
                      <div className="flex items-center gap-1 text-slate-600 font-medium">
                        <Phone className="h-3 w-3 text-slate-400" />
                        <span>{item.patientPhone}</span>
                      </div>
                    )}
                    {item.metadataJson?.tokenNumber != null && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[11px]">
                        Token #{item.metadataJson.tokenNumber}
                      </span>
                    )}
                    {item.metadataJson?.doctorName && (
                      <div className="flex items-center gap-1 text-slate-600">
                        <Stethoscope className="h-3 w-3 text-slate-400" />
                        <span>{item.metadataJson.doctorName}</span>
                      </div>
                    )}
                    {item.metadataJson?.department && (
                      <span className="text-slate-500 font-medium">
                        {item.metadataJson.department}
                      </span>
                    )}
                    {(item.metadataJson?.appointmentDate || item.metadataJson?.timeSlot) && (
                      <div className="flex items-center gap-1 text-slate-500">
                        <CalendarClock className="h-3 w-3 text-slate-400" />
                        <span>
                          {[item.metadataJson?.appointmentDate, item.metadataJson?.timeSlot]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                    )}
                    {item.metadataJson?.extraNote && (
                      <span className="inline-flex items-center gap-1 text-indigo-700 font-medium">
                        <Sparkles className="h-3 w-3" />
                        {item.metadataJson.extraNote}
                      </span>
                    )}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="sm:pl-9 flex flex-wrap items-center gap-2">
                  {!isTestOrder ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleCarryForward(item)}
                      className="h-8 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
                    >
                      <span>Carry Forward Patient</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  ) : hasTestsToBill ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleCreateBill(item)}
                      className="h-8 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white gap-1.5"
                    >
                      <Receipt className="h-3.5 w-3.5" />
                      Create Bill
                    </Button>
                  ) : null}

                  {item.patientId && !isOpdSource && !isTestOrder && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleOpenInOpd(item)}
                      className="h-8 text-xs font-semibold gap-1.5 border-slate-300"
                    >
                      <Stethoscope className="h-3.5 w-3.5 text-blue-600" />
                      Open in OPD
                    </Button>
                  )}

                  {!item.isRead && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void markAsRead(item.id, true)}
                      className="h-8 text-xs text-slate-600 hover:text-slate-900 gap-1"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Mark Read
                    </Button>
                  )}

                  {!item.isActioned && item.isRead && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void markAsActioned(item.id)}
                      className="h-8 text-xs text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 gap-1"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      Mark Done
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
