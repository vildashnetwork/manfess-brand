import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import type { ComponentProps } from "react";
import { MaterialCommunityIcons } from "@expo/vector-icons";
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

type TermId = "first" | "second" | "third" | "annual";

interface TermOption {
  id: TermId;
  label: string;
  sequences: string[];
}

interface StudentPerformance {
  student: RecordItem;
  overallAverage: number;
  totalWeighted: number;
  totalCoefficient: number;
  grade: string;
  remark: string;
  status: "Promoted" | "Repeat";
  rank: number;
}

const TERMS: TermOption[] = [
  { id: "first", label: "First Term", sequences: ["1st seq", "2nd seq"] },
  { id: "second", label: "Second Term", sequences: ["3rd seq", "4th seq"] },
  { id: "third", label: "Third Term", sequences: ["5th seq", "6th seq"] },
  { id: "annual", label: "Annual", sequences: ["1st seq", "2nd seq", "3rd seq", "4th seq", "5th seq", "6th seq"] },
];

const COLORS = {
  ink: "#17231B",
  muted: "#68756B",
  line: "#E1E9E2",
  white: "#FFFFFF",
  green: "#15803D",
  darkGreen: "#14532D",
  greenSoft: "#E8F5EC",
  red: "#B42318",
  redSoft: "#FEF3F2",
  blue: "#2563EB",
  blueSoft: "#EFF6FF",
  gold: "#D5AF52",
};

function gradeFor(score: number): { grade: string; remark: string } {
  if (score >= 18) return { grade: "A", remark: "Excellent" };
  if (score >= 16) return { grade: "B", remark: "Very Good" };
  if (score >= 14) return { grade: "C", remark: "Good" };
  if (score >= 12) return { grade: "D", remark: "Fair" };
  if (score >= 10) return { grade: "E", remark: "Average" };
  return { grade: "F", remark: "Poor" };
}

function ordinal(value: number): string {
  const suffixes = ["th", "st", "nd", "rd"];
  const remainder = value % 100;
  return `${value}${suffixes[(remainder - 20) % 10] || suffixes[remainder] || suffixes[0]}`;
}

function numberValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);
}

function classLabel(schoolClass?: RecordItem): string {
  return [schoolClass?.className ?? schoolClass?.name, schoolClass?.department]
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .join(" ");
}

