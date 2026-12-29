import { config } from "dotenv";

config({ path: ".env.local" });
config({ path: ".env" });

const VE_MRD_REGEX = /^VE-[A-Z0-9]+-\d{2}-\d{5,6}$/;

async function run() {
  const { and, desc, eq, isNotNull } = await import("drizzle-orm");
  const { db } = await import("../lib/drizzle");
  const { patients } = await import("../db/schema/patients");
  const { appointments } = await import("../db/schema/appointments");
  const { opdConsultations } = await import("../db/schema/clinical");
  const { invoices } = await import("../db/schema/billing");
  const { staffNotifications } = await import("../db/schema/notifications");
  const { generateUniqueMrdNumber } = await import("../lib/mrd");

  const allPatients = await db
    .select({
      id: patients.id,
      organizationId: patients.organizationId,
      branchId: patients.branchId,
      uhid: patients.uhid,
      fullName: patients.fullName,
      createdAt: patients.createdAt,
    })
    .from(patients);

  const targets = allPatients.filter((p) => !VE_MRD_REGEX.test((p.uhid || "").trim()));
  console.log(
    `Found ${allPatients.length} total patients (${targets.length} needing MRD migration).`
  );

  let migratedPatients = 0;
  let updatedNotifications = 0;

  for (const pat of targets) {
    const oldUhid = pat.uhid;

    let resolvedBranchId = pat.branchId;
    if (!resolvedBranchId) {
      const [appt] = await db
        .select({ branchId: appointments.branchId })
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, pat.organizationId),
            eq(appointments.patientId, pat.id),
            isNotNull(appointments.branchId)
          )
        )
        .orderBy(desc(appointments.createdAt))
        .limit(1);
      resolvedBranchId = appt?.branchId ?? null;
    }

    if (!resolvedBranchId) {
      const [consult] = await db
        .select({ branchId: opdConsultations.branchId })
        .from(opdConsultations)
        .where(
          and(
            eq(opdConsultations.organizationId, pat.organizationId),
            eq(opdConsultations.patientId, pat.id),
            isNotNull(opdConsultations.branchId)
          )
        )
        .orderBy(desc(opdConsultations.createdAt))
        .limit(1);
      resolvedBranchId = consult?.branchId ?? null;
    }

    if (!resolvedBranchId) {
      const [inv] = await db
        .select({ branchId: invoices.branchId })
        .from(invoices)
        .where(
          and(
            eq(invoices.organizationId, pat.organizationId),
            eq(invoices.patientId, pat.id),
            isNotNull(invoices.branchId)
          )
        )
        .orderBy(desc(invoices.createdAt))
        .limit(1);
      resolvedBranchId = inv?.branchId ?? null;
    }

    const newMrd = await db.transaction(async (tx) => {
      const candidate = await generateUniqueMrdNumber(tx, pat.organizationId, {
        branchId: resolvedBranchId,
        dateOrYear: pat.createdAt || new Date(),
      });

      await tx
        .update(patients)
        .set({ uhid: candidate, updatedAt: new Date() })
        .where(
          and(eq(patients.organizationId, pat.organizationId), eq(patients.id, pat.id))
        );

      const linkedNotifs = await tx
        .select({
          id: staffNotifications.id,
          patientUhid: staffNotifications.patientUhid,
          message: staffNotifications.message,
        })
        .from(staffNotifications)
        .where(
          and(
            eq(staffNotifications.organizationId, pat.organizationId),
            eq(staffNotifications.patientId, pat.id)
          )
        );

      for (const notif of linkedNotifs) {
        const nextMsg =
          oldUhid && notif.message.includes(oldUhid)
            ? notif.message.replaceAll(oldUhid, candidate)
            : notif.message;
        if (notif.patientUhid !== candidate || nextMsg !== notif.message) {
          await tx
            .update(staffNotifications)
            .set({ patientUhid: candidate, message: nextMsg })
            .where(eq(staffNotifications.id, notif.id));
          updatedNotifications++;
        }
      }

      if (oldUhid) {
        const uhidOnlyNotifs = await tx
          .select({
            id: staffNotifications.id,
            message: staffNotifications.message,
          })
          .from(staffNotifications)
          .where(
            and(
              eq(staffNotifications.organizationId, pat.organizationId),
              eq(staffNotifications.patientUhid, oldUhid)
            )
          );

        for (const notif of uhidOnlyNotifs) {
          const nextMsg = notif.message.includes(oldUhid)
            ? notif.message.replaceAll(oldUhid, candidate)
            : notif.message;
          await tx
            .update(staffNotifications)
            .set({ patientUhid: candidate, message: nextMsg })
            .where(eq(staffNotifications.id, notif.id));
          updatedNotifications++;
        }
      }

      return candidate;
    });

    migratedPatients++;
    console.log(`Migrated ${pat.fullName}: ${oldUhid} -> ${newMrd}`);
  }

  // Also clean any orphaned staff_notifications that still start with UHID-
  const orphanNotifs = await db
    .select({
      id: staffNotifications.id,
      organizationId: staffNotifications.organizationId,
      patientId: staffNotifications.patientId,
      patientUhid: staffNotifications.patientUhid,
      message: staffNotifications.message,
    })
    .from(staffNotifications);

  for (const notif of orphanNotifs) {
    if (!notif.patientUhid || !/^UHID/i.test(notif.patientUhid)) continue;
    let replacement = "";
    if (notif.patientId) {
      const [patRow] = await db
        .select({ uhid: patients.uhid })
        .from(patients)
        .where(eq(patients.id, notif.patientId))
        .limit(1);
      if (patRow?.uhid) replacement = patRow.uhid;
    }
    const nextMsg =
      replacement && notif.message.includes(notif.patientUhid)
        ? notif.message.replaceAll(notif.patientUhid, replacement)
        : notif.message;
    await db
      .update(staffNotifications)
      .set({ patientUhid: replacement || null, message: nextMsg })
      .where(eq(staffNotifications.id, notif.id));
    updatedNotifications++;
  }

  const afterPatients = await db
    .select({ uhid: patients.uhid })
    .from(patients);
  const remainingNonVe = afterPatients.filter(
    (p) => !VE_MRD_REGEX.test((p.uhid || "").trim())
  ).length;

  console.log(
    JSON.stringify({
      totalPatients: afterPatients.length,
      migratedPatients,
      updatedNotifications,
      remainingNonVe,
    })
  );
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("MRD migration failed:", err);
    process.exit(1);
  });
