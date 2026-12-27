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
import { AcademicSelect } from "./AcademicSelect";
import { ErrorBanner, errorMessage, recordId, type RecordItem } from "./PortalUi";

type ClassTeacherAssignment = { classId: string; teacherIds: string[] };

type SubjectForm = {
  name: string;
  code: string;
  section: string;
  coefficient: number;
  cycle: string;
  periodsPerWeek: number;
  periodsByClass: Record<string, number>;
  classIds: string[];
  teacherIds: string[];
  classTeacherAssignments: ClassTeacherAssignment[];
};

const CYCLES = ["1st Cycle", "2nd Cycle"];

export function SubjectFormSheet({
  record,
  classes,
  teachers,
  onSave,
  onClose,
}: {
  record: RecordItem | null;
  classes: RecordItem[];
  teachers: RecordItem[];
  onSave: (subject: SubjectForm) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<SubjectForm>(() => makeForm(record));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const editing = Boolean(record);

  useEffect(() => {
    setForm(makeForm(record));
    setError("");
  }, [record]);

  const sectionClasses = useMemo(() => classes.filter((schoolClass) =>
    String(schoolClass.schoolSection ?? "englophone") === form.section,
  ), [classes, form.section]);
  const sectionTeachers = useMemo(() => teachers.filter((teacher) =>
    String(teacher.section ?? "englophone") === form.section,
  ), [teachers, form.section]);

  const setField = <K extends keyof SubjectForm>(key: K, value: SubjectForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError("");
  };

  const toggleClass = (classId: string) => {
    setForm((current) => {
      if (current.classIds.includes(classId)) {
        const periodsByClass = { ...current.periodsByClass };
        delete periodsByClass[classId];
        return {
          ...current,
          classIds: current.classIds.filter((id) => id !== classId),
          classTeacherAssignments: current.classTeacherAssignments.filter((assignment) => assignment.classId !== classId),
          periodsByClass,
        };
      }
      return {
        ...current,
        classIds: [...current.classIds, classId],
        classTeacherAssignments: [...current.classTeacherAssignments, { classId, teacherIds: [] }],
      };
    });
    setError("");
  };

  const setClassPeriods = (classId: string, text: string) => {
    const periods = Math.max(1, Math.min(20, Number(text) || 1));
    setForm((current) => ({
      ...current,
      periodsByClass: { ...current.periodsByClass, [classId]: periods },
    }));
    setError("");
  };

  const toggleClassTeacher = (classId: string, teacherId: string) => {
    setForm((current) => {
      const assignment = current.classTeacherAssignments.find((item) => item.classId === classId);
      const currentTeacherIds = assignment?.teacherIds ?? [];
      const teacherIds = currentTeacherIds.includes(teacherId)
        ? currentTeacherIds.filter((id) => id !== teacherId)
        : [...currentTeacherIds, teacherId];
      return {
        ...current,
        classTeacherAssignments: [
          ...current.classTeacherAssignments.filter((item) => item.classId !== classId),
          { classId, teacherIds },
        ],
      };
    });
    setError("");
  };

  const save = async () => {
    if (!form.name.trim()) return setError("Subject name is required.");
    if (!form.code.trim()) return setError("Subject code is required.");
    if (!Number.isFinite(form.coefficient) || form.coefficient < 1) return setError("Coefficient must be at least 1.");
    if (!form.cycle) return setError("Cycle is required.");
    if (!Number.isFinite(form.periodsPerWeek) || form.periodsPerWeek < 1) return setError("Periods per week must be at least 1.");

    const periodsByClass = Object.fromEntries(form.classIds.flatMap((classId) => {
      const override = Number(form.periodsByClass[classId]);
      return Number.isFinite(override) && override >= 1
        ? [[classId, Math.max(1, Math.min(20, Math.floor(override)))]]
        : [];
    }));
    const classTeacherAssignments = form.classTeacherAssignments
      .filter((assignment) => form.classIds.includes(assignment.classId))
      .map((assignment) => ({
        classId: assignment.classId,
        teacherIds: [...new Set(assignment.teacherIds)],
      }));
    const teacherIds = [...new Set(classTeacherAssignments.flatMap((assignment) => assignment.teacherIds))];

    setSaving(true);
    setError("");
    try {
      await onSave({
        ...form,
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        coefficient: Number(form.coefficient),
        periodsPerWeek: Math.max(1, Math.min(20, Number(form.periodsPerWeek) || 4)),
        periodsByClass,
        classTeacherAssignments,
        teacherIds,
      });
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible>
      <View style={formStyles.overlay}>
        <Pressable accessibilityLabel="Close subject form" onPress={onClose} style={StyleSheet.absoluteFill} />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={formStyles.keyboardContainer}
        >
          <SafeAreaView edges={["bottom"]} style={formStyles.sheet}>
            <View style={formStyles.heading}>
              <View style={formStyles.headingCopy}>
                <Text style={formStyles.eyebrow}>CLASSES & SUBJECTS</Text>
                <Text style={formStyles.title}>{editing ? "Edit Subject" : "Add Subject"}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={formStyles.close}>
                <MaterialCommunityIcons name="close" size={20} color="#4B5563" />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={formStyles.scroll} contentContainerStyle={formStyles.fields}>
              <View style={formStyles.twoColumns}>
                <SubjectInput label="Name *" value={form.name} onChangeText={(value) => setField("name", value)} placeholder="e.g. Mathematics" />
                <SubjectInput label="Code *" value={form.code} onChangeText={(value) => setField("code", value.toUpperCase())} placeholder="e.g. MATH101" />
                <SubjectInput
                  label="Coefficient *"
                  value={String(form.coefficient)}
                  onChangeText={(value) => setField("coefficient", Number(value) || 0)}
                  keyboardType="number-pad"
                />
                <View style={formStyles.field}>
                  <AcademicSelect
                    label="Cycle *"
                    value={form.cycle}
                    options={[
                      { label: "Select cycle", value: "" },
                      ...CYCLES.map((cycle) => ({ label: cycle, value: cycle })),
                    ]}
                    onChange={(value) => setField("cycle", value)}
                    placeholder="Select cycle"
                  />
                </View>
                <SubjectInput
                  label="Default Periods / Week *"
                  value={String(form.periodsPerWeek)}
                  onChangeText={(value) => setField("periodsPerWeek", Math.max(0, Number(value) || 0))}
                  keyboardType="number-pad"
                />
              </View>
              <Text style={formStyles.help}>
                The default is used for every assigned class during timetable auto-generation. Set class-specific values below.
              </Text>

              <View style={formStyles.section}>
                <Text style={formStyles.sectionLabel}>ASSIGNED TO CLASSES</Text>
                <View style={formStyles.chips}>
                  {sectionClasses.map((schoolClass, index) => {
                    const id = recordId(schoolClass);
                    const active = form.classIds.includes(id);
                    return (
                      <SelectionChip
                        key={id || index}
                        active={active}
                        label={classLabel(schoolClass)}
                        onPress={() => toggleClass(id)}
                      />
                    );
                  })}
                  {!sectionClasses.length && <Text style={formStyles.help}>No classes available.</Text>}
                </View>
              </View>

              {!!form.classIds.length && (
                <View style={formStyles.section}>
                  <Text style={formStyles.sectionLabel}>PERIODS PER WEEK BY CLASS</Text>
                  {sectionClasses.filter((schoolClass) => form.classIds.includes(recordId(schoolClass))).map((schoolClass) => {
                    const classId = recordId(schoolClass);
                    const assignment = form.classTeacherAssignments.find((item) => item.classId === classId);
                    return (
                      <View key={classId} style={formStyles.classAssignment}>
                        <View style={formStyles.assignmentHeading}>
                          <Text numberOfLines={2} style={formStyles.className}>{classLabel(schoolClass)}</Text>
                          <View style={formStyles.periodInputWrap}>
                            <TextInput
                              accessibilityLabel={`Periods per week for ${classLabel(schoolClass)}`}
                              keyboardType="number-pad"
                              onChangeText={(value) => setClassPeriods(classId, value)}
                              style={formStyles.periodInput}
                              value={String(form.periodsByClass[classId] ?? form.periodsPerWeek ?? 4)}
                            />
                            <Text style={formStyles.periodUnit}>/ week</Text>
                          </View>
                        </View>
                        <View style={formStyles.chips}>
                          {sectionTeachers.map((teacher, index) => {
                            const id = recordId(teacher);
                            return (
                              <SelectionChip
                                key={id || index}
                                active={assignment?.teacherIds.includes(id) ?? false}
                                label={String(teacher.name ?? teacher.fullName ?? "Teacher")}
                                onPress={() => toggleClassTeacher(classId, id)}
                              />
                            );
                          })}
                          {!sectionTeachers.length && <Text style={formStyles.help}>No teachers available.</Text>}
                        </View>
                      </View>
                    );
                  })}
                  <Text style={formStyles.help}>Choose teachers separately for each class. Leave the period count unchanged to use the default.</Text>
                </View>
              )}

              <ErrorBanner message={error} />
            </ScrollView>
            <View style={formStyles.actions}>
              <Pressable disabled={saving} onPress={onClose} style={formStyles.cancelButton}>
                <Text style={formStyles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable disabled={saving} onPress={() => void save()} style={[formStyles.saveButton, saving && formStyles.disabled]}>
                {saving && <ActivityIndicator color="#FFFFFF" size="small" />}
                <Text style={formStyles.saveText}>{saving ? "Saving…" : "Save Subject"}</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function SubjectInput({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = "default",
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "number-pad";
}) {
  return (
    <View style={formStyles.field}>
      <Text style={formStyles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={keyboardType}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#96978F"
        style={formStyles.input}
        value={value}
      />
    </View>
  );
}

function SelectionChip({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[formStyles.chip, active && formStyles.chipActive]}
    >
      <Text style={[formStyles.chipText, active && formStyles.chipTextActive]}>{label}{active ? "  ✓" : ""}</Text>
    </Pressable>
  );
}

function classLabel(schoolClass: RecordItem): string {
  const name = String(schoolClass.className ?? schoolClass.name ?? "Class");
  return schoolClass.department ? `${name} ${String(schoolClass.department)}` : name;
}

function makeForm(record: RecordItem | null): SubjectForm {
  const classIds = ids(record?.classIds);
  const rawAssignments = records(record?.classTeacherAssignments);
  const classTeacherAssignments = rawAssignments.length
    ? rawAssignments.map((assignment) => ({
      classId: id(assignment.classId),
      teacherIds: ids(assignment.teacherIds),
    }))
    : classIds.map((classId) => ({
      classId,
      teacherIds: ids(record?.teacherIds),
    }));
  const rawPeriodsByClass = record?.periodsByClass && typeof record.periodsByClass === "object"
    ? record.periodsByClass as Record<string, unknown>
    : {};
  const periodsByClass = Object.fromEntries(Object.entries(rawPeriodsByClass).map(([classId, periods]) => [
    classId,
    Math.max(1, Math.min(20, Number(periods) || 1)),
  ]));
  return {
    name: String(record?.name ?? ""),
    code: String(record?.code ?? ""),
    section: String(record?.section ?? "englophone"),
    coefficient: Math.max(1, Number(record?.coefficient) || 1),
    cycle: String(record?.cycle ?? "1st Cycle"),
    periodsPerWeek: Math.max(1, Math.min(20, Number(record?.periodsPerWeek) || 4)),
    periodsByClass,
    classIds,
    teacherIds: ids(record?.teacherIds),
    classTeacherAssignments,
  };
}

function records(value: unknown): RecordItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is RecordItem => Boolean(item) && typeof item === "object");
}

function ids(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(id).filter(Boolean);
}

function id(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object") {
    const item = value as Record<string, unknown>;
    return String(item._id ?? item.id ?? "");
  }
  return "";
}

const formStyles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000070" },
  keyboardContainer: { width: "100%", maxHeight: "96%", alignItems: "center", justifyContent: "flex-end" },
  sheet: { width: "100%", maxWidth: 720, maxHeight: "100%", padding: 18, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, borderColor: "#FFFFFF", backgroundColor: "#FFFFFF" },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  headingCopy: { flex: 1, gap: 3 },
  eyebrow: { color: "#0F7A35", fontSize: 8, fontWeight: "900", letterSpacing: 1.2 },
  title: { color: "#121212", fontSize: 21, fontWeight: "900" },
  close: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#F7F7F4" },
  scroll: { flexShrink: 1 },
  fields: { gap: 12, paddingBottom: 10 },
  twoColumns: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  field: { flexGrow: 1, flexBasis: 150, minWidth: 125, gap: 5 },
  label: { color: "#555650", fontSize: 9, fontWeight: "800", letterSpacing: 0.45 },
  input: { minHeight: 42, paddingHorizontal: 11, borderRadius: 9, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FCFCFA", color: "#121212", fontSize: 12 },
  help: { color: "#777872", fontSize: 9, lineHeight: 14 },
  section: { gap: 9 },
  sectionLabel: { color: "#777872", fontSize: 8, fontWeight: "900", letterSpacing: 1.1 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { minHeight: 33, justifyContent: "center", paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  chipActive: { borderColor: "#0F7A35", backgroundColor: "#0F7A35" },
  chipText: { color: "#4B5563", fontSize: 9, fontWeight: "700" },
  chipTextActive: { color: "#FFFFFF", fontWeight: "900" },
  classAssignment: { gap: 9, padding: 11, borderRadius: 10, backgroundColor: "#F7F7F4" },
  assignmentHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 9 },
  className: { flex: 1, color: "#374151", fontSize: 10, fontWeight: "800" },
  periodInputWrap: { flexDirection: "row", alignItems: "center", gap: 6 },
  periodInput: { width: 55, height: 34, textAlign: "center", color: "#121212", fontSize: 11, borderRadius: 8, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  periodUnit: { color: "#777872", fontSize: 8 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingTop: 12, marginTop: 4, borderTopWidth: 1, borderTopColor: "#EFF0EC" },
  cancelButton: { minHeight: 42, justifyContent: "center", paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: "#E8E8E3" },
  cancelText: { color: "#121212", fontSize: 10, fontWeight: "800" },
  saveButton: { minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 15, borderRadius: 10, backgroundColor: "#0F7A35" },
  saveText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
  disabled: { opacity: 0.55 },
});
