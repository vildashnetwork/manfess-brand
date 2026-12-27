import { useMemo, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { User } from "../types";
import { apiDelete, apiPost, apiPut } from "../api";
import {
  ActionButton,
  EmptyState,
  ErrorBanner,
  Loading,
  PageShell,
  SearchInput,
  errorMessage,
  itemId,
  recordId,
  type RecordItem,
  useRecords,
} from "./PortalUi";
import { AcademicSelect, type SelectOption } from "./AcademicSelect";
import { ClassFormSheet } from "./ClassFormSheet";
import { SubjectFormSheet } from "./SubjectFormSheet";

type ActiveTab = "classes" | "subjects";
type ClassFormData = {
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
type SubjectFormData = {
  name: string;
  code: string;
  section: string;
  coefficient: number;
  cycle: string;
  periodsPerWeek: number;
  periodsByClass: Record<string, number>;
  classIds: string[];
  teacherIds: string[];
  classTeacherAssignments: { classId: string; teacherIds: string[] }[];
};

export function ClassesScreen({ user }: { user: User }) {
  const classes = useRecords("/classes");
  const subjects = useRecords("/subjects");
  const teachers = useRecords("/users?role=teacher");
  const [tab, setTab] = useState<ActiveTab>("classes");
  const [classSearch, setClassSearch] = useState("");
  const [classDepartment, setClassDepartment] = useState("");
  const [classCycle, setClassCycle] = useState("");
  const [classYear, setClassYear] = useState("");
  const [subjectSearch, setSubjectSearch] = useState("");
  const [subjectCycle, setSubjectCycle] = useState("");
  const [subjectClassId, setSubjectClassId] = useState("");
  const [subjectTeacherId, setSubjectTeacherId] = useState("");
  const [classFormOpen, setClassFormOpen] = useState(false);
  const [subjectFormOpen, setSubjectFormOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<RecordItem | null>(null);
  const [editingSubject, setEditingSubject] = useState<RecordItem | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deletingId, setDeletingId] = useState("");
  const [screenWidth, setScreenWidth] = useState(0);

  const canManage = user.role === "admin" || user.role === "super_admin";
  const departments = useMemo(() => uniqueValues(classes.items.map((item) => item.department)), [classes.items]);
  const classCycles = useMemo(() => uniqueValues(classes.items.map((item) => item.cycle)), [classes.items]);
  const academicYears = useMemo(
    () => uniqueValues(classes.items.map((item) => item.acedemicYear ?? item.academicYear)).reverse(),
    [classes.items],
  );
  const subjectCycles = useMemo(() => uniqueValues(subjects.items.map((item) => item.cycle)), [subjects.items]);
  const filteredClasses = useMemo(() => {
    const query = classSearch.trim().toLowerCase();
    return classes.items.filter((schoolClass) => {
      const name = String(schoolClass.className ?? schoolClass.name ?? "");
      const department = String(schoolClass.department ?? "");
      const year = String(schoolClass.acedemicYear ?? schoolClass.academicYear ?? "");
      if (query && !`${name} ${department}`.toLowerCase().includes(query) && !year.toLowerCase().includes(query)) return false;
      if (classDepartment && department !== classDepartment) return false;
      if (classCycle && String(schoolClass.cycle ?? "") !== classCycle) return false;
      if (classYear && year !== classYear) return false;
      return true;
    });
  }, [classes.items, classSearch, classDepartment, classCycle, classYear]);
  const filteredSubjects = useMemo(() => {
    const query = subjectSearch.trim().toLowerCase();
    return subjects.items.filter((subject) => {
      const name = String(subject.name ?? "");
      const code = String(subject.code ?? "");
      if (query && !name.toLowerCase().includes(query) && !code.toLowerCase().includes(query)) return false;
      if (subjectCycle && String(subject.cycle ?? "") !== subjectCycle) return false;
      if (subjectClassId && !ids(subject.classIds).includes(subjectClassId)) return false;
      if (subjectTeacherId && !ids(subject.teacherIds).includes(subjectTeacherId)) return false;
      return true;
    });
  }, [subjects.items, subjectSearch, subjectCycle, subjectClassId, subjectTeacherId]);

  const hasClassFilters = Boolean(classSearch || classDepartment || classCycle || classYear);
  const hasSubjectFilters = Boolean(subjectSearch || subjectCycle || subjectClassId || subjectTeacherId);
  const retry = () => {
    classes.refresh();
    subjects.refresh();
    teachers.refresh();
  };
  const refreshData = () => {
    classes.refresh();
    subjects.refresh();
    teachers.refresh();
  };

  const saveClass = async (data: ClassFormData) => {
    const payload = {
      className: data.className,
      department: data.department,
      cycle: data.cycle,
      schoolSection: data.schoolSection || "englophone",
      acedemicYear: data.acedemicYear,
      classMasterId: data.classMasterId,
      ratePerPeriod: Number(data.ratePerPeriod) || 0,
      tuitionFee: Number(data.tuitionFee) || 0,
      tuitionInstallments: Number(data.tuitionInstallments) || 1,
      registrationFeeRequired: data.registrationFeeRequired,
      registrationFeeAmount: data.registrationFeeRequired ? Number(data.registrationFeeAmount) || 0 : 0,
    };
    if (editingClass) await apiPut(`/classes/${encodeURIComponent(recordId(editingClass))}`, payload);
    else await apiPost("/classes", payload);
    refreshData();
    setClassFormOpen(false);
    setEditingClass(null);
  };

  const saveSubject = async (data: SubjectFormData) => {
    const payload = {
      name: data.name.trim(),
      code: data.code.trim().toUpperCase(),
      section: data.section || "englophone",
      coefficient: data.coefficient,
      cycle: data.cycle,
      periodsPerWeek: Math.max(1, Math.min(20, Number(data.periodsPerWeek) || 4)),
      periodsByClass: data.periodsByClass,
      classIds: data.classIds,
      teacherIds: [...new Set(data.classTeacherAssignments.flatMap((assignment) => assignment.teacherIds))],
      classTeacherAssignments: data.classTeacherAssignments
        .filter((assignment) => data.classIds.includes(assignment.classId))
        .map((assignment) => ({
          classId: assignment.classId,
          teacherIds: [...new Set(assignment.teacherIds)],
        })),
    };
    if (editingSubject) await apiPut(`/subjects/${encodeURIComponent(recordId(editingSubject))}`, payload);
    else await apiPost("/subjects", payload);
    refreshData();
    setSubjectFormOpen(false);
    setEditingSubject(null);
  };

  const deleteItem = async (kind: ActiveTab, item: RecordItem) => {
    const id = recordId(item);
    if (!/^[0-9a-fA-F]{24}$/.test(id)) {
      setDeleteError(`Cannot delete: invalid ${kind === "classes" ? "class" : "subject"} ID.`);
      return;
    }
    setDeletingId(id);
    setDeleteError("");
    try {
      await apiDelete(`/${kind}/${encodeURIComponent(id)}`);
      refreshData();
    } catch (deleteFailure) {
      setDeleteError(`Could not delete ${String(item.className ?? item.name ?? "record")}: ${errorMessage(deleteFailure)}`);
    } finally {
      setDeletingId("");
    }
  };

  const confirmDelete = (kind: ActiveTab, item: RecordItem) => {
    const label = kind === "classes" ? "class" : "subject";
    const name = String(item.className ?? item.name ?? label);
    const message = `Delete ${name}? This cannot be undone.`;
    if (Platform.OS === "web") {
      if (window.confirm(message)) void deleteItem(kind, item);
      return;
    }
    Alert.alert(`Delete ${label}`, message, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void deleteItem(kind, item) },
    ]);
  };

  const openClassForm = (item?: RecordItem) => {
    setEditingClass(item ?? null);
    setClassFormOpen(true);
  };
  const openSubjectForm = (item?: RecordItem) => {
    setEditingSubject(item ?? null);
    setSubjectFormOpen(true);
  };
  const closeClassForm = () => {
    setClassFormOpen(false);
    setEditingClass(null);
  };
  const closeSubjectForm = () => {
    setSubjectFormOpen(false);
    setEditingSubject(null);
  };

  const classFilterOptions = (label: string, values: string[]) => [
    { label, value: "" },
    ...values.map((option) => ({ label: option, value: option })),
  ] satisfies SelectOption[];
  const onLayout = (event: LayoutChangeEvent) => setScreenWidth(event.nativeEvent.layout.width);
  const classWide = screenWidth >= 760;

  return (
    <PageShell title="Classes & Subjects" subtitle="Cameroonian secondary structure · Forms 1–Upper 6th · Arts / Science / Commercial.">
      <View onLayout={onLayout} style={screenStyles.content}>
        <View style={screenStyles.tabs}>
          {(["classes", "subjects"] as const).map((item) => {
            const active = tab === item;
            return (
              <Pressable
                key={item}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setTab(item)}
                style={[screenStyles.tab, active && screenStyles.tabActive]}
              >
                <Text style={[screenStyles.tabText, active && screenStyles.tabTextActive]}>
                  {item === "classes" ? `Classes (${classes.items.length})` : `Subjects (${subjects.items.length})`}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {classes.error || subjects.error || teachers.error ? (
          <ErrorBanner message={classes.error || subjects.error || teachers.error} onRetry={retry} />
        ) : null}
        {deleteError ? <ErrorBanner message={deleteError} /> : null}

        {tab === "classes" ? (
          <View style={screenStyles.panel}>
            <View style={screenStyles.panelHeader}>
              <View style={screenStyles.panelHeading}>
                <Text style={screenStyles.panelTitle}>
                  Classes ({filteredClasses.length}{hasClassFilters ? ` of ${classes.items.length}` : ""})
                </Text>
                <Text style={screenStyles.panelSubtitle}>Fees, class master, and academic year</Text>
              </View>
              {canManage && (
                <ActionButton title="+ Class" onPress={() => openClassForm()} disabled={classes.loading} />
              )}
            </View>
            <View style={screenStyles.filters}>
              <SearchInput
                value={classSearch}
                onChangeText={setClassSearch}
                placeholder="Search class or academic year…"
              />
              <View style={screenStyles.filterGrid}>
                <FilterSelect
                  label="Department"
                  placeholder="All Departments"
                  options={classFilterOptions("All Departments", departments)}
                  value={classDepartment}
                  onChange={setClassDepartment}
                />
                <FilterSelect
                  label="Cycle"
                  placeholder="All Cycles"
                  options={classFilterOptions("All Cycles", classCycles)}
                  value={classCycle}
                  onChange={setClassCycle}
                />
                <FilterSelect
                  label="Academic year"
                  placeholder="All Years"
                  options={classFilterOptions("All Years", academicYears)}
                  value={classYear}
                  onChange={setClassYear}
                />
              </View>
              {hasClassFilters && <ClearFilters onPress={() => {
                setClassSearch("");
                setClassDepartment("");
                setClassCycle("");
                setClassYear("");
              }} />}
            </View>
            {classes.loading ? (
              <Loading label="Loading classes…" />
            ) : filteredClasses.length ? (
              <View style={screenStyles.recordsGrid}>
                {filteredClasses.map((schoolClass, index) => (
                  <ClassCard
                    key={recordId(schoolClass) || index}
                    classRecord={schoolClass}
                    teachers={teachers.items}
                    canManage={canManage}
                    wide={classWide}
                    deleting={deletingId === recordId(schoolClass)}
                    onEdit={() => openClassForm(schoolClass)}
                    onDelete={() => confirmDelete("classes", schoolClass)}
                  />
                ))}
              </View>
            ) : (
              <EmptyState label={classes.items.length === 0 ? 'No classes found. Click "Class" to create one.' : "No classes match your filters."} />
            )}
          </View>
        ) : (
          <View style={screenStyles.panel}>
            <View style={screenStyles.panelHeader}>
              <View style={screenStyles.panelHeading}>
                <Text style={screenStyles.panelTitle}>
                  Subjects ({filteredSubjects.length}{hasSubjectFilters ? ` of ${subjects.items.length}` : ""})
                </Text>
                <Text style={screenStyles.panelSubtitle}>Coefficients, class periods, and teacher assignments</Text>
              </View>
              {canManage && (
                <ActionButton title="+ Subject" onPress={() => openSubjectForm()} disabled={subjects.loading} />
              )}
            </View>
            <View style={screenStyles.filters}>
              <SearchInput
                value={subjectSearch}
                onChangeText={setSubjectSearch}
                placeholder="Search subject or code…"
              />
              <View style={screenStyles.filterGrid}>
                <FilterSelect
                  label="Cycle"
                  placeholder="All Cycles"
                  options={classFilterOptions("All Cycles", subjectCycles)}
                  value={subjectCycle}
                  onChange={setSubjectCycle}
                />
                <FilterSelect
                  label="Class"
                  placeholder="All Classes"
                  options={[
                    { label: "All Classes", value: "" },
                    ...classes.items.map((item) => ({
                      label: `${String(item.className ?? item.name ?? "Class")} ${String(item.department ?? "")}`.trim(),
                      value: recordId(item),
                    })),
                  ]}
                  value={subjectClassId}
                  onChange={setSubjectClassId}
                />
                <FilterSelect
                  label="Teacher"
                  placeholder="All Teachers"
                  options={[
                    { label: "All Teachers", value: "" },
                    ...teachers.items.map((item) => ({
                      label: String(item.name ?? item.fullName ?? "Teacher"),
                      value: recordId(item),
                    })),
                  ]}
                  value={subjectTeacherId}
                  onChange={setSubjectTeacherId}
                />
              </View>
              {hasSubjectFilters && <ClearFilters onPress={() => {
                setSubjectSearch("");
                setSubjectCycle("");
                setSubjectClassId("");
                setSubjectTeacherId("");
              }} />}
            </View>
            {subjects.loading ? (
              <Loading label="Loading subjects…" />
            ) : filteredSubjects.length ? (
              <View style={screenStyles.recordsGrid}>
                {filteredSubjects.map((subject, index) => (
                  <SubjectCard
                    key={recordId(subject) || index}
                    subject={subject}
                    classes={classes.items}
                    teachers={teachers.items}
                    canManage={canManage}
                    wide={classWide}
                    deleting={deletingId === recordId(subject)}
                    onEdit={() => openSubjectForm(subject)}
                    onDelete={() => confirmDelete("subjects", subject)}
                  />
                ))}
              </View>
            ) : (
              <EmptyState label={subjects.items.length === 0 ? 'No subjects found. Click "Subject" to create one.' : "No subjects match your filters."} />
            )}
          </View>
        )}

        {classFormOpen && (
          <ClassFormSheet
            record={editingClass}
            teachers={teachers.items}
            onSave={saveClass}
            onClose={closeClassForm}
          />
        )}
        {subjectFormOpen && (
          <SubjectFormSheet
            record={editingSubject}
            classes={classes.items}
            teachers={teachers.items}
            onSave={saveSubject}
            onClose={closeSubjectForm}
          />
        )}
      </View>
    </PageShell>
  );
}

function ClassCard({
  classRecord,
  teachers,
  canManage,
  wide,
  deleting,
  onEdit,
  onDelete,
}: {
  classRecord: RecordItem;
  teachers: RecordItem[];
  canManage: boolean;
  wide: boolean;
  deleting: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const classMasterId = itemId(classRecord.classMasterId);
  const classMaster = teachers.find((teacher) => recordId(teacher) === classMasterId);
  const cycle = String(classRecord.cycle ?? "—");
  const rate = Number(classRecord.ratePerPeriod) || (cycle === "1st Cycle" ? 500 : 700);
  const tuition = Number(classRecord.tuitionFee) || 0;
  const installments = Math.max(1, Number(classRecord.tuitionInstallments) || 1);
  const registrationRequired = Boolean(classRecord.registrationFeeRequired);
  const registrationAmount = Number(classRecord.registrationFeeAmount) || 0;
  const year = String(classRecord.acedemicYear ?? classRecord.academicYear ?? "—");

  return (
    <View style={[screenStyles.recordCard, wide && screenStyles.recordCardHalf]}>
      <View style={screenStyles.recordHeader}>
        <View style={screenStyles.recordHeaderCopy}>
          <Text numberOfLines={2} style={screenStyles.recordTitle}>{String(classRecord.className ?? classRecord.name ?? "Class")}</Text>
          <Text numberOfLines={1} style={screenStyles.recordSubtitle}>{String(classRecord.department ?? "—")} · {cycle}</Text>
        </View>
        {canManage && <RecordActions deleting={deleting} onEdit={onEdit} onDelete={onDelete} label="class" />}
      </View>
      <View style={screenStyles.detailGrid}>
        <DataPoint label="Teacher pay / period" value={`${rate.toLocaleString()} FRS`} />
        <DataPoint label="Tuition" value={`${tuition.toLocaleString()} XAF`} />
        <DataPoint label="Installments" value={String(installments)} />
        <DataPoint label="Registration" value={registrationRequired ? `${registrationAmount.toLocaleString()} XAF required` : "Not required"} />
        <DataPoint label="Academic year" value={year} />
        <DataPoint label="Class master" value={String(classMaster?.name ?? classMaster?.fullName ?? "Not assigned")} />
      </View>
    </View>
  );
}

function SubjectCard({
  subject,
  classes,
  teachers,
  canManage,
  wide,
  deleting,
  onEdit,
  onDelete,
}: {
  subject: RecordItem;
  classes: RecordItem[];
  teachers: RecordItem[];
  canManage: boolean;
  wide: boolean;
  deleting: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const teacherIds = ids(subject.teacherIds);
  const subjectTeachers = teachers.filter((teacher) => teacherIds.includes(recordId(teacher)));
  const classIds = ids(subject.classIds);
  const subjectClasses = classes.filter((schoolClass) => classIds.includes(recordId(schoolClass)));
  const periodsByClass = subject.periodsByClass && typeof subject.periodsByClass === "object"
    ? subject.periodsByClass as Record<string, unknown>
    : {};
  const hasOverrides = Object.keys(periodsByClass).length > 0;
  const periodsPerWeek = Number(subject.periodsPerWeek) || 4;

  return (
    <View style={[screenStyles.recordCard, wide && screenStyles.recordCardHalf]}>
      <View style={screenStyles.recordHeader}>
        <View style={screenStyles.recordHeaderCopy}>
          <Text numberOfLines={2} style={screenStyles.recordTitle}>{String(subject.name ?? "Subject")}</Text>
          <Text numberOfLines={1} style={screenStyles.recordSubtitle}>{String(subject.code ?? "—")} · {String(subject.cycle ?? "—")}</Text>
        </View>
        <View style={screenStyles.coefficient}>
          <Text style={screenStyles.coefficientText}>{String(subject.coefficient ?? "—")}</Text>
        </View>
        {canManage && <RecordActions deleting={deleting} onEdit={onEdit} onDelete={onDelete} label="subject" />}
      </View>
      <View style={screenStyles.subjectInfo}>
        <DataPoint label="Periods / week" value={`${periodsPerWeek}${hasOverrides ? "*" : ""}`} />
        <DataPoint label="Teachers" value={subjectTeachers.length
          ? subjectTeachers.map((teacher) => String(teacher.name ?? teacher.fullName ?? "Teacher").split(" ").slice(-1)[0]).join(", ")
          : "Unassigned"}
        />
      </View>
      {!!subjectClasses.length && (
        <View style={screenStyles.subjectClasses}>
          <Text style={screenStyles.classesLabel}>ASSIGNED CLASSES</Text>
          <View style={screenStyles.tags}>
            {subjectClasses.map((schoolClass, index) => {
              const id = recordId(schoolClass);
              const periodCount = Number(periodsByClass[id]) || periodsPerWeek;
              return (
                <Text key={id || index} style={screenStyles.classTag}>
                  {String(schoolClass.className ?? schoolClass.name ?? "Class")}
                  {schoolClass.department ? ` · ${String(schoolClass.department)}` : ""}
                  {` · ${periodCount}/wk`}
                </Text>
              );
            })}
          </View>
          {hasOverrides && <Text style={screenStyles.overrideHint}>* Class-specific periods are configured.</Text>}
        </View>
      )}
    </View>
  );
}

function RecordActions({
  deleting,
  onEdit,
  onDelete,
  label,
}: {
  deleting: boolean;
  onEdit: () => void;
  onDelete: () => void;
  label: string;
}) {
  return (
    <View style={screenStyles.recordActions}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${label}`} onPress={onEdit} style={screenStyles.iconButton}>
        <MaterialCommunityIcons name="pencil-outline" size={17} color="#15803D" />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Delete ${label}`}
        disabled={deleting}
        onPress={onDelete}
        style={[screenStyles.iconButton, screenStyles.deleteButton, deleting && screenStyles.disabled]}
      >
        <MaterialCommunityIcons name="trash-can-outline" size={17} color="#B42318" />
      </Pressable>
    </View>
  );
}

function DataPoint({ label, value }: { label: string; value: string }) {
  return (
    <View style={screenStyles.dataPoint}>
      <Text style={screenStyles.dataLabel}>{label}</Text>
      <Text numberOfLines={2} style={screenStyles.dataValue}>{value}</Text>
    </View>
  );
}

function FilterSelect({
  label,
  placeholder,
  options,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={screenStyles.filterField}>
      <AcademicSelect label={label} placeholder={placeholder} options={options} value={value} onChange={onChange} />
    </View>
  );
}

function ClearFilters({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={screenStyles.clearButton}>
      <MaterialCommunityIcons name="close" size={15} color="#4B5563" />
      <Text style={screenStyles.clearText}>Clear filters</Text>
    </Pressable>
  );
}

function uniqueValues(values: unknown[]): string[] {
  return Array.from(new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean))).sort();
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

const screenStyles = StyleSheet.create({
  content: { width: "100%", gap: 13 },
  tabs: { flexDirection: "row", padding: 4, borderRadius: 12, backgroundColor: "#EDEFEA", gap: 4 },
  tab: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", paddingHorizontal: 8, borderRadius: 9 },
  tabActive: { backgroundColor: "#FFFFFF", elevation: 1, shadowColor: "#000000", shadowOpacity: 0.06, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
  tabText: { color: "#777872", fontSize: 10, fontWeight: "800" },
  tabTextActive: { color: "#0F7A35" },
  panel: { overflow: "hidden", borderRadius: 15, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  panelHeader: { minHeight: 63, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 9, paddingHorizontal: 13, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#E8E8E3" },
  panelHeading: { flex: 1, minWidth: 0 },
  panelTitle: { color: "#121212", fontSize: 13, fontWeight: "900" },
  panelSubtitle: { color: "#777872", fontSize: 8, marginTop: 3 },
  filters: { gap: 9, padding: 12, borderBottomWidth: 1, borderBottomColor: "#E8E8E3" },
  filterGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  filterField: { flexGrow: 1, flexBasis: 130, minWidth: 120 },
  clearButton: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", minHeight: 32, paddingHorizontal: 9, borderRadius: 8, borderWidth: 1, borderColor: "#E8E8E3" },
  clearText: { color: "#4B5563", fontSize: 9, fontWeight: "700" },
  recordsGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10, padding: 10 },
  recordCard: { width: "100%", gap: 11, padding: 13, borderRadius: 12, borderWidth: 1, borderColor: "#EEEFEA", backgroundColor: "#FFFFFF" },
  recordCardHalf: { width: "48.5%" },
  recordHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  recordHeaderCopy: { flex: 1, minWidth: 0 },
  recordTitle: { color: "#121212", fontSize: 12, fontWeight: "900" },
  recordSubtitle: { color: "#777872", fontSize: 9, marginTop: 3 },
  recordActions: { flexDirection: "row", gap: 3 },
  iconButton: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#E7F4EC" },
  deleteButton: { backgroundColor: "#FEF3F2" },
  disabled: { opacity: 0.5 },
  detailGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  dataPoint: { flexGrow: 1, flexBasis: 112, minWidth: 90, padding: 8, borderRadius: 9, backgroundColor: "#F8F8F5" },
  dataLabel: { color: "#777872", fontSize: 7, fontWeight: "800", letterSpacing: 0.35 },
  dataValue: { color: "#121212", fontSize: 9, fontWeight: "800", marginTop: 4 },
  coefficient: { width: 29, height: 29, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: "#15803D1A" },
  coefficientText: { color: "#15803D", fontSize: 10, fontWeight: "900" },
  subjectInfo: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  subjectClasses: { gap: 7, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#F0F0EC" },
  classesLabel: { color: "#999B94", fontSize: 8, fontWeight: "900", letterSpacing: 1.1 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  classTag: { maxWidth: "100%", overflow: "hidden", color: "#4B5563", backgroundColor: "#F3F4F1", paddingHorizontal: 8, paddingVertical: 5, borderRadius: 999, fontSize: 8, fontWeight: "700" },
  overrideHint: { color: "#777872", fontSize: 8, fontStyle: "italic" },
});
