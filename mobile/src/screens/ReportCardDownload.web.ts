import html2canvas from "html2canvas-pro";
import jsPDF from "jspdf";
import type { ReportCardDownloadResult } from "./ReportCardDownloadTypes";

function fileSlug(value: string): string {
  return value.trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "report-card";
}

export async function downloadReportPdf({
  html,
  title,
}: {
  html: string;
  title: string;
}): Promise<ReportCardDownloadResult> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:800px;height:1131px;border:0;";

  const loaded = new Promise<void>((resolve, reject) => {
    frame.onload = () => resolve();
    frame.onerror = () => reject(new Error("Could not prepare the report for PDF download."));
  });
  frame.srcdoc = html;
  document.body.appendChild(frame);

  try {
    await loaded;
    const reportDocument = frame.contentDocument;
    if (!reportDocument) throw new Error("The report document could not be opened.");

    const cards = Array.from(reportDocument.querySelectorAll<HTMLElement>(".report-card"));
    if (!cards.length) throw new Error("No report cards are available to download.");

    const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
    pdf.setProperties({ title, subject: "MANFESS report cards" });

    for (const [index, card] of cards.entries()) {
      const canvas = await html2canvas(card, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        width: card.scrollWidth,
        height: card.scrollHeight,
      });
      if (!canvas.width || !canvas.height) {
        throw new Error("The report card could not be rendered for download.");
      }

      if (index > 0) pdf.addPage();

      const margin = 5;
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const availableWidth = pageWidth - margin * 2;
      const availableHeight = pageHeight - margin * 2;
      const scale = Math.min(availableWidth / canvas.width, availableHeight / canvas.height);
      const imageWidth = canvas.width * scale;
      const imageHeight = canvas.height * scale;
      const imageX = (pageWidth - imageWidth) / 2;
      const imageY = (pageHeight - imageHeight) / 2;
      if (
        ![pageWidth, pageHeight, availableWidth, availableHeight, scale, imageWidth, imageHeight, imageX, imageY]
          .every(Number.isFinite) ||
        scale <= 0 ||
        imageX < 0 ||
        imageY < 0
      ) {
        throw new Error("The report card cannot be fitted to a PDF page.");
      }
      const imageData = canvas.toDataURL("image/jpeg", 0.95);
      if (!imageData.startsWith("data:image/jpeg;base64,")) {
        throw new Error("The report card image could not be encoded.");
      }

      pdf.addImage(
        imageData,
        "JPEG",
        imageX,
        imageY,
        imageWidth,
        imageHeight,
        undefined,
        "FAST",
      );
      canvas.width = 0;
      canvas.height = 0;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }

    pdf.save(`${fileSlug(title)}.pdf`);
    return "saved";
  } finally {
    frame.remove();
  }
}
