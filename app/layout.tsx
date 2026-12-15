import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { PwaProvider } from "@/components/pwa/PwaProvider";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#2563EB",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Clinix — Hospital & Clinic Management System",
  description:
    "All-in-one multi-branch Hospital & Clinic Management System (HMS / EMR) with OPD, Billing, Pharmacy, AI Copilot, and WhatsApp Automation.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Clinix HMS",
  },
  icons: {
    icon: [
      { url: "/icon.png", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: [{ url: "/icon.png", type: "image/png" }],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="antialiased min-h-screen bg-[#F6F7F9] text-slate-900">
        <PwaProvider>
          {children}
          <Toaster richColors position="top-right" />
        </PwaProvider>
      </body>
    </html>
  );
}
