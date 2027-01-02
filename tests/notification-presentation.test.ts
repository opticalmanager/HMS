import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  getNotificationActions,
  getNotificationKind,
  isInternalPath,
  type NotificationAccess,
  type NotificationSubject,
} from "@/lib/notifications/presentation";

const mention: NotificationSubject = {
  message: "Please follow up",
  sourcePage: "OPD Clinical",
  sourcePath: "/opd?patientId=p1&appointmentId=a1",
  senderName: "Dr. Test",
  patientId: "p1",
  appointmentId: "a1",
};
const owner: NotificationAccess = { role: "owner", allowedPages: [], controls: {} };
const ids = (item: NotificationSubject, access = owner) =>
  getNotificationActions(item, access).map((action) => action.id);

describe("notification presentation", () => {
  test("tells the kinds apart", () => {
    assert.equal(getNotificationKind(mention), "consultation");
    assert.equal(getNotificationKind({ ...mention, metadataJson: { kind: "TEST_ORDER" } }), "test_order");
    assert.equal(
      getNotificationKind({ ...mention, sourcePage: "Appointments", message: "Patient Arrived: A" }),
      "arrival"
    );
    assert.equal(
      getNotificationKind({
        ...mention,
        visit: {
          doctorId: null,
          isPrescriptionSigned: true,
          therapies: [{ name: "Vision therapy", frequency: null, duration: null }],
        },
      }),
      "therapy"
    );
  });

  test("offers billing first for tests that are still to be billed", () => {
    const order: NotificationSubject = {
      ...mention,
      sourcePage: "Test Order",
      sourcePath: "/billing?patientId=p1&tests=1",
      metadataJson: { kind: "TEST_ORDER" },
      tests: [{ id: "t1", name: "OCT", status: "ORDERED", isWithdrawn: false }],
    };
    assert.equal(ids(order)[0], "bill_tests");
    assert.ok(!ids(order).includes("create_bill"));
    assert.ok(!ids(order).includes("open_source"));
    const billed = { ...order, tests: [{ ...order.tests![0], status: "BILLED" as const }] };
    assert.ok(!ids(billed).includes("bill_tests"));
  });

  test("hides what the role may not do", () => {
    const limited: NotificationAccess = {
      role: "doctor",
      allowedPages: ["opd", "appointments"],
      controls: { canManageAppointments: false, canIssueInvoices: false },
    };
    assert.deepEqual(ids(mention, limited), ["open_opd"]);
    assert.deepEqual(ids(mention, { role: null, allowedPages: null, controls: {} }), []);
  });

  test("books only when the notification has a patient", () => {
    const general = { ...mention, patientId: null, appointmentId: null };
    assert.ok(!ids(general).some((id) => id.startsWith("book_")));
  });

  test("never follows a link out of the app", () => {
    for (const path of ["https://example.com", "//example.com", "/\\example.com", "javascript:alert(1)"]) {
      assert.equal(isInternalPath(path), false, path);
      assert.ok(!ids({ ...mention, sourcePage: "Staff", sourcePath: path }).includes("open_source"));
    }
    assert.equal(isInternalPath("/appointments?date=2027-01-02"), true);
  });
});
