import { createElement, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Print from "expo-print";
import { WebView } from "react-native-webview";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ActionButton,
  ChoiceChips,
  EmptyState,
  ErrorBanner,
  Loading,
  PageShell,
  RecordRow,
  SearchInput,
  type RecordItem,
  errorMessage,
  itemId,
  recordId,
  styles,
  useRecords,
} from "./PortalUi";
import { buildStudentReports, REPORT_TERMS, type ReportTerm, type StudentReport } from "./ReportCardData";
import { renderReportCardsHtml } from "./ReportCardPdf";
import { downloadReportPdf } from "./ReportCardDownload";
import { getSchoolLogoDataUri } from "../components/SchoolLogo";

function localErrorMessage(error: unknown): string {
  return errorMessage(error);
}

export function ReportCardsScreen() {
  const classes = useRecords("/classes");
  const subjects = useRecords("/subjects");
  const teachers = useRecords("/users?role=teacher");
  const [classId, setClassId] = useState("");
  const [termId, setTermId] = useState<ReportTerm["id"]>("first");
  const [search, setSearch] = useState("");
  const [pdfError, setPdfError] = useState("");
  const [downloadMessage, setDownloadMessage] = useState("");
  const [generating, setGenerating] = useState(false);
  const [preview, setPreview] = useState<{ html: string; title: string } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewFrame = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!classId && classes.items.length) setClassId(recordId(classes.items[0]));
  }, [classId, classes.items]);

  const selectedClass = classes.items.find((item) => recordId(item) === classId);
  const academicYear = String(selectedClass?.acedemicYear ?? selectedClass?.academicYear ?? "");
  const students = useRecords(classId ? `/students/class/${encodeURIComponent(classId)}` : "");
  const marks = useRecords(
    classId
      ? `/marks?classId=${encodeURIComponent(classId)}${academicYear ? `&academicYear=${encodeURIComponent(academicYear)}` : ""}`
      : "",
  );
  const attendance = useRecords(
    classId
      ? `/attendance/students/summary?classId=${encodeURIComponent(classId)}&academicYear=${encodeURIComponent(academicYear)}&term=${encodeURIComponent(termId)}`
      : "",
  );

  const term = REPORT_TERMS.find((entry) => entry.id === termId) ?? REPORT_TERMS[0];
  const filteredStudents = useMemo(() => students.items
    .filter((student) =>
      !search.trim() || [
        student.fullName,
        student.parentName,
        student.admissionNumber,
        student.matricule,
      ].some((value) => String(value ?? "").toLowerCase().includes(search.trim().toLowerCase())),
    ), [students.items, search]);
  const attendanceByStudent = useMemo(() => Object.fromEntries(
    attendance.items.map((summary) => [itemId(summary.studentId), summary]),
  ), [attendance.items]);
  const reports = useMemo(() => buildStudentReports({
    classId,
    students: filteredStudents,
    subjects: subjects.items,
    marks: marks.items,
    teachers: teachers.items,
    attendanceByStudent,
    term,
  }), [classId, filteredStudents, subjects.items, marks.items, teachers.items, attendanceByStudent, term]);
  const classAverage = reports.length
    ? reports.reduce((total, report) => total + report.overallAverage, 0) / reports.length
    : 0;
  const busy = students.loading || marks.loading || subjects.loading || teachers.loading || attendance.loading;
  const screenError = classes.error || students.error || marks.error || subjects.error || teachers.error || attendance.error;
  const termOptions = REPORT_TERMS.map((entry) => ({
    id: entry.id,
    name: entry.label,
  }));

  const createReportHtml = async (items: StudentReport[], schoolClass: RecordItem) => {
    const schoolLogo = await getSchoolLogoDataUri();
    return renderReportCardsHtml(items, {
      schoolClass,
      term,
      classAverage,
      classSize: reports.length,
      schoolLogo,
    });
  };

  const previewReports = async (items: StudentReport[]) => {
    if (!items.length || !selectedClass) return;
    setGenerating(true);
    setPdfError("");
    setDownloadMessage("");
    try {
      const html = await createReportHtml(items, selectedClass);
      const title = items.length === 1
        ? String(items[0].student.fullName ?? "Student")
        : `${items.length} student report cards`;
      setPreviewLoading(true);
      setPreview({ html, title });
    } catch (downloadError) {
      setPdfError(localErrorMessage(downloadError));
    } finally {
      setGenerating(false);
    }
  };

  const printPreview = async () => {
    if (!preview) return;
    setGenerating(true);
    setPdfError("");
    try {
      if (Platform.OS === "web") {
        const printWindow = previewFrame.current?.contentWindow;
        if (!printWindow) throw new Error("The report preview is not ready to print.");
        printWindow.focus();
        printWindow.print();
        return;
      }

      await Print.printAsync({ html: preview.html });
    } catch (printError) {
      setPdfError(localErrorMessage(printError));
    } finally {
      setGenerating(false);
    }
  };

  const downloadPreview = async () => {
    if (!preview) return;
    setGenerating(true);
    setPdfError("");
    setDownloadMessage("");
    try {
      const result = await downloadReportPdf({
        html: preview.html,
        title: `${preview.title} · ${term.label} report card`,
      });
      setDownloadMessage(
        result === "saved"
          ? "Report card PDF downloaded."
          : result === "cancelled"
            ? "Download cancelled. Select a folder to save the PDF."
            : result === "shared"
              ? "PDF ready. Choose Save to Files or another app."
              : "PDF ready in the system print dialog.",
      );
    } catch (downloadError) {
      setPdfError(localErrorMessage(downloadError));
    } finally {
      setGenerating(false);
    }
  };

  const refresh = () => {
    classes.refresh();
    subjects.refresh();
    teachers.refresh();
    students.refresh();
    marks.refresh();
    attendance.refresh();
  };

  return (
    <PageShell
      title="Report Cards"
      subtitle="Cameroon MINESEC-style term reports. Select a class and term, then preview, print, or save as PDF."
      action={
        <ActionButton
          title={generating ? "Preparing…" : `Preview all · ${reports.length}`}
          disabled={generating || busy || reports.length === 0}
          onPress={() => void previewReports(reports)}
        />
      }
    >
      <ChoiceChips label="CLASS" items={classes.items} selected={classId} onSelect={setClassId} />
      <View style={styles.termFilter}>
        <Text style={styles.choiceLabel}>TERM</Text>
        <View style={styles.termOptions}>
          {termOptions.map((option) => {
            const selected = termId === option.id;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setTermId(option.id as ReportTerm["id"])}
                style={[styles.termOption, selected && styles.termOptionSelected]}
              >
                <Text style={[styles.termOptionText, selected && styles.termOptionTextSelected]}>{option.name}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <SearchInput value={search} onChangeText={setSearch} placeholder="Search students…" />
      <ErrorBanner message={screenError} onRetry={refresh} />
      <ErrorBanner message={pdfError} />
      {reports.length > 0 && !busy && (
        <View style={styles.reportSummary}>
          <Text style={styles.reportSummaryLabel}>{term.label} · {academicYear || "Academic year not set"}</Text>
          <Text style={styles.reportSummaryValue}>{reports.length} students · Class average {classAverage.toFixed(2)}/20</Text>
        </View>
      )}
      {busy ? <Loading label="Preparing report cards…" /> : reports.length ? (
        <View style={styles.reportList}>
          {reports.map((report, index) => (
            <RecordRow
              key={recordId(report.student) || index}
              item={report.student}
              subtitle={`${report.rank ? `${report.rank}${report.rank === 1 ? "st" : report.rank === 2 ? "nd" : report.rank === 3 ? "rd" : "th"} place` : "Unranked"} · ${report.status}`}
              details={`${report.overallAverage.toFixed(2)}/20 · ${report.subjectScores.length} subjects · Attendance ${String(report.attendance.attendanceRate ?? 0)}%`}
              actions={
                <ActionButton
                  title={generating ? "Wait…" : "Preview"}
                  quiet
                  disabled={generating}
                  onPress={() => void previewReports([report])}
                />
              }
            />
          ))}
        </View>
      ) : (
        <EmptyState label={classId ? "No students or report data found for this class and term." : "Select a class to load its report cards."} />
      )}
      <Modal
        animationType="slide"
        onRequestClose={() => setPreview(null)}
        presentationStyle="fullScreen"
        visible={preview !== null}
      >
        <SafeAreaView style={previewStyles.screen} edges={["top", "bottom"]}>
          <View style={previewStyles.header}>
            <View style={previewStyles.heading}>
              <Text style={previewStyles.eyebrow}>REPORT CARD PREVIEW</Text>
              <Text numberOfLines={1} style={previewStyles.title}>{preview?.title}</Text>
            </View>
            <Pressable
              accessibilityLabel="Close report preview"
              accessibilityRole="button"
              onPress={() => setPreview(null)}
              style={previewStyles.closeButton}
            >
              <Text style={previewStyles.closeText}>Close</Text>
            </Pressable>
          </View>
          <View style={previewStyles.actions}>
            <ActionButton
              title={generating ? "Preparing…" : "Print"}
              disabled={generating || previewLoading}
              onPress={() => void printPreview()}
            />
            <ActionButton
              title={generating ? "Preparing…" : "Download PDF"}
              disabled={generating || previewLoading}
              quiet
              onPress={() => void downloadPreview()}
            />
          </View>
          {Platform.OS === "web" ? (
            createElement("iframe", {
              ref: previewFrame,
              title: `${preview?.title ?? "Report card"} preview`,
              srcDoc: preview?.html ?? "",
              onLoad: () => setPreviewLoading(false),
              style: { flex: 1, width: "100%", border: 0, display: "block", backgroundColor: "#fff" },
            })
          ) : (
            <WebView
              originWhitelist={["*"]}
              onLoadEnd={() => setPreviewLoading(false)}
              onError={({ nativeEvent }) => {
                setPreviewLoading(false);
                setPdfError(nativeEvent.description || "Could not load the report preview.");
              }}
              source={{ html: preview?.html ?? "" }}
              style={previewStyles.webView}
            />
          )}
          {previewLoading && (
            <View style={previewStyles.loading}>
              <ActivityIndicator color="#0F7A35" />
              <Text style={previewStyles.loadingText}>Loading report preview…</Text>
            </View>
          )}
          {Platform.OS === "web" && (
            <Text style={previewStyles.printHint}>
              Download PDF saves a copy to your device. Print opens the browser print dialog.
            </Text>
          )}
          {!!downloadMessage && <Text style={previewStyles.success}>{downloadMessage}</Text>}
          <ErrorBanner message={pdfError} />
        </SafeAreaView>
      </Modal>
    </PageShell>
  );
}

const previewStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F7F7F4" },
  header: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#E8E8E3",
    backgroundColor: "#FFFFFF",
  },
  heading: { flex: 1, minWidth: 0 },
  eyebrow: { color: "#0F7A35", fontSize: 8, fontWeight: "900", letterSpacing: 1 },
  title: { color: "#121212", fontSize: 14, fontWeight: "800", marginTop: 3 },
  closeButton: { padding: 10 },
  closeText: { color: "#555650", fontSize: 11, fontWeight: "800" },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    padding: 12,
    backgroundColor: "#FFFFFF",
  },
  webView: { flex: 1, backgroundColor: "#FFFFFF" },
  loading: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 110,
    bottom: 45,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#FFFFFFE8",
  },
  loadingText: { color: "#777872", fontSize: 11 },
  printHint: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: "#555650",
    fontSize: 10,
    textAlign: "center",
    backgroundColor: "#FFFFFF",
  },
  success: { padding: 9, color: "#0F7A35", fontSize: 10, textAlign: "center" },
});
