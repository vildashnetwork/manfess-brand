import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { AcademicSelect, type SelectOption } from "./AcademicSelect";
import { ErrorBanner, errorMessage, itemId, type RecordItem } from "./PortalUi";

const CLASS_NAMES = ["Beginers", "Olevel 3", "Olevel 4", "Olevel 5", "Alevel", "Graduated"];
const DEPARTMENTS = [
  "General",
  "Science",
  "Arts",
  "Commercial",
  "Electrical & Electronics",
  "Civil Engineering & Woodwork",
  "Mechanical",
  "Home Economics & Social",
  "Accounting",
  "Marketing & Sales",
  "Secretarial Administration & Communication",
  "Home Economics & Social Care",
];
const CYCLES = ["1st Cycle", "2nd Cycle"];

type ClassForm = {
  className: string;
  department: string;
  cycle: string;
  schoolSection: string;
  acedemicYear: string;
  classMasterId: string;
  ratePerPeriod: number;
  tuitionFee: number;
  tuitionInstallments: number;
  registrationFeeRequired: boolean;
  registrationFeeAmount: number;
};

export function ClassFormSheet({
  record,
  teachers,
  onSave,
  onClose,
}: {
  record: RecordItem | null;
  teachers: RecordItem[];
  onSave: (data: ClassForm) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<ClassForm>(() => makeForm(record));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const editing = Boolean(record);

  useEffect(() => {
    setForm(makeForm(record));
    setError("");
  }, [record]);

  const sectionTeachers = useMemo(() => teachers.filter((teacher) =>
    String(teacher.section ?? "englophone") === form.schoolSection,
  ), [teachers, form.schoolSection]);

  const academicYears = useMemo(() => {
    const current = new Date().getFullYear();
    const years = Array.from({ length: 3 }, (_, index) => `${current + index}-${current + index + 1}`);
    if (form.acedemicYear && !years.includes(form.acedemicYear)) years.push(form.acedemicYear);
    return years.map((year) => ({ label: year, value: year }));
  }, [form.acedemicYear]);

  const setCycle = (cycle: string) => {
    setForm((current) => ({
      ...current,
      cycle,
      ratePerPeriod: current.ratePerPeriod === (current.cycle === "1st Cycle" ? 500 : 700)
        ? cycle === "1st Cycle" ? 500 : 700
        : current.ratePerPeriod,
    }));
  };

  const setNumber = (key: "ratePerPeriod" | "tuitionFee" | "tuitionInstallments" | "registrationFeeAmount", value: string) => {
    const number = Number(value);
    setForm((current) => ({ ...current, [key]: Number.isFinite(number) ? Math.max(0, number) : 0 }));
    setError("");
  };

  const save = async () => {
    if (!form.className) return setError("Please select a class name.");
    if (!form.department) return setError("Department is required.");
    if (!form.cycle) return setError("Cycle is required.");
    if (!form.acedemicYear) return setError("Please select an academic year.");
    if (form.className !== "Graduated" && form.tuitionFee <= 0) return setError("Set a tuition amount greater than zero.");
    if (!Number.isInteger(form.tuitionInstallments) || form.tuitionInstallments < 1 || form.tuitionInstallments > 12) {
      return setError("Choose between 1 and 12 tuition installments.");
    }
    if (form.registrationFeeRequired && form.registrationFeeAmount <= 0) {
      return setError("Set the registration fee amount or turn off the registration fee requirement.");
    }
    setSaving(true);
    setError("");
    try {
      await onSave({
        ...form,
        tuitionFee: Math.max(0, Number(form.tuitionFee) || 0),
        ratePerPeriod: Math.max(0, Number(form.ratePerPeriod) || 0),
        tuitionInstallments: Math.max(1, Number(form.tuitionInstallments) || 1),
        registrationFeeAmount: form.registrationFeeRequired
          ? Math.max(0, Number(form.registrationFeeAmount) || 0)
          : 0,
      });
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const setField = <K extends keyof ClassForm>(key: K, value: ClassForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError("");
  };

  const classNameOptions: SelectOption[] = [
    { label: "Select class", value: "" },
    ...CLASS_NAMES.map((name) => ({ label: name, value: name })),
  ];
  const departmentOptions: SelectOption[] = [
    { label: "Select department", value: "" },
    ...DEPARTMENTS.map((department) => ({ label: department, value: department })),
  ];
  const cycleOptions: SelectOption[] = [
    { label: "Select cycle", value: "" },
    ...CYCLES.map((cycle) => ({ label: cycle, value: cycle })),
  ];
  const teacherOptions: SelectOption[] = [
    { label: "Select class master", value: "" },
    ...sectionTeachers.map((teacher) => ({
      label: String(teacher.name ?? teacher.fullName ?? "Teacher"),
      value: String(teacher._id ?? teacher.id ?? ""),
    })),
  ];

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible>
      <View style={formStyles.overlay}>
        <Pressable accessibilityLabel="Close class form" onPress={onClose} style={StyleSheet.absoluteFill} />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={formStyles.keyboardContainer}
        >
          <SafeAreaView edges={["bottom"]} style={formStyles.sheet}>
            <View style={formStyles.heading}>
              <View style={formStyles.headingCopy}>
                <Text style={formStyles.eyebrow}>CLASSES & SUBJECTS</Text>
                <Text style={formStyles.title}>{editing ? "Edit Class" : "Add Class"}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={formStyles.close}>
                <MaterialCommunityIcons name="close" size={20} color="#4B5563" />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={formStyles.scroll} contentContainerStyle={formStyles.fields}>
              <AcademicSelect label="Class Name *" options={classNameOptions} value={form.className} onChange={(value) => setField("className", value)} placeholder="Select class" />
              <AcademicSelect label="Department *" options={departmentOptions} value={form.department} onChange={(value) => setField("department", value)} placeholder="Select department" />
              <AcademicSelect label="Cycle *" options={cycleOptions} value={form.cycle} onChange={setCycle} placeholder="Select cycle" />
              <AcademicSelect label="Academic Year *" options={academicYears} value={form.acedemicYear} onChange={(value) => setField("acedemicYear", value)} placeholder="Select academic year" />
              <AcademicSelect label="Class Master *" options={teacherOptions} value={form.classMasterId} onChange={(value) => setField("classMasterId", value)} placeholder="Select class master" />
              {!sectionTeachers.length && <Text style={formStyles.help}>No teachers are available for this school section.</Text>}
              <NumberField
                label="Teacher Pay Per Period (FRS) *"
                value={form.ratePerPeriod}
                onChangeText={(value) => setNumber("ratePerPeriod", value)}
              />
              <NumberField
                label={`Student Tuition (XAF)${form.className === "Graduated" ? "" : " *"}`}
                value={form.tuitionFee}
                onChangeText={(value) => setNumber("tuitionFee", value)}
              />
              <NumberField
                label="Tuition Installments (1–12) *"
                keyboardType="number-pad"
                value={form.tuitionInstallments}
                onChangeText={(value) => setNumber("tuitionInstallments", value)}
              />
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: form.registrationFeeRequired }}
                onPress={() => setForm((current) => ({
                  ...current,
                  registrationFeeRequired: !current.registrationFeeRequired,
                  registrationFeeAmount: !current.registrationFeeRequired ? current.registrationFeeAmount : 0,
                }))}
                style={formStyles.switchRow}
              >
                <View style={formStyles.switchCopy}>
                  <Text style={formStyles.switchTitle}>Require a separate registration fee</Text>
                  <Text style={formStyles.help}>Add the registration fee to the student's total fees.</Text>
                </View>
                <Switch
                  value={form.registrationFeeRequired}
                  onValueChange={(value) => setForm((current) => ({
                    ...current,
                    registrationFeeRequired: value,
                    registrationFeeAmount: value ? current.registrationFeeAmount : 0,
                  }))}
                  trackColor={{ false: "#D6D8D2", true: "#9BC9A7" }}
                  thumbColor={form.registrationFeeRequired ? "#0F7A35" : "#FFFFFF"}
                />
              </Pressable>
              {form.registrationFeeRequired && (
                <NumberField
                  label="Registration Fee (XAF) *"
                  value={form.registrationFeeAmount}
                  onChangeText={(value) => setNumber("registrationFeeAmount", value)}
                />
              )}
              <ErrorBanner message={error} />
            </ScrollView>
            <View style={formStyles.actions}>
              <Pressable disabled={saving} onPress={onClose} style={formStyles.cancelButton}>
                <Text style={formStyles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable disabled={saving} onPress={() => void save()} style={[formStyles.saveButton, saving && formStyles.disabled]}>
                {saving && <ActivityIndicator color="#FFFFFF" size="small" />}
                <Text style={formStyles.saveText}>{saving ? "Saving…" : "Save Class"}</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function NumberField({
  label,
  keyboardType = "decimal-pad",
  value,
  onChangeText,
}: {
  label: string;
  keyboardType?: "decimal-pad" | "number-pad";
  value: number;
  onChangeText: (value: string) => void;
}) {
  return (
    <View style={formStyles.field}>
      <Text style={formStyles.label}>{label}</Text>
      <TextInput
        keyboardType={keyboardType}
        onChangeText={onChangeText}
        style={formStyles.input}
        value={String(value)}
        accessibilityLabel={label}
      />
    </View>
  );
}

function makeForm(record: RecordItem | null): ClassForm {
  const cycle = String(record?.cycle ?? "1st Cycle");
  const year = new Date().getFullYear();
  return {
    className: String(record?.className ?? ""),
    department: String(record?.department ?? "Science"),
    cycle,
    schoolSection: String(record?.schoolSection ?? record?.section ?? "englophone"),
    acedemicYear: String(record?.acedemicYear ?? record?.academicYear ?? `${year}-${year + 1}`),
    classMasterId: itemId(record?.classMasterId),
    ratePerPeriod: Math.max(0, Number(record?.ratePerPeriod) || (cycle === "1st Cycle" ? 500 : 700)),
    tuitionFee: Math.max(0, Number(record?.tuitionFee) || 0),
    tuitionInstallments: Math.max(1, Number(record?.tuitionInstallments) || 1),
    registrationFeeRequired: Boolean(record?.registrationFeeRequired),
    registrationFeeAmount: Math.max(0, Number(record?.registrationFeeAmount) || 0),
  };
}

const formStyles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000070" },
  keyboardContainer: { width: "100%", maxHeight: "96%", alignItems: "center", justifyContent: "flex-end" },
  sheet: { width: "100%", maxWidth: 620, maxHeight: "100%", padding: 18, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, borderColor: "#FFFFFF", backgroundColor: "#FFFFFF" },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  headingCopy: { flex: 1, gap: 3 },
  eyebrow: { color: "#0F7A35", fontSize: 8, fontWeight: "900", letterSpacing: 1.2 },
  title: { color: "#121212", fontSize: 21, fontWeight: "900" },
  close: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#F7F7F4" },
  scroll: { flexShrink: 1 },
  fields: { gap: 12, paddingBottom: 10 },
  field: { gap: 5 },
  label: { color: "#555650", fontSize: 9, fontWeight: "800", letterSpacing: 0.45 },
  input: { minHeight: 42, paddingHorizontal: 11, borderRadius: 9, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FCFCFA", color: "#121212", fontSize: 12 },
  switchRow: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  switchCopy: { flex: 1, gap: 3 },
  switchTitle: { color: "#121212", fontSize: 10, fontWeight: "800" },
  help: { color: "#777872", fontSize: 9, lineHeight: 14 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingTop: 12, marginTop: 4, borderTopWidth: 1, borderTopColor: "#EFF0EC" },
  cancelButton: { minHeight: 42, justifyContent: "center", paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: "#E8E8E3" },
  cancelText: { color: "#121212", fontSize: 10, fontWeight: "800" },
  saveButton: { minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 15, borderRadius: 10, backgroundColor: "#0F7A35" },
  saveText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
  disabled: { opacity: 0.55 },
});
