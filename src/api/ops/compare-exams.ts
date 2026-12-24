import { examSections, type ExamData } from "./exam-fields.ts";
import { compareRefraction, parseDiopter } from "./prescription-values.ts";

const fields = examSections.flatMap((section) => section.fields);
export type ExamChange = { key: string; label: string; current: string | boolean | null; before: string | boolean | null; delta: number | null;
  converted: boolean; highlight: boolean };

// Each exam is set beside the one after it in the list, so a list runs from newest to oldest.
export function compareExams(data: { data: ExamData }[], threshold: number): ExamChange[][] {
  return data.map((row, index) => {
    const previous = data[index + 1];
    const entry = (visit: { data: ExamData }, eye: string) => ["Sphere", "Cylinder", "Axis"].map((part) =>
      String(visit.data.values[eye + part] ?? "")) as [string, string, string];
    const refractions = new Map(["old", "objective", "subjective", "new"].flatMap((prefix) => ["OD", "OS"].map((eye) =>
      [prefix + eye, previous && compareRefraction(entry(row, prefix + eye), entry(previous, prefix + eye))] as const)));
    return fields.flatMap((field) => {
      const current = row.data.values[field.key];
      const before = previous?.data.values[field.key];
      if (current === undefined && before === undefined) return [];
      const [, eye, part] = /^(.*(?:OD|OS))(Sphere|Cylinder|Axis)$/.exec(field.key) ?? [];
      const refraction = eye ? refractions.get(eye) : undefined;
      const value = (input?: string | boolean) => typeof input !== "string" || !input ? null
        : field.kind === "diopter" ? parseDiopter(input) : field.kind === "number" ? Number(input) : null;
      const [now, then] = [value(current), value(before)];
      const delta = part ? refraction?.[part.toLowerCase() as "sphere" | "cylinder" | "axis"] ?? null
        : now === null || then === null ? null : Math.round((now - then) * 100) / 100;
      return [{ key: field.key, label: field.label, current: current ?? null, before: before ?? null, delta,
        converted: refraction?.converted ?? false,
        highlight: field.kind === "diopter" && delta !== null && Math.abs(delta) >= threshold }];
    });
  });
}

// Names what an amendment touched, so the history can be read without opening each version.
export function changedEntries(now: ExamData, before: ExamData) {
  const diagnoses = (data: ExamData) => JSON.stringify(data.diagnoses.map((entry) => [entry.eye, entry.diagnosisId, entry.name ?? "", entry.notes]));
  return [...examSections.flatMap((section) => section.fields.filter((field) => (now.values[field.key] || "") !== (before.values[field.key] || ""))
    .map((field) => `${section.title}: ${field.label}`)), ...(diagnoses(now) === diagnoses(before) ? [] : ["Diagnoses"])];
}
