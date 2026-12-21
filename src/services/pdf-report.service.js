import PDFDocument from "pdfkit";
import { env } from "../config/env.js";

// Label synthetic exports only when the owning launcher selected the isolated local profile.
const localShowcase = process.env.ONEMED_SHOWCASE === "1" && !env.isProduction && !env.mfaEnabled
  && env.persistence === "local" && env.authProvider === "local" && env.storageDriver === "local" && !env.firebaseConfigured;

/** Multi-page private report with a non-flowing footer and actual page numbers. */
export async function createTextPdf(title, lines, { subtitle = "" } = {}) {
  const margin = 48;
  const doc = new PDFDocument({
    size: "A4", margin, bufferPages: true,
    info: { Title: String(title || "OneMed report").slice(0, 120), Producer: "OneMed" },
  });
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  doc.fontSize(18).fillColor("#002657").text(String(title || "OneMed report"), { align: "left" });
  if (subtitle) doc.fontSize(10).fillColor("#6b7a90").text(String(subtitle)).moveDown(0.5);
  doc.moveDown().fontSize(10).fillColor("#10203a");
  for (const line of Array.isArray(lines) ? lines : String(lines || "").split(/\r?\n/)) {
    doc.text(String(line ?? "") || " ", { width: doc.page.width - margin * 2 });
  }

  // Add footers after flowing body text. Writing to a pageAdded handler near
  // the page edge can trigger another automatic page before the body resumes.
  const { start, count } = doc.bufferedPageRange();
  for (let page = start; page < start + count; page++) {
    doc.switchToPage(page);
    const label = (localShowcase ? "OneMed | Synthetic showcase" : "OneMed") + " | Confidential | " + (page - start + 1) + "/" + count;
    doc.fontSize(8).fillColor("#6b7a90");
    const left = doc.page.width - margin - doc.widthOfString(label);
    doc.text(label, left, doc.page.height - 30, { lineBreak: false });
  }
  doc.end();
  return done;
}