export function PromotionScreen() {
  const classes = useRecords("/classes");
  const subjects = useRecords("/subjects");
  const teachers = useRecords("/users");
  const [classId, setClassId] = useState("");
  const [selectedAcademicYear, setSelectedAcademicYear] = useState("");
  const [selectedTerm, setSelectedTerm] = useState<TermId>("annual");
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [exportError, setExportError] = useState("");
  const initialized = useRef(false);
  const { width } = useWindowDimensions();
  const isWide = width >= 760;

  useEffect(() => {
    if (initialized.current || classes.loading || !classes.items.length) return;
    initialized.current = true;
    const firstClass = classes.items[0];
    setClassId(recordId(firstClass));
    setSelectedAcademicYear(String(firstClass.acedemicYear ?? firstClass.academicYear ?? ""));
  }, [classes.items, classes.loading]);

  const academicYears = useMemo(() => [...new Set(classes.items
    .map((schoolClass) => String(schoolClass.acedemicYear ?? schoolClass.academicYear ?? ""))
    .filter(Boolean))].sort(), [classes.items]);
  const filteredClasses = useMemo(
    () => selectedAcademicYear
      ? classes.items.filter((schoolClass) =>
        String(schoolClass.acedemicYear ?? schoolClass.academicYear ?? "") === selectedAcademicYear)
      : classes.items,
    [classes.items, selectedAcademicYear],
  );
  const selectedClass = classes.items.find((schoolClass) => recordId(schoolClass) === classId);
  const classAcademicYear = String(selectedClass?.acedemicYear ?? selectedClass?.academicYear ?? "");
  const marksAcademicYear = selectedAcademicYear || classAcademicYear;
  const students = useRecords(classId ? `/students/class/${encodeURIComponent(classId)}` : "");
  const marks = useRecords(
    classId
      ? `/marks?classId=${encodeURIComponent(classId)}${marksAcademicYear ? `&academicYear=${encodeURIComponent(marksAcademicYear)}` : ""}`
      : "",
  );

  const classSubjects = useMemo(
    () => subjects.items.filter((subject) =>
      Array.isArray(subject.classIds) && subject.classIds.some((id) => itemId(id) === classId),
    ),
    [classId, subjects.items],
  );
  const classStudents = useMemo(
    () => students.items.filter((student) => itemId(student.classId) === classId),
    [classId, students.items],
  );
  const term = TERMS.find((option) => option.id === selectedTerm) ?? TERMS[0];
  const classMaster = selectedClass
    ? teachers.items.find((teacher) => recordId(teacher) === itemId(selectedClass.classMasterId))
    : undefined;
  const classMasterName = !selectedClass
    ? "Not Assigned"
    : String(classMaster?.name ?? classMaster?.fullName ?? selectedClass.classMasterName ?? selectedClass.classMasterId ?? "Not Assigned");

  const studentStats = useMemo<StudentPerformance[]>(() => classStudents.map((student) => {
    const studentId = recordId(student);
    let totalWeighted = 0;
    let totalCoefficient = 0;
    for (const subject of classSubjects) {
      const subjectMarks = marks.items.filter((mark) =>
        itemId(mark.studentId) === studentId &&
        itemId(mark.subjectId) === recordId(subject) &&
        term.sequences.includes(String(mark.sequence ?? "")),
      );
      const scores = subjectMarks
        .map((mark) => numberValue(mark.score ?? mark.marksObtained))
        .filter(Number.isFinite);
      const average = scores.length
        ? scores.reduce((sum, score) => sum + score, 0) / scores.length
        : 0;
      const coefficient = numberValue(subject.coefficient);
      if (average > 0) {
        totalWeighted += average * coefficient;
        totalCoefficient += coefficient;
      }
    }
    const overallAverage = totalCoefficient > 0 ? totalWeighted / totalCoefficient : 0;
    const grade = gradeFor(overallAverage);
    return {
      student,
      overallAverage,
      totalWeighted,
      totalCoefficient,
      grade: grade.grade,
      remark: grade.remark,
      status: overallAverage >= 10 ? "Promoted" : "Repeat",
      rank: 0,
    };
  }), [classStudents, classSubjects, marks.items, term]);

  const classStats = useMemo(() => {
    const sorted = [...studentStats].sort((first, second) => second.overallAverage - first.overallAverage);
    const ranked = sorted.map((student, index) => ({ ...student, rank: index + 1 }));
    const total = studentStats.length;
    const passed = studentStats.filter((student) => student.overallAverage >= 10).length;
    const averages = studentStats.map((student) => student.overallAverage);
    const males = studentStats.filter((student) => String(student.student.gender ?? "").toLowerCase() === "male").length;
    const females = studentStats.filter((student) => String(student.student.gender ?? "").toLowerCase() === "female").length;
    return {
      total,
      passed,
      failed: total - passed,
      average: total ? averages.reduce((sum, value) => sum + value, 0) / total : 0,
      highest: total ? Math.max(...averages) : 0,
      lowest: total ? Math.min(...averages) : 0,
      males,
      females,
      passRate: total ? (passed / total) * 100 : 0,
      ranked,
      top3: ranked.slice(0, 3),
      bottom3: ranked.slice(-3).reverse(),
    };
  }, [studentStats]);

  const busy = classes.loading || subjects.loading || teachers.loading ||
    Boolean(classId && (students.loading || marks.loading));
  const screenError = classes.error || subjects.error || teachers.error || students.error || marks.error;
  const yearOptions: RecordItem[] = [
    { id: "all", name: "All Academic Years" },
    ...academicYears.map((year) => ({ id: year, name: year })),
  ];
  const refresh = () => {
    classes.refresh();
    subjects.refresh();
    teachers.refresh();
    students.refresh();
    marks.refresh();
  };

  const exportPdf = async () => {
    if (!selectedClass || !studentStats.length) return;
    setGeneratingPdf(true);
    setExportError("");
    try {
      const logo = await getSchoolLogoDataUri();
      const rows = classStats.ranked.map((entry) => `
        <tr>
          <td>${ordinal(entry.rank)}</td>
          <td>${escapeHtml(entityName(entry.student))}</td>
          <td>${String(entry.student.gender ?? "").toLowerCase() === "male" ? "M" : "F"}</td>
          <td>${entry.overallAverage.toFixed(2)}</td>
          <td>${entry.grade}</td>
          <td>${entry.status}</td>
        </tr>`).join("");
      const html = `<!doctype html><html><head><meta charset="utf-8"/><style>
        @page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#17231b}
        header{display:flex;align-items:center;justify-content:center;gap:14px;border-bottom:3px solid #d5af52;padding-bottom:12px}
        header img{width:54px;height:54px;object-fit:contain}h1{font-size:19px;margin:0;color:#14532d}
        .sub{color:#68756b;font-size:11px;margin-top:5px}.class{margin:16px 0;text-align:center}
        .stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0}
        .stat{border:1px solid #e1e9e2;border-radius:8px;padding:10px;text-align:center;font-size:10px}
        .stat b{display:block;font-size:16px;color:#14532d;margin-top:5px}
        h2{font-size:14px;margin:18px 0 8px}table{width:100%;border-collapse:collapse;font-size:9px}
        th,td{border:1px solid #d8e2d9;padding:6px;text-align:left}th{background:#14532d;color:#fff}
        tr:nth-child(even){background:#f6faf6}.sign{margin-top:24px;border-top:1px solid #ddd;padding-top:12px;font-size:10px}
      </style></head><body>
        <header><img src="${logo}" alt="MANFESS crest"/><div><h1>MANFESS EVENING SCHOOL</h1><div class="sub">Class Statistics · ${escapeHtml(term.label)} · ${escapeHtml(marksAcademicYear || "Academic year")}</div></div></header>
        <div class="class"><h2>${escapeHtml(classLabel(selectedClass))}</h2><div class="sub">Class Master: ${escapeHtml(classMasterName)}</div></div>
        <div class="stats">
          <div class="stat">Total Students<b>${classStats.total}</b></div>
          <div class="stat">Male<b>${classStats.males}</b></div>
          <div class="stat">Female<b>${classStats.females}</b></div>
          <div class="stat">Passed<b>${classStats.passed} (${classStats.passRate.toFixed(1)}%)</b></div>
          <div class="stat">Failed<b>${classStats.failed} (${(100 - classStats.passRate).toFixed(1)}%)</b></div>
          <div class="stat">Class Average<b>${classStats.average.toFixed(2)}/20</b></div>
        </div>
        <h2>Top 3 Students</h2>
        <table><thead><tr><th>Rank</th><th>Name</th><th>Average</th><th>Grade</th><th>Status</th></tr></thead><tbody>
          ${classStats.top3.map((entry) => `<tr><td>${ordinal(entry.rank)}</td><td>${escapeHtml(entityName(entry.student))}</td><td>${entry.overallAverage.toFixed(2)}</td><td>${entry.grade}</td><td>${entry.status}</td></tr>`).join("")}
        </tbody></table>
        <h2>Bottom 3 Students</h2>
        <table><thead><tr><th>Rank</th><th>Name</th><th>Average</th><th>Grade</th><th>Status</th></tr></thead><tbody>
          ${classStats.bottom3.map((entry) => `<tr><td>${ordinal(entry.rank)}</td><td>${escapeHtml(entityName(entry.student))}</td><td>${entry.overallAverage.toFixed(2)}</td><td>${entry.grade}</td><td>${entry.status}</td></tr>`).join("")}
        </tbody></table>
        <h2>All Students Performance</h2>
        <table><thead><tr><th>Rank</th><th>Student</th><th>Gender</th><th>Average</th><th>Grade</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="sign"><b>Class Master's Report</b><br/>Name: ${escapeHtml(classMasterName)}<br/><br/>Signature: ______________________________<br/>Date: ______________________________</div>
        <div class="sign"><b>Principal's Report</b><br/><br/>Signature: ______________________________<br/>Date: ______________________________</div>
        <p class="sub" style="text-align:center;margin-top:20px">Generated ${new Date().toLocaleString()} · © 2026 MANFESS EVENING SCHOOL</p>
      </body></html>`;
      const result = await downloadReportPdf({
        html,
        title: `class-stats-${classId}-${selectedTerm}.pdf`,
      });
      if (result === "cancelled") setExportError("PDF export cancelled.");
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setGeneratingPdf(false);
    }
  };

  return (
    <PageShell
      title="Class Statistics"
      subtitle="View detailed performance statistics by class, term, and academic year."
      action={
        <ActionButton
          title={generatingPdf ? "Generating…" : "Export PDF"}
          disabled={generatingPdf || busy || studentStats.length === 0}
          onPress={() => void exportPdf()}
        />
      }
    >
      <InfoCard style={ui.filters}>
        <View style={ui.filterHeading}>
          <MaterialCommunityIcons name="filter-variant" size={18} color={COLORS.muted} />
          <Text style={ui.filterTitle}>FILTERS</Text>
        </View>
        <ChoiceChips
          label="ACADEMIC YEAR"
          items={yearOptions}
          selected={selectedAcademicYear || "all"}
          onSelect={(year) => {
            setSelectedAcademicYear(year === "all" ? "" : year);
            setClassId("");
          }}
        />
        <ChoiceChips
          label="CLASS"
          items={filteredClasses}
          selected={classId}
          onSelect={setClassId}
        />
        <View style={ui.termFilter}>
          <Text style={ui.choiceLabel}>TERM</Text>
          <View style={ui.termOptions}>
            {TERMS.map((option) => {
              const selected = option.id === selectedTerm;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setSelectedTerm(option.id)}
                  style={[ui.termOption, selected && ui.termOptionSelected]}
                >
                  <Text style={[ui.termOptionText, selected && ui.termOptionTextSelected]}>{option.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </InfoCard>

      <ErrorBanner message={screenError} onRetry={refresh} />
      <ErrorBanner message={exportError} />
      {busy ? <Loading label="Loading class statistics…" /> : classId ? (
        <>
          <View style={ui.statsGrid}>
            <StatCard label="Total Students" value={classStats.total} icon="account-group-outline" />
            <StatCard label="Male" value={classStats.males} icon="gender-male" tone="info" />
            <StatCard label="Female" value={classStats.females} icon="gender-female" tone="info" />
            <StatCard label="Passed" value={classStats.passed} icon="trophy-outline" tone="good" />
            <StatCard label="Failed" value={classStats.failed} icon="alert-circle-outline" tone="bad" />
            <StatCard label="Pass Rate" value={`${classStats.passRate.toFixed(1)}%`} icon="school-outline" tone="good" />
          </View>

          <View style={[ui.topBottom, isWide && ui.topBottomWide]}>
            <PerformanceCard title="Top 3 Students" icon="trophy-outline" entries={classStats.top3} tone="good" />
            <PerformanceCard title="Bottom 3 Students" icon="alert-circle-outline" entries={classStats.bottom3} tone="bad" />
          </View>

          <InfoCard style={ui.overviewCard}>
            <View style={ui.overviewHeading}>
              <Text style={ui.sectionTitle}>Class Performance Overview</Text>
              <Text style={ui.averageText}>Class Average: {classStats.average.toFixed(2)}</Text>
            </View>
            <ProgressRow label="Passed" value={classStats.passRate} color={COLORS.green} />
            <ProgressRow label="Failed" value={100 - classStats.passRate} color={COLORS.red} />
            <View style={ui.rangeRow}>
              <Text style={ui.rangeText}>Highest {classStats.highest.toFixed(2)}/20</Text>
              <Text style={ui.rangeText}>Lowest {classStats.lowest.toFixed(2)}/20</Text>
            </View>
          </InfoCard>

          <InfoCard style={ui.performanceCard}>
            <View style={ui.performanceHeading}>
              <View>
                <Text style={ui.sectionTitle}>All Students Performance</Text>
                <Text style={ui.sectionSubtitle}>{classStats.total} students · {term.label}</Text>
              </View>
            </View>
            {classStats.ranked.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View>
                  <View style={ui.tableHeader}>
                    <TableCell width={64} header>Rank</TableCell>
                    <TableCell width={200} header align="left">Student</TableCell>
                    <TableCell width={74} header>Gender</TableCell>
                    <TableCell width={92} header>Average</TableCell>
                    <TableCell width={78} header>Grade</TableCell>
                    <TableCell width={104} header>Status</TableCell>
                  </View>
                  {classStats.ranked.map((entry, index) => (
                    <View key={recordId(entry.student) || index} style={[ui.tableRow, index % 2 === 1 && ui.tableRowAlt]}>
                      <TableCell width={64} bold>{ordinal(entry.rank)}</TableCell>
                      <TableCell width={200} align="left" bold>{entityName(entry.student)}</TableCell>
                      <TableCell width={74}>{String(entry.student.gender ?? "").toLowerCase() === "male" ? "M" : "F"}</TableCell>
                      <TableCell width={92} bold>{entry.overallAverage.toFixed(2)}</TableCell>
                      <TableCell width={78} badge={gradeTone(entry.grade)}>{entry.grade}</TableCell>
                      <TableCell width={104} badge={entry.status === "Promoted" ? "good" : "bad"}>{entry.status}</TableCell>
                    </View>
                  ))}
                </View>
              </ScrollView>
            ) : (
              <EmptyState label="No students are assigned to this class." />
            )}
          </InfoCard>
        </>
      ) : (
        <EmptyState label="Select a class to view its statistics." />
      )}
    </PageShell>
  );
}

function gradeTone(grade: string): "good" | "info" | "bad" {
  if (grade === "A" || grade === "B") return "good";
  if (grade === "C" || grade === "D") return "info";
  return "bad";
}

function StatCard({
  label,
  value,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
  tone?: "good" | "bad" | "info" | "neutral";
}) {
  const tint = tone === "good"
    ? { bg: COLORS.greenSoft, fg: COLORS.green }
    : tone === "bad"
      ? { bg: COLORS.redSoft, fg: COLORS.red }
      : tone === "info"
        ? { bg: COLORS.blueSoft, fg: COLORS.blue }
        : { bg: "#F5F5F4", fg: COLORS.muted };
  return (
    <View style={ui.statCard}>
      <View style={[ui.statIcon, { backgroundColor: tint.bg }]}>
        <MaterialCommunityIcons name={icon} size={17} color={tint.fg} />
      </View>
      <Text style={ui.statValue}>{value}</Text>
      <Text style={ui.statLabel}>{label}</Text>
    </View>
  );
}

function PerformanceCard({
  title,
  icon,
  entries,
  tone,
}: {
  title: string;
  icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
  entries: StudentPerformance[];
  tone: "good" | "bad";
}) {
  const isGood = tone === "good";
  return (
    <InfoCard style={ui.podiumCard}>
      <View style={ui.podiumHeading}>
        <MaterialCommunityIcons name={icon} size={18} color={isGood ? COLORS.green : COLORS.red} />
        <Text style={ui.sectionTitle}>{title}</Text>
      </View>
      {entries.length ? entries.map((entry, index) => (
        <View key={recordId(entry.student) || index} style={[ui.podiumRow, isGood ? ui.podiumGood : ui.podiumBad]}>
          <View style={[ui.podiumRank, isGood ? ui.podiumRankGood : ui.podiumRankBad]}>
            <Text style={[ui.podiumRankText, !isGood && ui.podiumRankTextBad]}>{index + 1}</Text>
          </View>
          <View style={ui.podiumName}>
            <Text numberOfLines={1} style={ui.studentName}>{entityName(entry.student)}</Text>
            <Text style={ui.sectionSubtitle}>{String(entry.student.department ?? "—")}</Text>
          </View>
          <View style={ui.podiumScore}>
            <Text style={[ui.podiumAverage, !isGood && ui.podiumAverageBad]}>{entry.overallAverage.toFixed(2)}</Text>
            <Text style={ui.sectionSubtitle}>Grade: {entry.grade}</Text>
          </View>
        </View>
      )) : <Text style={ui.emptyCopy}>No student performance available.</Text>}
    </InfoCard>
  );
}

function ProgressRow({ label, value, color }: { label: string; value: number; color: string }) {
  const boundedValue = Math.max(0, Math.min(100, value));
  return (
    <View style={ui.progressRow}>
      <Text style={ui.progressLabel}>{label}</Text>
      <View style={ui.progressTrack}>
        <View style={[ui.progressFill, { width: `${boundedValue}%`, backgroundColor: color }]} />
      </View>
      <Text style={ui.progressValue}>{value.toFixed(1)}%</Text>
    </View>
  );
}

function TableCell({
  width,
  children,
  header = false,
  align = "center",
  bold = false,
  badge,
}: {
  width: number;
  children: string | number;
  header?: boolean;
  align?: "left" | "center";
  bold?: boolean;
  badge?: "good" | "info" | "bad";
}) {
  const badgeColor = badge === "good"
    ? { bg: COLORS.greenSoft, fg: COLORS.green }
    : badge === "bad"
      ? { bg: COLORS.redSoft, fg: COLORS.red }
      : { bg: "#FEF3C7", fg: "#92400E" };
  return (
    <View style={[ui.tableCell, { width }, header && ui.tableCellHeader]}>
      <Text
        numberOfLines={2}
        style={[
          ui.cellText,
          header && ui.headerText,
          align === "left" && ui.nameCellText,
          bold && !header && ui.boldCellText,
          badge && !header && { backgroundColor: badgeColor.bg, color: badgeColor.fg, overflow: "hidden" },
        ]}
      >
        {children}
      </Text>
    </View>
  );
}

const ui = StyleSheet.create({
  filters: { gap: 11 },
  filterHeading: { flexDirection: "row", alignItems: "center", gap: 7 },
  filterTitle: { color: COLORS.muted, fontSize: 10, fontWeight: "900", letterSpacing: 1.2 },
  termFilter: { gap: 7 },
  choiceLabel: { color: COLORS.muted, fontSize: 9, fontWeight: "900", letterSpacing: 1.1 },
  termOptions: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  termOption: { minHeight: 36, justifyContent: "center", paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white },
  termOptionSelected: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  termOptionText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  termOptionTextSelected: { color: COLORS.white },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  statCard: { flexGrow: 1, flexBasis: "30%", minWidth: 96, borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, backgroundColor: COLORS.white, padding: 12 },
  statIcon: { width: 33, height: 33, borderRadius: 10, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  statValue: { color: COLORS.ink, fontSize: 21, fontWeight: "900" },
  statLabel: { color: COLORS.muted, fontSize: 9, textTransform: "uppercase", letterSpacing: 0.6, marginTop: 3 },
  topBottom: { gap: 12 },
  topBottomWide: { flexDirection: "row", alignItems: "stretch" },
  podiumCard: { flex: 1, gap: 10 },
  podiumHeading: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 2 },
  sectionTitle: { color: COLORS.ink, fontSize: 13, fontWeight: "900" },
  sectionSubtitle: { color: COLORS.muted, fontSize: 10, marginTop: 3 },
  podiumRow: { flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 12, borderWidth: 1, padding: 10 },
  podiumGood: { backgroundColor: "#F1FAF3", borderColor: "#C6E3CF" },
  podiumBad: { backgroundColor: COLORS.redSoft, borderColor: "#F4C7C4" },
  podiumRank: { width: 31, height: 31, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  podiumRankGood: { backgroundColor: COLORS.green },
  podiumRankBad: { backgroundColor: "#FEE2E2" },
  podiumRankText: { color: COLORS.white, fontSize: 12, fontWeight: "900" },
  podiumRankTextBad: { color: COLORS.red },
  podiumName: { flex: 1, minWidth: 0 },
  studentName: { color: COLORS.ink, fontSize: 11, fontWeight: "800" },
  podiumScore: { alignItems: "flex-end" },
  podiumAverage: { color: COLORS.green, fontSize: 13, fontWeight: "900" },
  podiumAverageBad: { color: COLORS.red },
  emptyCopy: { color: COLORS.muted, fontSize: 11, paddingVertical: 8 },
  overviewCard: { gap: 13 },
  overviewHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  averageText: { color: COLORS.muted, fontSize: 11 },
  progressRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  progressLabel: { width: 50, color: COLORS.ink, fontSize: 10, fontWeight: "700" },
  progressTrack: { flex: 1, height: 12, borderRadius: 7, overflow: "hidden", backgroundColor: "#F0F1EF" },
  progressFill: { height: "100%", borderRadius: 7 },
  progressValue: { width: 49, color: COLORS.ink, fontSize: 10, fontWeight: "800", textAlign: "right" },
  rangeRow: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 10 },
  rangeText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  performanceCard: { gap: 12 },
  performanceHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tableHeader: { flexDirection: "row", backgroundColor: COLORS.ink },
  tableRow: { flexDirection: "row", backgroundColor: COLORS.white },
  tableRowAlt: { backgroundColor: "#FAFAF9" },
  tableCell: { minHeight: 43, justifyContent: "center", paddingHorizontal: 7, paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: COLORS.line },
  tableCellHeader: { minHeight: 40, backgroundColor: COLORS.ink },
  cellText: { color: COLORS.ink, fontSize: 10, textAlign: "center" },
  headerText: { color: COLORS.white, fontSize: 9, fontWeight: "900", textTransform: "uppercase" },
  nameCellText: { textAlign: "left" },
  boldCellText: { fontWeight: "900", color: COLORS.green },
});
