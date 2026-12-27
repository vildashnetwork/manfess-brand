import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Print from "expo-print";
import {
  ActionButton,
  ChoiceChips,
  EmptyState,
  ErrorBanner,
  InfoCard,
  Loading,
  PageShell,
  entityName,
  errorMessage,
  itemId,
  recordId,
  useRecords,
  type RecordItem,
} from "./PortalUi";
import { getSchoolLogoDataUri } from "../components/SchoolLogo";
import { downloadReportPdf } from "./ReportCardDownload";

const SEQUENCES = ["1st seq", "2nd seq", "3rd seq", "4th seq", "5th seq", "6th seq"] as const;
const SCHOOL_NAME = "MANDUM FAVOURED EVENING SECONDARY SCHOOL (MANFESS)";
const GREEN = "#15803D";
const DARK_GREEN = "#14532D";

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? "").replace(/\r?\n/g, " ").trim();
  const safe = /^[\t ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function classLabel(schoolClass: RecordItem): string {
  return [schoolClass.className ?? schoolClass.name, schoolClass.department]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}

function academicYearOf(schoolClass?: RecordItem): string {
  return String(schoolClass?.acedemicYear ?? schoolClass?.academicYear ?? "");
}

function studentGender(student: RecordItem): string {
  const gender = String(student.gender ?? "").toLowerCase();
  return gender === "male" ? "M" : gender === "female" ? "F" : "";
}

function sequenceScore(
  marks: RecordItem[],
  studentId: string,
  subjectId: string,
  sequence: string,
  academicYear: string,
): number | null {
  const mark = marks.find((entry) =>
    itemId(entry.studentId) === studentId &&
    itemId(entry.subjectId) === subjectId &&
    String(entry.sequence ?? "") === sequence &&
    (!academicYear ||
      !(entry.academicYear || entry.academicyear) ||
      String(entry.academicYear || entry.academicyear) === academicYear),
  );
  const score = Number(mark?.score ?? mark?.marksObtained);
  return mark && Number.isFinite(score) ? score : null;
}

export function ClassListsScreen() {
  const classes = useRecords("/classes");
  const subjects = useRecords("/subjects");
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [exporting, setExporting] = useState<"pdf" | "csv" | "print" | "">("");
  const [exportError, setExportError] = useState("");
  const [exportMessage, setExportMessage] = useState("");

  useEffect(() => {
    if (!classId && classes.items.length) setClassId(recordId(classes.items[0]));
  }, [classId, classes.items]);

  const selectedClass = classes.items.find((item) => recordId(item) === classId);
  const academicYear = academicYearOf(selectedClass);
  const students = useRecords(classId ? `/students/class/${encodeURIComponent(classId)}` : "");
  const marks = useRecords(
    classId
      ? `/marks?classId=${encodeURIComponent(classId)}${academicYear ? `&academicYear=${encodeURIComponent(academicYear)}` : ""}`
      : "",
  );

  const classSubjects = useMemo(() => {
    const markedSubjectIds = new Set(marks.items.map((mark) => itemId(mark.subjectId)).filter(Boolean));
    const available = subjects.items.filter((subject) => {
      const subjectClassIds = Array.isArray(subject.classIds)
        ? subject.classIds.map(itemId)
        : [];
      return subjectClassIds.includes(classId) ||
        itemId(subject.classId) === classId ||
        markedSubjectIds.has(recordId(subject));
    });
    const knownIds = new Set(available.map(recordId));
    const markedSubjects = marks.items.flatMap((mark) => {
      const id = itemId(mark.subjectId);
      if (!id || knownIds.has(id)) return [];
      const populatedSubject = mark.subjectId && typeof mark.subjectId === "object"
        ? mark.subjectId as RecordItem
        : {};
      knownIds.add(id);
      return [{
        _id: id,
        id,
        name: String(populatedSubject.name ?? mark.subjectName ?? `Subject ${id.slice(-6)}`),
        code: String(populatedSubject.code ?? ""),
      }];
    });
    return [...available, ...markedSubjects];
  }, [classId, marks.items, subjects.items]);

  useEffect(() => {
    if (!classSubjects.some((subject) => recordId(subject) === subjectId)) {
      setSubjectId(classSubjects.length ? recordId(classSubjects[0]) : "");
    }
  }, [classSubjects, subjectId]);

  const selectedSubject = classSubjects.find((item) => recordId(item) === subjectId);
  const classStudents = useMemo(
    () => students.items
      .filter((student) => !student.classId || itemId(student.classId) === classId)
      .sort((first, second) => entityName(first).localeCompare(entityName(second))),
    [classId, students.items],
  );
  const boys = classStudents.filter((student) => String(student.gender ?? "").toLowerCase() === "male").length;
  const girls = classStudents.filter((student) => String(student.gender ?? "").toLowerCase() === "female").length;
  const busy = classes.loading || subjects.loading || students.loading || marks.loading;
  const loadError = classes.error || subjects.error || students.error || marks.error;
  const fileBase = `${classLabel(selectedClass ?? {}).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "class"}-annual-class-list`;

  const refresh = () => {
    classes.refresh();
    subjects.refresh();
    students.refresh();
    marks.refresh();
  };

  const makePdfHtml = async () => {
    if (!selectedClass) throw new Error("Choose a class before preparing the class list.");
    const crest = await getSchoolLogoDataUri();
    const rows = classStudents.map((student, index) => `
      <tr style="background:${index % 2 ? "#F6FBF7" : "#FFFFFF"}">
        <td>${index + 1}</td>
        <td>${escapeHtml(student.matricule ?? student.admissionNumber ?? "")}</td>
        <td class="name">${escapeHtml(entityName(student))}</td>
        <td>${studentGender(student)}</td>
        ${SEQUENCES.map((sequence) => {
          const score = sequenceScore(marks.items, recordId(student), subjectId, sequence, academicYear);
          return `<td class="score">${score == null ? "" : escapeHtml(score)}</td>`;
        }).join("")}
      </tr>`).join("");

    return `<!doctype html>
      <html><head><meta charset="utf-8"/><style>
        @page { size: A4 landscape; margin: 9mm; }
        * { box-sizing: border-box; }
        body { font-family: Arial, sans-serif; color: #183328; margin: 0; }
        .header { display: grid; grid-template-columns: 1fr auto 1fr; gap: 12px; align-items: center; padding: 8px 0; border-bottom: 3px solid #d2ad4b; text-align: center; }
        .country { color: ${GREEN}; font-size: 8px; font-weight: 700; line-height: 1.5; text-transform: uppercase; }
        .crest { width: 44px; height: 44px; object-fit: contain; border: 2px solid #d2ad4b; border-radius: 50%; }
        .school { max-width: 250px; color: ${GREEN}; font-size: 10px; font-weight: 900; line-height: 1.25; }
        .title { display: flex; justify-content: space-between; align-items: center; margin: 10px 0 7px; padding: 8px 12px; border-left: 5px solid ${GREEN}; background: #E8F5EC; }
        .title strong { color: ${GREEN}; font-size: 15px; text-transform: uppercase; }
        .year { color: #52665a; font-size: 9px; font-weight: 700; text-align: right; }
        .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px 16px; margin: 0 0 8px; font-size: 10px; }
        .meta b { color: #718076; font-size: 8px; }
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th, td { border: 1px solid ${DARK_GREEN}; padding: 4px; height: 24px; font-size: 9px; text-align: center; }
        th { height: 34px; color: #fff; background: ${GREEN}; font-size: 8px; }
        td.name { text-align: left; font-weight: 700; }
        td.score { font-weight: 700; }
        .signatures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 18px; text-align: center; font-size: 9px; }
        .signature { height: 22px; border-bottom: 1px dashed #000; }
        .foot { margin-top: 8px; border-top: 1px solid ${DARK_GREEN}; padding-top: 5px; font-size: 8px; font-weight: 700; }
      </style></head><body>
        <div class="header">
          <div class="country">République du Cameroun<br/>Paix — Travail — Patrie<br/>Ministère des Enseignements Secondaires</div>
          <div><img class="crest" src="${crest}" alt="MANFESS crest"/><div class="school">${SCHOOL_NAME}</div></div>
          <div class="country">Republic of Cameroon<br/>Peace — Work — Fatherland<br/>Ministry of Secondary Education</div>
        </div>
        <div class="title"><strong>Annual Class List</strong><div class="year">ACADEMIC YEAR<br/>${escapeHtml(academicYear || "—")}</div></div>
        <div class="meta">
          <div><b>CLASS</b><br/>${escapeHtml(classLabel(selectedClass))}</div>
          <div><b>SUBJECT</b><br/>${escapeHtml(entityName(selectedSubject ?? {}))}</div>
          <div><b>ENROLLED STUDENTS</b><br/>${classStudents.length}</div>
        </div>
        <table><colgroup>
          <col style="width:4%"/><col style="width:14%"/><col style="width:29%"/><col style="width:5%"/>
          ${SEQUENCES.map(() => '<col style="width:8%"/>').join("")}
        </colgroup><thead><tr>
          <th>N°</th><th>Matricule</th><th>Full name</th><th>Sex</th>
          ${SEQUENCES.map((sequence) => `<th>${sequence}<br/>/20</th>`).join("")}
        </tr></thead><tbody>${rows}</tbody></table>
        <div class="signatures">
          <div><div class="signature"></div>Subject Teacher</div>
          <div><div class="signature"></div>Class Master</div>
          <div><div class="signature"></div>Principal</div>
        </div>
        <div class="foot">MANFESS · ${escapeHtml(classLabel(selectedClass))} · Printed ${new Date().toLocaleDateString()}</div>
      </body></html>`;
  };

  const downloadPdf = async () => {
    setExporting("pdf");
    setExportError("");
    setExportMessage("");
    try {
      const html = await makePdfHtml();
      const result = await downloadReportPdf({
        html,
        title: `${fileBase}.pdf`,
      });
      setExportMessage(result === "saved" ? "Class list PDF saved." : result === "cancelled" ? "PDF save cancelled." : "PDF ready to share or print.");
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting("");
    }
  };

  const printList = async () => {
    setExporting("print");
    setExportError("");
    setExportMessage("");
    try {
      await Print.printAsync({ html: await makePdfHtml() });
      setExportMessage("Class list sent to the print dialog.");
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting("");
    }
  };

  const exportCsv = async () => {
    setExporting("csv");
    setExportError("");
    setExportMessage("");
    try {
      if (!selectedClass) throw new Error("Choose a class before exporting.");
      const rows: unknown[][] = [
        ["School", SCHOOL_NAME],
        ["Class", classLabel(selectedClass)],
        ["Academic year", academicYear],
        ["Subject", entityName(selectedSubject ?? {})],
        [],
        ["N°", "Matricule", "Full Name", "Sex", ...SEQUENCES.map((sequence) => `${sequence} /20`)],
        ...classStudents.map((student, index) => [
          index + 1,
          student.matricule ?? student.admissionNumber ?? "",
          entityName(student),
          studentGender(student),
          ...SEQUENCES.map((sequence) => sequenceScore(marks.items, recordId(student), subjectId, sequence, academicYear) ?? ""),
        ]),
      ];
      const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(",")).join("\r\n")}`;
      const filename = `${fileBase}.csv`;

      if (Platform.OS === "web") {
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      } else if (Platform.OS === "android") {
        const directory = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!directory.granted) {
          setExportMessage("CSV save cancelled.");
          return;
        }
        const destination = await FileSystem.StorageAccessFramework.createFileAsync(
          directory.directoryUri,
          filename,
          "text/csv",
        );
        await FileSystem.StorageAccessFramework.writeAsStringAsync(destination, csv, {
          encoding: FileSystem.EncodingType.UTF8,
        });
      } else {
        const cacheDirectory = FileSystem.cacheDirectory;
        if (!cacheDirectory) throw new Error("A temporary folder is unavailable for the CSV export.");
        const uri = `${cacheDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 });
        if (!await Sharing.isAvailableAsync()) throw new Error("Sharing is not available on this device to save the CSV.");
        await Sharing.shareAsync(uri, { mimeType: "text/csv", dialogTitle: "MANFESS annual class list" });
      }
      setExportMessage(`Annual class list exported for ${classStudents.length} students.`);
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting("");
    }
  };

  const retry = () => {
    classes.refresh();
    subjects.refresh();
    students.refresh();
    marks.refresh();
  };

  const canExport = Boolean(selectedClass) && !busy;

  return (
    <PageShell
      title="Class list"
      subtitle="Annual class register with all six sequences and recorded subject marks."
    >
      <ChoiceChips label="CLASS" items={classes.items} selected={classId} onSelect={setClassId} />
      <ChoiceChips
        label="SUBJECT · SEQUENCE MARKS"
        items={classSubjects}
        selected={subjectId}
        onSelect={setSubjectId}
      />
      <ErrorBanner message={loadError} onRetry={retry} />
      <ErrorBanner message={exportError} />
      {exportMessage ? <Text style={ui.exportMessage}>{exportMessage}</Text> : null}

      <View style={ui.actionRow}>
        <ActionButton
          title={exporting === "pdf" ? "Preparing PDF…" : "Download PDF"}
          disabled={!canExport || Boolean(exporting)}
          onPress={() => void downloadPdf()}
        />
        <ActionButton
          title={exporting === "csv" ? "Exporting…" : "CSV"}
          quiet
          disabled={!canExport || Boolean(exporting)}
          onPress={() => void exportCsv()}
        />
        <ActionButton
          title={exporting === "print" ? "Opening…" : "Print"}
          quiet
          disabled={!canExport || Boolean(exporting)}
          onPress={() => void printList()}
        />
      </View>

      {busy ? <Loading label="Loading class list and sequence marks…" /> : selectedClass ? (
        <>
          <View style={ui.metrics}>
            <Metric label="Students" value={classStudents.length} />
            <Metric label="Boys" value={boys} />
            <Metric label="Girls" value={girls} />
          </View>

          <InfoCard style={ui.previewCard}>
            <View style={ui.previewHeading}>
              <View style={ui.headingCopy}>
                <Text style={ui.previewTitle}>Annual class list preview</Text>
                <Text style={ui.subtitle}>
                  {classLabel(selectedClass)} · {entityName(selectedSubject ?? {})} · {academicYear || "Academic year not set"}
                </Text>
              </View>
              <Text style={ui.totalBadge}>{classStudents.length} students</Text>
            </View>
            {classStudents.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View>
                  <View style={ui.tableHeader}>
                    <TableCell width={46} header>N°</TableCell>
                    <TableCell width={110} header>Matricule</TableCell>
                    <TableCell width={190} header align="left">Full name</TableCell>
                    <TableCell width={50} header>Sex</TableCell>
                    {SEQUENCES.map((sequence) => (
                      <TableCell key={sequence} width={78} header>{sequence}</TableCell>
                    ))}
                  </View>
                  {classStudents.map((student, index) => (
                    <View key={recordId(student) || index} style={[ui.tableRow, index % 2 === 1 && ui.tableRowAlt]}>
                      <TableCell width={46}>{index + 1}</TableCell>
                      <TableCell width={110}>{String(student.matricule ?? student.admissionNumber ?? "—")}</TableCell>
                      <TableCell width={190} align="left">{entityName(student)}</TableCell>
                      <TableCell width={50}>{studentGender(student)}</TableCell>
                      {SEQUENCES.map((sequence) => {
                        const score = sequenceScore(marks.items, recordId(student), subjectId, sequence, academicYear);
                        return (
                          <TableCell key={sequence} width={78} emphasis>
                            {score == null ? "—" : String(score)}
                          </TableCell>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </ScrollView>
            ) : (
              <EmptyState label="No students in this class yet. You can still export a blank annual register." />
            )}
            <Text style={ui.tableHint}>
              Only saved marks for the selected subject and academic year appear in the sequence columns.
            </Text>
          </InfoCard>
        </>
      ) : (
        <EmptyState label="Select a class to load its annual register." />
      )}
    </PageShell>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <View style={ui.metric}>
      <Text style={ui.metricLabel}>{label}</Text>
      <Text style={ui.metricValue}>{value}</Text>
    </View>
  );
}

function TableCell({
  width,
  children,
  header = false,
  align = "center",
  emphasis = false,
}: {
  width: number;
  children: string | number;
  header?: boolean;
  align?: "left" | "center";
  emphasis?: boolean;
}) {
  return (
    <View style={[ui.tableCell, { width }, header && ui.tableCellHeader]}>
      <Text
        numberOfLines={2}
        style={[
          ui.cellText,
          header && ui.headerText,
          emphasis && ui.scoreText,
          align === "left" && ui.nameCellText,
        ]}
      >
        {children}
      </Text>
    </View>
  );
}

const ui = StyleSheet.create({
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  exportMessage: { color: DARK_GREEN, fontSize: 12, fontWeight: "700" },
  metrics: { flexDirection: "row", gap: 10 },
  metric: { flex: 1, minWidth: 80, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: "#E1E9E2", backgroundColor: "#FFFFFF" },
  metricLabel: { color: "#68756B", fontSize: 11 },
  metricValue: { color: DARK_GREEN, fontSize: 24, fontWeight: "900", marginTop: 5 },
  previewCard: { overflow: "hidden" },
  previewHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 4 },
  headingCopy: { flex: 1, minWidth: 0 },
  previewTitle: { color: DARK_GREEN, fontSize: 16, fontWeight: "900" },
  subtitle: { color: "#68756B", fontSize: 11, marginTop: 4 },
  totalBadge: { color: DARK_GREEN, backgroundColor: "#E8F5EC", overflow: "hidden", borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6, fontSize: 10, fontWeight: "800" },
  tableHeader: { flexDirection: "row", backgroundColor: GREEN },
  tableRow: { flexDirection: "row", backgroundColor: "#FFFFFF" },
  tableRowAlt: { backgroundColor: "#F6FBF7" },
  tableCell: { minHeight: 42, justifyContent: "center", paddingHorizontal: 6, paddingVertical: 5, borderWidth: StyleSheet.hairlineWidth, borderColor: "#BFE0CA" },
  tableCellHeader: { minHeight: 48, backgroundColor: GREEN, borderColor: "#2C8B50" },
  cellText: { color: "#183328", fontSize: 10, textAlign: "center" },
  headerText: { color: "#FFFFFF", fontWeight: "800", fontSize: 9 },
  nameCellText: { textAlign: "left", fontWeight: "700" },
  scoreText: { fontWeight: "900", color: DARK_GREEN },
  tableHint: { color: "#68756B", fontSize: 10, lineHeight: 15, marginTop: 10 },
});
