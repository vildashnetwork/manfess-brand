import { useEffect, useMemo, useState } from "react";
import { Alert, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { apiDelete, apiPost, apiPut } from "../api";
import { uploadStudentPhoto } from "../studentPhoto";
import type { User } from "../types";
import { EmptyState, ErrorBanner, FormSheet, Loading, PageShell, SearchInput, StudentIdModal, entityName, errorMessage, itemId, recordId, useRecords, type EditForm, type FormReviewItem, type InputField, type RecordItem } from "./PortalUi";
import { StudentPreviewModal } from "./StudentPreviewModal";

type QuickFilter = "all" | "male" | "female" | "fees" | "nophoto" | "nophone";

const PAGE_SIZE = 50;

const COLORS = {
  green: "#166534",
  greenSoft: "#E8F6ED",
  red: "#B42318",
  redSoft: "#FEF3F2",
  ink: "#052E16",
  muted: "#3F6B4F",
  border: "#D3E8DA",
  white: "#FFFFFF",
};

// The school year starts in September.
function currentSchoolYear(now = new Date()) {
  const start = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${start + 1}`;
}

function isRealDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function DirectoryView({ kind, user }: { kind: "students" | "student-id-cards" | "teachers"; user: User }) {
  const teacherList = kind === "teachers";
  const cards = kind === "student-id-cards";
  const noun = teacherList ? "teacher" : "student";
  const { items, loading, error, refresh } = useRecords(teacherList ? "/users?role=teacher" : "/students");
  const classes = useRecords(teacherList ? "" : "/classes");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [deleteError, setDeleteError] = useState("");
  const [deletingId, setDeletingId] = useState("");
  const [form, setForm] = useState<EditForm | null>(null);
  const [selected, setSelected] = useState<RecordItem | null>(null);
  const [previewStudent, setPreviewStudent] = useState<RecordItem | null>(null);
  const [width, setWidth] = useState(0);
  const canManage = user.role === "admin" || user.role === "super_admin";
  const twoColumns = width >= 760;

  useEffect(() => {
    setSearch("");
    setClassFilter("");
    setQuickFilter("all");
    setDeleteError("");
    setPreviewStudent(null);
    setSelected(null);
  }, [kind]);

  useEffect(() => setLimit(PAGE_SIZE), [kind, search, classFilter, quickFilter]);

  const classNames = useMemo(() => new Map(classes.items.map((schoolClass) => [
    recordId(schoolClass),
    String(schoolClass.fullName ?? schoolClass.className ?? entityName(schoolClass)),
  ])), [classes.items]);

  const classNameOf = (item: RecordItem) => classNames.get(itemId(item.classId)) ?? String(item.className ?? "No class");

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items
      .filter((item) => {
        if (query && ![entityName(item), item.username, item.admissionNumber, item.matricule, item.parentName, item.parentPhone, item.phone]
          .some((value) => String(value ?? "").toLowerCase().includes(query))) return false;
        if (classFilter && itemId(item.classId) !== classFilter) return false;
        if (quickFilter === "male") return ["m", "male"].includes(String(item.gender).trim().toLowerCase());
        if (quickFilter === "female") return ["f", "female"].includes(String(item.gender).trim().toLowerCase());
        if (quickFilter === "fees") return Number(item.feesDue || 0) > 0;
        if (quickFilter === "nophoto") return !studentPhotoUrl(item);
        if (quickFilter === "nophone") return !item.phone;
        return true;
      })
      .sort((a, b) => entityName(a).localeCompare(entityName(b)));
  }, [items, search, classFilter, quickFilter]);

  const quickFilters: { key: QuickFilter; label: string }[] = teacherList
    ? [{ key: "all", label: "All" }, { key: "nophone", label: "No phone" }]
    : [
      { key: "all", label: "All" },
      { key: "male", label: "Male" },
      { key: "female", label: "Female" },
      ...(cards ? [] : [{ key: "fees" as const, label: "Fees owing" }]),
      { key: "nophoto", label: "No photo" },
    ];

  const hasFilters = Boolean(search || classFilter || quickFilter !== "all");

  const openForm = (item?: RecordItem) => {
    const getClass = (id: string) => classes.items.find((schoolClass) => recordId(schoolClass) === id);
    const getFeePlan = (id: string) => {
      const schoolClass = getClass(id);
      const tuition = Math.max(0, Number(schoolClass?.tuitionFee) || 0);
      const registrationRequired = Boolean(schoolClass?.registrationFeeRequired);
      const registration = registrationRequired ? Math.max(0, Number(schoolClass?.registrationFeeAmount) || 0) : 0;
      return { schoolClass, tuition, registrationRequired, registration, total: tuition + registration };
    };
    const fields: InputField[] = teacherList
      ? [
        { key: "name", label: "Teacher name", required: true },
        { key: "username", label: "Username", required: true },
        { key: "phone", label: "Phone", keyboard: "phone-pad" },
        { key: "qualification", label: "Qualification" },
        { key: "acedemicYear", label: "Academic year", required: true },
        { key: "monthlySalary", label: "Monthly salary (XAF)", keyboard: "numeric" },
      ]
      : [
        { key: "fullName", label: "Student full name", required: true },
        { key: "gender", label: "Gender", required: true, options: [{ label: "Male", value: "male" }, { label: "Female", value: "female" }] },
        { key: "dob", label: "Date of birth", required: true, date: true },
        {
          key: "classId",
          label: "Class",
          required: true,
          options: Array.from(classNames, ([value, label]) => ({ label, value })),
          onSelect: (value): Record<string, string> => {
            const schoolClass = getClass(value);
            if (!schoolClass?.department) return {};
            return { department: String(schoolClass.department) };
          },
        },
        { key: "department", label: "Department", required: true },
        { key: "upfrontPayment", label: "Total amount paid so far (XAF)", keyboard: "numeric", required: true },
        { key: "parentName", label: "Parent / guardian", required: true },
        { key: "parentPhone", label: "Parent phone", keyboard: "phone-pad", required: true },
        { key: "address", label: "Address", required: true },
        { key: "registrationDate", label: "Registration date", required: true, date: true },
        { key: "photoUrl", label: "Student photo", image: true },
      ];

    const initial = item
      ? {
        ...item,
        ...(item.classId != null ? { classId: itemId(item.classId) } : {}),
        ...(!teacherList ? {
          gender: ["f", "female"].includes(String(item.gender ?? "").trim().toLowerCase()) ? "female" : "male",
          photoUrl: studentPhotoUrl(item),
          dob: String(item.dob ?? "").slice(0, 10),
          registrationDate: String(item.registrationDate ?? localDateString()).slice(0, 10),
          upfrontPayment: String(
            Number(item.feesPaid) ||
            (Number(item.tuitionFeePaid) || 0) + (Number(item.registrationFeePaid) || 0),
          ),
        } : {}),
      }
      : teacherList
        ? { role: "teacher", section: "englophone", acedemicYear: currentSchoolYear() }
        : {
          gender: "male",
          photoUrl: "",
          registrationDate: localDateString(),
          feesPaid: 0,
          feesDue: 0,
          upfrontPayment: "0",
          section: "englophone",
        };

    setForm({
      title: item ? `Edit ${noun}` : `Add ${noun}`,
      fields,
      initial,
      ...(!teacherList ? {
        steps: [
          { title: "Student", fields: ["fullName", "gender", "dob"] },
          { title: "Class & Fees", fields: ["classId", "department", "upfrontPayment"] },
          { title: "Family & Dates", fields: ["parentName", "parentPhone", "address", "registrationDate"] },
          { title: "Photo", fields: ["photoUrl"], optional: true },
          { title: "Review", fields: [], review: true },
        ],
        validateStep: (stepIndex: number, values: Record<string, string>) => {
          if (stepIndex === 0 && !isRealDate(String(values.dob ?? ""))) {
            return "Choose a valid date of birth.";
          }
          if (stepIndex === 1) {
            const plan = getFeePlan(String(values.classId ?? ""));
            if (!plan.schoolClass) return "Select a class before continuing.";
            if (String(plan.schoolClass.className ?? "") !== "Graduated" && plan.tuition <= 0) {
              return "Configure this class's tuition before enrolling a student.";
            }
            const amountPaid = Number(values.upfrontPayment);
            if (!Number.isFinite(amountPaid) || amountPaid < 0) return "Enter a valid amount paid.";
            if (amountPaid > plan.total) return "The amount paid cannot be greater than the class fees.";
          }
          if (stepIndex === 2 && !isRealDate(String(values.registrationDate ?? ""))) {
            return "Choose a valid registration date.";
          }
          return undefined;
        },
        stepSummary: (stepIndex: number, values: Record<string, string>) => {
          if (stepIndex !== 1) return null;
          const plan = getFeePlan(String(values.classId ?? ""));
          if (!plan.schoolClass) {
            return { title: "Class fee plan", rows: [{ label: "Class", value: "Choose a class to see its fees" }] };
          }
          const paid = Math.max(0, Number(values.upfrontPayment) || 0);
          return {
            title: `Fee plan · ${String(plan.schoolClass.className ?? plan.schoolClass.fullName ?? entityName(plan.schoolClass))}`,
            rows: [
              { label: "Tuition", value: `${plan.tuition.toLocaleString()} XAF` },
              { label: "Installments", value: `${Math.max(1, Number(plan.schoolClass.tuitionInstallments) || 1)} equal payments` },
              { label: "Registration fee", value: plan.registrationRequired ? `${plan.registration.toLocaleString()} XAF` : "Not required" },
              { label: "Total required", value: `${plan.total.toLocaleString()} XAF` },
              { label: "Total paid", value: `${paid.toLocaleString()} XAF` },
              { label: "Balance", value: `${Math.max(0, plan.total - paid).toLocaleString()} XAF` },
            ],
          };
        },
        review: (values: Record<string, string>): FormReviewItem[] => {
          const plan = getFeePlan(String(values.classId ?? ""));
          const paid = Math.max(0, Number(values.upfrontPayment) || 0);
          return [
            { label: "Student", value: values.fullName ?? "" },
            { label: "Gender", value: String(values.gender ?? "").toLowerCase() === "male" ? "Male" : "Female" },
            { label: "Date of birth", value: values.dob ?? "" },
            { label: "Class", value: `${String(plan.schoolClass?.className ?? plan.schoolClass?.fullName ?? "—")} · ${values.department ?? ""}` },
            { label: "Tuition", value: `${plan.tuition.toLocaleString()} XAF` },
            { label: "Registration fee", value: plan.registrationRequired ? `${plan.registration.toLocaleString()} XAF` : "Not required" },
            { label: "Paid so far", value: `${paid.toLocaleString()} XAF` },
            { label: "Balance", value: `${Math.max(0, plan.total - paid).toLocaleString()} XAF` },
            { label: "Parent / guardian", value: values.parentName ?? "" },
            { label: "Parent phone", value: values.parentPhone ?? "" },
            { label: "Address", value: values.address ?? "" },
            { label: "Registration date", value: values.registrationDate ?? "" },
            { label: "Photo", value: values.photoUrl ? "Added" : "Not added" },
          ];
        },
      } : {}),
      uploadImage: teacherList ? undefined : uploadStudentPhoto,
      onSave: async (data) => {
        // Keep the record's own section when editing.
        const section = String(item?.section || "englophone");
        if (teacherList) {
          const payload = { ...initial, ...data, role: "teacher", section };
          if (item) await apiPut(`/users/${recordId(item)}`, payload);
          else await apiPost("/users", payload);
        } else {
          const dob = String(data.dob ?? "").trim();
          if (!isRealDate(dob)) throw new Error("Enter the date of birth as YYYY-MM-DD.");
          const registrationDate = String(data.registrationDate ?? "").trim();
          if (!isRealDate(registrationDate)) throw new Error("Choose a valid registration date.");
          const classId = String(data.classId ?? "");
          const plan = getFeePlan(classId);
          if (!plan.schoolClass) throw new Error("Select a class before saving this student.");
          if (String(plan.schoolClass.className ?? "") !== "Graduated" && plan.tuition <= 0) {
            throw new Error("Configure this class's tuition before enrolling a student.");
          }
          const totalPaid = Number(data.upfrontPayment);
          if (!Number.isFinite(totalPaid) || totalPaid < 0) throw new Error("Enter a valid amount paid.");
          if (totalPaid > plan.total) throw new Error("The amount paid cannot be greater than the class fees.");
          const registrationFeePaid = plan.registrationRequired ? Math.min(plan.registration, totalPaid) : 0;
          const tuitionFeePaid = Math.max(0, totalPaid - registrationFeePaid);
          const feesPaid = tuitionFeePaid + registrationFeePaid;
          const photoUrl = String(data.photoUrl ?? "");
          const existingRecord = (item ?? {}) as RecordItem;
          const payload = {
            fullName: String(data.fullName ?? "").trim(),
            gender: String(data.gender ?? "").toLowerCase(),
            section: String(plan.schoolClass.schoolSection ?? plan.schoolClass.section ?? item?.section ?? "englophone"),
            dob,
            classId,
            department: String(data.department ?? "").trim(),
            parentName: String(data.parentName ?? "").trim(),
            parentPhone: String(data.parentPhone ?? "").trim(),
            address: String(data.address ?? "").trim(),
            photoUrl,
            registrationDate,
            feesPaid,
            feesDue: Math.max(0, plan.total - feesPaid),
            tuitionFee: plan.tuition,
            tuitionInstallments: Math.max(1, Number(plan.schoolClass.tuitionInstallments) || 1),
            tuitionFeePaid,
            tuitionInstallmentsPaid: Number(existingRecord.tuitionInstallmentsPaid) || 0,
            firstInstallment: Number(existingRecord.firstInstallment) || 0,
            secondInstallment: Number(existingRecord.secondInstallment) || 0,
            thirdInstallment: Number(existingRecord.thirdInstallment) || 0,
            registrationRequirements: Array.isArray(existingRecord.registrationRequirements)
              ? existingRecord.registrationRequirements
              : [],
            registrationFeeRequired: plan.registrationRequired,
            registrationFeeAmount: plan.registrationRequired ? plan.registration : 0,
            registrationFeePaid,
          };
          if (item) await apiPut(`/students/${recordId(item)}`, payload);
          else await apiPost("/students", payload);
        }
        refresh();
      },
    });
  };

  const deleteRecord = async (item: RecordItem) => {
    const id = recordId(item);
    setDeletingId(id);
    setDeleteError("");
    try {
      await apiDelete(teacherList ? `/users/${id}` : `/students/${id}`);
      refresh();
    } catch (failure) {
      setDeleteError(`Could not delete ${entityName(item)}: ${errorMessage(failure)}`);
    } finally {
      setDeletingId("");
    }
  };

  // Alert buttons do nothing on web, so use the browser dialog there.
  const remove = (item: RecordItem) => {
    const message = `Delete ${entityName(item)}? This cannot be undone.`;
    if (Platform.OS === "web") {
      if (window.confirm(message)) void deleteRecord(item);
      return;
    }
    Alert.alert("Delete record", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void deleteRecord(item) },
    ]);
  };

  return (
    <PageShell
      title={cards ? "Student ID Cards" : teacherList ? "Teachers" : "Students"}
      subtitle={cards ? "Find a student and open their card." : `Manage the ${teacherList ? "teaching staff" : "student"} directory.`}
      action={canManage && !cards
        ? <Button label={`+ Add ${noun}`} primary onPress={() => openForm()} />
        : undefined}
    >
      <View style={ui.root} onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
        <SearchInput value={search} onChangeText={setSearch} placeholder={teacherList ? "Search name, username or phone…" : "Search name, number or parent…"} />

        {!teacherList && classNames.size > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={ui.chipScroll}>
            <Chip label="All classes" active={!classFilter} onPress={() => setClassFilter("")} />
            {Array.from(classNames, ([id, name]) => (
              <Chip key={id} label={name} active={classFilter === id} onPress={() => setClassFilter(id)} />
            ))}
          </ScrollView>
        ) : null}

        <View style={ui.wrapRow}>
          {quickFilters.map((filter) => (
            <Chip key={filter.key} label={filter.label} active={quickFilter === filter.key} onPress={() => setQuickFilter(filter.key)} />
          ))}
        </View>

        <View style={ui.wrapRow}>
          <Text style={[ui.count, ui.flex]}>{filtered.length} of {items.length} {noun}s</Text>
          {hasFilters ? (
            <Pressable accessibilityRole="button" onPress={() => { setSearch(""); setClassFilter(""); setQuickFilter("all"); }}>
              <Text style={ui.link}>Clear filters</Text>
            </Pressable>
          ) : null}
        </View>

        <ErrorBanner message={error || classes.error} onRetry={() => { refresh(); classes.refresh(); }} />
        {deleteError ? <Text style={ui.warning}>⚠ {deleteError}</Text> : null}

        {loading ? <Loading /> : filtered.length ? (
          <View style={ui.grid}>
            {filtered.slice(0, limit).map((item, index) => {
              const id = recordId(item);
              const name = entityName(item);
              const photo = teacherList ? "" : studentPhotoUrl(item);
              const feesDue = Number(item.feesDue || 0);
              const identity = (
                <>
                  <Avatar key={photo} name={name} uri={photo} />
                  <View style={ui.flex}>
                    <Text style={ui.name} numberOfLines={2}>{name}</Text>
                    <Text style={ui.detail}>
                      {teacherList
                        ? String(item.qualification || "Teacher")
                        : `${String(item.admissionNumber || item.matricule || "No admission number")} · ${classNameOf(item)}`}
                    </Text>
                  </View>
                  {kind === "students" ? <MaterialCommunityIcons name="chevron-right" size={20} color={COLORS.muted} /> : null}
                </>
              );
              return (
                <View key={id || index} style={[ui.card, twoColumns && ui.cardHalf]}>
                  {kind === "students" ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`View full details for ${name}`}
                      onPress={() => setPreviewStudent(item)}
                      style={ui.identity}
                    >
                      {identity}
                    </Pressable>
                  ) : <View style={ui.identity}>{identity}</View>}

                  <Text style={ui.detail}>
                    {teacherList
                      ? `Username: ${String(item.username || "—")}\nPhone: ${String(item.phone || "—")} · ${String(item.acedemicYear || "")}`
                      : `Parent: ${String(item.parentName || "—")} · ${String(item.parentPhone || "—")}\nDepartment: ${String(item.department || "—")}`}
                  </Text>

                  {kind === "students" && feesDue > 0 ? (
                    <Text style={ui.badge}>Fees due: {feesDue.toLocaleString()} XAF</Text>
                  ) : null}

                  {cards ? (
                    <View style={ui.wrapRow}>
                      <Button label="View ID card" primary grow onPress={() => setSelected(item)} />
                    </View>
                  ) : canManage ? (
                    <View style={ui.wrapRow}>
                      <Button label="Edit" icon="pencil-outline" grow onPress={() => openForm(item)} />
                      <Button label={deletingId === id ? "Deleting…" : "Delete"} icon="trash-can-outline" danger={kind === "students"} disabled={Boolean(deletingId)} onPress={() => remove(item)} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : <EmptyState label={hasFilters ? `No ${noun}s match these filters.` : `No ${noun}s found.`} />}

        {!loading && filtered.length > limit ? (
          <Button label={`Show more (${filtered.length - limit} left)`} onPress={() => setLimit((value) => value + PAGE_SIZE)} />
        ) : null}
      </View>
      <FormSheet form={form} onClose={() => setForm(null)} />
      <StudentIdModal item={selected} onClose={() => setSelected(null)} />
      <StudentPreviewModal
        item={previewStudent}
        className={previewStudent ? classNameOf(previewStudent) : "No class"}
        onClose={() => setPreviewStudent(null)}
      />
    </PageShell>
  );
}

function Avatar({ name, uri }: { name: string; uri: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={ui.avatar}>
      {uri && !failed
        ? <Image source={{ uri }} onError={() => setFailed(true)} style={ui.avatar} />
        : <Text style={ui.avatarText}>{name.trim().slice(0, 1).toUpperCase() || "?"}</Text>}
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[ui.chip, active && ui.filled]}>
      <Text style={[ui.chipText, active && ui.onDark]}>{label}</Text>
    </Pressable>
  );
}

function Button({ label, icon, primary = false, danger = false, grow = false, disabled = false, onPress }: {
  label: string;
  icon?: "pencil-outline" | "trash-can-outline";
  primary?: boolean;
  danger?: boolean;
  grow?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [ui.button, grow && ui.grow, primary && ui.filled, danger && ui.dangerButton, (pressed || disabled) && ui.dimmed]}
    >
      {icon ? <MaterialCommunityIcons name={icon} size={17} color={primary ? COLORS.white : danger ? COLORS.red : COLORS.green} /> : null}
      <Text style={[ui.buttonText, primary && ui.onDark, danger && ui.dangerButtonText]}>{label}</Text>
    </Pressable>
  );
}

function studentPhotoUrl(item: RecordItem): string {
  return [
    item.photoUrl,
    item.photoCloudinaryUrl,
    item.photoLocalUrl,
    item.photo,
    item.imageUrl,
    item.photo_url,
    item.image,
  ].find((photo): photo is string => typeof photo === "string" && photo.trim().length > 0) ?? "";
}

const ui = StyleSheet.create({
  root: { width: "100%", gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  grow: { flexGrow: 1 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  chipScroll: { gap: 8, paddingRight: 8 },
  chip: { minHeight: 38, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  chipText: { color: COLORS.ink, fontSize: 13, fontWeight: "700" },
  filled: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  dangerButton: { backgroundColor: COLORS.redSoft, borderColor: "#F2B8B5" },
  onDark: { color: COLORS.white },
  dimmed: { opacity: 0.55 },
  count: { color: COLORS.muted, fontSize: 13, fontWeight: "700" },
  link: { color: COLORS.green, fontSize: 13, fontWeight: "800" },
  warning: { color: COLORS.ink, fontWeight: "700", borderWidth: 2, borderColor: COLORS.green, backgroundColor: COLORS.greenSoft, borderRadius: 12, padding: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  card: { width: "100%", backgroundColor: COLORS.white, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, padding: 14, gap: 10 },
  cardHalf: { width: "49.3%" },
  identity: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: COLORS.greenSoft, alignItems: "center", justifyContent: "center" },
  avatarText: { color: COLORS.green, fontSize: 18, fontWeight: "800" },
  name: { color: COLORS.ink, fontSize: 16, fontWeight: "800" },
  detail: { color: COLORS.muted, fontSize: 13, lineHeight: 19 },
  badge: { alignSelf: "flex-start", color: COLORS.ink, fontSize: 12, fontWeight: "800", backgroundColor: COLORS.greenSoft, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  button: { flexDirection: "row", gap: 6, minHeight: 42, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: COLORS.green, backgroundColor: COLORS.white },
  buttonText: { color: COLORS.green, fontSize: 14, fontWeight: "800" },
  dangerButtonText: { color: COLORS.red },
});