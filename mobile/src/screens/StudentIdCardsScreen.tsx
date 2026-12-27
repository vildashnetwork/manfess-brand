import { createElement, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Print from "expo-print";
import { WebView } from "react-native-webview";
import { SafeAreaView } from "react-native-safe-area-context";
import type { User } from "../types";
import { SchoolLogo, getSchoolLogoDataUri } from "../components/SchoolLogo";
import {
  ActionButton,
  EmptyState,
  ErrorBanner,
  Loading,
  PageShell,
  SearchInput,
  entityName,
  errorMessage,
  itemId,
  recordId,
  type RecordItem,
  useRecords,
} from "./PortalUi";
import { downloadReportPdf } from "./ReportCardDownload";
import { renderStudentIdCardsHtml, type IdCardDimensions } from "./StudentIdCardHtml";

const CARD_PRESETS = [
  { id: "standard", label: "Standard ID · 85.6 × 54 mm", width: 85.6, height: 54 },
  { id: "compact", label: "Compact · 80 × 50 mm", width: 80, height: 50 },
  { id: "large", label: "Large · 90 × 60 mm", width: 90, height: 60 },
] as const;
const PREVIEW_BATCH_SIZE = 36;

type PreviewState = { html: string; title: string; fileTitle: string };

export function StudentIdCardsScreen({ user: _user }: { user: User }) {
  const students = useRecords("/students");
  const classes = useRecords("/classes");
  const [classFilter, setClassFilter] = useState("");
  const [search, setSearch] = useState("");
  const [preset, setPreset] = useState("standard");
  const [widthInput, setWidthInput] = useState("85.6");
  const [heightInput, setHeightInput] = useState("54");
  const [cornerRadius, setCornerRadius] = useState("14");
  const [cardGap, setCardGap] = useState("6");
  const [visibleCount, setVisibleCount] = useState(PREVIEW_BATCH_SIZE);
  const [layoutWidth, setLayoutWidth] = useState(0);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [downloadMessage, setDownloadMessage] = useState("");
  const previewFrame = useRef<HTMLIFrameElement | null>(null);

  const dimensions: IdCardDimensions = {
    width: boundedNumber(widthInput, 85.6, 30, 160),
    height: boundedNumber(heightInput, 54, 30, 160),
    cornerRadius: boundedNumber(cornerRadius, 14, 0, 30),
    gap: boundedNumber(cardGap, 6, 0, 12),
  };
  const classesById = useMemo(() => new Map(
    classes.items.map((item) => [recordId(item), item]),
  ), [classes.items]);
  const classNameOf = (student: RecordItem) => {
    const schoolClass = classesById.get(itemId(student.classId));
    return String(schoolClass?.className ?? student.className ?? "No class");
  };
  const departmentOf = (student: RecordItem) => {
    const schoolClass = classesById.get(itemId(student.classId));
    return String(schoolClass?.department ?? student.department ?? "General");
  };

  const filteredStudents = useMemo(() => {
    const query = search.trim().toLowerCase();
    return students.items
      .filter((student) => {
        if (classFilter && itemId(student.classId) !== classFilter) return false;
        if (!query) return true;
        const schoolClass = classesById.get(itemId(student.classId));
        return [
          entityName(student),
          student.matricule,
          student.admissionNumber,
          student.department,
          schoolClass?.className,
          schoolClass?.department,
        ].some((value) => String(value ?? "").toLowerCase().includes(query));
      })
      .sort((left, right) => entityName(left).localeCompare(entityName(right)));
  }, [students.items, classesById, classFilter, search]);

  useEffect(() => setVisibleCount(PREVIEW_BATCH_SIZE), [classFilter, search]);

  const choosePreset = (next: (typeof CARD_PRESETS)[number]) => {
    setPreset(next.id);
    setWidthInput(String(next.width));
    setHeightInput(String(next.height));
  };

  const createHtml = async (records: RecordItem[]) => {
    if (!records.length) throw new Error("No student ID cards match your current filters.");
    const logo = await getSchoolLogoDataUri();
    return renderStudentIdCardsHtml(records, classesById, dimensions, logo);
  };

  const makeTitle = (records: RecordItem[]) => {
    const className = classFilter
      ? String(classesById.get(classFilter)?.className ?? "class")
      : "all-classes";
    const subject = records.length === 1
      ? String(records[0].fullName ?? "student")
      : `${className}-${records.length}-students`;
    return `MANFESS student ID cards ${subject} ${new Date().toISOString().slice(0, 10)}`;
  };

  const openPreview = async (records: RecordItem[]) => {
    setGenerating(true);
    setError("");
    setDownloadMessage("");
    try {
      const html = await createHtml(records);
      const title = records.length === 1
        ? `Student ID · ${String(records[0].fullName ?? "Student")}`
        : `Student ID cards · ${records.length} cards`;
      setPreview({ html, title, fileTitle: makeTitle(records) });
      setPreviewLoading(true);
    } catch (previewError) {
      setError(errorMessage(previewError));
    } finally {
      setGenerating(false);
    }
  };

  const downloadCards = async (records: RecordItem[]) => {
    setGenerating(true);
    setError("");
    setDownloadMessage("");
    try {
      const html = await createHtml(records);
      const result = await downloadReportPdf({ html, title: makeTitle(records) });
      if (result === "cancelled") setDownloadMessage("PDF save cancelled.");
      else if (result === "saved") setDownloadMessage("ID-card PDF saved to your selected folder.");
      else if (result === "shared") setDownloadMessage("ID-card PDF is ready to share or save.");
      else setDownloadMessage("ID-card PDF sent to print.");
    } catch (downloadError) {
      setError(errorMessage(downloadError));
    } finally {
      setGenerating(false);
    }
  };

  const printPreview = async () => {
    if (!preview) return;
    setError("");
    try {
      if (Platform.OS === "web") {
        const frame = previewFrame.current;
        if (!frame?.contentWindow) throw new Error("The ID-card preview is not ready to print.");
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } else {
        await Print.printAsync({ html: preview.html });
      }
    } catch (printError) {
      setError(errorMessage(printError));
    }
  };

  const busy = students.loading || classes.loading;
  const screenError = students.error || classes.error;
  const classLabel = classFilter
    ? String(classesById.get(classFilter)?.className ?? "Selected class")
    : "All classes";

  return (
    <PageShell
      title="Student ID Cards"
      subtitle="Preview, customize, print, or download branded MANFESS ID cards."
    >
      <View onLayout={(event) => setLayoutWidth(event.nativeEvent.layout.width)} style={screenStyles.content}>
        {screenError ? <ErrorBanner message={screenError} /> : null}

        <View style={screenStyles.settingsCard}>
          <Text style={screenStyles.sectionEyebrow}>CARD SETTINGS</Text>
          <Text style={screenStyles.sectionTitle}>Choose students and card size</Text>

          <Text style={screenStyles.controlLabel}>Class</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={screenStyles.chips}>
            <FilterChip active={!classFilter} label="All students" onPress={() => setClassFilter("")} />
            {classes.items.map((schoolClass, index) => {
              const id = recordId(schoolClass);
              const label = [schoolClass.className, schoolClass.department].filter(Boolean).join(" · ") || entityName(schoolClass);
              return (
                <FilterChip
                  key={id || index}
                  active={classFilter === id}
                  label={label}
                  onPress={() => setClassFilter(id)}
                />
              );
            })}
          </ScrollView>

          <Text style={screenStyles.controlLabel}>Search</Text>
          <SearchInput
            value={search}
            onChangeText={(value) => {
              setSearch(value);
            }}
            placeholder="Search name, class, or matricule"
          />

          <Text style={screenStyles.controlLabel}>Preset size</Text>
          <View style={screenStyles.presetList}>
            {CARD_PRESETS.map((item) => (
              <FilterChip
                key={item.id}
                active={preset === item.id}
                label={item.label}
                onPress={() => choosePreset(item)}
              />
            ))}
            <FilterChip active={preset === "custom"} label="Custom size" onPress={() => setPreset("custom")} />
          </View>

          <View style={screenStyles.dimensions}>
            <DimensionInput
              label="Width (mm)"
              value={widthInput}
              onChangeText={(value) => { setPreset("custom"); setWidthInput(value); }}
            />
            <DimensionInput
              label="Height (mm)"
              value={heightInput}
              onChangeText={(value) => { setPreset("custom"); setHeightInput(value); }}
            />
            <DimensionInput
              label="Corner radius"
              value={cornerRadius}
              onChangeText={(value) => setCornerRadius(value)}
            />
            <DimensionInput
              label="Preview gap (mm)"
              value={cardGap}
              onChangeText={(value) => setCardGap(value)}
            />
          </View>
          <Text style={screenStyles.helperText}>
            Width and height are exported at the selected physical size. Each student prints on a separate page.
          </Text>
        </View>

        <View style={screenStyles.previewHeading}>
          <View style={screenStyles.previewCopy}>
            <Text style={screenStyles.sectionEyebrow}>PREVIEW</Text>
            <Text style={screenStyles.sectionTitle}>{filteredStudents.length} card(s)</Text>
            <Text style={screenStyles.helperText}>{classLabel} · {dimensions.width.toFixed(1)} × {dimensions.height.toFixed(1)} mm</Text>
          </View>
          <View style={screenStyles.previewActions}>
            <ActionButton
              title={generating ? "Preparing…" : `Preview all (${filteredStudents.length})`}
              disabled={generating || busy || filteredStudents.length === 0}
              onPress={() => void openPreview(filteredStudents)}
            />
            <ActionButton
              title={generating ? "Creating…" : "Download PDF"}
              quiet
              disabled={generating || busy || filteredStudents.length === 0}
              onPress={() => void downloadCards(filteredStudents)}
            />
          </View>
        </View>

        {busy ? (
          <Loading label="Loading student ID cards…" />
        ) : filteredStudents.length === 0 ? (
          <EmptyState label="No students match your current filters." />
        ) : (
          <>
            <View style={[screenStyles.cardGrid, { gap: dimensions.gap * 3.78 }]}>
              {filteredStudents.slice(0, visibleCount).map((student) => (
                <StudentCardPreview
                  key={recordId(student)}
                  student={student}
                  className={classNameOf(student)}
                  department={departmentOf(student)}
                  wide={layoutWidth >= 700}
                  dimensions={dimensions}
                  onPress={() => void openPreview([student])}
                />
              ))}
            </View>
            {visibleCount < filteredStudents.length && (
              <ActionButton
                title={`Show ${Math.min(PREVIEW_BATCH_SIZE, filteredStudents.length - visibleCount)} more`}
                quiet
                onPress={() => setVisibleCount((count) => count + PREVIEW_BATCH_SIZE)}
              />
            )}
          </>
        )}

        {!!downloadMessage && <Text style={screenStyles.success}>{downloadMessage}</Text>}
        <ErrorBanner message={error} />
      </View>

      <Modal
        animationType="slide"
        onRequestClose={() => setPreview(null)}
        presentationStyle="fullScreen"
        visible={preview !== null}
      >
        <SafeAreaView style={screenStyles.modalScreen} edges={["top", "bottom"]}>
          <View style={screenStyles.modalHeader}>
            <View style={screenStyles.modalHeading}>
              <Text style={screenStyles.sectionEyebrow}>STUDENT ID CARD PREVIEW</Text>
              <Text numberOfLines={1} style={screenStyles.modalTitle}>{preview?.title}</Text>
            </View>
            <Pressable
              accessibilityLabel="Close ID-card preview"
              accessibilityRole="button"
              onPress={() => setPreview(null)}
              style={screenStyles.closeButton}
            >
              <Text style={screenStyles.closeText}>Close</Text>
            </Pressable>
          </View>
          <View style={screenStyles.modalActions}>
            <ActionButton
              title="Print"
              disabled={generating || previewLoading || !preview}
              onPress={() => void printPreview()}
            />
            <ActionButton
              title={generating ? "Creating…" : "Download PDF"}
              quiet
              disabled={generating || !preview}
              onPress={() => preview && void downloadCardsFromPreview(preview)}
            />
          </View>
          <View style={screenStyles.webPreview}>
            {Platform.OS === "web" ? (
              createElement("iframe", {
                ref: previewFrame,
                title: `${preview?.title ?? "Student ID cards"} preview`,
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
                  setError(nativeEvent.description || "Could not load the ID-card preview.");
                }}
                source={{ html: preview?.html ?? "" }}
                style={screenStyles.nativeWebView}
              />
            )}
            {previewLoading && (
              <View style={screenStyles.previewLoading}>
                <ActivityIndicator color="#0F7A35" />
                <Text style={screenStyles.helperText}>Loading ID-card preview…</Text>
              </View>
            )}
          </View>
          {Platform.OS === "web" && (
            <Text style={screenStyles.printHint}>Print opens the browser print dialog. Download PDF saves or shares a copy.</Text>
          )}
          {!!downloadMessage && <Text style={screenStyles.success}>{downloadMessage}</Text>}
          <ErrorBanner message={error} />
        </SafeAreaView>
      </Modal>
    </PageShell>
  );

  async function downloadCardsFromPreview(currentPreview: PreviewState) {
    setGenerating(true);
    setError("");
    setDownloadMessage("");
    try {
      const result = await downloadReportPdf({ html: currentPreview.html, title: currentPreview.fileTitle });
      if (result === "cancelled") setDownloadMessage("PDF save cancelled.");
      else if (result === "saved") setDownloadMessage("ID-card PDF saved to your selected folder.");
      else if (result === "shared") setDownloadMessage("ID-card PDF is ready to share or save.");
      else setDownloadMessage("ID-card PDF sent to print.");
    } catch (downloadError) {
      setError(errorMessage(downloadError));
    } finally {
      setGenerating(false);
    }
  }
}

function StudentCardPreview({
  student,
  className,
  department,
  wide,
  dimensions,
  onPress,
}: {
  student: RecordItem;
  className: string;
  department: string;
  wide: boolean;
  dimensions: IdCardDimensions;
  onPress: () => void;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const name = String(student.fullName ?? "Student");
  const photo = studentPhotoUrl(student);
  const matricule = String(student.matricule ?? student.admissionNumber ?? `ID-${recordId(student).slice(-6).toUpperCase() || "STUDENT"}`);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "ST";
  const radius = Math.max(0, Math.min(30, dimensions.cornerRadius));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Preview ID card for ${name}`}
      onPress={onPress}
      style={({ pressed }) => [
        screenStyles.cardPreview,
        { aspectRatio: dimensions.width / dimensions.height, borderRadius: radius },
        wide ? screenStyles.cardPreviewHalf : screenStyles.cardPreviewFull,
        pressed && screenStyles.cardPressed,
      ]}
    >
      <View style={screenStyles.cardHeader}>
        <SchoolLogo size={30} style={screenStyles.cardLogo} />
        <View style={screenStyles.schoolCopy}>
          <Text style={screenStyles.schoolName}>MANFESS</Text>
          <Text style={screenStyles.schoolSubtitle}>STUDENT ID</Text>
        </View>
        <Text numberOfLines={1} style={screenStyles.classBadge}>{className}</Text>
      </View>
      <View style={screenStyles.cardBody}>
        <View style={screenStyles.studentPhoto}>
          {!photo || photoFailed ? (
            <Text style={screenStyles.photoInitials}>{initials}</Text>
          ) : (
            <Image
              onError={() => setPhotoFailed(true)}
              resizeMode="cover"
              source={{ uri: photo }}
              style={screenStyles.studentPhotoImage}
            />
          )}
        </View>
        <View style={screenStyles.studentCopy}>
          <View>
            <Text numberOfLines={2} style={screenStyles.studentName}>{name}</Text>
            <Text numberOfLines={1} style={screenStyles.studentMatricule}>{matricule}</Text>
          </View>
          <View style={screenStyles.detailRows}>
            <StudentDetail label="Department" value={department} />
            <StudentDetail label="Class" value={className} />
            <StudentDetail label="Date of birth" value={String(student.dob ?? "—")} />
            <StudentDetail label="Gender" value={String(student.gender ?? "—")} />
            <StudentDetail label="Parent phone" value={String(student.parentPhone ?? "—")} />
          </View>
        </View>
      </View>
      <View style={screenStyles.cardFooter}>
        <Text style={screenStyles.validity}>VALID {new Date().getFullYear()}</Text>
        <Text style={screenStyles.idCode}>{matricule.slice(-6).toUpperCase()}</Text>
      </View>
    </Pressable>
  );
}

function StudentDetail({ label, value }: { label: string; value: string }) {
  return (
    <View style={screenStyles.detailRow}>
      <Text numberOfLines={1} style={screenStyles.detailLabel}>{label}</Text>
      <Text numberOfLines={1} style={screenStyles.detailValue}>{value}</Text>
    </View>
  );
}

function FilterChip({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[screenStyles.chip, active && screenStyles.chipActive]}
    >
      <Text numberOfLines={1} style={[screenStyles.chipText, active && screenStyles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

function DimensionInput({ label, value, onChangeText }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
}) {
  return (
    <View style={screenStyles.dimensionField}>
      <Text style={screenStyles.controlLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType="decimal-pad"
        onChangeText={onChangeText}
        style={screenStyles.dimensionInput}
        value={value}
      />
    </View>
  );
}

function boundedNumber(value: string, fallback: number, minimum: number, maximum: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(minimum, Math.min(maximum, number));
}

function studentPhotoUrl(student: RecordItem): string {
  return [
    student.photoUrl,
    student.photoCloudinaryUrl,
    student.photoLocalUrl,
    student.photo,
    student.imageUrl,
    student.photo_url,
    student.image,
  ].find((value): value is string => typeof value === "string" && value.trim().length > 0) ?? "";
}

const screenStyles = StyleSheet.create({
  content: { gap: 13 },
  settingsCard: { padding: 14, gap: 8, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E8E8E3", borderRadius: 15 },
  sectionEyebrow: { color: "#0F7A35", fontSize: 8, fontWeight: "900", letterSpacing: 1.25 },
  sectionTitle: { color: "#121212", fontSize: 15, fontWeight: "900", marginTop: 3 },
  controlLabel: { color: "#555650", fontSize: 9, fontWeight: "800", letterSpacing: 0.45, marginTop: 5, marginBottom: 2 },
  chips: { flexDirection: "row", gap: 7, paddingVertical: 2, paddingRight: 8 },
  presetList: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { minHeight: 34, maxWidth: 250, justifyContent: "center", paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#F7F7F4" },
  chipActive: { borderColor: "#0F7A35", backgroundColor: "#E7F4EC" },
  chipText: { color: "#777872", fontSize: 9, fontWeight: "700" },
  chipTextActive: { color: "#0F7A35", fontWeight: "900" },
  dimensions: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  dimensionField: { flexGrow: 1, flexBasis: 125, minWidth: 105 },
  dimensionInput: { height: 40, paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FCFCFA", color: "#121212", fontSize: 12 },
  helperText: { color: "#777872", fontSize: 9, lineHeight: 14 },
  previewHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 },
  previewCopy: { flex: 1, minWidth: 150 },
  previewActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 7 },
  cardGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "flex-start" },
  cardPreview: { overflow: "hidden", backgroundColor: "#F6FBF7", borderWidth: 1, borderColor: "rgba(21,128,61,.2)", elevation: 2, shadowColor: "#15803D", shadowOpacity: 0.1, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } },
  cardPreviewFull: { width: "100%" },
  cardPreviewHalf: { width: "45%" },
  cardPressed: { opacity: 0.82 },
  cardHeader: { height: "26%", minHeight: 48, maxHeight: 72, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 11, backgroundColor: "#15803D" },
  cardLogo: { width: 30, height: 30, borderRadius: 5, backgroundColor: "#FFFFFF" },
  schoolCopy: { flex: 1, minWidth: 0 },
  schoolName: { color: "#FFFFFF", fontSize: 10, fontWeight: "900", letterSpacing: 1.1 },
  schoolSubtitle: { color: "#FFFFFF", fontSize: 7, letterSpacing: 1.2, opacity: 0.85, marginTop: 2 },
  classBadge: { maxWidth: "35%", overflow: "hidden", color: "#FFFFFF", backgroundColor: "#FFFFFF24", paddingHorizontal: 7, paddingVertical: 4, borderRadius: 99, fontSize: 7, fontWeight: "800" },
  cardBody: { flex: 1, minHeight: 0, flexDirection: "row", gap: 10, padding: 10 },
  studentPhoto: { width: 68, height: 68, overflow: "hidden", alignItems: "center", justifyContent: "center", borderRadius: 9, borderWidth: 1, borderColor: "#88BE97", backgroundColor: "#E8F5EC" },
  studentPhotoImage: { width: "100%", height: "100%" },
  photoInitials: { color: "#1F2937", fontSize: 19, fontWeight: "900" },
  studentCopy: { flex: 1, minWidth: 0, justifyContent: "space-between" },
  studentName: { color: "#121212", fontSize: 13, lineHeight: 16, fontWeight: "900" },
  studentMatricule: { color: "#15803D", fontSize: 8, fontWeight: "800", letterSpacing: 0.5, marginTop: 3 },
  detailRows: { gap: 3 },
  detailRow: { flexDirection: "row", justifyContent: "space-between", gap: 6 },
  detailLabel: { flexShrink: 0, color: "#15803D", fontSize: 6, fontWeight: "800", letterSpacing: 0.3, textTransform: "uppercase" },
  detailValue: { flex: 1, color: "#121212", fontSize: 7, fontWeight: "700", textAlign: "right" },
  cardFooter: { minHeight: 27, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 11, borderTopWidth: 1, borderTopColor: "#C8E0CE", backgroundColor: "#E8F5EC" },
  validity: { color: "#15803D", fontSize: 7, fontWeight: "800", letterSpacing: 0.7 },
  idCode: { color: "#15803D", backgroundColor: "#FFFFFF", overflow: "hidden", paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderColor: "#88BE97", borderRadius: 99, fontSize: 7, fontWeight: "900", letterSpacing: 1 },
  success: { color: "#12632E", fontSize: 10, fontWeight: "700", padding: 10, borderRadius: 9, backgroundColor: "#E7F4EC" },
  modalScreen: { flex: 1, backgroundColor: "#F7F7F4" },
  modalHeader: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14 },
  modalHeading: { flex: 1, minWidth: 0 },
  modalTitle: { color: "#121212", fontSize: 15, fontWeight: "900", marginTop: 3 },
  closeButton: { minHeight: 36, justifyContent: "center", paddingHorizontal: 12, borderRadius: 10, backgroundColor: "#E7F4EC" },
  closeText: { color: "#0F7A35", fontSize: 10, fontWeight: "800" },
  modalActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingHorizontal: 14, paddingBottom: 10 },
  webPreview: { flex: 1, overflow: "hidden", backgroundColor: "#FFFFFF" },
  nativeWebView: { flex: 1, backgroundColor: "#FFFFFF" },
  previewLoading: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "#FFFFFFE8" },
  printHint: { padding: 8, color: "#777872", fontSize: 8, textAlign: "center" },
});
