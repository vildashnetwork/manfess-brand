import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { apiGet } from "../api";
import type { PageId } from "./PortalScreen";
import type { User } from "../types";
import { COLORS, ErrorBanner, InfoCard, Loading, MetricCard, PageShell, errorMessage, styles, type RecordItem } from "./PortalUi";

function formatXaf(value: unknown): string {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.round(amount).toLocaleString("en") : "—";
}

export function DashboardScreen({ user, onNavigate }: { user: User; onNavigate: (page: PageId) => void }) {
  const [summary, setSummary] = useState<RecordItem>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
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
        <Text style={styles.sectionTitle}>Sequence performance</Text>
        {Array.isArray(summary.trend) && summary.trend.length
          ? summary.trend.map((entry, index) => {
              const trend = entry as RecordItem;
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
