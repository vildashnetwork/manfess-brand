import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { apiGet } from "../api";
import type { PageId } from "./PortalScreen";
import type { User } from "../types";
import { COLORS, ErrorBanner, InfoCard, Loading, MetricCard, PageShell, errorMessage, styles, type RecordItem } from "./PortalUi";

function formatXaf(value: unknown): string {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.round(amount).toLocaleString("en") : "—";
}

function records(value: unknown): RecordItem[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is RecordItem => typeof entry === "object" && entry !== null && !Array.isArray(entry))
    : [];
}

function numberOrNull(value: unknown): number | null {
  if ((typeof value !== "number" && typeof value !== "string") || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function DashboardScreen({ user, onNavigate }: { user: User; onNavigate: (page: PageId) => void }) {
  const [summary, setSummary] = useState<RecordItem>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [performanceView, setPerformanceView] = useState<"classes" | "subjects">("classes");
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    apiGet<RecordItem>("/marks/dashboard-summary")
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const quickLinks: PageId[] = user.role === "teacher"
    ? ["mark-entry", "student-attendance", "teacher-timetable"]
    : user.role === "super_admin" || user.role === "admin"
      ? ["students", "classes", "fees", "report-cards"]
      : user.role === "bursar"
        ? ["students", "fees", "class-lists"]
        : [];
  const pageNames: Partial<Record<PageId, string>> = {
    "mark-entry": "Enter marks",
    "student-attendance": "Attendance",
    "teacher-timetable": "My timetable",
    students: "Students",
    classes: "Classes & subjects",
    fees: "Fees & finance",
    "report-cards": "Report cards",
    "class-lists": "Class lists",
  };
  const totalStudents = numberOrNull(summary.totalStudents) ?? 0;
  const studentsAssessed = numberOrNull(summary.studentsAssessed);
  const assessmentCoverage = studentsAssessed !== null && totalStudents > 0
    ? Math.min(100, (studentsAssessed / totalStudents) * 100)
    : null;
  const overallAverage = numberOrNull(summary.overallAverage);
  const marksRecorded = numberOrNull(summary.marksRecorded);
  const totalFeesPaid = numberOrNull(summary.totalFeesPaid) ?? 0;
  const totalFeesDue = numberOrNull(summary.totalFeesDue) ?? 0;
  const feeTotal = totalFeesPaid + totalFeesDue;
  const feeRecovery = feeTotal > 0 ? (totalFeesPaid / feeTotal) * 100 : null;
  const classAverages = records(summary.classAvgs)
    .map((entry) => ({ name: String(entry.name ?? "Class"), average: numberOrNull(entry.avg), count: numberOrNull(entry.studentsAssessed) }))
    .filter((entry) => entry.average !== null);
  const subjectAverages = records(summary.subjectAvgs)
    .map((entry) => ({ name: String(entry.name ?? "Subject"), average: numberOrNull(entry.avg), count: numberOrNull(entry.markCount) }))
    .filter((entry) => entry.average !== null);
  const performanceRows = performanceView === "classes" ? classAverages : subjectAverages;
  const topStudents = records(summary.top).slice(0, 5);
  const sequenceTrend = records(summary.trend);
  const latestSequenceIndex = sequenceTrend.reduce(
    (latestIndex, entry, index) => numberOrNull(entry.average) !== null ? index : latestIndex,
    -1,
  );
  const latestSequence = latestSequenceIndex >= 0 ? numberOrNull(sequenceTrend[latestSequenceIndex].average) : null;
  let previousSequence: number | null = null;
  for (let index = latestSequenceIndex - 1; index >= 0; index -= 1) {
    previousSequence = numberOrNull(sequenceTrend[index].average);
    if (previousSequence !== null) break;
  }
  const sequenceChange = latestSequence !== null && previousSequence !== null
    ? latestSequence - previousSequence
    : null;

  return (
    <PageShell title={`Welcome back, ${user.name.split(" ")[0]}`} subtitle="Your school management overview.">
      <ErrorBanner message={error} onRetry={refresh} />
      {loading && <Loading label="Updating school summary…" />}
      <View style={styles.metricsGrid}>
        <MetricCard label="TOTAL STUDENTS" value={Number(summary.totalStudents ?? 0).toLocaleString()} hint="Active students" />
        <MetricCard label="TEACHERS" value={String(summary.totalTeachers ?? 0)} hint={`${summary.totalClasses ?? 0} classes`} />
        <MetricCard
          label="OUTSTANDING FEES"
          value={`${formatXaf(summary.totalFeesDue)} XAF`}
          hint={`Collected ${formatXaf(summary.totalFeesPaid)} XAF`}
          valueSize={14}
          accent
        />
        <MetricCard label="PASS RATE" value={`${Number(summary.passRate ?? 0).toFixed(1)}%`} hint="Average ≥ 10/20" />
      </View>
      <InfoCard>
        <Text style={styles.sectionTitle}>Advanced statistics</Text>
        <View style={dashboardStyles.statGrid}>
          <View style={dashboardStyles.statItem}>
            <Text style={dashboardStyles.statLabel}>STUDENTS ASSESSED</Text>
            <Text style={dashboardStyles.statValue}>{studentsAssessed === null ? "—" : studentsAssessed.toLocaleString("en")}</Text>
            <Text style={dashboardStyles.statHint}>{assessmentCoverage === null ? "Coverage unavailable" : `${assessmentCoverage.toFixed(1)}% of enrolled students`}</Text>
          </View>
          <View style={dashboardStyles.statItem}>
            <Text style={dashboardStyles.statLabel}>OVERALL AVERAGE</Text>
            <Text style={dashboardStyles.statValue}>{overallAverage === null ? "—" : `${overallAverage.toFixed(1)}/20`}</Text>
            <Text style={dashboardStyles.statHint}>Assessed students</Text>
          </View>
          <View style={dashboardStyles.statItem}>
            <Text style={dashboardStyles.statLabel}>MARKS RECORDED</Text>
            <Text style={dashboardStyles.statValue}>{marksRecorded === null ? "—" : marksRecorded.toLocaleString("en")}</Text>
            <Text style={dashboardStyles.statHint}>Across all sequences</Text>
          </View>
          <View style={dashboardStyles.statItem}>
            <Text style={dashboardStyles.statLabel}>FEE RECOVERY</Text>
            <Text style={dashboardStyles.statValue}>{feeRecovery === null ? "—" : `${feeRecovery.toFixed(1)}%`}</Text>
            <Text style={dashboardStyles.statHint}>{formatXaf(totalFeesDue)} XAF outstanding</Text>
          </View>
        </View>
      </InfoCard>
      {quickLinks.length > 0 && (
        <InfoCard>
          <Text style={styles.sectionTitle}>Quick access</Text>
          <View style={styles.quickGrid}>
            {quickLinks.map((id) => (
              <Pressable key={id} onPress={() => onNavigate(id)} style={styles.quickLink}>
                <Text style={styles.quickLinkText}>{pageNames[id] ?? id}</Text>
                <MaterialCommunityIcons name="arrow-top-right" size={17} color={COLORS.green} />
              </Pressable>
            ))}
          </View>
        </InfoCard>
      )}
      <InfoCard>
        <View style={dashboardStyles.sectionHeading}>
          <Text style={styles.sectionTitle}>Performance breakdown</Text>
          <View style={dashboardStyles.toggleGroup}>
            {(["classes", "subjects"] as const).map((view) => (
              <Pressable
                key={view}
                accessibilityRole="button"
                accessibilityState={{ selected: performanceView === view }}
                onPress={() => setPerformanceView(view)}
                style={[dashboardStyles.toggle, performanceView === view && dashboardStyles.toggleActive]}
              >
                <Text style={[dashboardStyles.toggleText, performanceView === view && dashboardStyles.toggleTextActive]}>
                  {view === "classes" ? "Classes" : "Subjects"}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
        {performanceRows.length
          ? performanceRows.slice(0, 8).map((entry, index) => (
              <View key={`${entry.name}-${index}`} style={dashboardStyles.performanceRow}>
                <View style={dashboardStyles.performanceHeading}>
                  <Text numberOfLines={1} style={dashboardStyles.performanceName}>{entry.name}</Text>
                  <Text style={dashboardStyles.performanceScore}>{entry.average?.toFixed(1)}/20</Text>
                </View>
                <View style={dashboardStyles.performanceTrack}>
                  <View style={[dashboardStyles.performanceFill, { width: `${Math.max(0, Math.min(100, (entry.average ?? 0) * 5))}%` }]} />
                </View>
                {entry.count !== null && (
                  <Text style={dashboardStyles.performanceHint}>
                    {entry.count} {performanceView === "classes" ? "students assessed" : "marks"}
                  </Text>
                )}
              </View>
            ))
          : <Text style={styles.mutedCopy}>{performanceView === "classes" ? "Class averages appear as marks are recorded." : "Subject averages appear as marks are recorded."}</Text>}
      </InfoCard>
      <InfoCard>
        <Text style={styles.sectionTitle}>Top students</Text>
        {topStudents.length
          ? topStudents.map((entry, index) => {
              const student = typeof entry.student === "object" && entry.student !== null
                ? entry.student as RecordItem
                : {};
              const average = numberOrNull(entry.avg);
              return (
                <View key={String(entry.id ?? index)} style={dashboardStyles.studentRow}>
                  <View style={dashboardStyles.rankBadge}>
                    <Text style={dashboardStyles.rankText}>{String(entry.rank ?? index + 1)}</Text>
                  </View>
                  <View style={dashboardStyles.studentDetails}>
                    <Text numberOfLines={1} style={dashboardStyles.studentName}>{String(student.fullName ?? "Student")}</Text>
                    <Text style={dashboardStyles.studentDepartment}>{String(student.department ?? "")}</Text>
                  </View>
                  <Text style={dashboardStyles.performanceScore}>{average === null ? "—" : average.toFixed(2)}</Text>
                </View>
              );
            })
          : <Text style={styles.mutedCopy}>Top student rankings appear as marks are recorded.</Text>}
      </InfoCard>
      <InfoCard>
        <View style={dashboardStyles.sectionHeading}>
          <View>
            <Text style={styles.sectionTitle}>Sequence performance</Text>
            {sequenceChange !== null && (
              <Text style={dashboardStyles.performanceHint}>
                Latest change: {sequenceChange > 0 ? "+" : ""}{sequenceChange.toFixed(1)} points
              </Text>
            )}
          </View>
        </View>
        {sequenceTrend.length
          ? sequenceTrend.map((trend, index) => {
              const average = Number(trend.average ?? 0);
              return (
                <View key={String(trend.sequence ?? index)} style={styles.trendRow}>
                  <Text style={styles.trendName}>{String(trend.sequence ?? `Sequence ${index + 1}`)}</Text>
                  <View style={styles.trendTrack}>
                    <View style={[styles.trendFill, { width: `${Math.max(0, Math.min(100, average * 5))}%` }]} />
                  </View>
                  <Text style={styles.trendValue}>{trend.average == null ? "—" : `${average.toFixed(1)}/20`}</Text>
                </View>
              );
            })
          : <Text style={styles.mutedCopy}>Sequence averages appear as marks are recorded.</Text>}
      </InfoCard>
      <InfoCard style={styles.insightCard}>
        <Text style={styles.insightTitle}>School insight</Text>
        <Text style={styles.insightBody}>{String(summary.aiInsight || "Monitor student performance regularly for the best results.")}</Text>
      </InfoCard>
    </PageShell>
  );
}

const dashboardStyles = StyleSheet.create({
  statGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 12 },
  statItem: { width: "47%", flexGrow: 1, flexBasis: 130, backgroundColor: "#F8F9F6", borderRadius: 12, padding: 11 },
  statLabel: { color: COLORS.muted, fontSize: 9, fontWeight: "800", letterSpacing: 0.6 },
  statValue: { color: COLORS.ink, fontSize: 20, fontWeight: "900", marginTop: 6 },
  statHint: { color: COLORS.muted, fontSize: 10, marginTop: 3 },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  toggleGroup: { flexDirection: "row", backgroundColor: "#F1F2EE", borderRadius: 9, padding: 3 },
  toggle: { borderRadius: 7, paddingHorizontal: 9, paddingVertical: 6 },
  toggleActive: { backgroundColor: COLORS.green },
  toggleText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  toggleTextActive: { color: COLORS.white },
  performanceRow: { marginTop: 14 },
  performanceHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  performanceName: { color: COLORS.ink, flex: 1, fontSize: 12, fontWeight: "700" },
  performanceScore: { color: COLORS.green, fontSize: 12, fontWeight: "900" },
  performanceTrack: { height: 7, backgroundColor: "#ECEDE8", borderRadius: 5, overflow: "hidden", marginTop: 7 },
  performanceFill: { height: "100%", backgroundColor: COLORS.green, borderRadius: 5 },
  performanceHint: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  studentRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.border },
  rankBadge: { width: 28, height: 28, borderRadius: 14, backgroundColor: "#EAF2EC", alignItems: "center", justifyContent: "center" },
  rankText: { color: COLORS.green, fontSize: 11, fontWeight: "900" },
  studentDetails: { flex: 1, minWidth: 0 },
  studentName: { color: COLORS.ink, fontSize: 12, fontWeight: "700" },
  studentDepartment: { color: COLORS.muted, fontSize: 10, marginTop: 2 },
});
