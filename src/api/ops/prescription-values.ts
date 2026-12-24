// Reads refraction as it is written on paper. The original entry is always what gets stored and printed;
// these helpers only put two entries on the same footing before comparing them.
export type Refraction = { sphere: number | null; cylinder: number | null; axis: number | null };
type Entry = readonly [sphere: string, cylinder: string, axis: string];

// "DS" (diopters sphere) says on paper that there is no cylinder, so a blank is not mistaken for a missing entry.
export const cylinderText = (values: Record<string, unknown>, eye: string) =>
  String(values[`new${eye}Cylinder`] || (values[`new${eye}Sphere`] ? "DS" : ""));

const round = (value: number) => Math.round(value * 100) / 100 || 0;

export function parseDiopter(entry: string, kind: "sphere" | "cylinder" = "sphere") {
  const value = entry.trim().replace("\u2212", "-");
  if (/^(plano|pl)$/i.test(value)) return 0;
  if (kind === "cylinder" && /^(ds|sph)$/i.test(value)) return 0;
  return /^[+-]?\d{1,3}(\.\d{1,2})?$/.test(value) ? Number(value) || 0 : null;
}

// Axis runs around a half circle, so 180 and 0 are the same place and 175 to 5 is a turn of 10.
export function axisChange(before: number, now: number) {
  const turn = (((now - before) % 180) + 180) % 180;
  return turn > 90 ? turn - 180 : turn;
}

export function minusForm(...[sphereEntry, cylinderEntry, axisEntry]: Entry): Refraction {
  const sphere = parseDiopter(sphereEntry);
  if (sphere === null) return { sphere: null, cylinder: null, axis: null };
  const cylinder = cylinderEntry.trim() ? parseDiopter(cylinderEntry, "cylinder") : 0;
  const axis = cylinder && /^\d{1,3}$/.test(axisEntry.trim()) ? Number(axisEntry) : null;
  if (cylinder === null || cylinder <= 0) return { sphere, cylinder, axis };
  return { sphere: round(sphere + cylinder), cylinder: round(-cylinder), axis: axis === null ? null : axis > 90 ? axis - 90 : axis + 90 };
}

// Converts only when one entry uses plus cylinder and the other minus, so the change shown matches what was written.
export function compareRefraction(now: Entry, before: Entry) {
  const sign = (entry: Entry) => Math.sign(parseDiopter(entry[1], "cylinder") ?? 0);
  const converted = sign(now) * sign(before) < 0;
  const read = (entry: Entry): Refraction => {
    const form = minusForm(...entry);
    if (converted || form.sphere === null || sign(entry) <= 0) return form;
    return { sphere: parseDiopter(entry[0]), cylinder: parseDiopter(entry[1], "cylinder"),
      axis: form.axis === null ? null : Number(entry[2]) };
  };
  const [a, b] = [read(now), read(before)];
  const change = (x: number | null, y: number | null) => x === null || y === null ? null : round(x - y);
  return { sphere: change(a.sphere, b.sphere), cylinder: change(a.cylinder, b.cylinder),
    axis: a.axis === null || b.axis === null ? null : axisChange(b.axis, a.axis), converted };
}
