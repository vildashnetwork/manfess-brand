import type { RecordItem } from "./PortalUi";

export type IdCardDimensions = {
  width: number;
  height: number;
  cornerRadius: number;
  gap: number;
};

export function renderStudentIdCardsHtml(
  students: RecordItem[],
  classesById: ReadonlyMap<string, RecordItem>,
  dimensions: IdCardDimensions,
  schoolLogo: string,
): string {
  const { width, height, cornerRadius, gap } = dimensions;
  const pages = students.map((student) => renderCard(student, classesById, dimensions)).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>MANFESS student ID cards</title>
<style>
:root { --school-crest: url("${escapeHtml(schoolLogo)}"); }
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; font-family: Arial, Helvetica, sans-serif; }
body { display: flex; flex-direction: column; align-items: center; gap: ${gap}mm; padding: 8mm; background: #edf1ed; }
.id-card-page { width: ${width}mm; height: ${height}mm; flex: 0 0 auto; overflow: hidden; border-radius: ${cornerRadius}px; }
.id-card { display: flex; flex-direction: column; width: 100%; height: 100%; overflow: hidden; color: #111827; background: linear-gradient(180deg, #fff 0%, #f6fbf7 100%); border: 1px solid rgba(21,128,61,.2); box-shadow: 0 4mm 9mm rgba(21,128,61,.13); }
.id-header { height: 14mm; flex: 0 0 14mm; display: flex; align-items: center; justify-content: space-between; gap: 2mm; padding: 2mm 3mm; color: #fff; background: linear-gradient(135deg, #15803d 0%, #14532d 100%); }
.school-brand { display: flex; align-items: center; gap: 2mm; min-width: 0; }
.school-crest { flex: 0 0 7mm; width: 7mm; height: 7mm; border-radius: 1.5mm; background: #fff var(--school-crest) center / contain no-repeat; }
.school-name { font-size: 8px; line-height: 1.2; font-weight: 800; letter-spacing: .12em; }
.school-subtitle { margin-top: .5mm; font-size: 5.5px; letter-spacing: .15em; opacity: .85; }
.class-badge { max-width: 28mm; overflow: hidden; padding: 1mm 1.5mm; border-radius: 999px; background: #ffffff24; font-size: 6px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.id-body { display: flex; flex: 1; min-height: 0; gap: 3mm; padding: 3mm; }
.student-photo { position: relative; flex: 0 0 18mm; width: 18mm; height: 18mm; overflow: hidden; display: grid; place-items: center; border: 1px solid rgba(21,128,61,.32); border-radius: 2.5mm; background: linear-gradient(135deg, #e8f5ec, #d3ebda); }
.student-photo img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.photo-fallback { font-size: 17px; font-weight: 800; color: #1f2937; }
.student-copy { display: flex; flex: 1; min-width: 0; flex-direction: column; justify-content: space-between; }
.student-name { overflow: hidden; color: #121212; font-size: 12px; line-height: 1.15; font-weight: 800; word-break: break-word; }
.student-number { overflow: hidden; margin-top: 1.2mm; color: #15803d; font-size: 6.5px; letter-spacing: .08em; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.student-details { display: grid; gap: .7mm; }
.info-row { display: flex; justify-content: space-between; gap: 2mm; color: #5b6472; font-size: 6px; }
.info-label { flex: 0 0 auto; color: #15803d; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; }
.info-value { max-width: 21mm; overflow: hidden; color: #121212; font-weight: 700; text-align: right; text-overflow: ellipsis; white-space: nowrap; }
.id-footer { display: flex; flex: 0 0 auto; align-items: center; justify-content: space-between; gap: 2mm; padding: 2mm 3mm; border-top: 1px solid rgba(21,128,61,.2); color: #15803d; background: #e8f5ec; font-size: 6px; letter-spacing: .08em; }
.id-code { padding: 1mm 2mm; border: 1px solid rgba(21,128,61,.35); border-radius: 999px; background: #fff; font-weight: 800; letter-spacing: .15em; }
@media print {
  @page { size: ${width}mm ${height}mm; margin: 0; }
  html, body { width: ${width}mm; margin: 0; padding: 0; background: #fff; }
  body { display: block; }
  .id-card-page { margin: 0; break-after: page; page-break-after: always; }
  .id-card-page:last-child { break-after: auto; page-break-after: auto; }
  .id-card { box-shadow: none; }
}
</style>
</head>
<body>${pages}</body>
</html>`;
}

function renderCard(
  student: RecordItem,
  classesById: ReadonlyMap<string, RecordItem>,
  dimensions: IdCardDimensions,
): string {
  const matchedClass = classesById.get(idValue(student.classId));
  const name = displayValue(student.fullName, "Student");
  const matricule = displayValue(student.matricule ?? student.admissionNumber, `ID-${idValue(student).slice(-6).toUpperCase() || "STUDENT"}`);
  const className = displayValue(matchedClass?.className ?? student.className, "Class");
  const department = displayValue(matchedClass?.department ?? student.department, "General");
  const photo = [
    student.photoUrl,
    student.photoCloudinaryUrl,
    student.photoLocalUrl,
    student.photo,
    student.imageUrl,
    student.photo_url,
    student.image,
  ].find((value): value is string => typeof value === "string" && /^https:\/\//i.test(value));
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "ST";
  const photoMarkup = photo
    ? `<img src="${escapeHtml(photo)}" alt="${escapeHtml(name)}" onerror="this.style.display='none';this.nextElementSibling.style.display='block'"><span class="photo-fallback" style="display:none">${escapeHtml(initials)}</span>`
    : `<span class="photo-fallback">${escapeHtml(initials)}</span>`;
  const year = new Date().getFullYear();
  const cardRadius = Math.max(0, dimensions.cornerRadius);

  return `<section class="id-card-page" style="border-radius:${cardRadius}px">
  <article class="id-card">
    <header class="id-header">
      <div class="school-brand">
        <span class="school-crest" role="img" aria-label="MANFESS school crest"></span>
        <div><div class="school-name">MANFESS</div><div class="school-subtitle">STUDENT ID</div></div>
      </div>
      <span class="class-badge">${escapeHtml(className)}</span>
    </header>
    <div class="id-body">
      <div class="student-photo">${photoMarkup}</div>
      <div class="student-copy">
        <div><div class="student-name">${escapeHtml(name)}</div><div class="student-number">${escapeHtml(matricule)}</div></div>
        <div class="student-details">
          <div class="info-row"><span class="info-label">Department</span><span class="info-value">${escapeHtml(department)}</span></div>
          <div class="info-row"><span class="info-label">Class</span><span class="info-value">${escapeHtml(className)}</span></div>
          <div class="info-row"><span class="info-label">Date of birth</span><span class="info-value">${escapeHtml(displayValue(student.dob))}</span></div>
          <div class="info-row"><span class="info-label">Gender</span><span class="info-value">${escapeHtml(displayValue(student.gender))}</span></div>
          <div class="info-row"><span class="info-label">Parent phone</span><span class="info-value">${escapeHtml(displayValue(student.parentPhone))}</span></div>
        </div>
      </div>
    </div>
    <footer class="id-footer"><span>VALID ${year}</span><span class="id-code">${escapeHtml(matricule.slice(-6).toUpperCase())}</span></footer>
  </article>
</section>`;
}

function idValue(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return String(record._id ?? record.id ?? "");
  }
  return "";
}

function displayValue(value: unknown, fallback = "—"): string {
  return value == null || String(value).trim() === "" ? fallback : String(value);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
