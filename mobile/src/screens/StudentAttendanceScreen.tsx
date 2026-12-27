import { useEffect, useMemo, useState } from "react";
import { Alert, ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { apiGet, apiPost } from "../api";
import { EmptyState, ErrorBanner, Loading, PageShell, asRecords, entityName, errorMessage, itemId, recordId, useRecords, type RecordItem } from "./PortalUi";

type Status = "present" | "absent" | "late" | "excused";
type StatusFilter = "all" | "unmarked" | Status;
type SortKey = "name" | "number";
type StatusMap = Record<string, Status | undefined>;
type PendingChange = { type: "class"; value: string } | { type: "date"; value: string } | { type: "reload" };

const ALLOW_FUTURE_DATES = false;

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

// Local calendar date. toISOString() gives the UTC date, which is wrong just after midnight.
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

const studentNumber = (student: RecordItem) => String(student.admissionNumber ?? student.matricule ?? "");

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";

export function StudentAttendanceScreen() {
  const classes = useRecords("/classes");
  const today = toDateString(new Date());

  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(today);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => parseDate(today) ?? new Date());
  const [refreshKey, setRefreshKey] = useState(0);

  const [students, setStudents] = useState<RecordItem[]>([]);
  const [statuses, setStatuses] = useState<StatusMap>({});
  const [savedStatuses, setSavedStatuses] = useState<StatusMap>({});
  const [loadedKey, setLoadedKey] = useState("");

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [onlyUnmarked, setOnlyUnmarked] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<StatusMap | null>(null);
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [confirmUnmarked, setConfirmUnmarked] = useState(false);
  const [width, setWidth] = useState(0);

  const isWide = width >= 640;
  const columns = width >= 760 ? 2 : 1;
  const currentKey = `${classId}|${date}`;
  // Only true when the list on screen belongs to the selected class and date.
  const ready = loadedKey === currentKey;

  useEffect(() => {
    if (!classId && classes.items.length) setClassId(recordId(classes.items[0]));
  }, [classId, classes.items]);

  useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    setLoading(true);
    setLoadedKey("");
    setLoadError("");
    setSaveError("");
    setUndoSnapshot(null);
    setConfirmUnmarked(false);
    Promise.all([
      apiGet<unknown>(`/students/class/${classId}`),
      apiGet<unknown>(`/attendance/students?classId=${encodeURIComponent(classId)}&date=${encodeURIComponent(date)}`),
    ]).then(([studentData, attendanceData]) => {
      if (cancelled) return;
      const nextStatuses: StatusMap = {};
      for (const record of asRecords(attendanceData)) {
        const value = String(record.status ?? "present");
        const known = STATUSES.find((status) => status.key === value);
        if (known) nextStatuses[itemId(record.studentId)] = known.key;
      }
      setStudents(asRecords(studentData));
      setStatuses(nextStatuses);
      setSavedStatuses(nextStatuses);
      setLoadedKey(`${classId}|${date}`);
    }).catch((error: unknown) => {
      if (!cancelled) setLoadError(errorMessage(error));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [classId, date, refreshKey]);

  const counts = useMemo(() => {
    const result = { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
    for (const student of students) result[statuses[recordId(student)] ?? "unmarked"] += 1;
    return result;
  }, [students, statuses]);

  const visibleStudents = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return students
      .filter((student) => {
        const status = statuses[recordId(student)] ?? "unmarked";
        if (filter !== "all" && status !== filter) return false;
        return !needle || `${entityName(student)} ${studentNumber(student)}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => sortKey === "name"
        ? entityName(a).localeCompare(entityName(b))
        : studentNumber(a).localeCompare(studentNumber(b), undefined, { numeric: true }));
  }, [students, statuses, query, filter, sortKey]);

  const changedCount = ready
    ? students.filter((student) => statuses[recordId(student)] !== savedStatuses[recordId(student)]).length
    : 0;
  const marked = students.length - counts.unmarked;
  const attendanceRate = students.length ? Math.round(((counts.present + counts.late) / students.length) * 100) : 0;
  const bulkTargets = onlyUnmarked
    ? visibleStudents.filter((student) => !statuses[recordId(student)])
    : visibleStudents;

  const applyChange = (change: PendingChange) => {
    setPending(null);
    if (change.type === "class") setClassId(change.value);
    else if (change.type === "date") setDate(change.value);
    else {
      classes.refresh();
      setRefreshKey((value) => value + 1);
    }
  };

  // Ask before a class, date or reload throws away unsaved marks.
  const requestChange = (change: PendingChange) => {
    if (saving) return;
    if (change.type === "class" && change.value === classId) return;
    if (change.type === "date" && change.value === date) return;
    if (changedCount > 0) setPending(change);
    else applyChange(change);
  };

  const isAllowedDate = (value: string) => Boolean(parseDate(value)) && (ALLOW_FUTURE_DATES || value <= today);

  const selectDate = (value: string) => {
    if (!isAllowedDate(value)) return;
    setCalendarOpen(false);
    requestChange({ type: "date", value });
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
        : {
            day,
            value: toDateString(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), day, 12)),
          };
    },
  );
  const currentMonthKey = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}`;
  const canMoveCalendarForward = currentMonthKey < today.slice(0, 7);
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
    const next = { ...statuses };
    for (const student of bulkTargets) next[recordId(student)] = status;
    setUndoSnapshot(statuses);
    setStatuses(next);
    setConfirmUnmarked(false);
  };

  const save = async (allowUnmarked = false) => {
    if (!classId || !ready || saving) return;
    if (counts.unmarked > 0 && !allowUnmarked) {
      setConfirmUnmarked(true);
      return;
    }
    const finalStatuses: StatusMap = {};
    for (const student of students) finalStatuses[recordId(student)] = statuses[recordId(student)] ?? "absent";
    setSaving(true);
    setSaveError("");
    setConfirmUnmarked(false);
    try {
      await apiPost("/attendance/students/bulk", students.map((student) => ({
        studentId: recordId(student),
        classId,
        date,
        status: finalStatuses[recordId(student)],
        section: "englophone",
      })));
      setStatuses(finalStatuses);
      setSavedStatuses(finalStatuses);
      setUndoSnapshot(null);
      Alert.alert("Attendance saved", "The daily student register was updated.");
    } catch (error) {
      setSaveError(errorMessage(error));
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
          <Text style={ui.warningText}>{counts.unmarked} student(s) are unmarked and will be saved as Absent.</Text>
          <View style={ui.wrapRow}>
            <Chip label="Save anyway" active onPress={() => void save(true)} />
            <Chip label="Review unmarked" onPress={() => { setConfirmUnmarked(false); setQuery(""); setFilter("unmarked"); }} />
          </View>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={() => void save()}
          style={({ pressed }) => [ui.saveButton, (pressed || saving) && ui.dimmed]}
        >
          {saving ? <ActivityIndicator color={COLORS.surface} /> : null}
          <Text style={ui.saveText}>{saving ? "Saving…" : `Save attendance (${students.length})`}</Text>
        </Pressable>
      )}
      <Text style={ui.hint}>{changedCount > 0 ? `${changedCount} unsaved change(s)` : "No unsaved changes"}</Text>
    </View>
  );

  return (
    <PageShell title="Student Attendance" subtitle="Record the daily class register.">
      <View style={ui.root} onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
        <View style={ui.card}>
          <View style={ui.sectionHeading}>
            <View>
              <Text style={ui.label}>SELECT CLASS</Text>
              <Text style={ui.sectionSubheading}>Choose a class register to take attendance.</Text>
            </View>
            <MaterialCommunityIcons name="google-classroom" size={22} color={COLORS.brand} />
          </View>
          {classes.loading ? (
            <ActivityIndicator color={COLORS.brand} />
          ) : classes.items.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={ui.classOptions}>
              {classes.items.map((schoolClass) => {
                const value = recordId(schoolClass);
                const selected = value === classId;
                const className = String(schoolClass.className ?? schoolClass.name ?? entityName(schoolClass));
                const department = String(schoolClass.department ?? "");
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    disabled={saving}
                    onPress={() => requestChange({ type: "class", value })}
                    style={[ui.classOption, selected && ui.classOptionActive, saving && ui.dimmed]}
                  >
                    <Text numberOfLines={1} style={[ui.classOptionName, selected && ui.classOptionNameActive]}>
                      {className}
                    </Text>
                    <Text numberOfLines={1} style={[ui.classOptionDepartment, selected && ui.classOptionDepartmentActive]}>
                      {department || "Class register"}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : (
            <Text style={ui.hint}>No classes are available for attendance.</Text>
          )}
        </View>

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
              onPress={() => selectDate(shiftDate(date, -1))}
              style={({ pressed }) => [ui.dateArrow, (pressed || saving) && ui.dimmed]}
            >
              <MaterialCommunityIcons name="chevron-left" size={24} color={COLORS.brand} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose attendance date"
              disabled={saving}
              onPress={openCalendar}
              style={({ pressed }) => [ui.dateSelection, (pressed || saving) && ui.dateSelectionPressed]}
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
              accessibilityState={{ disabled: !ALLOW_FUTURE_DATES && date >= today }}
              disabled={saving || (!ALLOW_FUTURE_DATES && date >= today)}
              onPress={() => selectDate(shiftDate(date, 1))}
              style={({ pressed }) => [ui.dateArrow, (pressed || saving || (!ALLOW_FUTURE_DATES && date >= today)) && ui.dimmed]}
            >
              <MaterialCommunityIcons name="chevron-right" size={24} color={COLORS.brand} />
            </Pressable>
          </View>
          <View style={ui.dateFooter}>
            <Text style={ui.hint}>Future dates are unavailable.</Text>
            <Chip label="Today" active={date === today} disabled={saving} onPress={() => selectDate(today)} />
          </View>
        </View>

        {pending ? (
          <View style={ui.warning}>
            <Text style={ui.warningText}>You have {changedCount} unsaved change(s). Discard them?</Text>
            <View style={ui.wrapRow}>
              <Chip label="Discard and continue" active onPress={() => applyChange(pending)} />
              <Chip label="Keep editing" onPress={() => setPending(null)} />
            </View>
          </View>
        ) : null}

        <ErrorBanner message={classes.error || loadError} onRetry={() => requestChange({ type: "reload" })} />

        {loading ? <Loading /> : !ready ? null : !students.length ? (
          <EmptyState label="No students are assigned to this class." />
        ) : (
          <>
            <View style={ui.hero}>
              <View style={ui.heroTop}>
                <View>
                  <Text style={ui.heroLabel}>ATTENDANCE RATE</Text>
                  <Text style={ui.heroValue}>{attendanceRate}%</Text>
                </View>
                <Text style={ui.heroMeta}>{marked} of {students.length} marked</Text>
              </View>
              <View style={ui.track}>
                {STATUSES.map((status) => (
                  <View key={status.key} style={{ width: `${(counts[status.key] / students.length) * 100}%`, backgroundColor: status.bright }} />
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
              <Text style={ui.label}>FIND STUDENTS</Text>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search by name or admission number"
                placeholderTextColor={COLORS.muted}
                autoCorrect={false}
                style={ui.search}
              />
              <View style={ui.wrapRow}>
                <Chip label={`All ${students.length}`} active={filter === "all"} onPress={() => setFilter("all")} />
                <Chip label={`Unmarked ${counts.unmarked}`} active={filter === "unmarked"} onPress={() => setFilter("unmarked")} />
                {STATUSES.map((status) => (
                  <Chip key={status.key} label={`${status.label} ${counts[status.key]}`} active={filter === status.key} onPress={() => setFilter(status.key)} />
                ))}
              </View>
              <View style={ui.wrapRow}>
                <Text style={ui.hint}>Sort by</Text>
                <Chip label="Name" active={sortKey === "name"} onPress={() => setSortKey("name")} />
                <Chip label="Admission no." active={sortKey === "number"} onPress={() => setSortKey("number")} />
                {query || filter !== "all" ? <Chip label="Clear filters" onPress={clearFilters} /> : null}
              </View>
            </View>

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
                      (pressed || !bulkTargets.length) && ui.dimmed,
                    ]}
                  >
                    <Text style={[ui.bulkText, { color: status.color }]}>All {status.label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={ui.wrapRow}>
                <Chip label={onlyUnmarked ? "✓ Unmarked only" : "Unmarked only"} active={onlyUnmarked} onPress={() => setOnlyUnmarked((value) => !value)} />
                {undoSnapshot ? <Chip label="↶ Undo mark all" onPress={() => { setStatuses(undoSnapshot); setUndoSnapshot(null); }} /> : null}
                {changedCount > 0 ? <Chip label="Reset changes" onPress={() => { setStatuses(savedStatuses); setUndoSnapshot(null); setConfirmUnmarked(false); }} /> : null}
              </View>
            </View>

            {renderSaveControls()}

            {visibleStudents.length ? (
              <View style={ui.grid}>
                {visibleStudents.map((student) => {
                  const id = recordId(student);
                  const name = entityName(student);
                  const current = STATUSES.find((status) => status.key === statuses[id]);
                  return (
                    <View
                      key={id}
                      style={[ui.row, isWide && ui.rowWide, columns === 2 && ui.rowHalf, { borderLeftColor: current?.color ?? COLORS.line }]}
                    >
                      <View style={[ui.identity, isWide && ui.identityWide]}>
                        <View style={[ui.avatar, current && { backgroundColor: current.tint }]}>
                          <Text style={[ui.avatarText, current && { color: current.color }]}>{initials(name)}</Text>
                        </View>
                        <View style={ui.flex}>
                          <Text style={ui.name} numberOfLines={2}>{name}</Text>
                          <Text style={ui.hint}>{studentNumber(student)}{current ? "" : "  •  Unmarked"}</Text>
                        </View>
                      </View>
                      <View style={ui.segment}>
                        {STATUSES.map((status) => {
                          const active = current?.key === status.key;
                          return (
                            <Pressable
                              key={status.key}
                              accessibilityRole="button"
                              accessibilityLabel={`Mark ${name} ${status.label}`}
                              accessibilityState={{ selected: active }}
                              disabled={saving}
                              onPress={() => mark(id, status.key)}
                              style={[ui.segmentButton, isWide && ui.segmentButtonWide, active && { backgroundColor: status.color }]}
                            >
                              <Text style={[ui.segmentShort, active && ui.onDark]}>{status.short}</Text>
                              <Text style={[ui.segmentLabel, active && ui.onDark]} numberOfLines={1}>{status.label}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <EmptyState label="No students match these filters." />
            )}

            {visibleStudents.length > 5 ? renderSaveControls() : null}
          </>
        )}
      </View>
      <Modal
        animationType="fade"
        onRequestClose={() => setCalendarOpen(false)}
        transparent
        visible={calendarOpen}
      >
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
                const disabled = saving || !isAllowedDate(cell.value);
                return (
                  <Pressable
                    key={cell.value}
                    accessibilityRole="button"
                    accessibilityLabel={parseDate(cell.value)?.toLocaleDateString()}
                    accessibilityState={{ selected, disabled }}
                    disabled={disabled}
                    onPress={() => selectDate(cell.value)}
                    style={[
                      ui.calendarDayCell,
                      isToday && ui.calendarToday,
                      selected && ui.calendarDaySelected,
                      disabled && ui.calendarDayDisabled,
                    ]}
                  >
                    <Text style={[ui.calendarDayText, selected && ui.calendarDayTextSelected]}>
                      {cell.day}
                    </Text>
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
                onPress={() => selectDate(today)}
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

function Chip({ label, active = false, disabled = false, onPress }: { label: string; active?: boolean; disabled?: boolean; onPress: () => void }) {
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
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  sectionSubheading: { color: COLORS.muted, fontSize: 11, marginTop: 4 },
  label: { fontSize: 10, fontWeight: "900", letterSpacing: 1.15, color: COLORS.muted },
  hint: { fontSize: 11, color: COLORS.muted, lineHeight: 16 },
  classOptions: { gap: 9, paddingRight: 2 },
  classOption: { minWidth: 116, maxWidth: 180, minHeight: 57, justifyContent: "center", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.soft },
  classOptionActive: { backgroundColor: COLORS.brand, borderColor: COLORS.brand },
  classOptionName: { color: COLORS.ink, fontSize: 12, fontWeight: "800" },
  classOptionNameActive: { color: COLORS.surface },
  classOptionDepartment: { color: COLORS.muted, fontSize: 9, fontWeight: "600", marginTop: 4 },
  classOptionDepartmentActive: { color: "#D7F4DF" },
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
  warning: { backgroundColor: "#FFFBEB", borderColor: "#E8C86A", borderWidth: 1, borderRadius: 15, padding: 14, gap: 10 },
  warningText: { color: COLORS.ink, fontSize: 12, fontWeight: "700", lineHeight: 17 },
  errorText: { color: "#B42318", fontWeight: "700", fontSize: 11 },
  saveArea: { gap: 8, alignItems: "stretch" },
  saveButton: { flexDirection: "row", gap: 10, minHeight: 50, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: COLORS.brand },
  saveText: { color: COLORS.surface, fontSize: 14, fontWeight: "900" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  row: { width: "100%", backgroundColor: COLORS.surface, borderRadius: 15, borderWidth: 1, borderColor: COLORS.line, borderLeftWidth: 4, padding: 12, gap: 12, shadowColor: COLORS.ink, shadowOpacity: 0.035, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  rowWide: { flexDirection: "row", alignItems: "center" },
  rowHalf: { width: "49.4%", flexDirection: "column", alignItems: "stretch" },
  identity: { flexDirection: "row", alignItems: "center", gap: 12 },
  identityWide: { flexGrow: 1, flexShrink: 1 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "#E7F4EC" },
  avatarText: { fontWeight: "900", color: COLORS.brand, fontSize: 12 },
  name: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  segment: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 12, backgroundColor: "#F2F6F2" },
  segmentButton: { flex: 1, minHeight: 43, alignItems: "center", justifyContent: "center", borderRadius: 9, paddingHorizontal: 2 },
  segmentButtonWide: { flex: 0, width: 78 },
  segmentShort: { fontSize: 14, fontWeight: "900", color: COLORS.ink },
  segmentLabel: { fontSize: 9, fontWeight: "700", color: COLORS.muted },
  onDark: { color: COLORS.surface },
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