// Visual acuity is written many ways and is not always a fraction. This tidies the spelling and rejects slips;
// it never converts one notation into another, because the chart should show what the optometrist recorded.
export const lowVision = [["CF", "Counts fingers"], ["HM", "Hand motion"], ["LP", "Light perception"], ["NLP", "No light perception"]] as const;
const unread = [["F&F", "Fixes and follows"], ["CSM", "Central, steady, maintained"], ["Not testable", "Not testable"]] as const;
export const acuityHint = "Use a fraction like 20/40 or 6/12, a decimal like 0.5, J1 or N8 for near, or CF, HM, LP or NLP.";
export const distanceChoices = ["20/20", "20/25", "20/30", "20/40", "20/50", "20/70", "20/100", "20/200", "20/400"];
export const nearChoices = ["J1+", "J1", "J2", "J3", "J5", "J7", "J10", "J16", "N5", "N8"];
export const otherAcuity = [...lowVision, ...unread];

export function readAcuity(entry: string): string | null {
  const value = entry.trim().replace(/\s+/g, " ").replaceAll("\u2212", "-");
  const fraction = /^(\d{1,2}(?:\.\d)?) ?\/ ?(\d{1,4}(?:\.\d)?) ?([+-][1-9])?$/.exec(value);
  if (fraction) return Number(fraction[1]) && Number(fraction[2]) ? `${fraction[1]}/${fraction[2]}${fraction[3] ?? ""}` : null;
  if (/^(0?\.\d{1,2}|1(\.\d{1,2})?|2(\.0{1,2})?)$/.test(value)) return Number(value) ? value.replace(/^\./, "0.") : null;
  const near = /^([JN]) ?(\d{1,2}(?:\.\d)?) ?(\+)?$/i.exec(value);
  if (near) return near[1]!.toUpperCase() + near[2] + (near[3] ?? "");
  const metric = /^(\d(?:\.\d{1,2})?) ?m$/i.exec(value);
  if (metric) return metric[1] + "M";
  // A distance may follow counting fingers or hand motion: "CF 1 m", "HM at 30 cm".
  const seen = /^(cf|fc|counting fingers|counts fingers|hm|hand motions?|hand movements?)(?: ?(?:at|@)? ?(\d{1,3}(?:\.\d)?) ?(m|cm|ft))?$/i.exec(value);
  if (seen) return (/^h/i.test(seen[1]!) ? "HM" : "CF") + (seen[2] ? ` ${seen[2]} ${seen[3]!.toLowerCase()}` : "");
  if (/^(nlp|no light perception)$/i.test(value)) return "NLP";
  if (/^(lp|light perception)$/i.test(value)) return "LP";
  return unread.find((option) => option.some((name) => name.toLowerCase() === value.toLowerCase()))?.[0] ?? null;
}
