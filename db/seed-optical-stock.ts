import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, like, sql } from "drizzle-orm";
import * as schema from "./schema";

const DEFAULT_ORG_ID = "163cdcc5-667f-4845-94f5-e47c5b504eec";

interface OpticalSeedRow {
  branchCode: "NOIDA" | "JAMSHEDPUR" | "PATNA";
  sku: string;
  name: string;
  batchNumber: string;
  manufacturer: string | null;
  rackLocation: string | null;
  genericName: string | null;
  category: "frame" | "sunglass" | "lens" | "contact_lens" | "accessory";
  purchasePrice: number;
  sellingPrice: number;
  quantityInStock: number;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function seedDatabase(connectionString: string, label: string) {
  console.log(`\n=== Seeding Optical Stock -> ${label} ===`);
  const client = postgres(connectionString, { prepare: false, max: 4 });
  const db = drizzle(client, { schema });

  try {
    const dataPath = path.resolve(__dirname, "optical-stock-data.json");
    const rows = JSON.parse(fs.readFileSync(dataPath, "utf-8")) as OpticalSeedRow[];

    const orgBranches = await db
      .select({
        id: schema.branches.id,
        branchCode: schema.branches.branchCode,
        name: schema.branches.name,
      })
      .from(schema.branches)
      .where(eq(schema.branches.organizationId, DEFAULT_ORG_ID));

    const branchByCode = new Map(
      orgBranches.map((b) => [b.branchCode.trim().toUpperCase(), b])
    );

    for (const code of ["NOIDA", "JAMSHEDPUR", "PATNA"] as const) {
      if (!branchByCode.has(code)) {
        throw new Error(
          `Branch code '${code}' not found under organization ${DEFAULT_ORG_ID} in ${label}`
        );
      }
    }

    await db.transaction(async (tx) => {
      // Remove previously seeded OPT-% rows idempotently (cascades batches + movements)
      await tx
        .delete(schema.inventoryItems)
        .where(
          and(
            eq(schema.inventoryItems.organizationId, DEFAULT_ORG_ID),
            like(schema.inventoryItems.sku, "OPT-%")
          )
        );

      for (const chunk of chunkArray(rows, 100)) {
        const insertedItems = await tx
          .insert(schema.inventoryItems)
          .values(
            chunk.map((row) => ({
              organizationId: DEFAULT_ORG_ID,
              branchId: branchByCode.get(row.branchCode)!.id,
              sku: row.sku,
              name: row.name,
              genericName: row.genericName,
              category: row.category,
              manufacturer: row.manufacturer,
              rackLocation: row.rackLocation ?? "OPTICALS",
              reorderLevel: 1,
              gstRate: "12.00",
              isActive: "true",
            }))
          )
          .returning({ id: schema.inventoryItems.id });

        const insertedBatches = await tx
          .insert(schema.inventoryBatches)
          .values(
            chunk.map((row, idx) => ({
              organizationId: DEFAULT_ORG_ID,
              itemId: insertedItems[idx].id,
              batchNumber: row.batchNumber,
              expiryDate: "N/A",
              quantityInStock: row.quantityInStock,
              purchasePrice: row.purchasePrice.toFixed(2),
              sellingPrice: row.sellingPrice.toFixed(2),
            }))
          )
          .returning({ id: schema.inventoryBatches.id });

        const movementValues = chunk
          .map((row, idx) =>
            row.quantityInStock > 0
              ? {
                  organizationId: DEFAULT_ORG_ID,
                  itemId: insertedItems[idx].id,
                  batchId: insertedBatches[idx].id,
                  movementType: "purchase_grn" as const,
                  quantity: row.quantityInStock,
                  referenceDocument: "INITIAL-OPTICAL-IMPORT",
                  notes: `Initial store optical stock import (${row.branchCode})`,
                }
              : null
          )
          .filter((v): v is NonNullable<typeof v> => v !== null);

        if (movementValues.length > 0) {
          await tx.insert(schema.stockMovements).values(movementValues);
        }
      }
    });

    const summary = await db
      .select({
        branchCode: schema.branches.branchCode,
        branchName: schema.branches.name,
        itemCount: sql<number>`count(${schema.inventoryItems.id})::int`,
        totalUnits: sql<number>`coalesce(sum(${schema.inventoryBatches.quantityInStock}), 0)::int`,
        zeroQtyCount: sql<number>`count(*) filter (where ${schema.inventoryBatches.quantityInStock} = 0)::int`,
      })
      .from(schema.branches)
      .leftJoin(
        schema.inventoryItems,
        and(
          eq(schema.inventoryItems.branchId, schema.branches.id),
          eq(schema.inventoryItems.organizationId, DEFAULT_ORG_ID)
        )
      )
      .leftJoin(
        schema.inventoryBatches,
        eq(schema.inventoryBatches.itemId, schema.inventoryItems.id)
      )
      .where(eq(schema.branches.organizationId, DEFAULT_ORG_ID))
      .groupBy(schema.branches.branchCode, schema.branches.name)
      .orderBy(schema.branches.branchCode);

    console.table(summary);
  } finally {
    await client.end();
  }
}

async function main() {
  const explicitUrl = process.env.SEED_DATABASE_URL?.trim();
  if (explicitUrl) {
    await seedDatabase(explicitUrl, "SEED_DATABASE_URL");
    return;
  }

  const localEnvPath = path.resolve(__dirname, "../.env");
  dotenv.config({ path: localEnvPath });
  const localUrl =
    process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL || "";

  if (!localUrl) {
    throw new Error("Missing DATABASE_URL / DIRECT_DATABASE_URL in .env");
  }

  await seedDatabase(localUrl, "LOCAL_DB (.env)");
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
