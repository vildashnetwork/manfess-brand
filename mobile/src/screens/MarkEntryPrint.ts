export interface MarksheetPrintData {
  className: string;
  department: string;
  subjectName: string;
  academicYear: string;
  termName: string;
  sequenceLabels: [string, string];
  students: {
    fullName: string;
    matricule: string;
    firstScore: string;
    secondScore: string;
  }[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function createMarksheetHtml(data: MarksheetPrintData): string {
  const title = `MANFESS Marksheet · ${data.termName} · ${data.className}`;
  const rows = data.students.map((student, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>${escapeHtml(student.matricule)}</td>
      <td>${escapeHtml(student.fullName)}</td>
      <td>${escapeHtml(student.firstScore || "—")}</td>
      <td>${escapeHtml(student.secondScore || "—")}</td>
    </tr>
  `).join("");

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <style>
      @page { size: A4 landscape; margin: 12mm; }
      * { box-sizing: border-box; }
      body { margin: 0; color: #183328; font-family: Arial, sans-serif; }
      table { width: 100%; border-collapse: collapse; }
      thead { display: table-header-group; }
      tr { page-break-inside: avoid; }
      .document-head { padding: 0 0 12px; border: 0; background: #fff; text-align: left; }
      .school-name { color: #0f7a35; font-size: 12px; font-weight: 800; letter-spacing: 1px; }
      h1 { margin: 5px 0 3px; font-size: 21px; }
      .term { color: #0f7a35; font-size: 13px; font-weight: 700; }
      .metadata { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 12px; }
      .metadata div { padding: 7px 9px; border: 1px solid #bfe0ca; background: #f6fbf7; }
      .metadata strong { display: block; color: #718076; font-size: 8px; letter-spacing: .7px; text-transform: uppercase; }
      .metadata span { display: block; margin-top: 3px; font-size: 11px; font-weight: 700; }
      th, td { padding: 6px 8px; border: 1px solid #14532d; font-size: 10px; }
      thead .columns th { color: #fff; background: #15803d; text-align: left; }
      tbody tr:nth-child(even) { background: #f6fbf7; }
      tbody td:first-child, tbody td:nth-child(4), tbody td:nth-child(5) { text-align: center; }
      .footer { padding-top: 8px; color: #52665a; font-size: 9px; text-align: right; }
    </style>
  </head>
  <body>
    <table>
      <thead>
        <tr><th class="document-head" colspan="5">
          <div class="school-name">MANDUM FAVOURED EVENING SECONDARY SCHOOL · MANFESS</div>
          <h1>MARK ENTRY SHEET</h1>
          <div class="term">${escapeHtml(data.termName)} · ${escapeHtml(data.sequenceLabels[0])} &amp; ${escapeHtml(data.sequenceLabels[1])}</div>
          <div class="metadata">
            <div><strong>Class</strong><span>${escapeHtml(data.className)}</span></div>
            <div><strong>Department</strong><span>${escapeHtml(data.department)}</span></div>
            <div><strong>Subject</strong><span>${escapeHtml(data.subjectName)}</span></div>
            <div><strong>Term type</strong><span>${escapeHtml(data.termName)}</span></div>
            <div><strong>Academic year</strong><span>${escapeHtml(data.academicYear)}</span></div>
            <div><strong>Students</strong><span>${data.students.length}</span></div>
          </div>
        </th></tr>
        <tr class="columns">
          <th>No.</th><th>Matricule</th><th>Student name</th>
          <th>${escapeHtml(data.sequenceLabels[0])} /20</th>
          <th>${escapeHtml(data.sequenceLabels[1])} /20</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="footer">MANFESS · ${new Date().toLocaleDateString()}</div>
  </body>
</html>`;
}
