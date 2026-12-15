"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  Lock,
  Mail,
  ShieldCheck,
  AlertCircle,
  Eye,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/ui/brand-logo";
import { signIn, authClient } from "@/lib/auth-client";
import { STAFF_PAGE_CATALOG } from "@/lib/staff-access";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl =
    searchParams.get("next") || searchParams.get("callbackUrl") || "/dashboard";
  const urlError = searchParams.get("error");

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [showForgotHelp, setShowForgotHelp] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(
    urlError === "account_disabled"
      ? "Your login access has been disabled by the clinic administrator."
      : urlError === "forbidden"
      ? "You do not have permission to access that resource."
      : null
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMsg("Please enter your staff email and password.");
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await signIn.email({
        email: cleanEmail,
        password,
      });

      if (res.error) {
        setErrorMsg(
          res.error.message || "Invalid credentials. Please verify and retry."
        );
        setLoading(false);
        return;
      }

      if (typeof window !== "undefined") {
        // Clear any previous user's cached permissions/branch before resolving new session
        Object.keys(window.sessionStorage).forEach((k) => {
          if (k.startsWith("hms_swr_v1:")) window.sessionStorage.removeItem(k);
        });
      }

      // Resolve user's clinics ordered by most recently configured staff access / membership
      let orgs: Array<{ id: string; name?: string }> = [];
      const myOrgsRes = await fetch("/api/crm/me/organizations").catch(() => null);
      if (myOrgsRes && myOrgsRes.ok) {
        const myOrgsData = await myOrgsRes.json().catch(() => null);
        if (Array.isArray(myOrgsData?.organizations)) {
          orgs = myOrgsData.organizations;
        }
      }
      if (orgs.length === 0) {
        const orgsRes = await authClient.organization.list();
        orgs = orgsRes.data || [];
      }

      if (orgs.length === 0) {
        if (callbackUrl && callbackUrl !== "/dashboard") {
          router.push(callbackUrl);
        } else {
          router.push("/onboarding");
        }
        return;
      }

      await authClient.organization.setActive({
        organizationId: orgs[0].id,
      });

      // Enforce staff loginEnabled & resolve first allowed page
      const accessRes = await fetch("/api/crm/me/access");
      if (accessRes.status === 403) {
        const errData = await accessRes.json().catch(() => ({}));
        await authClient.signOut();
        setErrorMsg(
          errData?.error ||
            "Your login access has been disabled by the clinic administrator."
        );
        setLoading(false);
        return;
      }

      if (accessRes.ok && callbackUrl === "/dashboard") {
        const accessData = await accessRes.json().catch(() => null);
        const allowedPages: string[] = Array.isArray(accessData?.allowedPages)
          ? accessData.allowedPages
          : [];
        if (
          accessData?.role !== "owner" &&
          allowedPages.length > 0 &&
          !allowedPages.includes("dashboard")
        ) {
          const firstPage = STAFF_PAGE_CATALOG.find((p) =>
            allowedPages.includes(p.key)
          );
          if (firstPage) {
            router.push(firstPage.href);
            return;
          }
        }
      }

      router.push(callbackUrl);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Failed to sign in. Please try again.";
      setErrorMsg(message);
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Home
        </Link>
        <span className="text-[11px] font-mono font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
          Staff Login
        </span>
      </div>

      <Card className="border-slate-200/90 shadow-xl bg-white overflow-hidden">
        <CardHeader className="text-center pb-4 bg-gradient-to-b from-slate-50/90 to-white border-b border-slate-100">
          <BrandLogo size="lg" className="mx-auto mb-2.5 shadow-md" />
          <CardTitle className="text-xl font-bold text-slate-900 tracking-tight">
            Clinix HMS &amp; Clinical EMR
          </CardTitle>
          <CardDescription className="text-xs text-slate-500">
            Authorized Doctor &amp; Clinic Staff Sign In
          </CardDescription>
        </CardHeader>

        <CardContent className="pt-5">
          {errorMsg && (
            <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-2 text-rose-700 text-xs">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                Staff Login ID (Email)
              </label>
              <div className="relative flex items-center">
                <Mail className="absolute left-3 h-4 w-4 text-slate-400" />
                <Input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pl-9 h-10 text-xs bg-slate-50/50 focus:bg-white"
                  placeholder="doctor@clinic.com"
                  required
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowForgotHelp((v) => !v)}
                  className="text-[11px] font-medium text-[#2563EB] hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative flex items-center">
                <Lock className="absolute left-3 h-4 w-4 text-slate-400" />
                <Input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-9 pr-10 h-10 text-xs bg-slate-50/50 focus:bg-white"
                  placeholder="••••••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 text-slate-400 hover:text-slate-600 focus:outline-hidden transition-colors cursor-pointer"
                  tabIndex={-1}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4 text-slate-500" />
                  ) : (
                    <Eye className="h-4 w-4 text-slate-400" />
                  )}
                </button>
              </div>
            </div>

            {showForgotHelp && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 text-[11px] text-blue-900">
                Please contact your Clinic Owner or Admin to reset your password or enable your login in{" "}
                <span className="font-semibold">Staff &amp; Doctors</span>.
              </div>
            )}

            <Button
              type="submit"
              className="w-full h-10 bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-xs gap-2 shadow-sm cursor-pointer"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Authenticating Session...
                </>
              ) : (
                <>
                  Sign In to Clinic EMR
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>

            <div className="pt-3 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 border-t border-slate-100">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>HIPAA Compliant Multi-Tenant Clinical RBAC</span>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-[300px] flex items-center justify-center">
          <Activity className="h-8 w-8 text-[#2563EB] animate-spin" />
        </div>
      }
    >
      <LoginForm />
    </React.Suspense>
  );
}
