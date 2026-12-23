import dotenv from "dotenv";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, isNull } from "drizzle-orm";
import { organizations } from "./schema/organizations";
import {
  billingEntities,
  type BillingEntitySnapshot,
} from "./schema/billing-entities";
import { invoices } from "./schema/billing";

dotenv.config({ path: ".env.local" });
dotenv.config();

const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error("Missing DIRECT_DATABASE_URL / DATABASE_URL in environment.");
  process.exit(1);
}

const sqlClient = postgres(connectionString, { prepare: false, max: 1 });
const db = drizzle(sqlClient);

function buildSnapshot(entity: typeof billingEntities.$inferSelect): BillingEntitySnapshot {
  const address = [entity.addressLine1, entity.addressLine2, entity.city, entity.pincode]
    .map((p) => (p ? p.trim() : ""))
    .filter(Boolean)
    .join(", ");

  return {
    id: entity.id,
    name: entity.name,
    legalName: entity.legalName ?? null,
    code: entity.code,
    invoicePrefix: entity.invoicePrefix,
    logoUrl: entity.logoUrl ?? null,
    isGstEnabled: entity.isGstEnabled,
    defaultGstMode: entity.defaultGstMode,
    gstin: entity.gstin ?? null,
    stateCode: entity.stateCode,
    address,
    phone: entity.phone ?? null,
    email: entity.email ?? null,
    bannerTitle: entity.bannerTitle ?? null,
  };
}

async function main() {
  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, "visual-eyez-india"))
    .limit(1);

  if (!org) {
    console.error("Organization 'visual-eyez-india' not found. Aborting billing entity seed.");
    process.exitCode = 1;
    return;
  }

  console.log(`Seeding billing entities for organization: ${org.name} (${org.id})`);

  const seedRows: (typeof billingEntities.$inferInsert)[] = [
    {
      organizationId: org.id,
      name: "Visual Eyez",
      legalName: org.legalName || org.name,
      code: "VE",
      invoicePrefix: "VE",
      nextInvoiceSeq: 1,
      logoUrl: "/logos/visual-eyez.png",
      isGstEnabled: false,
      defaultGstMode: "exempt",
      gstin: null,
      stateCode: "09",
      phone: org.primaryContactPhone || null,
      email: org.primaryContactEmail || null,
      bannerTitle: "OPD BILL",
      isDefault: true,
      isActive: true,
      sortOrder: 0,
    },
    {
      organizationId: org.id,
      name: "Re Vision",
      legalName: "Re Vision",
      code: "RV",
      invoicePrefix: "RV",
      nextInvoiceSeq: 1,
      logoUrl: "/logos/re-vision.png",
      isGstEnabled: true,
      defaultGstMode: "exclude",
      gstin: null,
      stateCode: "09",
      phone: null,
      email: null,
      bannerTitle: "TAX INVOICE",
      isDefault: false,
      isActive: true,
      sortOrder: 1,
    },
  ];

  for (const row of seedRows) {
    await db
      .insert(billingEntities)
      .values(row)
      .onConflictDoNothing({
        target: [billingEntities.organizationId, billingEntities.code],
      });
  }

  // Backfill Re Vision logo if row already existed without one
  await db
    .update(billingEntities)
    .set({ logoUrl: "/logos/re-vision.png", updatedAt: new Date() })
    .where(
      and(
        eq(billingEntities.organizationId, org.id),
        eq(billingEntities.code, "RV"),
        isNull(billingEntities.logoUrl)
      )
    );

  const entities = await db
    .select()
    .from(billingEntities)
    .where(eq(billingEntities.organizationId, org.id));

  const veEntity = entities.find((e) => e.code === "VE");
  if (!veEntity) {
    throw new Error("Failed to locate seeded 'VE' billing entity.");
  }

  console.log(
    `Entities present (${entities.length}): ${entities
      .map((e) => `${e.name} [${e.code}, GST=${e.isGstEnabled ? e.defaultGstMode : "exempt"}]`)
      .join(", ")}`
  );

  // Backfill existing invoices for this organization that have no billingEntityId yet
  const snapshot = buildSnapshot(veEntity);
  const backfilled = await db
    .update(invoices)
    .set({
      billingEntityId: veEntity.id,
      billingEntitySnapshotJson: snapshot,
    })
    .where(
      and(
        eq(invoices.organizationId, org.id),
        isNull(invoices.billingEntityId)
      )
    )
    .returning({ id: invoices.id });

  console.log(`Backfilled ${backfilled.length} existing invoice(s) to Visual Eyez [VE].`);
}

main()
  .catch((err) => {
    console.error("Seed billing entities failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sqlClient.end({ timeout: 5 });
  });
