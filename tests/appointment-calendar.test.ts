import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AppointmentService } from "../services/appointment.service";
import type { DoctorBlock } from "../types/hms";

describe("Appointment & Calendar Engine Tests", () => {
  describe("Doctor Break & Slot Blocking Logic", () => {
    it("should detect when a slot falls within a doctor block range", () => {
      const sampleBlock: DoctorBlock = {
        id: "block-test-1",
        doctorId: "doc-1",
        doctorName: "Dr. Gaurav Kumar",
        startDate: "2026-11-14",
        endDate: "2026-11-14",
        startTime: "13:00",
        endTime: "14:00",
        reason: "Lunch & Academic Rounds",
        blockType: "break",
        createdAt: "2026-11-14T08:00:00Z",
      };

      const blocks = [sampleBlock];

      // Slot at 01:30 PM (13:30) is inside 13:00 - 14:00
      const resInside = AppointmentService.isSlotBlocked("doc-1", "2026-11-14", "01:30 PM", blocks);
      assert.equal(resInside.isBlocked, true);
      assert.equal(resInside.reason, "Lunch & Academic Rounds");

      // Slot at 10:00 AM (10:00) is outside 13:00 - 14:00
      const resOutside = AppointmentService.isSlotBlocked("doc-1", "2026-11-14", "10:00 AM", blocks);
      assert.equal(resOutside.isBlocked, false);

      // Block applies to all doctors when doctorId is 'all'
      const globalBlock: DoctorBlock = {
        id: "block-global-1",
        doctorId: "all",
        doctorName: "All Hospital Doctors",
        startDate: "2026-11-14",
        endDate: "2026-11-14",
        startTime: "15:00",
        endTime: "16:00",
        reason: "Hospital Accreditation Audit",
        blockType: "meeting",
        createdAt: "2026-11-14T08:00:00Z",
      };

      assert.equal(AppointmentService.isSlotBlocked("doc-2", "2026-11-14", "03:30 PM", [globalBlock]).isBlocked, true);
      assert.equal(AppointmentService.isSlotBlocked("doc-3", "2026-11-14", "03:30 PM", [globalBlock]).isBlocked, true);
    });
  });

  describe("Doctor Weekly Schedule & Slot Generation", () => {
    it("should generate proper time slots based on slot duration", () => {
      const slots = AppointmentService.generateTimeSlots("09:00", "11:00", 30);
      assert.deepEqual(slots, ["09:00 AM", "09:30 AM", "10:00 AM", "10:30 AM"]);
    });

    it("should generate 15-minute intervals when slot duration is 15", () => {
      const slots = AppointmentService.generateTimeSlots("10:00", "11:00", 15);
      assert.equal(slots.length, 4);
      assert.deepEqual(slots, ["10:00 AM", "10:15 AM", "10:30 AM", "10:45 AM"]);
    });
  });
});
