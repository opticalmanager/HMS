import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { findVisit } from "../lib/eva/find-visit";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const queue = [
  { id: "visit-1", patientId: "p-1", patientName: "Asha Testwala", patientUhid: "T-001", tokenNumber: 1 },
  { id: "visit-2", patientId: "p-2", patientName: "Vikram Sample", patientUhid: "T-002", tokenNumber: 2 },
];

/** Answers each request by the first part of its address that matches. */
function answer(routes: Record<string, unknown>): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const key = Object.keys(routes).find((route) => url.startsWith(route));
    return new Response(JSON.stringify(key ? routes[key] : {}));
  }) as typeof fetch;
  return asked;
}

describe("finding the visit EVA should open", () => {
  it("opens a patient from the queue without asking the server", async () => {
    const asked = answer({});
    const found = await findVisit({ query: "Vikram" }, [queue]);
    assert.equal("visit" in found && found.visit.id, "visit-2");
    assert.deepEqual(asked, []);
  });

  it("asks when two patients fit", async () => {
    answer({});
    const twins = [...queue, { ...queue[0], id: "visit-3", patientId: "p-3", patientUhid: "T-003" }];
    const found = await findVisit({ query: "Asha Testwala" }, [twins]);
    assert.ok("error" in found && !("notFound" in found && found.notFound));
    assert.deepEqual(
      "choices" in found ? found.choices?.map((c) => c.appointmentId) : null,
      ["visit-1", "visit-3"]
    );
  });

  it("says when a registered patient has no visit", async () => {
    answer({
      "/api/crm/patients": { patients: [{ id: "p-9", fullName: "Meera Demo", uhid: "T-009" }] },
      "/api/crm/appointments": { appointments: [] },
    });
    const found = await findVisit({ query: "Meera Demo" }, [queue]);
    assert.deepEqual(found, { patient: { id: "p-9", fullName: "Meera Demo" } });
  });

  it("marks an unknown name, so that a new patient can be registered", async () => {
    answer({ "/api/crm/patients": { patients: [] } });
    const found = await findVisit({ query: "Nobody Here" }, [queue]);
    assert.equal("notFound" in found && found.notFound, true);
  });
});
