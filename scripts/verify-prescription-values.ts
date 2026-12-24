import assert from "node:assert/strict";
import { axisChange, compareRefraction, minusForm, parseDiopter } from "../src/api/ops/prescription-values.ts";

// The same lens can be written in several ways. A comparison must see through the notation and never invent a change.
export function verifyPrescriptionValues() {
  for (const zero of ["plano", "Plano", "PL", "pl", "0", "0.00", "+0.00", "-0.00"]) assert.equal(parseDiopter(zero), 0, zero);
  for (const [text, value] of [["-2.25", -2.25], ["\u22122.25", -2.25], ["+1.5", 1.5], ["1.50", 1.5], [" -0.12 ", -0.12]] as const) {
    assert.equal(parseDiopter(text), value, text);
  }
  for (const wrong of ["", "abc", "1..2", "-", "1,25", "2.255", "planoo", "1000"]) assert.equal(parseDiopter(wrong), null, wrong);
  assert.equal(parseDiopter("DS", "cylinder"), 0);
  assert.equal(parseDiopter("sph", "cylinder"), 0);
  assert.equal(parseDiopter("DS"), null, "DS describes a cylinder, not a sphere");

  for (const [from, to, change] of [["175", "5", 10], ["5", "175", -10], ["180", "1", 1], ["1", "180", -1], ["90", "100", 10],
    ["90", "90", 0], ["180", "0", 0], ["10", "100", 90]] as const) {
    assert.equal(axisChange(Number(from), Number(to)), change, `${from} to ${to}`);
  }

  assert.deepEqual(minusForm("-1.00", "+2.00", "90"), { sphere: 1, cylinder: -2, axis: 180 });
  assert.deepEqual(minusForm("+1.00", "+0.50", "180"), { sphere: 1.5, cylinder: -0.5, axis: 90 });
  assert.deepEqual(minusForm("+1.00", "+0.50", "91"), { sphere: 1.5, cylinder: -0.5, axis: 1 });
  assert.deepEqual(minusForm("-1.00", "-2.00", "90"), { sphere: -1, cylinder: -2, axis: 90 });
  assert.deepEqual(minusForm("PL", "", ""), { sphere: 0, cylinder: 0, axis: null });
  assert.deepEqual(minusForm("", "", ""), { sphere: null, cylinder: null, axis: null }, "Nothing recorded is not the same as zero");
  assert.deepEqual(minusForm("-1.10", "+0.20", "45"), { sphere: -0.9, cylinder: -0.2, axis: 135 }, "No floating point remainder");

  const same = compareRefraction(["-1.00", "+2.00", "90"], ["+1.00", "-2.00", "180"]);
  assert.deepEqual(same, { sphere: 0, cylinder: 0, axis: 0, converted: true }, "One lens written two ways has not changed");
  assert.deepEqual(compareRefraction(["-2.50", "-0.50", "5"], ["-2.25", "-0.50", "175"]), { sphere: -0.25, cylinder: 0, axis: 10, converted: false });
  assert.deepEqual(compareRefraction(["-2.50", "", ""], ["-2.50", "-0.50", "90"]), { sphere: 0, cylinder: 0.5, axis: null, converted: false });
  assert.deepEqual(compareRefraction(["-2.50", "-0.50", "90"], ["", "", ""]), { sphere: null, cylinder: null, axis: null, converted: false });
  assert.deepEqual(compareRefraction(["+1.00", "+2.00", "10"], ["+1.00", "+1.00", "175"]), { sphere: 0, cylinder: 1, axis: 15, converted: false },
    "Two plus entries are compared as written");
  assert.deepEqual(compareRefraction(["+1.00", "+2.00", "10"], ["+1.00", "", ""]), { sphere: 0, cylinder: 2, axis: null, converted: false });
  console.log("Prescription values passed for plano, blank cylinder, plus and minus forms, and axis wraparound.");
}
