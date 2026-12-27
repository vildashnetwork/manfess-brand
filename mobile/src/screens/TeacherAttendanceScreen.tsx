import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { apiPost, apiPut } from "../api";
import type { User } from "../types";
import {
  EmptyState,
  ErrorBanner,
  Loading,
  PageShell,
  entityName,
  errorMessage,
  itemId,
  recordId,
  useRecords,
  type RecordItem,
} from "./PortalUi";

type Status = "present" | "absent" | "late" | "excused";
type StatusFilter = "all" | "unmarked" | Status;
type StatusMap = Record<string, Status | undefined>;
type TeacherDetails = { checkIn: string; checkOut: string; notes: string };
type DetailsMap = Record<string, TeacherDetails>;

const COLORS = {
  ink: "#17231B",
  muted: "#68756B",
  line: "#E1E9E2",
  surface: "#FFFFFF",
  soft: "#F6FAF6",
  brand: "#0F7A35",
  accent: "#D5AF52",
};

const STATUSES: { key: Status; label: string; short: string; color: string; tint: string; bright: string }[] = [
  { key: "present", label: "Present", short: "P", color: "#15803D", tint: "#DCFCE7", bright: "#4ADE80" },
  { key: "absent", label: "Absent", short: "A", color: "#B42318", tint: "#FEF3F2", bright: "#F87171" },
  { key: "late", label: "Late", short: "L", color: "#B45309", tint: "#FFF7ED", bright: "#FDBA74" },
  { key: "excused", label: "Permission", short: "E", color: "#2563EB", tint: "#EFF6FF", bright: "#93C5FD" },
];

const toDateString = (value: Date) =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;

const parseDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return toDateString(parsed) === value ? parsed : null;
};

const shiftDate = (value: string, days: number) => {
  const next = parseDate(value) ?? new Date();
  next.setDate(next.getDate() + days);
  return toDateString(next);
};

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";

const blankDetails = (): TeacherDetails => ({ checkIn: "", checkOut: "", notes: "" });
const recordDate = (value: unknown) => String(value ?? "").slice(0, 10);

