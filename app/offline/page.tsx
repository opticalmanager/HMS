"use client";

import * as React from "react";
import Link from "next/link";
import { WifiOff, RefreshCw, ArrowLeft } from "lucide-react";
import { BrandLogo } from "@/components/ui/brand-logo";
import { Button } from "@/components/ui/button";

export default function OfflinePage() {
  const [retrying, setRetrying] = React.useState(false);

  React.useEffect(() => {
    const handleOnline = () => {
      window.location.reload();
    };
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  const handleRetry = () => {
    setRetrying(true);
    window.location.reload();
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 text-center space-y-4">
        <BrandLogo size="lg" className="mx-auto shadow-md" />
        <div className="mx-auto h-11 w-11 rounded-full bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center">
          <WifiOff className="h-5 w-5" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-bold text-slate-900">You&apos;re Currently Offline</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            Clinix HMS could not reach the clinic server. Check your internet or clinic Wi-Fi connection; the app will reconnect automatically once your network is restored.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2">
          <Button
            type="button"
            onClick={handleRetry}
            disabled={retrying}
            className="w-full sm:w-auto bg-[#2563EB] hover:bg-blue-700 text-xs gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} />
            <span>{retrying ? "Reconnecting..." : "Retry Connection"}</span>
          </Button>
          <Link
            href="/dashboard"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Dashboard</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
