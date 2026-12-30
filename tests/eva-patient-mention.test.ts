import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPatientMentioned } from "../lib/eva/patient-match";

const asha = { patientName: "Mrs. Asha Testwala", patientUhid: "T-001", tokenNumber: 1 };
const rahul = { patientName: "Rahul Sample", patientUhid: "T-014", tokenNumber: 14 };

describe("a patient is only opened when the speaker said who", () => {
  it("refuses a patient the model chose by itself", () => {
    for (const text of [
      "blurred vision since two weeks, history of diabetes, Refresh Tears for 10 days",
      "patient has blurred vision since 2 weeks",
      "last week pain in the right eye, 1 drop at night",
      "pain since last week one eye only, no 6 meter vision",
      "sar dard chaar mahine se",
      "दो हफ्ते से धुंधला दिख रहा है",
      "",
    ]) {
      assert.equal(isPatientMentioned(asha, text), false, text);
      assert.equal(isPatientMentioned(rahul, text), false, text);
    }
  });

  it("accepts a name, also misspelled or in Hindi letters", () => {
    for (const text of ["open Asha", "Testwala has arrived", "आशा को खोलो", "Aasha ko kholo Testvala"]) {
      assert.equal(isPatientMentioned(asha, text), true, text);
    }
    assert.equal(isPatientMentioned(rahul, "Rahul ki parchi kholo"), true);
    assert.equal(isPatientMentioned(rahul, "राहुल की पर्ची"), true);
    assert.equal(isPatientMentioned(rahul, "Rahool has come, open Rahul"), true);
    assert.equal(isPatientMentioned(rahul, "open Asha"), false);
  });

  it("accepts an MRD number, a token and a place in the queue", () => {
    for (const text of ["open T-014", "token 14 please", "open the next patient", "agla patient bulao", "#14"]) {
      assert.equal(isPatientMentioned(rahul, text), true, text);
    }
  });

  it("uses an earlier name only when the speaker refers back to it", () => {
    const earlier = "is Rahul's appointment booked?\nYes, Rahul Sample is booked at 5 PM.";
    assert.equal(isPatientMentioned(rahul, "open her and add dry eyes", earlier), true);
    assert.equal(isPatientMentioned(rahul, "uska bill banao", earlier), true);
    assert.equal(isPatientMentioned(rahul, "blurred vision since two weeks", earlier), false);
  });
});
