import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

export const statement = {
  ...defaultStatements,
  clinic: ["read", "update", "delete"],
  branch: ["read", "manage"],
  appointmentType: ["read", "manage"],
  team: ["read", "invite", "update_role", "remove"],
  patient: ["read", "create", "update", "delete", "merge"],
  appointment: ["read", "create", "update", "cancel", "approve", "override_duration"],
  enquiry: ["read", "create", "manage"],
  waitlist: ["read", "create", "manage"],
  schedule: ["read", "manage_own", "manage_all"],
  prescription: ["read", "draft", "approve"],
  billing: ["read", "draft", "issue", "void"],
  knowledge: ["read", "manage"],
  aiSettings: ["read", "manage"],
} as const;

export const ac = createAccessControl(statement);

export const ownerRole = ac.newRole({
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  clinic: ["read", "update", "delete"],
  branch: ["read", "manage"],
  appointmentType: ["read", "manage"],
  team: ["read", "invite", "update_role", "remove"],
  patient: ["read", "create", "update", "delete", "merge"],
  appointment: ["read", "create", "update", "cancel", "approve", "override_duration"],
  enquiry: ["read", "create", "manage"],
  waitlist: ["read", "create", "manage"],
  schedule: ["read", "manage_own", "manage_all"],
  prescription: ["read", "draft", "approve"],
  billing: ["read", "draft", "issue", "void"],
  knowledge: ["read", "manage"],
  aiSettings: ["read", "manage"],
});

export const adminRole = ac.newRole({
  organization: ["update"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  clinic: ["read", "update"],
  branch: ["read", "manage"],
  appointmentType: ["read", "manage"],
  team: ["read", "invite", "update_role", "remove"],
  patient: ["read", "create", "update", "delete", "merge"],
  appointment: ["read", "create", "update", "cancel", "override_duration"],
  enquiry: ["read", "create", "manage"],
  waitlist: ["read", "create", "manage"],
  schedule: ["read", "manage_own", "manage_all"],
  prescription: ["read", "draft"],
  billing: ["read", "draft", "issue", "void"],
  knowledge: ["read", "manage"],
  aiSettings: ["read", "manage"],
});

export const branchInchargeRole = ac.newRole({
  clinic: ["read"],
  branch: ["read", "manage"],
  appointmentType: ["read", "manage"],
  team: ["read"],
  patient: ["read", "create", "update", "merge"],
  appointment: ["read", "create", "update", "cancel", "override_duration"],
  enquiry: ["read", "create", "manage"],
  waitlist: ["read", "create", "manage"],
  schedule: ["read", "manage_own", "manage_all"],
  prescription: ["read"],
  billing: ["read", "draft", "issue"],
  knowledge: ["read", "manage"],
});

export const doctorRole = ac.newRole({
  clinic: ["read"],
  branch: ["read"],
  appointmentType: ["read"],
  patient: ["read", "create", "update"],
  appointment: ["read", "create", "update", "cancel", "approve"],
  enquiry: ["read"],
  waitlist: ["read"],
  schedule: ["read", "manage_own"],
  prescription: ["read", "draft", "approve"],
  // Issuing also needs the `canIssueInvoices` toggle, which is off by default for doctors.
  billing: ["read", "draft", "issue"],
  knowledge: ["read"],
});

export const receptionistRole = ac.newRole({
  clinic: ["read"],
  branch: ["read"],
  appointmentType: ["read"],
  patient: ["read", "create", "update"],
  appointment: ["read", "create", "update", "cancel"],
  enquiry: ["read", "create", "manage"],
  waitlist: ["read", "create", "manage"],
  schedule: ["read"],
  billing: ["read", "draft", "issue"],
  knowledge: ["read"],
});

export const clinicRoles = {
  owner: ownerRole,
  admin: adminRole,
  branch_incharge: branchInchargeRole,
  doctor: doctorRole,
  receptionist: receptionistRole,
} as const;

export type ClinicRole = keyof typeof clinicRoles;
export type ClinicPermissionStatement = typeof statement;
