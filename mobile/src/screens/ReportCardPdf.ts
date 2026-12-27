import type { RecordItem } from "./PortalUi";
import type { ReportTerm, StudentReport } from "./ReportCardData";

interface ReportPdfContext {
  schoolClass: RecordItem;
  term: ReportTerm;
  classAverage: number;
  classSize: number;
  schoolLogo: string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function ordinal(value: number): string {
  const remainder100 = value % 100;
  const suffix = remainder100 >= 11 && remainder100 <= 13
    ? "th"
    : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[value % 10] ?? "th";
  return `${value}${suffix}`;
}

function gradeFor(score: number): string {
  if (score >= 18) return "Excellent";
  if (score >= 16) return "Very Good";
  if (score >= 14) return "Good";
  if (score >= 12) return "Fair";
  if (score >= 10) return "Average";
  return "Poor";
}

export function renderReportCardHtml(
  report: StudentReport,
  context: ReportPdfContext,
  pageBreak = false,
  includeLogoDefinition = true,
): string {
  const { student, attendance } = report;
  const average = report.overallAverage;
  const pass = average >= 10;
  const sequenceKeys = context.term.id === "third"
    ? context.term.displayColumns
    : context.term.sequences;
  const sequenceHeaders = context.term.displayColumns.map((column) =>
    `<th>${escapeHtml(column)}</th>`,
  ).join("");
  const rows = report.subjectScores.map((subject) => {
    const scores = sequenceKeys.map((key) => {
      const score = subject.sequenceScores[key];
      return `<td>${score === null || score === undefined ? "—" : Number(score).toFixed(2)}</td>`;
    }).join("");
    return `<tr>
      <td class="subject">${escapeHtml(subject.name)}</td>
      ${scores}
      <td class="bold">${subject.average > 0 ? subject.average.toFixed(2) : "—"}</td>
      <td>${subject.coefficient}</td>
      <td class="bold">${subject.average > 0 ? subject.weightedTotal.toFixed(2) : "—"}</td>
      <td class="bold">${escapeHtml(subject.grade)}</td>
      <td>${escapeHtml(subject.remark)}</td>
      <td>${escapeHtml(subject.teacher)}</td>
    </tr>`;
  }).join("");
  const totalSequenceCells = sequenceKeys.map(() => "<td>—</td>").join("");
  const photoUrl = String(student.photoUrl ?? "");
  const portrait = /^https?:\/\//i.test(photoUrl)
    ? `<img src="${escapeHtml(photoUrl)}" alt="" />`
    : `<span>${escapeHtml(String(student.fullName ?? "M").trim().slice(0, 1).toUpperCase())}</span>`;
  const name = String(student.fullName ?? "Student");
  const classLabel = String(context.schoolClass.className ?? "—");
  const academicYear = String(context.schoolClass.acedemicYear ?? context.schoolClass.academicYear ?? "—");
  const matricule = String(student.matricule ?? student.admissionNumber ?? "Not assigned");
  const overallRemark = gradeFor(average);
  const classMasterRemark = average >= 16
    ? "Excellent performance. A role model to others."
    : average >= 14
      ? "Very good performance. Keep pushing."
      : average >= 12
        ? "Good performance. Can do better."
        : average >= 10
          ? "Average performance. Needs more effort."
          : "Needs serious improvement. Must work harder.";
  const principalRemark = average >= 16
    ? "Outstanding. A pride to the school."
    : average >= 14
      ? "Commendable effort. Continue to excel."
      : average >= 12
        ? "Satisfactory. Keep up the momentum."
        : average >= 10
          ? "Average. Room for improvement."
          : "Must take studies more seriously.";
  const termTitle = `${context.term.label} Report`;
  const breakStyle = pageBreak ? "page-break-after:always;break-after:page;" : "";
  const logoDefinition = includeLogoDefinition
    ? `<svg aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><symbol id="manfess-school-crest" viewBox="0 0 100 100"><image href="${escapeHtml(context.schoolLogo)}" width="100" height="100" preserveAspectRatio="xMidYMid meet" /></symbol></svg>`
    : "";

  return `${logoDefinition}<article class="report-card" style="${breakStyle}">
    <header class="school-header">
      <div class="country">République du Cameroun<br/><em>Paix — Travail — Patrie</em><br/>Ministère des Enseignements Secondaires</div>
      <div class="school-brand">
        <div class="school-logo" role="img" aria-label="MANFESS school crest"><svg viewBox="0 0 100 100"><use href="#manfess-school-crest" /></svg></div>
        <strong>MANDUM FAVOURED EVENING SECONDARY SCHOOL</strong>
        <small>MANFESS · “Education Is Light”</small>
        <small>Located at Belmon Bilingual High School, Bonaberi – Douala, Cameroon</small>
        <small>Tel. 682 55 35 03 / 652 049 492 / 677 517 606</small>
        <small>AUT. Nº: GEN-430/23/MINESEC/SG/DESG/SDSGEPESG/SSGEPES/27/SEPT/2023</small>
      </div>
      <div class="country right">Republic of Cameroon<br/><em>Peace — Work — Fatherland</em><br/>Ministry of Secondary Education</div>
    </header>

    <div class="term-banner">
      <strong>${escapeHtml(termTitle)}</strong>
      <span>ACADEMIC YEAR<br/><b>${escapeHtml(academicYear)}</b></span>
    </div>

    <section class="student">
      <div class="portrait">${portrait}</div>
      <div class="student-content">
        <div class="student-name">${escapeHtml(name)}</div>
        <div class="student-meta">
          <div><small>MATRICULE</small><b>${escapeHtml(matricule)}</b></div>
          <div><small>CLASS</small><b>${escapeHtml(classLabel)}</b></div>
          <div><small>DEPARTMENT</small><b>${escapeHtml(student.department ?? context.schoolClass.department ?? "—")}</b></div>
          <div><small>GENDER</small><b>${/^(m|male)$/i.test(String(student.gender ?? "")) ? "Male" : /^(f|female)$/i.test(String(student.gender ?? "")) ? "Female" : "—"}</b></div>
          <div><small>POSITION</small><b>${report.rank ? `${ordinal(report.rank)} / ${context.classSize}` : "—"}</b></div>
          <div><small>CLASS SIZE</small><b>${context.classSize} learners</b></div>
        </div>
      </div>
    </section>

    <table class="marks">
      <thead><tr>
        <th>Discipline / Subject</th>${sequenceHeaders}
        <th>Avg</th><th>Coef</th><th>Total</th><th>Grade</th><th>Remark</th><th>Teacher</th>
      </tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr>
        <td class="bold">TOTAL</td>${totalSequenceCells}
        <td>—</td><td>${report.totalCoefficient}</td>
        <td>${report.totalWeighted > 0 ? report.totalWeighted.toFixed(2) : "—"}</td>
        <td colspan="3"></td>
      </tr></tfoot>
    </table>

    <section class="summary">
      <div><small>AVERAGE / 20</small><b>${average.toFixed(2)}</b></div>
      <div><small>CLASS AVERAGE</small><b>${context.classAverage.toFixed(2)}</b></div>
      <div><small>POSITION</small><b>${report.rank ? `${ordinal(report.rank)} / ${context.classSize}` : "—"}</b></div>
      <div><small>REMARK</small><b>${overallRemark}</b></div>
      <div><small>DECISION</small><b>${pass ? "Passed" : "Failed"}</b></div>
    </section>

    <section class="attendance">
      <strong>ATTENDANCE · ${escapeHtml(context.term.label)}</strong>
      <div class="attendance-grid">
        <span><b>Present</b>${String(attendance.present ?? 0)} days</span>
        <span><b>Absent</b>${String(attendance.absent ?? 0)} days</span>
        <span><b>Late</b>${String(attendance.late ?? 0)} days</span>
        <span><b>Excused</b>${String(attendance.excused ?? 0)} days</span>
        <span><b>Attendance rate</b>${String(attendance.attendanceRate ?? 0)}%</span>
      </div>
      <small>${String(attendance.schoolDays ?? 0)} recorded school days · ${String(attendance.sessions ?? 0)} attendance sessions</small>
    </section>

    <section class="remarks">
      <div><small>CLASS MASTER'S REMARK</small><p>${classMasterRemark}</p></div>
      <div><small>PRINCIPAL'S REMARK</small><p>${principalRemark}</p></div>
    </section>
    <section class="signatures">
      <div>Class Master</div><div>Principal</div><div>Parent / Guardian</div>
    </section>
    <footer>
      <span>Issued by MANFESS · ${escapeHtml(new Date().toLocaleDateString())}</span>
      <span>VERIF#${escapeHtml(recordIdForVerification(student).toUpperCase())}-${escapeHtml(context.term.id.toUpperCase())}</span>
    </footer>
  </article>
  <style>
    @page { size: A4 portrait; margin: 8mm; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #fff; color: #183328; font: 9px Arial, sans-serif; }
    .report-card { width: 100%; min-height: 270mm; padding: 8px; border: 1px solid #BFE0CA; border-top: 6px solid #15803D; background: #fff; ${breakStyle} }
    .school-header { display:grid; grid-template-columns:1fr 2fr 1fr; align-items:center; gap:8px; text-align:center; padding:8px 4px; border-bottom:2px solid #d2ad4b; }
    .country { color:#15803D; text-align:left; text-transform:uppercase; font-weight:bold; font-size:7px; line-height:1.6; }
    .country em { color:#6b756d; text-transform:none; }
    .country.right { text-align:right; }
    .school-brand { display:flex; flex-direction:column; align-items:center; gap:3px; color:#15803D; }
    .school-brand strong { font-size:10px; }
    .school-brand small { color:#222; font-size:6px; }
    .school-logo { width:42px; height:42px; overflow:hidden; border:1px solid #d2ad4b; border-radius:50%; background:#fff; }
    .school-logo svg { display:block; width:100%; height:100%; }
    .term-banner { display:flex; justify-content:space-between; align-items:center; margin:9px 0; padding:7px; border-left:4px solid #15803D; background:#E8F5EC; color:#15803D; text-transform:uppercase; }
    .term-banner strong { font-size:14px; }
    .term-banner span { text-align:right; color:#52665a; font-size:7px; font-weight:bold; }
    .term-banner b { color:#183328; font-size:10px; }
    .student { display:flex; gap:9px; margin-bottom:10px; padding:8px; border:1px solid #BFE0CA; border-radius:6px; }
    .portrait { width:72px; height:88px; flex-shrink:0; display:grid; place-items:center; overflow:hidden; border:2px solid #d2ad4b; background:#E8F5EC; color:#15803D; font-size:28px; font-weight:bold; }
    .portrait img { width:100%; height:100%; object-fit:cover; }
    .student-content { flex:1; min-width:0; }
    .student-name { margin-bottom:7px; padding-bottom:5px; border-bottom:1px solid #E4EEE7; color:#15803D; font-size:15px; font-weight:bold; }
    .student-meta { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:5px; }
    .student-meta div { padding:4px; background:#F6F9F7; }
    .student-meta small,.summary small,.remarks small { display:block; color:#718076; font-size:6px; font-weight:bold; letter-spacing:.04em; }
    .student-meta b { display:block; margin-top:2px; color:#183328; font-size:8px; }
    table { width:100%; margin:0 0 10px; border-collapse:collapse; color:#111; font-size:7px; }
    th,td { padding:4px 3px; border:1px solid #111; text-align:center; overflow-wrap:anywhere; }
    th { background:#15803D; color:white; font-size:7px; }
    td.subject { text-align:left; font-weight:bold; }
    .bold { font-weight:bold; }
    tfoot { background:#f2f2f2; }
    .summary { display:grid; grid-template-columns:repeat(5,1fr); gap:5px; margin-bottom:8px; }
    .summary div { padding:6px; border:1px solid #333; border-radius:5px; }
    .summary b { display:block; margin-top:3px; color:#111; font-size:11px; }
    .attendance { margin-bottom:9px; padding:7px; border:1px solid #BFE0CA; background:#F2F9F4; }
    .attendance strong { display:block; margin-bottom:5px; color:#15803D; font-size:7px; }
    .attendance-grid { display:grid; grid-template-columns:repeat(5,1fr); gap:5px; }
    .attendance-grid b { display:block; margin-bottom:3px; }
    .attendance>small { display:block; margin-top:4px; color:#718076; font-size:6px; }
    .remarks { display:grid; grid-template-columns:1fr 1fr; gap:7px; margin-bottom:13px; }
    .remarks div { padding:7px; border:1px solid #333; border-radius:5px; }
    .remarks p { margin:5px 0 0; color:#111; font-weight:bold; font-style:italic; }
    .signatures { display:grid; grid-template-columns:repeat(3,1fr); gap:15px; margin:15px 0; text-align:center; }
    .signatures div { padding-top:26px; border-top:1px dashed #111; font-weight:bold; }
    footer { display:flex; justify-content:space-between; gap:8px; padding-top:6px; border-top:1px solid #111; color:#111; font-size:7px; font-weight:bold; }
    @media print { .report-card { break-after:page; page-break-after:always; } .report-card:last-of-type { break-after:auto; page-break-after:auto; } }
  </style>`;
}

function recordIdForVerification(student: RecordItem): string {
  return String(student._id ?? student.id ?? "");
}

export function renderReportCardsHtml(
  reports: StudentReport[],
  context: ReportPdfContext,
): string {
  const cards = reports.map((report, index) =>
    renderReportCardHtml(report, context, index < reports.length - 1, index === 0),
  ).join("\n");
  const title = reports.length === 1
    ? `${String(reports[0].student.fullName ?? "Student")} · ${context.term.label} Report`
    : `${String(context.schoolClass.className ?? "Class")} · ${context.term.label} Report Cards`;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${escapeHtml(title)}</title></head><body>${cards}</body></html>`;
}
