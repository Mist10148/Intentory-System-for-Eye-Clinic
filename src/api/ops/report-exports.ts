import writeExcelFile from "write-excel-file/node";
import PDFDocument from "pdfkit";
import type { Analytics } from "./analytics.ts";

const ink = "#2b1b26", quiet = "#6d5a66", plum = "#4b2340", tint = "#f0e2e9", rule = "#e2dadd";

function metadata(report: Analytics) {
  return [
    "Branches: " + (report.branches.map((branch) => branch.name).join(", ") || "None"),
    "Period: " + report.from + " through " + report.to,
    "Data read: " + new Intl.DateTimeFormat("en-PH", {
      timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "long",
    }).format(new Date(report.asOf)),
  ];
}

// A column of figures lines up on the right, in the sheet and on paper.
const alignments = ({ headings, rows }: Analytics["tables"][number]) => headings.map((_, index) =>
  rows.some((row) => typeof row[index] === "number") && rows.every((row) => row[index] === null || typeof row[index] === "number") ? "right" as const : "left" as const);

export async function excelReport(report: Analytics): Promise<Buffer> {
  return writeExcelFile([
    {
      sheet: "Report details", columns: [{ width: 110 }],
      data: [[{ value: "Optical operations analytics", fontWeight: "bold" }],
        ...[...metadata(report), ...report.definitions].map((line) => [{ value: line, wrap: true,
          height: 18 * Math.ceil(line.length / 90) }])],
    },
    ...report.tables.map((table) => ({
      sheet: table.title.slice(0, 31), stickyRowsCount: 1,
      columns: table.headings.map((heading, index) => ({ width: Math.max(15, heading.length + 3, index === 0 ? 24 : 15) })),
      data: [
        table.headings.map((heading, index) => ({ value: heading, fontWeight: "bold" as const, color: plum, backgroundColor: tint,
          align: alignments(table)[index] })),
        ...table.rows.map((row) => row.map((value, index) => typeof value === "number" && table.money.includes(index)
          ? { value: value / 100, format: '"PHP " #,##0.00;[Red]-"PHP " #,##0.00' } : value)),
      ],
    })),
  ]).toBuffer();
}

export async function pdfReport(report: Analytics): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 38, bufferPages: true, info: { Title: "Optical operations analytics" } });
  const content: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => content.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(content)));
    doc.on("error", reject);
  });
  doc.font("Helvetica-Bold").fontSize(19).fillColor(plum).text("Optical operations analytics");
  doc.moveDown(.45).font("Helvetica").fontSize(10).fillColor(ink);
  for (const line of metadata(report)) doc.text(line);
  doc.moveDown();
  doc.font("Helvetica-Bold").fillColor(plum).text("Metric definitions").font("Helvetica").fontSize(9).fillColor(quiet);
  for (const line of report.definitions) doc.text(line, { paragraphGap: 3 });
  for (const table of report.tables) {
    doc.moveDown(.8);
    if (doc.y > doc.page.height-110) doc.addPage();
    doc.font("Helvetica-Bold").fontSize(12).fillColor(plum).text(table.title).moveDown(.3);
    const width = (doc.page.width - 76) / table.headings.length;
    const x = doc.page.margins.left;
    const align = alignments(table);
    function row(values: string[], bold: boolean) {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9);
      const top = doc.y;
      const height = Math.max(...values.map((value) => doc.heightOfString(value, { width: width - 10 })), 12) + 5;
      if (bold) doc.rect(x, top - 1, width * values.length, height + 1).fill(tint);
      doc.fillColor(bold ? plum : ink);
      values.forEach((value, index) => doc.text(value, x + width * index + 3, top + 2, { width: width-10, align: align[index] }));
      doc.moveTo(x, top+height).lineTo(x+width*values.length, top+height).strokeColor(rule).stroke();
      doc.x = x;
      doc.y = top+height;
    }
    row(table.headings, true);
    if (!table.rows.length) doc.moveDown(.4).font("Helvetica").fillColor(quiet).text("No matching records.", x + 3);
    for (const item of table.rows) {
      if (doc.y > doc.page.height-100) { doc.addPage(); row(table.headings, true); }
      row(item.map((value, index) => value === null ? "-" : typeof value === "number" && table.money.includes(index)
        ? (value / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(value)), false);
    }
  }
  const pages = doc.bufferedPageRange().count;
  for (let page = 0; page < pages; page++) {
    doc.switchToPage(page);
    // Writing below the margin would start another page, so the footer lifts it for a moment.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(8).fillColor(quiet).text(`Page ${page + 1} of ${pages}`, 38, doc.page.height - 26, { width: doc.page.width - 76, align: "right", lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
