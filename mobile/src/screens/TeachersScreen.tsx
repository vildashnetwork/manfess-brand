import { useMemo, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import type { User } from "../types";
import { apiDelete, apiPost, apiPut } from "../api";
import {
  EmptyState,
  ErrorBanner,
  Loading,
  PageShell,
  errorMessage,
  itemId,
  recordId,
  type RecordItem,
  useRecords,
} from "./PortalUi";
import { TeacherFormSheet, teacherFormData, type TeacherFormData } from "./TeacherFormSheet";

type TeacherView = TeacherFormData & { source: RecordItem };

export function TeachersScreen({ user }: { user: User }) {
  const teachers = useRecords("/users?role=teacher");
  const subjects = useRecords("/subjects");
  const classes = useRecords("/classes");
  const [search, setSearch] = useState("");
  const [selectedTeacher, setSelectedTeacher] = useState<TeacherFormData | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [screenWidth, setScreenWidth] = useState(0);
  const [deletingId, setDeletingId] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [exportMessage, setExportMessage] = useState("");

  const teacherRecords = useMemo(() => teachers.items
    .filter((item) => String(item.role ?? "teacher").trim().toLowerCase() === "teacher")
    .map((source) => ({ ...teacherFormData(source), source })), [teachers.items]);
  const filteredTeachers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return teacherRecords;
    return teacherRecords.filter((teacher) =>
      [teacher.fullName, teacher.email, teacher.phone, teacher.qualification]
        .some((value) => value.toLowerCase().includes(query)),
    );
  }, [teacherRecords, search]);

  const onLayout = (event: LayoutChangeEvent) => setScreenWidth(event.nativeEvent.layout.width);
  const canManage = user.role === "admin" || user.role === "super_admin";
  const isLoading = teachers.loading || subjects.loading || classes.loading;
  const loadError = teachers.error || subjects.error || classes.error;

  const saveTeacher = async (data: TeacherFormData) => {
    const payload = {
      name: data.fullName.trim(),
      username: data.email.trim(),
      phone: data.phone.trim(),
      role: data.role || "teacher",
      section: data.section || "englophone",
      qualification: data.qualification.trim(),
      subjectIds: data.subjectIds,
      classIds: data.classIds,
      acedemicYear: data.acedemicYear.trim(),
    };
    if (data.id) await apiPut(`/users/${encodeURIComponent(data.id)}`, payload);
    else await apiPost("/users", payload);
    await teachers.refresh();
    setFormOpen(false);
    setSelectedTeacher(null);
  };

  const deleteTeacher = async (teacher: TeacherView) => {
    const id = teacher.id ?? "";
    if (!id) {
      setDeleteError("Could not delete this teacher because the record ID is missing.");
      return;
    }
    setDeletingId(id);
    setDeleteError("");
    try {
      await apiDelete(`/users/${encodeURIComponent(id)}`);
      await teachers.refresh();
    } catch (deleteFailure) {
      setDeleteError(`Could not delete ${teacher.fullName}: ${errorMessage(deleteFailure)}`);
    } finally {
      setDeletingId("");
    }
  };

  const confirmDelete = (teacher: TeacherView) => {
    const message = `Delete ${teacher.fullName}? This cannot be undone.`;
    if (Platform.OS === "web") {
      if (window.confirm(message)) void deleteTeacher(teacher);
      return;
    }
    Alert.alert("Delete teacher", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void deleteTeacher(teacher) },
    ]);
  };

  const exportPeriodsCsv = async () => {
    setExporting(true);
    setExportError("");
    setExportMessage("");
    try {
      const headers = [
        "S/N",
        "Teacher Name",
        "O'Level 3 & 4 Periods",
        "A'Level & O'Level 5 Periods",
        "Total Amount",
      ];
      const escapeCsv = (value: string | number) => {
        const text = String(value).replace(/\r?\n/g, " ");
        const safeText = /^[\t ]*[=+\-@]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
      };
      const rows = teacherRecords.map((teacher, index) => [index + 1, teacher.fullName, "", "", ""]);
      const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n")}`;
      const date = new Date().toISOString().slice(0, 10);
      const filename = `teacher-periods-and-amounts-${date}.csv`;

      if (Platform.OS === "web") {
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
        setExportMessage(`Downloaded CSV for ${teacherRecords.length} teachers.`);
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
        setExportMessage(`CSV saved for ${teacherRecords.length} teachers.`);
      } else {
        const cacheDirectory = FileSystem.cacheDirectory;
        if (!cacheDirectory) throw new Error("A temporary folder is unavailable for the CSV export.");
        const uri = `${cacheDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 });
        if (!await Sharing.isAvailableAsync()) {
          throw new Error("Sharing is not available on this device to save the CSV.");
        }
        await Sharing.shareAsync(uri, { mimeType: "text/csv", dialogTitle: "Teacher periods CSV" });
        setExportMessage(`CSV ready for ${teacherRecords.length} teachers.`);
      }
    } catch (exportFailure) {
      setExportError(errorMessage(exportFailure));
    } finally {
      setExporting(false);
    }
  };

  const retry = () => {
    teachers.refresh();
    subjects.refresh();
    classes.refresh();
  };

  return (
    <PageShell title="Teachers" subtitle="Manage teaching staff, assignments, and periods.">
      <View onLayout={onLayout} style={screenStyles.content}>
        <View style={screenStyles.heading}>
          <View style={screenStyles.headingCopy}>
            <Text style={screenStyles.title}>Teachers</Text>
            <Text style={screenStyles.subtitle}>{teacherRecords.length} active faculty members</Text>
          </View>
          <View style={screenStyles.headerActions}>
            <ScreenButton
              icon="download-outline"
              label={exporting ? "Preparing…" : "Download periods CSV"}
              disabled={exporting}
              onPress={() => void exportPeriodsCsv()}
              quiet
            />
            {canManage && (
              <ScreenButton
                icon="plus"
                label="Add Teacher"
                disabled={isLoading}
                onPress={() => { setSelectedTeacher(null); setFormOpen(true); }}
              />
            )}
          </View>
        </View>

        <View style={screenStyles.searchWrap}>
          <MaterialCommunityIcons name="magnify" size={19} color="#96978F" />
          <TextInput
            accessibilityLabel="Search teachers by name, email, or phone"
            value={search}
            onChangeText={setSearch}
            placeholder="Search teachers by name, email, phone…"
            placeholderTextColor="#96978F"
            returnKeyType="search"
            style={screenStyles.searchInput}
          />
          {!!search && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear teacher search"
              onPress={() => setSearch("")}
              style={screenStyles.clearSearch}
            >
              <MaterialCommunityIcons name="close" size={17} color="#777872" />
            </Pressable>
          )}
        </View>

        {loadError ? <ErrorBanner message={loadError} onRetry={retry} /> : null}
        {deleteError ? <ErrorBanner message={deleteError} /> : null}
        {exportError ? <ErrorBanner message={exportError} /> : null}
        {!!exportMessage && <Text style={screenStyles.success}>{exportMessage}</Text>}

        {isLoading ? (
          <Loading label="Loading teachers…" />
        ) : filteredTeachers.length === 0 ? (
          <EmptyState label={search ? `No teachers found matching "${search}".` : "No teachers found."} />
        ) : (
          <View style={screenStyles.grid}>
            {filteredTeachers.map((teacher) => {
              const teacherSubjects = subjectsForTeacher(teacher, subjects.items);
              const teacherClasses = classesForTeacher(teacher, subjects.items, classes.items);
              return (
                <View
                  key={teacher.id || recordId(teacher.source)}
                  style={[
                    screenStyles.teacherCard,
                    screenWidth >= 720 && screenStyles.teacherCardHalf,
                  ]}
                >
                  <View style={screenStyles.teacherHeader}>
                    <View style={screenStyles.avatar}>
                      <Text style={screenStyles.avatarText}>{initials(teacher.fullName)}</Text>
                    </View>
                    <View style={screenStyles.teacherHeading}>
                      <Text numberOfLines={1} style={screenStyles.teacherName}>{teacher.fullName}</Text>
                      <Text numberOfLines={1} style={screenStyles.qualification}>
                        {teacher.qualification || "No qualification"}
                      </Text>
                    </View>
                    {canManage && (
                      <View style={screenStyles.cardActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Edit ${teacher.fullName}`}
                          onPress={() => { setSelectedTeacher(teacher); setFormOpen(true); }}
                          style={screenStyles.iconButton}
                        >
                          <MaterialCommunityIcons name="pencil-outline" size={17} color="#555650" />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Delete ${teacher.fullName}`}
                          disabled={Boolean(deletingId)}
                          onPress={() => confirmDelete(teacher)}
                          style={[screenStyles.iconButton, screenStyles.deleteButton, Boolean(deletingId) && screenStyles.disabled]}
                        >
                          <MaterialCommunityIcons name="trash-can-outline" size={17} color="#B42318" />
                        </Pressable>
                      </View>
                    )}
                  </View>

                  <View style={screenStyles.contactRows}>
                    <ContactRow icon="email-outline" value={teacher.email || "No username"} />
                    <ContactRow icon="phone-outline" value={teacher.phone || "No phone number"} />
                    <View style={screenStyles.contactRow}>
                      <MaterialCommunityIcons name="book-open-variant" size={16} color="#777872" />
                      <View style={screenStyles.tagList}>
                        {teacherSubjects.map((subject, index) => (
                          <Text key={recordId(subject) || index} style={screenStyles.subjectTag}>
                            {String(subject.code ?? subject.name ?? "Subject")}
                          </Text>
                        ))}
                        {!teacherSubjects.length && <Text style={screenStyles.muted}>No subjects assigned</Text>}
                      </View>
                    </View>
                  </View>

                  <View style={screenStyles.classesSection}>
                    <Text style={screenStyles.classesLabel}>ASSIGNED CLASSES</Text>
                    <View style={screenStyles.tagList}>
                      {teacherClasses.map((schoolClass, index) => (
                        <Text key={recordId(schoolClass) || index} style={screenStyles.classTag}>
                          {String(schoolClass.className ?? schoolClass.name ?? "Class")}
                          {schoolClass.department ? `  ${String(schoolClass.department)}` : ""}
                        </Text>
                      ))}
                      {!teacherClasses.length && <Text style={screenStyles.muted}>No classes assigned</Text>}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {formOpen && (
        <TeacherFormSheet
          teacher={selectedTeacher}
          subjects={subjects.items}
          classes={classes.items}
          onSave={saveTeacher}
          onClose={() => { setFormOpen(false); setSelectedTeacher(null); }}
        />
      )}
    </PageShell>
  );
}

function ContactRow({ icon, value }: { icon: "email-outline" | "phone-outline"; value: string }) {
  return (
    <View style={screenStyles.contactRow}>
      <MaterialCommunityIcons name={icon} size={16} color="#777872" />
      <Text style={screenStyles.contactText}>{value}</Text>
    </View>
  );
}

function ScreenButton({
  icon,
  label,
  onPress,
  disabled = false,
  quiet = false,
}: {
  icon: "download-outline" | "plus";
  label: string;
  onPress: () => void;
  disabled?: boolean;
  quiet?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        screenStyles.headerButton,
        quiet && screenStyles.headerButtonQuiet,
        disabled && screenStyles.disabled,
        pressed && screenStyles.pressed,
      ]}
    >
      <MaterialCommunityIcons name={icon} size={17} color={quiet ? "#121212" : "#FFFFFF"} />
      <Text style={[screenStyles.headerButtonText, quiet && screenStyles.headerButtonQuietText]}>{label}</Text>
    </Pressable>
  );
}

function subjectsForTeacher(teacher: TeacherView, subjects: RecordItem[]): RecordItem[] {
  return subjects.filter((subject) => {
    const assignments = records(subject.classTeacherAssignments);
    if (assignments.length) {
      return assignments.some((assignment) => ids(assignment.teacherIds).includes(teacher.id ?? ""));
    }
    return ids(subject.teacherIds).includes(teacher.id ?? "") ||
      teacher.subjectIds.includes(recordId(subject));
  });
}

function classesForTeacher(
  teacher: TeacherView,
  subjects: RecordItem[],
  classes: RecordItem[],
): RecordItem[] {
  return classes.filter((schoolClass) => {
    const classId = recordId(schoolClass);
    return subjects.some((subject) => {
      if (!ids(subject.classIds).includes(classId)) return false;
      const assignments = records(subject.classTeacherAssignments);
      if (assignments.length) {
        return assignments.some((assignment) =>
          itemId(assignment.classId) === classId && ids(assignment.teacherIds).includes(teacher.id ?? ""),
        );
      }
      return (
        ids(subject.teacherIds).includes(teacher.id ?? "") ||
        teacher.subjectIds.includes(recordId(subject))
      ) && teacher.classIds.includes(classId);
    });
  });
}

function records(value: unknown): RecordItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is RecordItem => Boolean(item) && typeof item === "object");
}

function ids(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (typeof item === "string" || typeof item === "number") return String(item);
    if (item && typeof item === "object") {
      const nested = item as Record<string, unknown>;
      return String(nested._id ?? nested.id ?? "");
    }
    return "";
  }).filter(Boolean);
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}

const screenStyles = StyleSheet.create({
  content: { width: "100%", gap: 14 },
  heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 },
  headingCopy: { flex: 1, minWidth: 160 },
  title: { color: "#121212", fontSize: 24, fontWeight: "900", letterSpacing: -0.5 },
  subtitle: { color: "#777872", fontSize: 10, marginTop: 4 },
  headerActions: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  headerButton: { minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 12, borderRadius: 10, backgroundColor: "#15803D", borderWidth: 1, borderColor: "#15803D" },
  headerButtonQuiet: { backgroundColor: "#FFFFFF", borderColor: "#E8E8E3" },
  headerButtonText: { color: "#FFFFFF", fontSize: 9, fontWeight: "800" },
  headerButtonQuietText: { color: "#121212" },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  searchWrap: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, borderRadius: 11, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  searchInput: { flex: 1, minWidth: 0, height: 42, color: "#121212", fontSize: 11 },
  clearSearch: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  teacherCard: { width: "100%", padding: 15, borderRadius: 16, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  teacherCardHalf: { width: "48.5%" },
  teacherHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  avatar: { width: 46, height: 46, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: "#15803D1A" },
  avatarText: { color: "#15803D", fontSize: 14, fontWeight: "900" },
  teacherHeading: { flex: 1, minWidth: 0 },
  teacherName: { color: "#121212", fontSize: 13, fontWeight: "900" },
  qualification: { color: "#777872", fontSize: 9, marginTop: 3 },
  cardActions: { flexDirection: "row", gap: 3 },
  iconButton: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#F7F7F4" },
  deleteButton: { backgroundColor: "#FEF3F2" },
  contactRows: { gap: 9 },
  contactRow: { minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: 8 },
  contactText: { flex: 1, color: "#777872", fontSize: 9, lineHeight: 15 },
  tagList: { flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 },
  subjectTag: { overflow: "hidden", color: "#15803D", backgroundColor: "#15803D1A", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, fontSize: 8, fontWeight: "900" },
  muted: { color: "#999B94", fontSize: 8 },
  classesSection: { gap: 8, paddingTop: 12, marginTop: 12, borderTopWidth: 1, borderTopColor: "#F0F0EC" },
  classesLabel: { color: "#999B94", fontSize: 8, fontWeight: "900", letterSpacing: 1.2 },
  classTag: { overflow: "hidden", color: "#4B5563", backgroundColor: "#F3F4F1", paddingHorizontal: 8, paddingVertical: 5, borderRadius: 999, fontSize: 8, fontWeight: "700" },
  success: { color: "#12632E", fontSize: 10, fontWeight: "700", padding: 10, borderRadius: 9, backgroundColor: "#E7F4EC" },
});
