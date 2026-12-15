"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ShieldCheck,
  Building2,
  Calendar,
  CreditCard,
  Pill,
  Lock,
  Mail,
  Sparkles,
  CheckCircle2,
  Users,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { BrandLogo } from "@/components/ui/brand-logo";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { signIn, authClient } from "@/lib/auth-client";
import { STAFF_PAGE_CATALOG } from "@/lib/staff-access";

export default function LandingPage() {
  const router = useRouter();

  const [loginEmail, setLoginEmail] = React.useState("");
  const [loginPassword, setLoginPassword] = React.useState("");
  const [showLoginPassword, setShowLoginPassword] = React.useState(false);
  const [loginLoading, setLoginLoading] = React.useState(false);
  const [loginError, setLoginError] = React.useState<string | null>(null);
  const [showForgotHelp, setShowForgotHelp] = React.useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!cleanEmail || !loginPassword) {
      setLoginError("Please enter your staff email and password.");
      return;
    }

    setLoginLoading(true);
    setLoginError(null);

    try {
      const res = await signIn.email({
        email: cleanEmail,
        password: loginPassword,
      });

      if (res.error) {
        setLoginError(res.error.message || "Invalid email or password. Please verify and try again.");
        setLoginLoading(false);
        return;
      }

      if (typeof window !== "undefined") {
        Object.keys(window.sessionStorage).forEach((k) => {
          if (k.startsWith("hms_swr_v1:")) window.sessionStorage.removeItem(k);
        });
      }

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
        router.push("/onboarding");
        return;
      }

      await authClient.organization.setActive({
        organizationId: orgs[0].id,
      });

      // Verify staff login status and resolve allowed landing route
      const accessRes = await fetch("/api/crm/me/access");
      if (accessRes.status === 403) {
        const errData = await accessRes.json().catch(() => ({}));
        await authClient.signOut();
        setLoginError(
          errData?.error ||
            "Your login access has been disabled by the clinic administrator."
        );
        setLoginLoading(false);
        return;
      }

      if (accessRes.ok) {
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

      router.push("/dashboard");
    } catch (err: unknown) {
      setLoginError(err instanceof Error ? err.message : "Sign in failed. Please try again.");
      setLoginLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-50/40 text-slate-900 flex flex-col justify-between">
      {/* Top Navbar */}
      <header className="h-14 border-b border-slate-200/80 bg-white/85 backdrop-blur-md px-6 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-2.5">
          <BrandLogo size="sm" />
          <div>
            <span className="font-bold text-sm tracking-tight text-slate-900">Clinix</span>
            <span className="hidden sm:inline-block ml-2 px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
              HMS &amp; Clinical EMR
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/login">
            <Button size="sm" className="h-8 text-xs font-semibold bg-[#2563EB] hover:bg-blue-700 text-white gap-1.5">
              <Lock className="h-3.5 w-3.5" />
              Staff Sign In
            </Button>
          </Link>
        </div>
      </header>

      {/* Hero & Login Panel */}
      <main className="max-w-6xl mx-auto px-4 py-8 lg:py-12 flex-1 w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Column: Clinical Highlights */}
        <div className="lg:col-span-7 space-y-5">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-xs font-semibold">
            <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
            <span>Multi-Branch Clinic &amp; OPD Operations Platform</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-slate-900 leading-tight">
            Clinix — Smart <br />
            <span className="text-[#2563EB]">Hospital &amp; Clinic CRM</span>
          </h1>

          <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
            An all-in-one clinical and operational platform engineered for specialty clinics, OPD practices,
            and multi-branch healthcare networks. Manage appointments, AI-assisted EMR, billing, pharmacy, and WhatsApp patient engagement in one workspace.
          </p>

          {/* Value Props Grid */}
          <div className="grid grid-cols-2 gap-3 pt-2 max-w-xl">
            <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
              <div className="flex items-center gap-2 text-slate-800 font-semibold text-xs mb-1">
                <Calendar className="h-3.5 w-3.5 text-[#2563EB]" />
                <span>OPD &amp; Smart Scheduling</span>
              </div>
              <p className="text-[11px] text-slate-500">Slot booking, doctor schedules, walk-in tokens &amp; waitlist automation.</p>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
              <div className="flex items-center gap-2 text-slate-800 font-semibold text-xs mb-1">
                <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
                <span>POS Billing &amp; Receipts</span>
              </div>
              <p className="text-[11px] text-slate-500">GSTIN intra/inter-state split, invoices &amp; 80mm thermal receipt printing.</p>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
              <div className="flex items-center gap-2 text-slate-800 font-semibold text-xs mb-1">
                <Pill className="h-3.5 w-3.5 text-purple-600" />
                <span>Pharmacy &amp; Inventory</span>
              </div>
              <p className="text-[11px] text-slate-500">Batch-wise FEFO expiry tracking, GRN stock &amp; prescription dispensing.</p>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
              <div className="flex items-center gap-2 text-slate-800 font-semibold text-xs mb-1">
                <Building2 className="h-3.5 w-3.5 text-amber-600" />
                <span>AI Copilot &amp; WhatsApp</span>
              </div>
              <p className="text-[11px] text-slate-500">Voice-assisted EMR charting, patient alerts &amp; doctor WhatsApp assistant.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Multi-Branch Ready
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Role-Based Access Control
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Encrypted Clinical Records
            </span>
          </div>
        </div>

        {/* Right Column: Login-Only Staff Portal */}
        <div className="lg:col-span-5">
          <Card className="border-slate-200/90 shadow-xl bg-white overflow-hidden">
            <CardHeader className="p-5 pb-4 bg-gradient-to-r from-slate-50 to-blue-50/40 border-b border-slate-100">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center justify-between">
                <span className="flex items-center gap-2.5">
                  <BrandLogo size="md" />
                  Clinix Staff Sign In
                </span>
                <span className="text-[10px] font-mono font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                  Authorized Only
                </span>
              </CardTitle>
              <CardDescription className="text-xs text-slate-500 mt-1">
                Enter your clinic staff Login ID and password to access your workspace
              </CardDescription>
            </CardHeader>

            <CardContent className="p-5">
              {loginError && (
                <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-2 text-rose-700 text-xs">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <span>{loginError}</span>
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
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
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
                      Need login help?
                    </button>
                  </div>
                  <div className="relative flex items-center">
                    <Lock className="absolute left-3 h-4 w-4 text-slate-400" />
                    <Input
                      type={showLoginPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="pl-9 pr-10 h-10 text-xs bg-slate-50/50 focus:bg-white"
                      placeholder="••••••••••••"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                      className="absolute right-3 text-slate-400 hover:text-slate-600 focus:outline-hidden transition-colors cursor-pointer"
                      tabIndex={-1}
                      aria-label={showLoginPassword ? "Hide password" : "Show password"}
                    >
                      {showLoginPassword ? (
                        <EyeOff className="h-4 w-4 text-slate-500" />
                      ) : (
                        <Eye className="h-4 w-4 text-slate-400" />
                      )}
                    </button>
                  </div>
                </div>

                {showForgotHelp && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 text-[11px] text-blue-900">
                    Staff accounts and password resets are managed by your Clinic Administrator under{" "}
                    <span className="font-semibold">Staff &amp; Doctors</span>.
                  </div>
                )}

                <Button
                  type="submit"
                  className="w-full h-10 bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-xs gap-2 shadow-sm cursor-pointer"
                  disabled={loginLoading}
                >
                  {loginLoading ? (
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
                  <span>Encrypted Multi-Tenant Clinical RBAC</span>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-3 px-6 text-center text-xs text-slate-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>&copy; 2026 Clinix HMS &amp; Clinical EMR. All clinical records encrypted.</span>
          <div className="flex items-center gap-3">
            <Link href="/login" className="hover:underline flex items-center gap-1">
              <Users className="h-3 w-3" /> Staff Portal
            </Link>
            <span className="flex items-center gap-1 text-emerald-600">
              <ShieldCheck className="h-3.5 w-3.5" /> HIPAA Compliant
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
