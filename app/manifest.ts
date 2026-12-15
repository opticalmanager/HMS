import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Clinix — Hospital & Clinic Management System",
    short_name: "Clinix HMS",
    description:
      "Multi-branch Hospital & Clinic Management System (HMS / EMR) with OPD, Billing, Pharmacy, AI Copilot, and WhatsApp Automation.",
    start_url: "/dashboard",
    scope: "/",
    id: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#F6F7F9",
    theme_color: "#2563EB",
    categories: ["medical", "healthcare", "business", "productivity"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Appointments",
        short_name: "Appointments",
        description: "Open appointment calendar and walk-in booking",
        url: "/appointments",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "OPD Clinical",
        short_name: "OPD",
        description: "Open OPD consultation workspace",
        url: "/opd",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "AI Copilot",
        short_name: "Copilot",
        description: "Open Doctor AI voice dictation & Rx copilot",
        url: "/dashboard/copilot",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
