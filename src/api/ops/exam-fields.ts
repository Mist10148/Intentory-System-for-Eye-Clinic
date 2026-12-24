export type ExamField = { key: string; label: string; kind?: "diopter" | "axis" | "number" | "check" | "select" | "acuity"; choices?: string[] };
export const symptoms = ["Blur", "Headache", "Eye strain", "Redness", "Itching", "Floaters", "Night glare"];
export const visitTypes = ["New exam", "Follow-up", "Contact lens fitting", "Frame adjustment"];
const eyes = ["OD", "OS"];
const refraction = (prefix: string, add = false): ExamField[] => eyes.flatMap((eye) => [
  { key: prefix + eye + "Sphere", label: eye + " sphere (D)", kind: "diopter" as const },
  { key: prefix + eye + "Cylinder", label: eye + " cylinder (D)", kind: "diopter" as const },
  { key: prefix + eye + "Axis", label: eye + " axis (°)", kind: "axis" as const },
  ...(add ? [{ key: prefix + eye + "Add", label: eye + " add (D)", kind: "diopter" as const }] : []),
]);

export const examSections: { title: string; fields: ExamField[] }[] = [
  { title: "Visit", fields: [{ key: "visitType", label: "Visit type", kind: "select", choices: visitTypes }] },
  { title: "Complaints", fields: [{ key: "complaint", label: "Chief complaint" }, { key: "duration", label: "Duration" },
    { key: "screenUse", label: "Screen use" }, ...symptoms.map((label, index): ExamField => ({ key: "symptom" + index, label, kind: "check" }))] },
  { title: "Old correction", fields: [...refraction("old", true), ...eyes.map((eye) => ({ key: "old" + eye + "Acuity", label: eye + " acuity with old correction", kind: "acuity" as const })),
    { key: "oldSource", label: "Source", kind: "select", choices: ["Lensometer", "Last prescription"] }, { key: "oldAge", label: "Age of glasses" }] },
  { title: "Visual acuity", fields: ["Distance", "Near"].flatMap((distance) => ["Unaided", "Old correction", "Best corrected"].flatMap((mode) =>
    [...eyes, "OU"].map((eye) => ({ key: "va" + distance + mode.replaceAll(" ", "") + eye, label: distance + " · " + mode + " · " + eye, kind: "acuity" as const })))) },
  { title: "Refraction", fields: [{ key: "objectiveSource", label: "Objective method", kind: "select", choices: ["Autorefractor", "Retinoscopy"] },
    ...refraction("objective").map((field) => ({ ...field, label: "Objective " + field.label })),
    ...refraction("subjective").map((field) => ({ ...field, label: "Subjective " + field.label }))] },
  { title: "New correction", fields: [...refraction("new", true),
    ...eyes.flatMap((eye): ExamField[] => [
      { key: "new" + eye + "Prism", label: eye + " prism and base" },
      { key: "new" + eye + "Pd", label: eye + " PD (mm)", kind: "number" },
      { key: "new" + eye + "Segment", label: eye + " segment height (mm)", kind: "number" },
    ]), { key: "newTotalPd", label: "Total PD (mm)", kind: "number" }, { key: "newLens", label: "Lens type advised" }] },
  { title: "Eye health tests", fields: ["Pressure", "Pupils", "Cover test", "Colour vision", "Slit lamp", "Fundus"].flatMap((test, index) =>
    eyes.map((eye) => ({ key: "health" + index + eye, label: eye + " " + test.toLowerCase() }))) },
  { title: "Remarks", fields: [{ key: "notes", label: "Clinical notes" }, { key: "advice", label: "Advice" }, { key: "referral", label: "Referral" },
    { key: "followUp", label: "Next exam (months)", kind: "select", choices: ["6", "12", "24"] }] },
];
export const newCorrection = examSections.find((section) => section.title === "New correction")!.fields;
export type ExamValues = Record<string, string | boolean>;
export type ExamDiagnosis = { diagnosisId: string | null; eye: "OD" | "OS" | "OU"; notes: string; name?: string };
export type ExamData = { values: ExamValues; diagnoses: ExamDiagnosis[] };
