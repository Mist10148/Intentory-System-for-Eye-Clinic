// The template, the browser's file reader and the server all use this list, so their headings cannot drift apart.
export type ImportKind = "products" | "stock" | "patients";
export type Column = { key: string; heading: string; required?: boolean; note: string; example: string; other?: string[] };
export type ImportRow = { line: number; values: Record<string, string> };

export const importLimit = 1000;
export const importColumns: Record<ImportKind, Column[]> = {
  products: [
    { key: "sku", heading: "SKU", required: true, note: "Your own code for the item. Letters, numbers, dots, dashes and underscores, up to 40.", example: "FR-1001", other: ["item code", "code"] },
    { key: "name", heading: "Name", required: true, note: "What staff and receipts show, up to 120 characters.", example: "Metal frame, black", other: ["product", "product name", "item"] },
    { key: "category", heading: "Category", required: true, note: "One of: Frames, Lenses, Contacts, Solutions, Accessories.", example: "Frames" },
    { key: "variant", heading: "Variant", note: "Size, color or power, if any.", example: "52-18-140" },
    { key: "barcode", heading: "Barcode", note: "Leave empty if there is none. Keep zeros at the front.", example: "4800000000017" },
    { key: "reorderPoint", heading: "Reorder point", note: "Warn when stock reaches this number. Empty means 0.", example: "3", other: ["reorder level"] },
    { key: "price", heading: "Price", note: "Selling price in pesos for every open branch. Leave empty to set it later.", example: "1500.00", other: ["selling price", "price (php)"] },
  ],
  stock: [
    { key: "sku", heading: "SKU", required: true, note: "Must already be in the product list.", example: "FR-1001", other: ["item code", "code"] },
    { key: "quantity", heading: "Quantity on hand", required: true, note: "What you counted at this branch, as a whole number.", example: "8", other: ["quantity", "qty", "on hand"] },
  ],
  patients: [
    { key: "lastName", heading: "Last name", required: true, note: "Family name.", example: "Sample", other: ["surname", "family name"] },
    { key: "firstName", heading: "First name", required: true, note: "Given name.", example: "Ana", other: ["given name"] },
    { key: "middleName", heading: "Middle name", note: "Leave empty if there is none.", example: "" },
    { key: "birthDate", heading: "Birth date", required: true, note: "Year-month-day, for example 1990-05-31.", example: "1990-05-31", other: ["date of birth", "birthday"] },
    { key: "sex", heading: "Sex", note: "Female or Male.", example: "Female" },
    { key: "mobile", heading: "Mobile number", note: "For example 0917 000 0000.", example: "0917 000 0000", other: ["mobile", "phone", "contact number"] },
    { key: "email", heading: "Email", note: "Leave empty if there is none.", example: "ana@example.com" },
    { key: "street", heading: "Street", note: "House number and street.", example: "1 Example Street", other: ["address"] },
    { key: "barangay", heading: "Barangay", note: "", example: "Sample" },
    { key: "city", heading: "City or town", note: "", example: "Iloilo City", other: ["city", "town", "municipality"] },
    { key: "province", heading: "Province", note: "", example: "Iloilo" },
  ],
};

const plain = (heading: string) => heading.toLowerCase().replace(/\*/g, "").replace(/\s+/g, " ").trim();

// Turns the first sheet into rows by heading. Line numbers match what the person sees in their spreadsheet.
export function readTable(kind: ImportKind, table: string[][]) {
  const start = table.findIndex((row) => row.some((cell) => cell.trim()));
  if (start < 0) throw new Error("This file is empty.");
  const columns = importColumns[kind];
  const places = table[start]!.map((cell) => columns.find((column) => plain(column.heading) === plain(cell) || column.other?.includes(plain(cell)))?.key);
  const repeated = places.find((key, index) => key && places.indexOf(key) !== index);
  if (repeated) throw new Error(`Two columns are both “${columns.find((column) => column.key === repeated)!.heading}”. Keep one.`);
  const missing = columns.filter((column) => column.required && !places.includes(column.key)).map((column) => column.heading);
  if (missing.length) throw new Error(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Use the template's headings in the first row.`);
  const ignored = table[start]!.filter((cell, index) => cell.trim() && !places[index]);
  const rows: ImportRow[] = [];
  table.forEach((cells, index) => {
    if (index <= start || !cells.some((cell) => cell.trim())) return;
    rows.push({ line: index + 1, values: Object.fromEntries(places.flatMap((key, column) => key ? [[key, (cells[column] ?? "").trim()]] : [])) });
  });
  if (!rows.length) throw new Error("There are no rows under the headings.");
  if (rows.length > importLimit) throw new Error(`This file has ${rows.length} rows. Split it into files of up to ${importLimit}.`);
  return { rows, ignored };
}

// Reads comma-separated text, including quoted cells that contain commas or line breaks.
export function readCsv(source: string) {
  const text = source.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let index = 0; index < text.length; index++) {
    const letter = text[index]!;
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (text[index + 1] === '"') { cell += '"'; index++; }
      else quoted = false;
    } else if (letter === '"' && !cell) quoted = true;
    else if (letter === ",") { row.push(cell); cell = ""; }
    else if (letter === "\n" || letter === "\r") {
      if (letter === "\r" && text[index + 1] === "\n") index++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += letter;
  }
  if (quoted) throw new Error("A quotation mark in this file is never closed.");
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