export function TeacherAttendanceScreen({ user }: { user: User }) {
  const today = toDateString(new Date());
  const [date, setDate] = useState(today);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => parseDate(today) ?? new Date());
  const teachers = useRecords("/users?role=teacher");
  const attendance = useRecords(`/attendance?date=${encodeURIComponent(date)}`);

  const [statuses, setStatuses] = useState<StatusMap>({});
  const [savedStatuses, setSavedStatuses] = useState<StatusMap>({});
  const [details, setDetails] = useState<DetailsMap>({});
  const [savedDetails, setSavedDetails] = useState<DetailsMap>({});
  const [attendanceByTeacher, setAttendanceByTeacher] = useState<Record<string, RecordItem>>({});
  const [loadedDate, setLoadedDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [sortByName, setSortByName] = useState(true);
  const [onlyUnmarked, setOnlyUnmarked] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<StatusMap | null>(null);
  const [pendingDate, setPendingDate] = useState("");
  const [confirmUnmarked, setConfirmUnmarked] = useState(false);
  const [expandedTeachers, setExpandedTeachers] = useState<string[]>([]);
  const [width, setWidth] = useState(0);

  const isWide = width >= 640;
  const columns = width >= 760 ? 2 : 1;
  const isAdmin = user.role === "admin" || user.role === "super_admin";
  const ready = loadedDate === date && !teachers.loading && !attendance.loading;

  useEffect(() => {
    if (teachers.loading || attendance.loading) return;
    const byTeacher: Record<string, RecordItem> = {};
    const nextStatuses: StatusMap = {};
    const nextDetails: DetailsMap = {};
    for (const record of attendance.items) {
      if (recordDate(record.date) !== date) continue;
      const teacherId = itemId(record.teacherId);
      if (!teacherId) continue;
      byTeacher[teacherId] = record;
      const status = STATUSES.find((option) => option.key === String(record.status ?? ""));
      if (status) nextStatuses[teacherId] = status.key;
      nextDetails[teacherId] = {
        checkIn: String(record.checkIn ?? ""),
        checkOut: String(record.checkOut ?? ""),
        notes: String(record.notes ?? ""),
      };
    }
    setAttendanceByTeacher(byTeacher);
    setStatuses(nextStatuses);
    setSavedStatuses(nextStatuses);
    setDetails(nextDetails);
    setSavedDetails(nextDetails);
    setLoadedDate(date);
    setUndoSnapshot(null);
    setConfirmUnmarked(false);
  }, [attendance.items, attendance.loading, date, teachers.loading]);

  const counts = useMemo(() => {
    const result = { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
    for (const teacher of teachers.items) {
      const status = statuses[recordId(teacher)] ?? "unmarked";
      result[status] += 1;
    }
    return result;
  }, [statuses, teachers.items]);

  const visibleTeachers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return teachers.items
      .filter((teacher) => {
        const status = statuses[recordId(teacher)] ?? "unmarked";
        if (filter !== "all" && status !== filter) return false;
        const searchable = [
          entityName(teacher),
          teacher.email,
          teacher.username,
          teacher.phone,
          teacher.qualification,
        ].map((part) => String(part ?? "")).join(" ").toLowerCase();
        return !needle || searchable.includes(needle);
      })
      .sort((a, b) => sortByName
        ? entityName(a).localeCompare(entityName(b))
        : String(a.username ?? a.email ?? "").localeCompare(String(b.username ?? b.email ?? ""), undefined, { numeric: true }));
  }, [filter, query, sortByName, statuses, teachers.items]);

  const changedCount = ready && isAdmin
    ? teachers.items.filter((teacher) => {
      const id = recordId(teacher);
      const statusChanged = statuses[id] !== savedStatuses[id];
      const currentDetails = details[id] ?? blankDetails();
      const previousDetails = savedDetails[id] ?? blankDetails();
      return statusChanged ||
        currentDetails.checkIn !== previousDetails.checkIn ||
        currentDetails.checkOut !== previousDetails.checkOut ||
        currentDetails.notes !== previousDetails.notes;
    }).length
    : 0;
  const unmarkedCount = teachers.items.filter((teacher) => !statuses[recordId(teacher)]).length;
  const marked = teachers.items.length - counts.unmarked;
  const attendanceRate = teachers.items.length
    ? Math.round(((counts.present + counts.late) / teachers.items.length) * 100)
    : 0;
  const bulkTargets = onlyUnmarked
    ? visibleTeachers.filter((teacher) => !statuses[recordId(teacher)])
    : visibleTeachers;

  const requestDate = (nextDate: string) => {
    if (saving || nextDate === date || nextDate > today || !parseDate(nextDate)) return;
    if (changedCount > 0) setPendingDate(nextDate);
    else {
      setSaveError("");
      setDate(nextDate);
    }
  };

  const openCalendar = () => {
    setCalendarMonth(parseDate(date) ?? new Date());
    setCalendarOpen(true);
  };
  const moveCalendarMonth = (amount: number) => {
    setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1, 12));
  };
  const monthYear = calendarMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const firstWeekday = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1, 12).getDay();
  const daysInMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0, 12).getDate();
  const calendarCells = Array.from(
    { length: Math.ceil((firstWeekday + daysInMonth) / 7) * 7 },
    (_, index) => {
      const day = index - firstWeekday + 1;
      return day < 1 || day > daysInMonth
        ? null
        : { day, value: toDateString(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), day, 12)) };
    },
  );
  const canMoveCalendarForward =
    `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}` < today.slice(0, 7);
  const formattedDate = parseDate(date)?.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }) ?? date;

  const mark = (id: string, status: Status) => {
    setStatuses((current) => ({ ...current, [id]: status }));
    setUndoSnapshot(null);
    setConfirmUnmarked(false);
  };

  const markAll = (status: Status) => {
    if (!bulkTargets.length) return;
    setUndoSnapshot(statuses);
    setStatuses((current) => {
      const next = { ...current };
      for (const teacher of bulkTargets) next[recordId(teacher)] = status;
      return next;
    });
    setConfirmUnmarked(false);
  };

  const updateDetails = (id: string, field: keyof TeacherDetails, value: string) => {
    setDetails((current) => ({
      ...current,
      [id]: { ...(current[id] ?? blankDetails()), [field]: value },
    }));
  };

  const save = async (allowUnmarked = false) => {
    if (!ready || !isAdmin || saving || !teachers.items.length) return;
    if (unmarkedCount > 0 && !allowUnmarked) {
      setConfirmUnmarked(true);
      return;
    }
    const invalidRecord = teachers.items.some((teacher) => {
      const existing = attendanceByTeacher[recordId(teacher)];
      return existing && !recordId(existing);
    });
    if (invalidRecord) {
      setSaveError("An existing attendance record is missing its ID. Refresh the register before saving.");
      return;
    }

    const dateValue = parseDate(date);
    if (!dateValue) return;
    const month = dateValue.getMonth();
    const year = dateValue.getFullYear();
    const academicYear = month >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
    const term = month >= 8 ? "first" : month <= 3 ? "second" : "third";
    const creates: Record<string, unknown>[] = [];
    const updates: { id: string; body: Record<string, unknown> }[] = [];
    const finalStatuses: StatusMap = {};
    const finalDetails: DetailsMap = {};

    for (const teacher of teachers.items) {
      const teacherId = recordId(teacher);
      const existing = attendanceByTeacher[teacherId];
      const status = statuses[teacherId] ?? "absent";
      const currentDetails = details[teacherId] ?? blankDetails();
      const body: Record<string, unknown> = {
        teacherId,
        date,
        status,
        checkIn: status === "absent" ? "" : currentDetails.checkIn,
        checkOut: status === "absent" ? "" : currentDetails.checkOut,
        notes: currentDetails.notes,
        hoursWorked: status === "absent" ? 0 : Number(existing?.hoursWorked ?? 0),
        periodsTaught: status === "absent" ? 0 : Number(existing?.periodsTaught ?? 0),
        academicYear,
        term,
      };
      finalStatuses[teacherId] = status;
      finalDetails[teacherId] = {
        ...currentDetails,
        ...(status === "absent" ? { checkIn: "", checkOut: "" } : {}),
      };

      if (!existing) {
        creates.push(body);
      } else {
        const statusChanged = status !== String(existing.status ?? "");
        const detailsChanged =
          body.checkIn !== String(existing.checkIn ?? "") ||
          body.checkOut !== String(existing.checkOut ?? "") ||
          body.notes !== String(existing.notes ?? "");
        if (statusChanged || detailsChanged) {
          updates.push({ id: recordId(existing), body });
        }
      }
    }

    setSaving(true);
    setSaveError("");
    setConfirmUnmarked(false);
    try {
      await Promise.all([
        ...(creates.length ? [apiPost("/attendance/bulk", { records: creates })] : []),
        ...updates.map(({ id, body }) => apiPut(`/attendance/${encodeURIComponent(id)}`, body)),
      ]);
      setStatuses(finalStatuses);
      setSavedStatuses(finalStatuses);
      setDetails(finalDetails);
      setSavedDetails(finalDetails);
      setUndoSnapshot(null);
      attendance.refresh();
      Alert.alert("Attendance saved", "The daily teacher register was updated.");
    } catch (error) {
      setSaveError(errorMessage(error));
      attendance.refresh();
    } finally {
      setSaving(false);
    }
  };

  const clearFilters = () => {
    setQuery("");
    setFilter("all");
  };

  const renderSaveControls = () => (
    <View style={ui.saveArea}>
      {saveError ? <Text style={ui.errorText}>⚠ Not saved: {saveError}</Text> : null}
      {confirmUnmarked ? (
        <View style={ui.warning}>
          <Text style={ui.warningText}>
            {unmarkedCount} teacher(s) are unmarked and will be saved as Absent.
          </Text>
          <View style={ui.wrapRow}>
            <Chip label="Save anyway" active onPress={() => void save(true)} />
            <Chip label="Review unmarked" onPress={() => { setConfirmUnmarked(false); setQuery(""); setFilter("unmarked"); }} />
          </View>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          disabled={saving || !ready || !isAdmin || !teachers.items.length}
          onPress={() => void save()}
          style={({ pressed }) => [ui.saveButton, (pressed || saving || !ready || !isAdmin) && ui.dimmed]}
        >
          {saving ? <ActivityIndicator color={COLORS.surface} /> : null}
          <Text style={ui.saveText}>{saving ? "Saving…" : `Save attendance (${teachers.items.length})`}</Text>
        </Pressable>
      )}
      {isAdmin ? (
        <Text style={ui.hint}>
          {changedCount > 0
            ? `${changedCount} unsaved change(s)`
            : unmarkedCount > 0
              ? `${unmarkedCount} teacher(s) still unmarked`
              : "No unsaved changes"}
        </Text>
      ) : null}
    </View>
  );

  return (
    <PageShell title="Teacher Attendance" subtitle="Record the daily teacher register.">
      <View style={ui.root} onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
        <View style={ui.dateCard}>
          <View style={ui.dateCardHeading}>
            <View>
              <Text style={ui.label}>ATTENDANCE DATE</Text>
              <Text style={ui.sectionSubheading}>Move one day or choose directly from the calendar.</Text>
            </View>
            <MaterialCommunityIcons name="calendar-check-outline" size={22} color={COLORS.brand} />
          </View>
          <View style={ui.dateControls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous day"
              disabled={saving}
              onPress={() => requestDate(shiftDate(date, -1))}
              style={({ pressed }) => [ui.dateArrow, (pressed || saving) && ui.dimmed]}
            >
              <MaterialCommunityIcons name="chevron-left" size={24} color={COLORS.brand} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose attendance date"
              disabled={saving}
              onPress={openCalendar}
              style={({ pressed }) => [ui.dateSelection, pressed && ui.dateSelectionPressed]}
            >
              <MaterialCommunityIcons name="calendar-month-outline" size={20} color={COLORS.brand} />
              <View style={ui.dateSelectionCopy}>
                <Text numberOfLines={1} style={ui.selectedDate}>{formattedDate}</Text>
                <Text style={ui.dateIso}>{date}</Text>
              </View>
              <MaterialCommunityIcons name="menu-down" size={20} color={COLORS.muted} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next day"
              accessibilityState={{ disabled: date >= today }}
              disabled={saving || date >= today}
              onPress={() => requestDate(shiftDate(date, 1))}
              style={({ pressed }) => [ui.dateArrow, (pressed || saving || date >= today) && ui.dimmed]}
            >
              <MaterialCommunityIcons name="chevron-right" size={24} color={COLORS.brand} />
            </Pressable>
          </View>
          <View style={ui.dateFooter}>
            <Text style={ui.hint}>Future dates are unavailable.</Text>
            <Chip label="Today" active={date === today} disabled={saving} onPress={() => requestDate(today)} />
          </View>
        </View>

        {pendingDate ? (
          <View style={ui.warning}>
            <Text style={ui.warningText}>You have {changedCount} unsaved change(s). Discard them?</Text>
            <View style={ui.wrapRow}>
              <Chip
                label="Discard and continue"
                active
                onPress={() => { setSaveError(""); setDate(pendingDate); setPendingDate(""); }}
              />
              <Chip label="Keep editing" onPress={() => setPendingDate("")} />
            </View>
          </View>
        ) : null}

        <ErrorBanner
          message={teachers.error || attendance.error}
          onRetry={() => { teachers.refresh(); attendance.refresh(); }}
        />

        {teachers.loading || attendance.loading ? <Loading /> : !ready ? null : !teachers.items.length ? (
          <EmptyState label="No teachers are available for attendance." />
        ) : (
          <>
            <View style={ui.hero}>
              <View style={ui.heroTop}>
                <View>
                  <Text style={ui.heroLabel}>ATTENDANCE RATE</Text>
                  <Text style={ui.heroValue}>{attendanceRate}%</Text>
                </View>
                <Text style={ui.heroMeta}>{marked} of {teachers.items.length} marked</Text>
              </View>
              <View style={ui.track}>
                {STATUSES.map((status) => (
                  <View
                    key={status.key}
                    style={{
                      width: `${(counts[status.key] / teachers.items.length) * 100}%`,
                      backgroundColor: status.bright,
                    }}
                  />
                ))}
              </View>
              <View style={ui.wrapRow}>
                {STATUSES.map((status) => (
                  <View key={status.key} style={[ui.stat, { borderTopColor: status.bright }]}>
                    <Text style={ui.statValue}>{counts[status.key]}</Text>
                    <Text style={ui.statLabel}>{status.label}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={ui.card}>
              <Text style={ui.label}>FIND TEACHERS</Text>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search by name, email, or qualification"
                placeholderTextColor={COLORS.muted}
                autoCorrect={false}
                style={ui.search}
              />
              <View style={ui.wrapRow}>
                <Chip label={`All ${teachers.items.length}`} active={filter === "all"} onPress={() => setFilter("all")} />
                <Chip label={`Unmarked ${counts.unmarked}`} active={filter === "unmarked"} onPress={() => setFilter("unmarked")} />
                {STATUSES.map((status) => (
                  <Chip
                    key={status.key}
                    label={`${status.label} ${counts[status.key]}`}
                    active={filter === status.key}
                    onPress={() => setFilter(status.key)}
                  />
                ))}
              </View>
              <View style={ui.wrapRow}>
                <Text style={ui.hint}>Sort by</Text>
                <Chip label="Name" active={sortByName} onPress={() => setSortByName(true)} />
                <Chip label="Username" active={!sortByName} onPress={() => setSortByName(false)} />
                {query || filter !== "all" ? <Chip label="Clear filters" onPress={clearFilters} /> : null}
              </View>
            </View>

            {isAdmin ? (
              <View style={ui.card}>
                <Text style={ui.label}>MARK ALL SHOWN ({bulkTargets.length})</Text>
                <View style={ui.wrapRow}>
                  {STATUSES.map((status) => (
                    <Pressable
                      key={status.key}
                      accessibilityRole="button"
                      disabled={saving || !bulkTargets.length}
                      onPress={() => markAll(status.key)}
                      style={({ pressed }) => [
                        ui.bulkButton,
                        { backgroundColor: status.tint, borderColor: status.color, flexBasis: isWide ? 120 : "46%" },
                        (pressed || saving || !bulkTargets.length) && ui.dimmed,
                      ]}
                    >
                      <Text style={[ui.bulkText, { color: status.color }]}>All {status.label}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={ui.wrapRow}>
                  <Chip
                    label={onlyUnmarked ? "✓ Unmarked only" : "Unmarked only"}
                    active={onlyUnmarked}
                    onPress={() => setOnlyUnmarked((value) => !value)}
                  />
                  {undoSnapshot ? (
                    <Chip label="↶ Undo mark all" onPress={() => { setStatuses(undoSnapshot); setUndoSnapshot(null); }} />
                  ) : null}
                  {changedCount > 0 ? (
                    <Chip
                      label="Reset changes"
                      onPress={() => {
                        setStatuses(savedStatuses);
                        setDetails(savedDetails);
                        setUndoSnapshot(null);
                        setConfirmUnmarked(false);
                      }}
                    />
                  ) : null}
                </View>
              </View>
            ) : null}

            {isAdmin ? renderSaveControls() : null}

            {visibleTeachers.length ? (
              <View style={ui.grid}>
                {visibleTeachers.map((teacher) => {
                  const id = recordId(teacher);
                  const name = entityName(teacher);
                  const current = STATUSES.find((status) => status.key === statuses[id]);
                  const rowDetails = details[id] ?? blankDetails();
                  const expanded = expandedTeachers.includes(id);
                  const subtitle = String(teacher.qualification ?? teacher.email ?? teacher.username ?? "Teacher");
                  return (
                    <View
                      key={id}
                      style={[
                        ui.row,
                        isWide && ui.rowWide,
                        columns === 2 && ui.rowHalf,
                        { borderLeftColor: current?.color ?? COLORS.line },
                      ]}
                    >
                      <View style={[ui.identity, isWide && ui.identityWide]}>
                        <View style={[ui.avatar, current && { backgroundColor: current.tint }]}>
                          <Text style={[ui.avatarText, current && { color: current.color }]}>{initials(name)}</Text>
                        </View>
                        <View style={ui.flex}>
                          <Text style={ui.name} numberOfLines={2}>{name}</Text>
                          <Text style={ui.hint} numberOfLines={1}>{subtitle}{current ? "" : "  •  Unmarked"}</Text>
                        </View>
                      </View>
                      <View style={[ui.segment, !isAdmin && ui.segmentReadOnly]}>
                        {STATUSES.map((status) => {
                          const active = current?.key === status.key;
                          return (
                            <Pressable
                              key={status.key}
                              accessibilityRole="button"
                              accessibilityLabel={`Mark ${name} ${status.label}`}
                              accessibilityState={{ selected: active, disabled: !isAdmin || saving }}
                              disabled={!isAdmin || saving}
                              onPress={() => mark(id, status.key)}
                              style={[ui.segmentButton, isWide && ui.segmentButtonWide, active && { backgroundColor: status.color }]}
                            >
                              <Text style={[ui.segmentShort, active && ui.onDark]}>{status.short}</Text>
                              <Text style={[ui.segmentLabel, active && ui.onDark]} numberOfLines={1}>{status.label}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      <View style={ui.detailsHeading}>
                        <Text style={ui.hint}>
                          {rowDetails.checkIn || rowDetails.checkOut
                            ? `In ${rowDetails.checkIn || "—"} · Out ${rowDetails.checkOut || "—"}`
                            : rowDetails.notes || "Check-in, check-out and notes"}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${expanded ? "Hide" : "Edit"} ${name} attendance details`}
                          onPress={() => setExpandedTeachers((currentIds) =>
                            expanded
                              ? currentIds.filter((value) => value !== id)
                              : [...currentIds, id],
                          )}
                        >
                          <Text style={ui.detailsLink}>{expanded ? "Hide details" : "Edit details"}</Text>
                        </Pressable>
                      </View>
                      {expanded ? (
                        <View style={ui.detailsPanel}>
                          <View style={ui.timeFields}>
                            <TextInput
                              value={rowDetails.checkIn}
                              onChangeText={(value) => updateDetails(id, "checkIn", value)}
                              placeholder="Check-in (e.g. 08:00)"
                              placeholderTextColor={COLORS.muted}
                              editable={isAdmin && !saving && statuses[id] !== "absent"}
                              style={[ui.detailInput, ui.timeInput, statuses[id] === "absent" && ui.inputDisabled]}
                            />
                            <TextInput
                              value={rowDetails.checkOut}
                              onChangeText={(value) => updateDetails(id, "checkOut", value)}
                              placeholder="Check-out (e.g. 16:00)"
                              placeholderTextColor={COLORS.muted}
                              editable={isAdmin && !saving && statuses[id] !== "absent"}
                              style={[ui.detailInput, ui.timeInput, statuses[id] === "absent" && ui.inputDisabled]}
                            />
                          </View>
                          <TextInput
                            value={rowDetails.notes}
                            onChangeText={(value) => updateDetails(id, "notes", value)}
                            placeholder="Attendance notes"
                            placeholderTextColor={COLORS.muted}
                            editable={isAdmin && !saving}
                            style={[ui.detailInput, ui.notesInput]}
                          />
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : (
              <EmptyState label="No teachers match these filters." />
            )}

            {isAdmin && visibleTeachers.length > 5 ? renderSaveControls() : null}
          </>
        )}
      </View>
      <Modal animationType="fade" onRequestClose={() => setCalendarOpen(false)} transparent visible={calendarOpen}>
        <View style={ui.modalShade}>
          <Pressable
            accessibilityLabel="Close calendar"
            accessibilityRole="button"
            onPress={() => setCalendarOpen(false)}
            style={ui.modalBackdrop}
          />
          <View style={ui.calendarCard}>
            <View style={ui.calendarHeading}>
              <View>
                <Text style={ui.calendarEyebrow}>ATTENDANCE DATE</Text>
                <Text style={ui.calendarTitle}>Choose a day</Text>
              </View>
              <Pressable
                accessibilityLabel="Close calendar"
                accessibilityRole="button"
                onPress={() => setCalendarOpen(false)}
                style={ui.calendarClose}
              >
                <MaterialCommunityIcons name="close" size={20} color={COLORS.muted} />
              </Pressable>
            </View>
            <View style={ui.monthNavigation}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                onPress={() => moveCalendarMonth(-1)}
                style={ui.monthArrow}
              >
                <MaterialCommunityIcons name="chevron-left" size={23} color={COLORS.brand} />
              </Pressable>
              <Text style={ui.monthTitle}>{monthYear}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next month"
                disabled={!canMoveCalendarForward}
                onPress={() => moveCalendarMonth(1)}
                style={[ui.monthArrow, !canMoveCalendarForward && ui.dimmed]}
              >
                <MaterialCommunityIcons name="chevron-right" size={23} color={COLORS.brand} />
              </Pressable>
            </View>
            <View style={ui.weekdays}>
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((weekday) => (
                <Text key={weekday} style={ui.weekday}>{weekday}</Text>
              ))}
            </View>
            <View style={ui.calendarGrid}>
              {calendarCells.map((cell, index) => {
                if (!cell) return <View key={`blank-${index}`} style={ui.calendarDayCell} />;
                const selected = date === cell.value;
                const isToday = today === cell.value;
                const disabled = saving || cell.value > today;
                return (
                  <Pressable
                    key={cell.value}
                    accessibilityRole="button"
                    accessibilityLabel={parseDate(cell.value)?.toLocaleDateString()}
                    accessibilityState={{ selected, disabled }}
                    disabled={disabled}
                    onPress={() => { setCalendarOpen(false); requestDate(cell.value); }}
                    style={[
                      ui.calendarDayCell,
                      isToday && ui.calendarToday,
                      selected && ui.calendarDaySelected,
                      disabled && ui.calendarDayDisabled,
                    ]}
                  >
                    <Text style={[ui.calendarDayText, selected && ui.calendarDayTextSelected]}>{cell.day}</Text>
                    {isToday && !selected ? <View style={ui.todayDot} /> : null}
                  </Pressable>
                );
              })}
            </View>
            <View style={ui.calendarFooter}>
              <Text style={ui.hint}>Select a date to load its register.</Text>
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => { setCalendarOpen(false); requestDate(today); }}
                style={[ui.todayButton, saving && ui.dimmed]}
              >
                <Text style={ui.todayButtonText}>Today</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </PageShell>
  );
}

function Chip({
  label,
  active = false,
  disabled = false,
  onPress,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [ui.chip, active && ui.chipActive, (pressed || disabled) && ui.dimmed]}
    >
      <Text style={[ui.chipText, active && ui.onDark]}>{label}</Text>
    </Pressable>
  );
}

const ui = StyleSheet.create({
  root: { width: "100%", maxWidth: 1000, alignSelf: "center", gap: 14 },
  flex: { flex: 1, minWidth: 0 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  card: { backgroundColor: COLORS.surface, borderRadius: 18, borderWidth: 1, borderColor: COLORS.line, padding: 16, gap: 13, shadowColor: COLORS.ink, shadowOpacity: 0.045, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  sectionSubheading: { color: COLORS.muted, fontSize: 11, marginTop: 4 },
  label: { fontSize: 10, fontWeight: "900", letterSpacing: 1.15, color: COLORS.muted },
  hint: { fontSize: 11, color: COLORS.muted, lineHeight: 16 },
  dateCard: { backgroundColor: COLORS.surface, borderRadius: 18, borderWidth: 1, borderColor: COLORS.line, padding: 16, gap: 13, shadowColor: COLORS.ink, shadowOpacity: 0.045, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  dateCardHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  dateControls: { flexDirection: "row", alignItems: "center", gap: 8 },
  dateArrow: { width: 42, height: 46, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, backgroundColor: COLORS.soft },
  dateSelection: { minWidth: 0, minHeight: 54, flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 11, borderWidth: 1, borderColor: "#B7D8C0", borderRadius: 12, backgroundColor: "#F0F8F2" },
  dateSelectionPressed: { opacity: 0.65 },
  dateSelectionCopy: { flex: 1, minWidth: 0 },
  selectedDate: { color: COLORS.ink, fontSize: 12, fontWeight: "800" },
  dateIso: { color: COLORS.muted, fontSize: 9, marginTop: 2 },
  dateFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  hero: { backgroundColor: COLORS.ink, borderRadius: 22, padding: 18, gap: 14, borderTopWidth: 3, borderTopColor: COLORS.accent },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  heroLabel: { color: "#D7E6DA", fontSize: 10, fontWeight: "800", letterSpacing: 1.2 },
  heroValue: { color: COLORS.surface, fontSize: 42, fontWeight: "900", marginTop: 3 },
  heroMeta: { color: "#D7E6DA", fontSize: 11, fontWeight: "700", textAlign: "right" },
  track: { flexDirection: "row", height: 9, borderRadius: 5, overflow: "hidden", backgroundColor: "#FFFFFF20" },
  stat: { flexGrow: 1, flexBasis: 70, backgroundColor: "#FFFFFF12", borderRadius: 11, borderTopWidth: 3, padding: 10 },
  statValue: { color: COLORS.surface, fontSize: 19, fontWeight: "900" },
  statLabel: { color: "#E3EEE5", fontSize: 9, fontWeight: "700", marginTop: 2 },
  search: { minHeight: 44, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, paddingHorizontal: 13, backgroundColor: COLORS.soft, color: COLORS.ink, fontSize: 13 },
  chip: { minHeight: 35, justifyContent: "center", paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.surface },
  chipActive: { backgroundColor: COLORS.brand, borderColor: COLORS.brand },
  chipText: { color: COLORS.ink, fontSize: 11, fontWeight: "700" },
  bulkButton: { flexGrow: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 11, borderWidth: 1 },
  bulkText: { fontSize: 12, fontWeight: "800" },
  saveArea: { gap: 9 },
  saveButton: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, backgroundColor: COLORS.brand, borderRadius: 13, paddingHorizontal: 14 },
  saveText: { color: COLORS.surface, fontSize: 13, fontWeight: "900" },
  warning: { backgroundColor: "#FFFBEB", borderColor: "#E8C86A", borderWidth: 1, borderRadius: 15, padding: 14, gap: 10 },
  warningText: { color: "#704F00", fontSize: 12, fontWeight: "700", lineHeight: 18 },
  errorText: { color: "#B42318", fontSize: 12, lineHeight: 18 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  row: { width: "100%", borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, borderLeftWidth: 4, backgroundColor: COLORS.surface, padding: 12, gap: 10, shadowColor: COLORS.ink, shadowOpacity: 0.035, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  rowWide: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", padding: 14 },
  rowHalf: { width: "49%", flexGrow: 1 },
  identity: { flexDirection: "row", alignItems: "center", gap: 12 },
  identityWide: { flexGrow: 1, flexShrink: 1 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "#E7F4EC" },
  avatarText: { fontWeight: "900", color: COLORS.brand, fontSize: 12 },
  name: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  segment: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 12, backgroundColor: "#F2F6F2" },
  segmentReadOnly: { opacity: 0.85 },
  segmentButton: { flex: 1, minHeight: 43, alignItems: "center", justifyContent: "center", borderRadius: 9, paddingHorizontal: 2 },
  segmentButtonWide: { flex: 0, width: 78 },
  segmentShort: { fontSize: 14, fontWeight: "900", color: COLORS.ink },
  segmentLabel: { fontSize: 9, fontWeight: "700", color: COLORS.muted },
  onDark: { color: COLORS.surface },
  detailsHeading: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  detailsLink: { color: COLORS.brand, fontSize: 11, fontWeight: "800" },
  detailsPanel: { width: "100%", gap: 8, padding: 10, backgroundColor: COLORS.soft, borderRadius: 12 },
  timeFields: { flexDirection: "row", gap: 8 },
  detailInput: { minHeight: 40, borderWidth: 1, borderColor: COLORS.line, borderRadius: 9, paddingHorizontal: 10, backgroundColor: COLORS.surface, color: COLORS.ink, fontSize: 11 },
  timeInput: { flex: 1, minWidth: 0 },
  notesInput: { width: "100%" },
  inputDisabled: { opacity: 0.55 },
  dimmed: { opacity: 0.55 },
  modalShade: { flex: 1, justifyContent: "center", alignItems: "center", padding: 18 },
  modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: "#101A12B8" },
  calendarCard: { width: "100%", maxWidth: 420, backgroundColor: COLORS.surface, borderRadius: 22, padding: 18, shadowColor: "#000000", shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 10 },
  calendarHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  calendarEyebrow: { color: COLORS.brand, fontSize: 9, fontWeight: "900", letterSpacing: 1.2 },
  calendarTitle: { color: COLORS.ink, fontSize: 19, fontWeight: "900", marginTop: 4 },
  calendarClose: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: COLORS.soft },
  monthNavigation: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14, marginBottom: 9 },
  monthArrow: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: COLORS.soft },
  monthTitle: { color: COLORS.ink, fontSize: 14, fontWeight: "800" },
  weekdays: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingBottom: 8 },
  weekday: { width: "14.2857%", color: COLORS.muted, fontSize: 10, fontWeight: "800", textAlign: "center" },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap", paddingTop: 7 },
  calendarDayCell: { width: "14.2857%", height: 42, alignItems: "center", justifyContent: "center", borderRadius: 21 },
  calendarToday: { borderWidth: 1, borderColor: COLORS.brand },
  calendarDaySelected: { backgroundColor: COLORS.brand, borderColor: COLORS.brand },
  calendarDayDisabled: { opacity: 0.32 },
  calendarDayText: { color: COLORS.ink, fontSize: 12, fontWeight: "700" },
  calendarDayTextSelected: { color: COLORS.surface, fontWeight: "900" },
  todayDot: { position: "absolute", bottom: 4, width: 4, height: 4, borderRadius: 2, backgroundColor: COLORS.brand },
  calendarFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.line },
  todayButton: { minHeight: 34, alignItems: "center", justifyContent: "center", paddingHorizontal: 12, borderRadius: 9, backgroundColor: "#E7F4EC" },
  todayButtonText: { color: COLORS.brand, fontSize: 11, fontWeight: "800" },
});
