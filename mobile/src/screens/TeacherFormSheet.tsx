import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { ErrorBanner, errorMessage, recordId, type RecordItem } from "./PortalUi";

export type TeacherFormData = {
  id?: string;
  fullName: string;
  qualification: string;
  phone: string;
  email: string;
  section: string;
  subjectIds: string[];
  classIds: string[];
  role: string;
  acedemicYear: string;
};

const STEPS = ["Profile", "Account", "Assignments", "Review"];
const ROLES = [
  { label: "Teacher", value: "teacher" },
  { label: "Admin", value: "admin" },
  { label: "Bursar", value: "bursar" },
];

export function TeacherFormSheet({
  teacher,
  subjects,
  classes,
  onSave,
  onClose,
}: {
  teacher: TeacherFormData | null;
  subjects: RecordItem[];
  classes: RecordItem[];
  onSave: (teacher: TeacherFormData) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<TeacherFormData>(() => makeEmptyTeacher(classes));
  const [step, setStep] = useState(0);
  const [subjectSearch, setSubjectSearch] = useState("");
  const [classSearch, setClassSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const editing = Boolean(teacher);

  useEffect(() => {
    setForm(teacher ? { ...teacher, subjectIds: [...teacher.subjectIds], classIds: [...teacher.classIds] } : makeEmptyTeacher(classes));
    setStep(0);
    setSubjectSearch("");
    setClassSearch("");
    setError("");
  }, [teacher]);

  const filteredSubjects = useMemo(() => {
    const query = subjectSearch.trim().toLowerCase();
    return subjects.filter((subject) =>
      String(subject.section ?? "englophone") === form.section &&
      (!query || `${String(subject.name ?? "")} ${String(subject.code ?? "")}`.toLowerCase().includes(query)),
    );
  }, [subjects, subjectSearch, form.section]);

  const filteredClasses = useMemo(() => {
    const query = classSearch.trim().toLowerCase();
    return classes.filter((schoolClass) =>
      String(schoolClass.schoolSection ?? schoolClass.section ?? "englophone") === form.section &&
      (!query || String(schoolClass.className ?? schoolClass.name ?? "").toLowerCase().includes(query)),
    );
  }, [classes, classSearch, form.section]);

  const update = <K extends keyof TeacherFormData>(key: K, value: TeacherFormData[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const toggle = (key: "subjectIds" | "classIds", id: string) => {
    setForm((current) => ({
      ...current,
      [key]: current[key].includes(id)
        ? current[key].filter((value) => value !== id)
        : [...current[key], id],
    }));
  };

  const validateProfile = () => {
    if (!form.fullName.trim()) return "Full name is required.";
    return "";
  };

  const validateAccount = () => {
    if (!form.email.trim()) return "Username is required.";
    if (!form.phone.trim()) return "Phone number is required.";
    if (!form.acedemicYear.trim()) return "Academic year is required.";
    return "";
  };

  const continueStep = () => {
    const validationError = step === 0 ? validateProfile() : step === 1 ? validateAccount() : "";
    if (validationError) {
      setError(validationError);
      return;
    }
    setError("");
    setStep((current) => Math.min(current + 1, STEPS.length - 1));
  };

  const save = async () => {
    if (!editing && step < STEPS.length - 1) {
      continueStep();
      return;
    }
    const validationError = validateProfile() || validateAccount();
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave({ ...form, fullName: form.fullName.trim(), email: form.email.trim(), phone: form.phone.trim() });
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const showProfile = editing || step === 0;
  const showAccount = editing || step === 1;
  const showAssignments = editing || step === 2;
  const showReview = !editing && step === 3;

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible>
      <View style={sheetStyles.overlay}>
        <Pressable accessibilityLabel="Close teacher form" onPress={onClose} style={StyleSheet.absoluteFill} />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={sheetStyles.keyboardContainer}
        >
          <SafeAreaView edges={["bottom"]} style={sheetStyles.sheet}>
            <View style={sheetStyles.heading}>
              <View style={sheetStyles.headingCopy}>
                <Text style={sheetStyles.eyebrow}>MANFESS · TEACHER DIRECTORY</Text>
                <Text style={sheetStyles.title}>{editing ? "Edit Teacher" : "Add Teacher"}</Text>
                {!editing && <Text style={sheetStyles.subtitle}>Step {step + 1} of {STEPS.length} · {STEPS[step]}</Text>}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={sheetStyles.close}>
                <MaterialCommunityIcons name="close" size={20} color="#4B5563" />
              </Pressable>
            </View>

            {!editing && (
              <View style={sheetStyles.progressBlock}>
                <View style={sheetStyles.progressTrack}>
                  <View style={[sheetStyles.progressFill, { width: `${((step + 1) / STEPS.length) * 100}%` }]} />
                </View>
                <View style={sheetStyles.steps}>
                  {STEPS.map((label, index) => (
                    <Pressable
                      key={label}
                      accessibilityRole="button"
                      accessibilityState={{ selected: index === step, disabled: index >= step || saving }}
                      disabled={index >= step || saving}
                      onPress={() => { setError(""); setStep(index); }}
                      style={sheetStyles.step}
                    >
                      <View style={[sheetStyles.stepNumber, index <= step && sheetStyles.stepNumberActive]}>
                        <Text style={[sheetStyles.stepNumberText, index <= step && sheetStyles.stepNumberTextActive]}>
                          {index < step ? "✓" : index + 1}
                        </Text>
                      </View>
                      <Text numberOfLines={1} style={[sheetStyles.stepLabel, index === step && sheetStyles.stepLabelActive]}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            <ScrollView
              keyboardShouldPersistTaps="handled"
              style={sheetStyles.formScroll}
              contentContainerStyle={sheetStyles.formContent}
            >
              {showProfile && (
                <View style={sheetStyles.section}>
                  {!editing && <Text style={sheetStyles.sectionTitle}>Teacher profile</Text>}
                  <TeacherInput
                    autoFocus={!editing}
                    label="Full Name *"
                    onChangeText={(value) => update("fullName", value)}
                    value={form.fullName}
                  />
                  <TeacherInput
                    label="Qualification"
                    onChangeText={(value) => update("qualification", value)}
                    placeholder="e.g. BEd, MSc"
                    value={form.qualification}
                  />
                </View>
              )}

              {showAccount && (
                <View style={sheetStyles.section}>
                  {!editing && <Text style={sheetStyles.sectionTitle}>Account and school year</Text>}
                  <TeacherInput
                    label="Username *"
                    onChangeText={(value) => update("email", value)}
                    placeholder="Unique username"
                    value={form.email}
                  />
                  <TeacherInput
                    keyboardType="phone-pad"
                    label="Phone *"
                    onChangeText={(value) => update("phone", value)}
                    placeholder="Phone number"
                    value={form.phone}
                  />
                  <TeacherInput
                    label="Academic Year *"
                    onChangeText={(value) => update("acedemicYear", value)}
                    placeholder="2026-2027"
                    value={form.acedemicYear}
                  />
                  <Text style={sheetStyles.label}>Role</Text>
                  <View style={sheetStyles.choiceRow}>
                    {ROLES.map((role) => (
                      <ChoiceChip
                        key={role.value}
                        active={form.role === role.value}
                        label={role.label}
                        onPress={() => update("role", role.value)}
                      />
                    ))}
                  </View>
                </View>
              )}

              {showAssignments && (
                <View style={sheetStyles.section}>
                  {!editing && <Text style={sheetStyles.sectionTitle}>Subject and class assignments</Text>}
                  <Text style={sheetStyles.help}>
                    To assign a teacher to a specific subject in selected classes, configure class-by-class assignments under Classes › Subjects.
                  </Text>
                  <AssignmentGroup
                    count={form.subjectIds.length}
                    emptyLabel="No subjects available"
                    items={filteredSubjects}
                    label="Subjects"
                    onSearch={setSubjectSearch}
                    onToggle={(id) => toggle("subjectIds", id)}
                    placeholder="Search subjects…"
                    search={subjectSearch}
                    selectedIds={form.subjectIds}
                    valueOf={(subject) => `${String(subject.code ?? "SUB")} · ${String(subject.name ?? "Subject")}`}
                  />
                  <AssignmentGroup
                    count={form.classIds.length}
                    emptyLabel="No classes available"
                    items={filteredClasses}
                    label="Classes"
                    onSearch={setClassSearch}
                    onToggle={(id) => toggle("classIds", id)}
                    placeholder="Search classes…"
                    search={classSearch}
                    selectedIds={form.classIds}
                    valueOf={(schoolClass) => {
                      const name = String(schoolClass.className ?? schoolClass.name ?? "Class");
                      const department = String(schoolClass.department ?? "");
                      return department ? `${name} (${department})` : name;
                    }}
                  />
                </View>
              )}

              {showReview && (
                <View style={sheetStyles.section}>
                  <Text style={sheetStyles.sectionTitle}>Review teacher information</Text>
                  <View style={sheetStyles.reviewGrid}>
                    <ReviewItem label="Full name" value={form.fullName} />
                    <ReviewItem label="Qualification" value={form.qualification || "Not provided"} />
                    <ReviewItem label="Username" value={form.email} />
                    <ReviewItem label="Phone" value={form.phone} />
                    <ReviewItem label="Academic year" value={form.acedemicYear} />
                    <ReviewItem label="Role" value={form.role} />
                    <ReviewItem label="Subjects" value={form.subjectIds.map((id) =>
                      subjects.find((subject) => recordId(subject) === id)?.name,
                    ).filter(Boolean).join(", ") || "None assigned"} />
                    <ReviewItem label="Classes" value={form.classIds.map((id) => {
                      const schoolClass = classes.find((item) => recordId(item) === id);
                      return schoolClass
                        ? `${String(schoolClass.className ?? schoolClass.name ?? "Class")}${schoolClass.department ? ` ${String(schoolClass.department)}` : ""}`
                        : "";
                    }).filter(Boolean).join(", ") || "None assigned"} />
                  </View>
                </View>
              )}
              <ErrorBanner message={error} />
            </ScrollView>

            <View style={sheetStyles.actions}>
              <Pressable disabled={saving} onPress={onClose} style={sheetStyles.secondaryButton}>
                <Text style={sheetStyles.secondaryText}>Cancel</Text>
              </Pressable>
              {!editing && step > 0 && (
                <Pressable
                  disabled={saving}
                  onPress={() => { setError(""); setStep((current) => Math.max(0, current - 1)); }}
                  style={sheetStyles.secondaryButton}
                >
                  <Text style={sheetStyles.secondaryText}>Back</Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => void save()}
                style={[sheetStyles.primaryButton, saving && sheetStyles.disabled]}
              >
                {saving && <ActivityIndicator color="#FFFFFF" size="small" />}
                <Text style={sheetStyles.primaryText}>
                  {saving ? "Saving…" : editing ? "Update Teacher" : step < STEPS.length - 1 ? "Continue" : "Add Teacher"}
                </Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function AssignmentGroup({
  count,
  emptyLabel,
  items,
  label,
  onSearch,
  onToggle,
  placeholder,
  search,
  selectedIds,
  valueOf,
}: {
  count: number;
  emptyLabel: string;
  items: RecordItem[];
  label: string;
  onSearch: (value: string) => void;
  onToggle: (id: string) => void;
  placeholder: string;
  search: string;
  selectedIds: string[];
  valueOf: (item: RecordItem) => string;
}) {
  return (
    <View style={sheetStyles.assignment}>
      <View style={sheetStyles.assignmentHeader}>
        <Text style={sheetStyles.label}>{label} (Select Multiple)</Text>
        <Text style={sheetStyles.selectedCount}>{count} selected</Text>
      </View>
      <TextInput
        accessibilityLabel={placeholder}
        onChangeText={onSearch}
        placeholder={placeholder}
        placeholderTextColor="#96978F"
        style={sheetStyles.search}
        value={search}
      />
      <ScrollView nestedScrollEnabled style={sheetStyles.assignmentList}>
        <View style={sheetStyles.choiceRow}>
          {items.map((item, index) => {
            const id = recordId(item);
            const active = selectedIds.includes(id);
            return (
              <ChoiceChip
                key={id || index}
                active={active}
                label={valueOf(item)}
                onPress={() => onToggle(id)}
              />
            );
          })}
          {!items.length && <Text style={sheetStyles.help}>{emptyLabel}</Text>}
        </View>
      </ScrollView>
      <Text style={sheetStyles.help}>
        {count ? `${count} ${label.toLowerCase()} selected` : `Tap ${label.toLowerCase()} to select them`}
      </Text>
    </View>
  );
}

function TeacherInput({
  autoFocus = false,
  keyboardType = "default",
  label,
  onChangeText,
  placeholder,
  value,
}: {
  autoFocus?: boolean;
  keyboardType?: "default" | "phone-pad";
  label: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  value: string;
}) {
  return (
    <View style={sheetStyles.field}>
      <Text style={sheetStyles.label}>{label}</Text>
      <TextInput
        autoFocus={autoFocus}
        keyboardType={keyboardType}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#96978F"
        style={sheetStyles.input}
        value={value}
      />
    </View>
  );
}

function ChoiceChip({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[sheetStyles.choice, active && sheetStyles.choiceActive]}
    >
      <Text style={[sheetStyles.choiceText, active && sheetStyles.choiceTextActive]}>{label}{active ? "  ✓" : ""}</Text>
    </Pressable>
  );
}

function ReviewItem({ label, value }: { label: string; value: string }) {
  return (
    <View style={sheetStyles.reviewItem}>
      <Text style={sheetStyles.reviewLabel}>{label}</Text>
      <Text numberOfLines={2} style={sheetStyles.reviewValue}>{value || "—"}</Text>
    </View>
  );
}

function makeEmptyTeacher(classes: RecordItem[]): TeacherFormData {
  const defaultSection = String(classes[0]?.schoolSection ?? classes[0]?.section ?? "englophone");
  const now = new Date();
  const start = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return {
    fullName: "",
    qualification: "",
    phone: "",
    email: "",
    section: defaultSection,
    subjectIds: [],
    classIds: [],
    role: "teacher",
    acedemicYear: `${start}-${start + 1}`,
  };
}

export function teacherFormData(item: RecordItem): TeacherFormData {
  return {
    id: recordId(item),
    fullName: String(item.name ?? item.fullName ?? ""),
    qualification: String(item.qualification ?? ""),
    phone: String(item.phone ?? ""),
    email: String(item.username ?? item.email ?? ""),
    section: String(item.section ?? "englophone"),
    subjectIds: stringIds(item.subjectIds),
    classIds: stringIds(item.classIds),
    role: String(item.role ?? "teacher"),
    acedemicYear: String(item.acedemicYear ?? item.academicYear ?? ""),
  };
}

function stringIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (typeof entry === "string" || typeof entry === "number") return String(entry);
    if (entry && typeof entry === "object") {
      const record = entry as Record<string, unknown>;
      return String(record._id ?? record.id ?? "");
    }
    return "";
  }).filter(Boolean);
}

const sheetStyles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000070" },
  keyboardContainer: { width: "100%", maxHeight: "96%", alignItems: "center", justifyContent: "flex-end" },
  sheet: { width: "100%", maxWidth: 720, maxHeight: "100%", backgroundColor: "#FFFFFF", borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, borderWidth: 1, borderColor: "#FFFFFF" },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  headingCopy: { flex: 1, gap: 3 },
  eyebrow: { color: "#0F7A35", fontSize: 8, fontWeight: "900", letterSpacing: 1.2 },
  title: { color: "#121212", fontSize: 21, fontWeight: "900" },
  subtitle: { color: "#777872", fontSize: 10 },
  close: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#F7F7F4" },
  progressBlock: { padding: 12, marginBottom: 11, borderRadius: 13, backgroundColor: "#F7F9F5", borderWidth: 1, borderColor: "#E6ECE3" },
  progressTrack: { height: 5, overflow: "hidden", borderRadius: 5, backgroundColor: "#E5E9E1" },
  progressFill: { height: 5, borderRadius: 5, backgroundColor: "#0F7A35" },
  steps: { flexDirection: "row", justifyContent: "space-between", gap: 5, marginTop: 11 },
  step: { flex: 1, minWidth: 0, alignItems: "center", gap: 4 },
  stepNumber: { width: 25, height: 25, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: "#E8EAE5" },
  stepNumberActive: { backgroundColor: "#0F7A35" },
  stepNumberText: { color: "#777872", fontSize: 9, fontWeight: "900" },
  stepNumberTextActive: { color: "#FFFFFF" },
  stepLabel: { color: "#777872", fontSize: 7, fontWeight: "700" },
  stepLabelActive: { color: "#0F7A35", fontWeight: "900" },
  formScroll: { flexShrink: 1 },
  formContent: { gap: 15, paddingBottom: 10 },
  section: { gap: 12 },
  sectionTitle: { color: "#121212", fontSize: 14, fontWeight: "900" },
  field: { gap: 5 },
  label: { color: "#555650", fontSize: 9, fontWeight: "800", letterSpacing: 0.45 },
  input: { minHeight: 44, paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FCFCFA", color: "#121212", fontSize: 12 },
  help: { color: "#777872", fontSize: 9, lineHeight: 14 },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  choice: { minHeight: 34, justifyContent: "center", paddingHorizontal: 11, borderRadius: 999, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  choiceActive: { borderColor: "#0F7A35", backgroundColor: "#0F7A35" },
  choiceText: { color: "#4B5563", fontSize: 9, fontWeight: "700" },
  choiceTextActive: { color: "#FFFFFF", fontWeight: "900" },
  assignment: { gap: 8 },
  assignmentHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  selectedCount: { color: "#0F7A35", fontSize: 9, fontWeight: "900" },
  search: { height: 38, paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF", color: "#121212", fontSize: 11 },
  assignmentList: { maxHeight: 150, padding: 2 },
  reviewGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  reviewItem: { flexGrow: 1, flexBasis: 130, padding: 10, borderRadius: 10, backgroundColor: "#F7F8F5", borderWidth: 1, borderColor: "#E9EBE5" },
  reviewLabel: { color: "#777872", fontSize: 8, fontWeight: "800", letterSpacing: 0.5 },
  reviewValue: { color: "#121212", fontSize: 10, fontWeight: "800", marginTop: 5 },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, paddingTop: 12, marginTop: 4, borderTopWidth: 1, borderTopColor: "#EFF0EC" },
  secondaryButton: { minHeight: 42, justifyContent: "center", paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  secondaryText: { color: "#121212", fontSize: 10, fontWeight: "800" },
  primaryButton: { minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 15, borderRadius: 10, backgroundColor: "#0F7A35" },
  primaryText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
  disabled: { opacity: 0.55 },
});
