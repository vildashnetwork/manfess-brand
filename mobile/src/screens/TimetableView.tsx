import { useCallback, useEffect, useMemo, useState, type ComponentProps } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../api";
import type { User } from "../types";
import { AcademicSelect } from "./AcademicSelect";
import { downloadReportPdf } from "./ReportCardDownload";
import {
  ActionButton,
  asRecords,
  EmptyState,
  ErrorBanner,
  FormSheet,
  InfoCard,
  Loading,
  PageShell,
  SearchInput,
  entityName,
  errorMessage,
  itemId,
  recordId,
  type EditForm,
  type InputField,
  type RecordItem,
  useRecords,
} from "./PortalUi";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DEFAULT_SETTINGS: ScheduleSettings = {
  schoolStartTime: "08:00",
  schoolEndTime: "14:00",
  breakStart: "10:15",
  breakEnd: "10:30",
  periodDurationMinutes: 45,
  schoolDays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
  periodsPerDay: 6,
};
const CYCLE_RATES = { first: 500, second: 700 } as const;

type Cycle = "first" | "second";
type AdminView = "table" | "grid" | "calendar";
type TeacherView = "today" | "weekly" | "daily" | "matrix";
type TimetableViewMode = AdminView | TeacherView;
type ScheduleSettings = {
  _id?: string;
  schoolStartTime: string;
  schoolEndTime: string;
  breakStart: string;
  breakEnd: string;
  periodDurationMinutes: number;
  schoolDays: string[];
  periodsPerDay: number;
};
type TimeSlot = { label: string; start: string; end: string };
type TimetableEntry = {
  id: string;
  _id?: string;
  teacherId: string;
  teacherName: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  day: string;
  startTime: string;
  endTime: string;
  periodNumber: number;
  cycle: Cycle;
  ratePerPeriod: number;
  room: string;
  academicYear: string;
  isActive: boolean;
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function currentAcademicYear(): string {
  const now = new Date();
  const start = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${start + 1}`;
}

function isRecord(value: unknown): value is RecordItem {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function relation(value: unknown): RecordItem | undefined {
  return isRecord(value) ? value : undefined;
}

function relationLabel(value: unknown, fallback: unknown): string {
  const nested = relation(value);
  if (nested) {
    return String(nested.fullName ?? nested.className ?? nested.name ?? nested.subjectName ?? fallback ?? "—");
  }
  return String(fallback ?? "—");
}

function classLabel(item: RecordItem): string {
  const name = String(item.className ?? item.name ?? item.fullName ?? "Class");
  const department = String(item.department ?? "").trim();
  return department ? `${name} ${department}` : name;
}

function classOptionLabel(item: RecordItem): string {
  return classLabel(item);
}

function cycleForClass(classId: string, classes: RecordItem[]): Cycle {
  const schoolClass = classes.find((item) => recordId(item) === classId);
  const cycle = String(schoolClass?.cycle ?? "").toLowerCase();
  return cycle.includes("first") || cycle.includes("1st") ? "first" : "second";
}

function normalizeEntry(item: RecordItem, index: number, defaultYear: string): TimetableEntry {
  const teacher = relation(item.teacherId);
  const schoolClass = relation(item.classId);
  const subject = relation(item.subjectId);
  const cycle: Cycle = String(item.cycle).toLowerCase() === "second" ? "second" : "first";
  const rawId = recordId(item);
  return {
    id: rawId || `timetable-${index}`,
    _id: rawId || undefined,
    teacherId: itemId(item.teacherId) || String(item.teacherId ?? ""),
    teacherName: relationLabel(teacher, item.teacherName),
    classId: itemId(item.classId) || String(item.classId ?? ""),
    className: relationLabel(schoolClass, item.className),
    subjectId: itemId(item.subjectId) || String(item.subjectId ?? ""),
    subjectName: relationLabel(subject, item.subjectName),
    subjectCode: String(subject?.code ?? item.subjectCode ?? ""),
    day: String(item.day ?? ""),
    startTime: String(item.startTime ?? ""),
    endTime: String(item.endTime ?? ""),
    periodNumber: Math.max(1, Number(item.periodNumber) || 1),
    cycle,
    ratePerPeriod: Number(item.ratePerPeriod) || CYCLE_RATES[cycle],
    room: String(item.room ?? ""),
    academicYear: String(item.academicYear ?? defaultYear),
    isActive: item.isActive !== false,
  };
}

function minutes(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function timeFromMinutes(total: number): string {
  const value = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function buildTimeSlots(settings: ScheduleSettings, entries: TimetableEntry[]): TimeSlot[] {
  const slots: TimeSlot[] = [];
  const duration = Math.max(1, Number(settings.periodDurationMinutes) || 45);
  const end = minutes(settings.schoolEndTime);
  let cursor = minutes(settings.schoolStartTime);
  let number = 1;
  while (cursor + duration <= end && number <= Math.min(20, Number(settings.periodsPerDay) || 6)) {
    slots.push({ label: String(number), start: timeFromMinutes(cursor), end: timeFromMinutes(cursor + duration) });
    cursor += duration;
    number += 1;
  }

  const keys = new Set(slots.map((slot) => `${slot.start}|${slot.end}`));
  for (const entry of entries) {
    const key = `${entry.startTime}|${entry.endTime}`;
    if (slots.length < 24 && TIME_PATTERN.test(entry.startTime) && TIME_PATTERN.test(entry.endTime) && !keys.has(key)) {
      keys.add(key);
      slots.push({ label: String(slots.length + 1), start: entry.startTime, end: entry.endTime });
    }
  }
  return slots.sort((left, right) => left.start.localeCompare(right.start));
}

function normalizeSettings(value: RecordItem): ScheduleSettings {
  const days = Array.isArray(value.schoolDays)
    ? value.schoolDays.filter((day): day is string => typeof day === "string" && DAYS.includes(day))
    : DEFAULT_SETTINGS.schoolDays;
  return {
    _id: value._id == null ? undefined : String(value._id),
    schoolStartTime: String(value.schoolStartTime ?? DEFAULT_SETTINGS.schoolStartTime),
    schoolEndTime: String(value.schoolEndTime ?? DEFAULT_SETTINGS.schoolEndTime),
    breakStart: String(value.breakStart ?? DEFAULT_SETTINGS.breakStart),
    breakEnd: String(value.breakEnd ?? DEFAULT_SETTINGS.breakEnd),
    periodDurationMinutes: Math.max(1, Number(value.periodDurationMinutes) || DEFAULT_SETTINGS.periodDurationMinutes),
    schoolDays: days.length ? days : DEFAULT_SETTINGS.schoolDays,
    periodsPerDay: Math.max(1, Number(value.periodsPerDay) || DEFAULT_SETTINGS.periodsPerDay),
  };
}

function displayTime(value: string): string {
  if (!TIME_PATTERN.test(value)) return value || "—";
  const [hourText, minute] = value.split(":");
  const hour = Number(hourText);
  return `${hour % 12 || 12}:${minute} ${hour >= 12 ? "PM" : "AM"}`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function reportHtml(entries: TimetableEntry[], academicYear: string): string {
  const rows = entries.map((entry, index) => `
    <tr><td>${index + 1}</td><td>${escapeHtml(entry.day)}</td>
      <td>${escapeHtml(displayTime(entry.startTime))} – ${escapeHtml(displayTime(entry.endTime))}</td>
      <td>${escapeHtml(entry.teacherName)}</td><td>${escapeHtml(entry.className)}</td>
      <td>${escapeHtml(entry.subjectCode ? `${entry.subjectCode} · ${entry.subjectName}` : entry.subjectName)}</td>
      <td>${entry.cycle === "first" ? "1st Cycle" : "2nd Cycle"}</td>
      <td>${entry.ratePerPeriod.toLocaleString()} FRS</td><td>${escapeHtml(entry.room || "—")}</td>
    </tr>`).join("");
  const value = entries.reduce((sum, entry) => sum + entry.ratePerPeriod, 0);
  return `<!doctype html><html><head><meta charset="utf-8"/><title>MANFESS Timetable</title>
    <style>
      @page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;color:#17231b;font-size:10px}
      h1{font-size:21px;color:#14532d;margin:0}p{color:#68756b;margin:5px 0 14px}
      table{border-collapse:collapse;width:100%;font-size:9px}
      th,td{border:1px solid #cedbd0;padding:6px;text-align:left;vertical-align:top}
      th{background:#14532d;color:#fff}tbody tr:nth-child(even){background:#f7faf7}
      tfoot{font-weight:bold;background:#edf5ee}@media print{thead{display:table-header-group}tr{page-break-inside:avoid}}
    </style></head><body><h1>MANFESS EVENING SCHOOL</h1>
    <p>Timetable · Academic year ${escapeHtml(academicYear)} · ${entries.length} periods · ${value.toLocaleString()} FRS potential per week</p>
    <table class="report-card"><thead><tr><th>#</th><th>Day</th><th>Time</th><th>Teacher</th><th>Class</th><th>Subject</th><th>Cycle</th><th>Rate</th><th>Room</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="9">No timetable entries found.</td></tr>'}</tbody></table>
    </body></html>`;
}

function apiEntry(entry: TimetableEntry): Record<string, unknown> {
  return {
    teacherId: entry.teacherId,
    classId: entry.classId,
    subjectId: entry.subjectId,
    day: entry.day,
    startTime: entry.startTime,
    endTime: entry.endTime,
    periodNumber: entry.periodNumber,
    cycle: entry.cycle,
    ratePerPeriod: entry.ratePerPeriod,
    room: entry.room,
    academicYear: entry.academicYear,
    isActive: entry.isActive,
  };
}

export function TimetableView({ user, teacherOnly = false }: { user: User; teacherOnly?: boolean }) {
  const academicYear = currentAcademicYear();
  const userId = user.id;
  const teachers = useRecords(teacherOnly ? "" : "/users?role=teacher");
  const classes = useRecords(teacherOnly ? "" : "/classes");
  const subjects = useRecords(teacherOnly ? "" : "/subjects");
  const endpoint = teacherOnly ? `/timetable/teacher/${encodeURIComponent(userId)}` : "/timetable";
  const timetable = useRecords(endpoint);
  const [mode, setMode] = useState<TimetableViewMode>(teacherOnly ? "weekly" : "table");
  const [academicYearFilter, setAcademicYearFilter] = useState(academicYear);
  const [teacherFilter, setTeacherFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [dayFilter, setDayFilter] = useState("");
  const [cycleFilter, setCycleFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selectedDay, setSelectedDay] = useState(DAYS.includes(new Date().toLocaleString("en", { weekday: "long" })) ? new Date().toLocaleString("en", { weekday: "long" }) : "Monday");
  const [form, setForm] = useState<EditForm | null>(null);
  const [settings, setSettings] = useState<ScheduleSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState("");
  const [generateMode, setGenerateMode] = useState<"generate" | "repair" | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generationConflicts, setGenerationConflicts] = useState<RecordItem[]>([]);
  const [availability, setAvailability] = useState({ isPermanent: true, availableDays: [...DAYS] });
  const [availabilitySubmitted, setAvailabilitySubmitted] = useState(false);
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const { width } = useWindowDimensions();

  const reloadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setSettingsError("");
    try {
      const data = await apiGet<unknown>(`/settings?academicYear=${encodeURIComponent(academicYear)}`);
      if (isRecord(data)) setSettings(normalizeSettings(data));
    } catch (error) {
      setSettingsError(errorMessage(error));
      throw error;
    } finally {
      setSettingsLoading(false);
    }
  }, [academicYear]);

  useEffect(() => {
    void reloadSettings();
  }, [reloadSettings]);

  useEffect(() => {
    if (!teacherOnly || !userId) return undefined;
    let active = true;
    setAvailabilityLoading(true);
    apiGet<unknown>(`/users/${encodeURIComponent(userId)}`)
      .then((data) => {
        if (!active || !isRecord(data)) return;
        const availableDays = Array.isArray(data.availableDays)
          ? data.availableDays.filter((day): day is string => typeof day === "string" && DAYS.includes(day))
          : [];
        setAvailability({
          isPermanent: Boolean(data.isPermanent),
          availableDays: availableDays.length ? availableDays : [...DAYS],
        });
        setAvailabilitySubmitted(Boolean(data.isPermanent) || availableDays.length > 0);
      })
      .catch((error: unknown) => {
        if (active) setAvailabilityError(errorMessage(error));
      })
      .finally(() => {
        if (active) setAvailabilityLoading(false);
      });
    return () => {
      active = false;
    };
  }, [teacherOnly, userId]);

  const allEntries = useMemo(
    () => timetable.items.map((item, index) => normalizeEntry(item, index, academicYear))
      .sort((left, right) => DAYS.indexOf(left.day) - DAYS.indexOf(right.day) || left.startTime.localeCompare(right.startTime)),
    [timetable.items, academicYear],
  );
  const entriesForYear = useMemo(
    () => allEntries.filter((entry) => entry.academicYear === academicYearFilter),
    [allEntries, academicYearFilter],
  );
  const configuredDays = useMemo(() => {
    const values = settings.schoolDays.length ? settings.schoolDays : DEFAULT_SETTINGS.schoolDays;
    const withMonday = values.includes("Monday") ? values : ["Monday", ...values];
    return DAYS.filter((day) => withMonday.includes(day));
  }, [settings.schoolDays]);
  const filteredEntries = useMemo(() => {
    const query = search.trim().toLowerCase();
    return entriesForYear.filter((entry) =>
      (!teacherOnly || entry.teacherId === userId) &&
      (!teacherFilter || entry.teacherId === teacherFilter) &&
      (!classFilter || entry.classId === classFilter) &&
      (!dayFilter || entry.day === dayFilter) &&
      (!cycleFilter || entry.cycle === cycleFilter) &&
      (!query || `${entry.teacherName} ${entry.className} ${entry.subjectName} ${entry.subjectCode} ${entry.room}`.toLowerCase().includes(query)),
    );
  }, [entriesForYear, teacherOnly, userId, teacherFilter, classFilter, dayFilter, cycleFilter, search]);
  const stats = useMemo(() => ({
    periods: filteredEntries.length,
    teachers: new Set(entriesForYear.map((entry) => entry.teacherId).filter(Boolean)).size,
    classes: new Set(entriesForYear.map((entry) => entry.classId).filter(Boolean)).size,
    firstCycle: entriesForYear.filter((entry) => entry.cycle === "first").length,
    secondCycle: entriesForYear.filter((entry) => entry.cycle === "second").length,
    potential: entriesForYear.reduce((sum, entry) => sum + entry.ratePerPeriod, 0),
  }), [entriesForYear, filteredEntries.length]);
  const scheduleSlots = useMemo(
    () => buildTimeSlots(settings, entriesForYear),
    [settings, entriesForYear],
  );

  const teacherOptions = teachers.items
    .filter((item) => String(item.role ?? "teacher").toLowerCase() === "teacher")
    .map((item) => ({ label: entityName(item), value: recordId(item) }));
  const classOptions = classes.items.map((item) => ({ label: classOptionLabel(item), value: recordId(item) }));
  const subjectOptions = subjects.items.map((item) => ({
    label: `${entityName(item)}${item.code ? ` · ${String(item.code)}` : ""}`,
    value: recordId(item),
  }));
  const yearOptions = Array.from({ length: 7 }, (_, index) => {
    const startYear = new Date().getFullYear() - 3 + index;
    return { label: `${startYear}-${startYear + 1}`, value: `${startYear}-${startYear + 1}` };
  });
  const dayOptions = configuredDays.map((day) => ({ label: day, value: day }));
  const canManage = !teacherOnly && (user.role === "admin" || user.role === "super_admin");
  const isLoading = timetable.loading || (!teacherOnly && (teachers.loading || classes.loading || subjects.loading));
  const loadError = timetable.error || (!teacherOnly ? teachers.error || classes.error || subjects.error : "");
  const screenError = [loadError, settingsError, actionError, availabilityError].filter(Boolean).join("\n");

  const clearFilters = () => {
    setTeacherFilter("");
    setClassFilter("");
    setDayFilter("");
    setCycleFilter("");
    setSearch("");
  };

  const setEntryForm = (existing?: TimetableEntry) => {
    const fields: InputField[] = [
      { key: "teacherId", label: "Teacher", required: true, options: teacherOptions },
      {
        key: "classId",
        label: "Class",
        required: true,
        options: classOptions,
        onSelect: (classId) => ({ cycle: cycleForClass(classId, classes.items) }),
      },
      { key: "subjectId", label: "Subject", required: true, options: subjectOptions },
      { key: "day", label: "Day", required: true, options: dayOptions },
      { key: "startTime", label: "Start time (HH:MM)", required: true },
      { key: "endTime", label: "End time (HH:MM)", required: true },
      { key: "periodNumber", label: "Period number", keyboard: "numeric", required: true },
      { key: "cycle", label: "Cycle", required: true, options: [{ label: "1st Cycle", value: "first" }, { label: "2nd Cycle", value: "second" }] },
      { key: "room", label: "Room (optional)" },
    ];
    const defaultStart = settings.schoolStartTime;
    const duration = Number(settings.periodDurationMinutes) || 45;
    const defaultEnd = timeFromMinutes(minutes(defaultStart) + duration);
    const initial = existing ? {
      teacherId: existing.teacherId,
      classId: existing.classId,
      subjectId: existing.subjectId,
      day: existing.day,
      startTime: existing.startTime,
      endTime: existing.endTime,
      periodNumber: existing.periodNumber,
      cycle: existing.cycle,
      room: existing.room,
    } : {
      day: configuredDays[0] || "Monday",
      startTime: defaultStart,
      endTime: defaultEnd,
      periodNumber: 1,
      cycle: "first",
      room: "",
    };

    setForm({
      title: existing ? "Edit timetable period" : "Add timetable period",
      fields,
      initial,
      onSave: async (data) => {
        const startTime = String(data.startTime ?? "").trim();
        const endTime = String(data.endTime ?? "").trim();
        if (!TIME_PATTERN.test(startTime) || !TIME_PATTERN.test(endTime)) {
          throw new Error("Enter start and end times in 24-hour HH:MM format.");
        }
        if (startTime >= endTime) throw new Error("End time must be later than start time.");
        const periodNumber = Number(data.periodNumber);
        if (!Number.isInteger(periodNumber) || periodNumber < 1) throw new Error("Enter a valid period number.");
        const cycle: Cycle = data.cycle === "second" ? "second" : "first";
        const teacherId = String(data.teacherId ?? "");
        const classId = String(data.classId ?? "");
        const subjectId = String(data.subjectId ?? "");
        const day = String(data.day ?? "");
        const conflict = allEntries.find((entry) =>
          entry.academicYear === academicYearFilter &&
          entry.day === day &&
          entry.startTime === startTime &&
          entry.classId === classId &&
          entry.id !== existing?.id,
        );
        if (conflict) {
          throw new Error(`${conflict.className} already has ${conflict.subjectName} at ${startTime} on ${day}.`);
        }
        const payload = {
          teacherId,
          classId,
          subjectId,
          day,
          startTime,
          endTime,
          periodNumber,
          cycle,
          ratePerPeriod: CYCLE_RATES[cycle],
          room: String(data.room ?? "").trim(),
          academicYear: academicYearFilter,
          isActive: true,
        };
        setSaving(true);
        setActionError("");
        try {
          if (existing) await apiPut(`/timetable/${encodeURIComponent(existing._id || existing.id)}`, payload);
          else await apiPost("/timetable", payload);
          timetable.refresh();
          setActionMessage(existing ? "Timetable period updated." : "Timetable period added.");
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const deleteEntry = async (entry: TimetableEntry) => {
    setActionError("");
    setSaving(true);
    try {
      await apiDelete(`/timetable/${encodeURIComponent(entry._id || entry.id)}`);
      timetable.refresh();
      setActionMessage("Timetable period deleted.");
    } catch (error) {
      setActionError(`Could not delete the timetable period: ${errorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (entry: TimetableEntry) => {
    const message = `Delete ${entry.subjectName} for ${entry.className} on ${entry.day} at ${entry.startTime}?`;
    if (Platform.OS === "web") {
      if (window.confirm(message)) void deleteEntry(entry);
      return;
    }
    Alert.alert("Delete timetable period", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void deleteEntry(entry) },
    ]);
  };

  const openBulkForm = () => {
    setForm({
      title: "Add consecutive periods",
      fields: [
        { key: "teacherId", label: "Teacher", required: true, options: teacherOptions },
        { key: "classId", label: "Class", required: true, options: classOptions, onSelect: (classId) => ({ cycle: cycleForClass(classId, classes.items) }) },
        { key: "subjectId", label: "Subject", required: true, options: subjectOptions },
        { key: "day", label: "Day", required: true, options: dayOptions },
        { key: "startTime", label: "First period start (HH:MM)", required: true },
        { key: "periodCount", label: "Number of periods", keyboard: "numeric", required: true },
        { key: "periodDuration", label: "Minutes per period", keyboard: "numeric", required: true },
        { key: "cycle", label: "Cycle", required: true, options: [{ label: "1st Cycle", value: "first" }, { label: "2nd Cycle", value: "second" }] },
        { key: "room", label: "Room (optional)" },
      ],
      initial: {
        day: configuredDays[0] || "Monday",
        startTime: settings.schoolStartTime,
        periodCount: 2,
        periodDuration: settings.periodDurationMinutes,
        cycle: "first",
      },
      onSave: async (data) => {
        const startTime = String(data.startTime ?? "").trim();
        if (!TIME_PATTERN.test(startTime)) throw new Error("Enter a valid 24-hour start time in HH:MM format.");
        const count = Number(data.periodCount);
        const duration = Number(data.periodDuration);
        if (!Number.isInteger(count) || count < 1 || count > 30) throw new Error("Enter between 1 and 30 periods.");
        if (!Number.isInteger(duration) || duration < 1 || duration > 240) throw new Error("Period duration must be between 1 and 240 minutes.");
        const cycle: Cycle = data.cycle === "second" ? "second" : "first";
        const room = String(data.room ?? "").trim();
        const entries = Array.from({ length: count }, (_, index) => {
          const slotStart = minutes(startTime) + duration * index;
          const slotEnd = slotStart + duration;
          return {
            teacherId: String(data.teacherId ?? ""),
            classId: String(data.classId ?? ""),
            subjectId: String(data.subjectId ?? ""),
            day: String(data.day ?? ""),
            startTime: timeFromMinutes(slotStart),
            endTime: timeFromMinutes(slotEnd),
            periodNumber: index + 1,
            cycle,
            ratePerPeriod: CYCLE_RATES[cycle],
            room,
            academicYear: academicYearFilter,
            isActive: true,
          };
        });
        const keys = new Set<string>();
        for (const entry of entries) {
          const key = `${entry.day}|${entry.startTime}|${entry.classId}`;
          if (keys.has(key) || allEntries.some((existing) =>
            existing.academicYear === academicYearFilter &&
            existing.day === entry.day &&
            existing.startTime === entry.startTime &&
            existing.classId === entry.classId
          )) {
            throw new Error(`A period already exists for this class at ${entry.startTime} on ${entry.day}.`);
          }
          keys.add(key);
        }
        setSaving(true);
        try {
          await apiPost("/timetable/bulk", { entries });
          timetable.refresh();
          setActionMessage(`${count} timetable periods added.`);
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const openCopyForm = () => {
    const previousYearStart = Number(academicYearFilter.slice(0, 4)) - 1;
    const sourceDefault = `${previousYearStart}-${previousYearStart + 1}`;
    setForm({
      title: "Copy timetable to another year",
      fields: [
        { key: "sourceYear", label: "Copy from academic year", required: true, options: yearOptions },
        { key: "targetYear", label: "Copy to academic year", required: true, options: yearOptions },
      ],
      initial: { sourceYear: sourceDefault, targetYear: academicYearFilter },
      onSave: async (data) => {
        const sourceYear = String(data.sourceYear ?? "");
        const targetYear = String(data.targetYear ?? "");
        if (!sourceYear || !targetYear || sourceYear === targetYear) {
          throw new Error("Choose different source and destination academic years.");
        }
        const source = allEntries.filter((entry) => entry.academicYear === sourceYear);
        if (!source.length) throw new Error(`No timetable entries were found for ${sourceYear}.`);
        const copies = source.map((entry) => ({ ...apiEntry(entry), academicYear: targetYear, isActive: true }));
        setSaving(true);
        try {
          await apiPost("/timetable/bulk", { entries: copies });
          timetable.refresh();
          setActionMessage(`${copies.length} periods copied to ${targetYear}.`);
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const saveSettings = async (next: ScheduleSettings) => {
    setSettingsSaving(true);
    setSettingsError("");
    try {
      const saved = await apiPost<unknown>("/settings", { academicYear: academicYearFilter, ...next });
      setSettings(isRecord(saved) ? normalizeSettings(saved) : next);
      setSettingsOpen(false);
      setActionMessage(`School timetable settings saved for ${academicYearFilter}.`);
    } catch (error) {
      setSettingsError(errorMessage(error));
    } finally {
      setSettingsSaving(false);
    }
  };

  const runGeneration = async () => {
    if (!generateMode) return;
    const repair = generateMode === "repair";
    setGenerating(true);
    setActionError("");
    setActionMessage("");
    try {
      await apiPost("/settings", { academicYear: academicYearFilter, ...settings });
      const unconfigured = teachers.items.filter((teacher) =>
        String(teacher.role ?? "teacher").toLowerCase() === "teacher" &&
        !teacher.isPermanent &&
        (!Array.isArray(teacher.availableDays) || teacher.availableDays.length === 0),
      );
      if (unconfigured.length) {
        await Promise.all(unconfigured.map((teacher) =>
          apiPatch(`/users/${encodeURIComponent(recordId(teacher))}`, {
            isPermanent: true,
            availableDays: DAYS,
          }),
        ));
      }
      const result = await apiPost<unknown>("/timetable/generate", { academicYear: academicYearFilter, repair });
      const data = isRecord(result) ? result : {};
      const conflicts = asRecords(data.conflicts);
      setGenerationConflicts(conflicts);
      timetable.refresh();
      setGenerateMode(null);
      setActionMessage(
        conflicts.length
          ? `Timetable generated with ${conflicts.length} scheduling conflict${conflicts.length === 1 ? "" : "s"}.`
          : `Timetable generated successfully for ${academicYearFilter}.`,
      );
    } catch (error) {
      setActionError(`Timetable generation failed: ${errorMessage(error)}`);
    } finally {
      setGenerating(false);
    }
  };

  const saveAvailability = async () => {
    if (!userId) {
      setAvailabilityError("Your account ID is missing; availability could not be saved.");
      return;
    }
    if (!availability.isPermanent && !availability.availableDays.length) {
      setAvailabilityError("Choose at least one available day.");
      return;
    }
    setAvailabilitySaving(true);
    setAvailabilityError("");
    try {
      const days = availability.isPermanent ? [...DAYS] : availability.availableDays;
      await apiPatch(`/users/${encodeURIComponent(userId)}`, {
        isPermanent: availability.isPermanent,
        availableDays: days,
      });
      setAvailability({ ...availability, availableDays: days });
      setAvailabilitySubmitted(true);
      setActionMessage("Your teaching availability has been submitted.");
    } catch (error) {
      setAvailabilityError(errorMessage(error));
    } finally {
      setAvailabilitySaving(false);
    }
  };

  const exportPdf = async () => {
    setExporting("pdf");
    setActionError("");
    try {
      const html = reportHtml(filteredEntries, academicYearFilter);
      if (Platform.OS === "web") {
        const printWindow = window.open("", "_blank");
        if (!printWindow) throw new Error("The print window was blocked. Allow pop-ups and try again.");
        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
        printWindow.focus();
        printWindow.print();
        setActionMessage("Print dialog opened. Choose Save as PDF to download the timetable.");
      } else {
        const result = await downloadReportPdf({ html, title: `manfess-timetable-${academicYearFilter}.pdf` });
        setActionMessage(result === "cancelled" ? "PDF export cancelled." : "Timetable PDF is ready.");
      }
    } catch (error) {
      setActionError(`Could not export the timetable PDF: ${errorMessage(error)}`);
    } finally {
      setExporting("");
    }
  };

  const exportCsv = async () => {
    setExporting("csv");
    setActionError("");
    try {
      const rows: unknown[][] = [
        ["Day", "Start time", "End time", "Teacher", "Class", "Subject", "Subject code", "Cycle", "Rate (FRS)", "Room", "Academic year"],
        ...filteredEntries.map((entry) => [
          entry.day, entry.startTime, entry.endTime, entry.teacherName, entry.className,
          entry.subjectName, entry.subjectCode, entry.cycle === "first" ? "1st Cycle" : "2nd Cycle",
          entry.ratePerPeriod, entry.room, entry.academicYear,
        ]),
      ];
      const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(",")).join("\r\n")}`;
      const fileName = `manfess-timetable-${academicYearFilter}.csv`;
      if (Platform.OS === "web") {
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else if (Platform.OS === "android") {
        const directory = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!directory.granted) {
          setActionMessage("CSV export cancelled.");
          return;
        }
        const destination = await FileSystem.StorageAccessFramework.createFileAsync(
          directory.directoryUri,
          fileName,
          "text/csv",
        );
        await FileSystem.StorageAccessFramework.writeAsStringAsync(destination, csv, {
          encoding: FileSystem.EncodingType.UTF8,
        });
      } else {
        if (!FileSystem.cacheDirectory) throw new Error("A temporary folder is not available.");
        const path = `${FileSystem.cacheDirectory}${fileName}`;
        await FileSystem.writeAsStringAsync(path, csv, { encoding: FileSystem.EncodingType.UTF8 });
        if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is not available on this device.");
        await Sharing.shareAsync(path, { mimeType: "text/csv", dialogTitle: "Share timetable CSV" });
      }
      setActionMessage("Timetable CSV export is ready.");
    } catch (error) {
      setActionError(`Could not export the timetable CSV: ${errorMessage(error)}`);
    } finally {
      setExporting("");
    }
  };

  const printTimetable = async () => {
    setExporting("print");
    setActionError("");
    try {
      const html = reportHtml(filteredEntries, academicYearFilter);
      if (Platform.OS === "web") {
        const printWindow = window.open("", "_blank");
        if (!printWindow) throw new Error("The print window was blocked. Allow pop-ups and try again.");
        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
        printWindow.focus();
        printWindow.print();
      } else {
        await Print.printAsync({ html });
      }
      setActionMessage("Timetable sent to the print service.");
    } catch (error) {
      setActionError(`Could not print the timetable: ${errorMessage(error)}`);
    } finally {
      setExporting("");
    }
  };

  const retry = () => {
    timetable.refresh();
    if (!teacherOnly) {
      teachers.refresh();
      classes.refresh();
      subjects.refresh();
    }
    void reloadSettings();
  };

  const today = new Date().toLocaleString("en", { weekday: "long" });
  const teacherViewEntries = mode === "today"
    ? filteredEntries.filter((entry) => entry.day === today)
    : mode === "daily"
      ? filteredEntries.filter((entry) => entry.day === selectedDay)
      : filteredEntries;

  return (
    <PageShell
      title={teacherOnly ? "My Timetable" : "Timetable Management"}
      subtitle={teacherOnly
        ? `${academicYearFilter} · Your weekly schedule, availability and period details.`
        : `${filteredEntries.length} periods · ${stats.teachers} teachers · ${stats.classes} classes`}
      action={canManage ? <ActionButton title="＋ Add Period" onPress={() => setEntryForm()} disabled={saving} /> : undefined}
    >
      <View style={ui.root}>
        {screenError ? <ErrorBanner message={screenError} onRetry={retry} /> : null}
        {actionMessage ? <Text style={ui.successMessage}>{actionMessage}</Text> : null}

        {teacherOnly ? (
          <TeacherProfile
            user={user}
            stats={stats}
            mode={mode}
            days={DAYS}
            availability={availability}
            availabilitySubmitted={availabilitySubmitted}
            availabilityLoading={availabilityLoading}
            availabilitySaving={availabilitySaving}
            onModeChange={setMode}
            onAvailabilityChange={setAvailability}
            onSaveAvailability={() => void saveAvailability()}
            onDownload={() => void exportPdf()}
            exporting={exporting}
          />
        ) : null}

        {canManage ? (
          <InfoCard style={ui.toolsCard}>
            <View style={ui.toolbar}>
              <ActionButton title="Auto-Generate" quiet onPress={() => setGenerateMode("generate")} disabled={generating || settingsLoading} />
              <ActionButton title="Configure schedule" quiet onPress={() => setSettingsOpen(true)} disabled={settingsLoading} />
              <ActionButton title="Add multiple" quiet onPress={openBulkForm} disabled={saving} />
              <ActionButton title="Copy year" quiet onPress={openCopyForm} disabled={saving} />
            </View>
            {settingsLoading ? <Text style={ui.helperText}>Loading saved school schedule…</Text> : null}
          </InfoCard>
        ) : null}

        <View style={ui.statsGrid}>
          <StatCard icon="calendar-check" label="Total periods" value={stats.periods} note="Current filters" />
          <StatCard icon="account-group" label="Teachers" value={stats.teachers} note="Scheduled this year" />
          <StatCard icon="google-classroom" label="Classes" value={stats.classes} note="Scheduled this year" />
          <StatCard icon="numeric-1-circle" label="1st cycle" value={stats.firstCycle} note="Periods" tone="blue" />
          <StatCard icon="numeric-2-circle" label="2nd cycle" value={stats.secondCycle} note="Periods" tone="purple" />
          <StatCard icon="cash-multiple" label="Potential pay" value={`${stats.potential.toLocaleString()} FRS`} note="Per week" tone="green" />
        </View>

        <InfoCard style={ui.filtersCard}>
          <Text style={ui.sectionTitle}>{teacherOnly ? "My schedule" : "Find and filter periods"}</Text>
          <View style={ui.filtersGrid}>
            <View style={ui.filterSelect}>
              <AcademicSelect label="Academic year" value={academicYearFilter} options={yearOptions} onChange={setAcademicYearFilter} />
            </View>
            {!teacherOnly ? (
              <>
                <View style={ui.filterSelect}>
                  <AcademicSelect label="Teacher" value={teacherFilter} options={[{ label: "All teachers", value: "" }, ...teacherOptions]} onChange={setTeacherFilter} />
                </View>
                <View style={ui.filterSelect}>
                  <AcademicSelect label="Class" value={classFilter} options={[{ label: "All classes", value: "" }, ...classOptions]} onChange={setClassFilter} />
                </View>
              </>
            ) : null}
            <View style={ui.filterSelect}>
              <AcademicSelect label="Day" value={dayFilter} options={[{ label: "All days", value: "" }, ...dayOptions]} onChange={setDayFilter} />
            </View>
            <View style={ui.filterSelect}>
              <AcademicSelect
                label="Cycle"
                value={cycleFilter}
                options={[{ label: "All cycles", value: "" }, { label: "1st Cycle", value: "first" }, { label: "2nd Cycle", value: "second" }]}
                onChange={setCycleFilter}
              />
            </View>
          </View>
          <SearchInput value={search} onChangeText={setSearch} placeholder="Search teacher, class, subject or room" />
          {teacherOnly && mode === "daily" ? (
            <View style={ui.filterSelect}>
              <AcademicSelect label="Select day" value={selectedDay} options={dayOptions} onChange={setSelectedDay} />
            </View>
          ) : null}
          <View style={ui.toolbar}>
            <ActionButton title={exporting === "pdf" ? "Preparing PDF…" : "Download PDF"} quiet onPress={() => void exportPdf()} disabled={Boolean(exporting)} />
            <ActionButton title={exporting === "print" ? "Opening print…" : "Print"} quiet onPress={() => void printTimetable()} disabled={Boolean(exporting)} />
            {!teacherOnly ? <ActionButton title={exporting === "csv" ? "Preparing CSV…" : "Export CSV"} quiet onPress={() => void exportCsv()} disabled={Boolean(exporting)} /> : null}
            <ActionButton title="Clear filters" quiet onPress={clearFilters} disabled={!teacherFilter && !classFilter && !dayFilter && !cycleFilter && !search} />
          </View>
        </InfoCard>

        {!teacherOnly ? (
          <View style={ui.viewTabs}>
            {[
              { id: "table", label: "Table" },
              { id: "grid", label: "Cards" },
              { id: "calendar", label: "Weekly calendar" },
            ].map((option) => (
              <Pressable
                accessibilityRole="button"
                key={option.id}
                onPress={() => setMode(option.id as TimetableViewMode)}
                style={[ui.viewTab, mode === option.id && ui.viewTabSelected]}
              >
                <Text style={[ui.viewTabText, mode === option.id && ui.viewTabTextSelected]}>{option.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {isLoading ? <Loading /> : loadError ? null : teacherOnly ? (
          mode === "matrix"
            ? <TimetableMatrix entries={teacherViewEntries} days={configuredDays} slots={scheduleSlots} />
            : mode === "weekly"
              ? <GroupedDays entries={filteredEntries} days={configuredDays} onEdit={() => undefined} onDelete={() => undefined} canManage={false} />
              : <EntryList
                  entries={teacherViewEntries}
                  canManage={false}
                  columns={width > 740 ? 2 : 1}
                  onEdit={() => undefined}
                  onDelete={() => undefined}
                />
        ) : mode === "calendar" ? (
          <GroupedDays entries={filteredEntries} days={configuredDays} onEdit={setEntryForm} onDelete={confirmDelete} canManage={canManage} />
        ) : (
          <EntryList
            entries={filteredEntries}
            canManage={canManage}
            columns={mode === "grid" ? (width > 980 ? 3 : width > 620 ? 2 : 1) : 1}
            onEdit={setEntryForm}
            onDelete={confirmDelete}
          />
        )}

        {canManage ? (
          <InfoCard style={ui.exportCard}>
            <View style={ui.sectionHeading}>
              <Text style={ui.sectionTitle}>Schedule exports</Text>
              <Text style={ui.helperText}>{filteredEntries.length} filtered period{filteredEntries.length === 1 ? "" : "s"}</Text>
            </View>
            <View style={ui.legendRow}>
              <Legend color="#DBEAFE" label="1st Cycle" />
              <Legend color="#F3E8FF" label="2nd Cycle" />
              <Legend color="#FDE68A" label="Combined subjects" />
            </View>
          </InfoCard>
        ) : null}
      </View>

      <FormSheet form={form} onClose={() => setForm(null)} />
      {canManage ? (
        <>
          <ScheduleSettingsModal
            visible={settingsOpen}
            settings={settings}
            saving={settingsSaving}
            onClose={() => !settingsSaving && setSettingsOpen(false)}
            onSave={saveSettings}
          />
          <GenerationConfirmModal
            mode={generateMode}
            academicYear={academicYearFilter}
            settings={settings}
            conflicts={generationConflicts}
            generating={generating}
            onClose={() => !generating && setGenerateMode(null)}
            onConfirm={() => void runGeneration()}
          />
          {generationConflicts.length ? (
            <InfoCard style={ui.conflictCard}>
              <View style={ui.conflictHeading}>
                <MaterialCommunityIcons name="alert-circle" color="#B42318" size={21} />
                <Text style={ui.conflictTitle}>Scheduling conflicts · {generationConflicts.length}</Text>
              </View>
              {generationConflicts.slice(0, 8).map((conflict, index) => (
                <Text key={`${String(conflict.subjectId ?? conflict.subjectName ?? "conflict")}-${index}`} style={ui.conflictText}>
                  {String(conflict.subjectName ?? "Subject")} · {String(conflict.className ?? "Class")} · {String(conflict.missingPeriods ?? conflict.missing ?? 1)} period(s) not placed
                </Text>
              ))}
              <ActionButton title="Fix all conflicts" quiet onPress={() => setGenerateMode("repair")} disabled={generating} />
            </InfoCard>
          ) : null}
        </>
      ) : null}
    </PageShell>
  );
}

function StatCard({
  icon,
  label,
  value,
  note,
  tone = "neutral",
}: {
  icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
  label: string;
  value: number | string;
  note: string;
  tone?: "neutral" | "green" | "blue" | "purple";
}) {
  return (
    <View style={[ui.statCard, tone === "green" && ui.statCardGreen]}>
      <MaterialCommunityIcons
        name={icon}
        size={19}
        color={tone === "green" ? "#FFFFFF" : tone === "blue" ? "#2563EB" : tone === "purple" ? "#7E22CE" : "#15803D"}
      />
      <Text style={[ui.statLabel, tone === "green" && ui.statTextGreen]}>{label}</Text>
      <Text style={[ui.statValue, tone === "green" && ui.statTextGreen]}>{value}</Text>
      <Text style={[ui.statNote, tone === "green" && ui.statTextGreen]}>{note}</Text>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={ui.legendItem}>
      <View style={[ui.legendDot, { backgroundColor: color }]} />
      <Text style={ui.legendText}>{label}</Text>
    </View>
  );
}

function EntryList({
  entries,
  canManage,
  columns,
  onEdit,
  onDelete,
}: {
  entries: TimetableEntry[];
  canManage: boolean;
  columns: number;
  onEdit: (entry: TimetableEntry) => void;
  onDelete: (entry: TimetableEntry) => void;
}) {
  const [visibleCount, setVisibleCount] = useState(24);
  useEffect(() => setVisibleCount(24), [entries]);
  if (!entries.length) return <EmptyState label="No timetable periods found. Try changing the academic year or filters." />;
  const visibleEntries = entries.slice(0, visibleCount);
  return (
    <View style={ui.entriesWrap}>
      {visibleEntries.map((entry, index) => (
        <View key={entry.id || index} style={[ui.entryCard, columns > 1 && { width: `${100 / columns - 2}%` }]}>
          <View style={ui.entryTop}>
            <View style={ui.entryDayTime}>
              <Text style={ui.entryDay}>{entry.day}</Text>
              <Text style={ui.entryTime}>{displayTime(entry.startTime)} – {displayTime(entry.endTime)}</Text>
            </View>
            {canManage ? (
              <View style={ui.entryActions}>
                <Pressable accessibilityLabel="Edit period" onPress={() => onEdit(entry)} style={ui.iconButton}>
                  <MaterialCommunityIcons name="pencil-outline" size={17} color="#15803D" />
                </Pressable>
                <Pressable accessibilityLabel="Delete period" onPress={() => onDelete(entry)} style={[ui.iconButton, ui.deleteButton]}>
                  <MaterialCommunityIcons name="delete-outline" size={17} color="#B42318" />
                </Pressable>
              </View>
            ) : null}
          </View>
          <Text style={ui.entrySubject}>{entry.subjectCode ? `${entry.subjectCode} · ` : ""}{entry.subjectName}</Text>
          <DetailRow icon="account-outline" value={entry.teacherName} />
          <DetailRow icon="google-classroom" value={entry.className} />
          {entry.room ? <DetailRow icon="map-marker-outline" value={`Room ${entry.room}`} /> : null}
          <View style={ui.entryFooter}>
            <Text style={[ui.cycleBadge, entry.cycle === "first" ? ui.firstCycle : ui.secondCycle]}>
              {entry.cycle === "first" ? "1st Cycle" : "2nd Cycle"}
            </Text>
            <Text style={ui.rateText}>{entry.ratePerPeriod.toLocaleString()} FRS / period</Text>
          </View>
        </View>
      ))}
      <Text style={ui.listFooter}>Showing {visibleEntries.length} of {entries.length} timetable periods</Text>
      {visibleEntries.length < entries.length ? (
        <Pressable onPress={() => setVisibleCount((count) => count + 24)} style={ui.loadMoreButton}>
          <Text style={ui.loadMoreText}>Show 24 more periods</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function DetailRow({ icon, value }: { icon: ComponentProps<typeof MaterialCommunityIcons>["name"]; value: string }) {
  return (
    <View style={ui.detailRow}>
      <MaterialCommunityIcons name={icon} size={14} color="#68756B" />
      <Text numberOfLines={2} style={ui.detailText}>{value}</Text>
    </View>
  );
}

function GroupedDays({
  entries,
  days,
  canManage,
  onEdit,
  onDelete,
}: {
  entries: TimetableEntry[];
  days: string[];
  canManage: boolean;
  onEdit: (entry: TimetableEntry) => void;
  onDelete: (entry: TimetableEntry) => void;
}) {
  const [visibleCount, setVisibleCount] = useState(24);
  useEffect(() => setVisibleCount(24), [entries]);
  if (!entries.length) return <EmptyState label="No periods are scheduled for this view." />;
  const visibleEntries = entries.slice(0, visibleCount);
  return (
    <View style={ui.dayGroups}>
      {days.map((day) => {
        const dayEntries = visibleEntries.filter((entry) => entry.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime));
        return (
          <InfoCard key={day} style={ui.dayCard}>
            <View style={ui.dayHeading}>
              <Text style={ui.dayTitle}>{day}</Text>
              <Text style={ui.dayCount}>{dayEntries.length} periods</Text>
            </View>
            {dayEntries.length ? dayEntries.map((entry) => (
              <View key={entry.id} style={ui.dayEntry}>
                <View style={ui.dayEntryTime}>
                  <Text style={ui.dayEntryStart}>{displayTime(entry.startTime)}</Text>
                  <Text style={ui.dayEntryEnd}>{displayTime(entry.endTime)}</Text>
                </View>
                <View style={ui.dayEntryContent}>
                  <Text style={ui.dayEntrySubject}>{entry.subjectName}</Text>
                  <Text style={ui.dayEntrySub}>{entry.className} · {entry.teacherName}</Text>
                  {entry.room ? <Text style={ui.dayEntrySub}>Room {entry.room}</Text> : null}
                </View>
                {canManage ? (
                  <Pressable accessibilityLabel="Edit period" onPress={() => onEdit(entry)} style={ui.iconButton}>
                    <MaterialCommunityIcons name="pencil-outline" size={16} color="#15803D" />
                  </Pressable>
                ) : null}
              </View>
            )) : <Text style={ui.emptyDay}>No periods scheduled</Text>}
          </InfoCard>
        );
      })}
      {visibleEntries.length < entries.length ? (
        <Pressable onPress={() => setVisibleCount((count) => count + 24)} style={ui.loadMoreButton}>
          <Text style={ui.loadMoreText}>Show 24 more periods</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function TimetableMatrix({ entries, days, slots }: { entries: TimetableEntry[]; days: string[]; slots: TimeSlot[] }) {
  const entriesByCell = useMemo(() => {
    const cells = new Map<string, TimetableEntry[]>();
    entries.forEach((entry) => {
      const slot = slots.find((candidate) => candidate.start === entry.startTime)
        ?? slots.find((candidate) => entry.startTime < candidate.end && entry.endTime > candidate.start);
      if (!slot) return;
      const key = `${entry.day}|${slot.start}`;
      const cellEntries = cells.get(key);
      if (cellEntries) cellEntries.push(entry);
      else cells.set(key, [entry]);
    });
    return cells;
  }, [entries, slots]);
  if (!entries.length) return <EmptyState label="No timetable periods found for the matrix." />;
  return (
    <InfoCard style={ui.matrixCard}>
      <Text style={ui.sectionTitle}>Weekly matrix · {entries.length} periods</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View>
          <View style={ui.matrixRow}>
            <Text style={[ui.matrixHeaderCell, ui.matrixTimeCell]}>TIME</Text>
            {days.map((day) => <Text key={day} style={ui.matrixHeaderCell}>{day.slice(0, 3).toUpperCase()}</Text>)}
          </View>
          {slots.map((slot, index) => (
            <View key={`${slot.start}-${slot.end}`} style={[ui.matrixRow, index % 2 === 0 && ui.matrixAlternate]}>
              <View style={[ui.matrixCell, ui.matrixTimeCell]}>
                <Text style={ui.matrixSlotNumber}>Period {slot.label}</Text>
                <Text style={ui.matrixTimeText}>{slot.start}–{slot.end}</Text>
              </View>
              {days.map((day) => {
                const matches = entriesByCell.get(`${day}|${slot.start}`) ?? [];
                return (
                  <View key={`${day}-${slot.start}`} style={ui.matrixCell}>
                    {matches.length ? matches.map((entry) => (
                      <View key={entry.id} style={[ui.matrixEntry, entry.cycle === "first" ? ui.matrixFirst : ui.matrixSecond]}>
                        <Text numberOfLines={2} style={ui.matrixSubject}>{entry.subjectName}</Text>
                        <Text numberOfLines={1} style={ui.matrixSecondary}>{entry.className}</Text>
                        {entry.room ? <Text style={ui.matrixSecondary}>Room {entry.room}</Text> : null}
                      </View>
                    )) : <Text style={ui.matrixEmpty}>—</Text>}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={ui.legendRow}><Legend color="#DBEAFE" label="1st Cycle" /><Legend color="#F3E8FF" label="2nd Cycle" /></View>
    </InfoCard>
  );
}

function TeacherProfile({
  user,
  stats,
  mode,
  days,
  availability,
  availabilitySubmitted,
  availabilityLoading,
  availabilitySaving,
  onModeChange,
  onAvailabilityChange,
  onSaveAvailability,
  onDownload,
  exporting,
}: {
  user: User;
  stats: { periods: number; teachers: number; classes: number; firstCycle: number; secondCycle: number; potential: number };
  mode: TimetableViewMode;
  days: string[];
  availability: { isPermanent: boolean; availableDays: string[] };
  availabilitySubmitted: boolean;
  availabilityLoading: boolean;
  availabilitySaving: boolean;
  onModeChange: (mode: TimetableViewMode) => void;
  onAvailabilityChange: (availability: { isPermanent: boolean; availableDays: string[] }) => void;
  onSaveAvailability: () => void;
  onDownload: () => void;
  exporting: string;
}) {
  const initials = user.name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const toggleDay = (day: string) => {
    if (availability.isPermanent || availabilitySubmitted) return;
    const selected = availability.availableDays.includes(day);
    onAvailabilityChange({
      ...availability,
      availableDays: selected
        ? availability.availableDays.filter((item) => item !== day)
        : [...availability.availableDays, day],
    });
  };
  return (
    <>
      <InfoCard style={ui.profileCard}>
        <View style={ui.profileHeader}>
          <View style={ui.avatar}><Text style={ui.avatarText}>{initials || "T"}</Text></View>
          <View style={ui.profileCopy}>
            <Text style={ui.profileName}>{user.name}</Text>
            <Text style={ui.profileRole}>Teacher · {user.qualification || "Teaching staff"}</Text>
          </View>
          <ActionButton title={exporting === "pdf" ? "Preparing…" : "Download PDF"} onPress={onDownload} disabled={Boolean(exporting)} />
        </View>
        <Text style={ui.profileSummary}>{stats.periods} periods · {stats.potential.toLocaleString()} FRS potential earnings · {stats.firstCycle} 1st cycle · {stats.secondCycle} 2nd cycle</Text>
        <View style={ui.viewTabs}>
          {[
            { id: "today", label: "Today" },
            { id: "weekly", label: "Weekly" },
            { id: "daily", label: "Daily" },
            { id: "matrix", label: "Matrix" },
          ].map((option) => (
            <Pressable key={option.id} onPress={() => onModeChange(option.id as TimetableViewMode)} style={[ui.viewTab, mode === option.id && ui.viewTabSelected]}>
              <Text style={[ui.viewTabText, mode === option.id && ui.viewTabTextSelected]}>{option.label}</Text>
            </Pressable>
          ))}
        </View>
      </InfoCard>

      <InfoCard style={ui.availabilityCard}>
        <View style={ui.availabilityHeader}>
          <View style={ui.profileCopy}>
            <Text style={ui.sectionTitle}>Your teaching availability</Text>
            <Text style={ui.helperText}>Submit your available days for timetable planning.</Text>
          </View>
          <Text style={[ui.availabilityBadge, availabilitySubmitted ? ui.availabilitySubmitted : ui.availabilityPending]}>
            {availabilityLoading ? "Loading…" : availabilitySubmitted ? "Submitted" : "Not submitted"}
          </Text>
        </View>
        {!availabilitySubmitted ? (
          <>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: availability.isPermanent }}
              onPress={() => onAvailabilityChange({
                isPermanent: !availability.isPermanent,
                availableDays: !availability.isPermanent ? [...DAYS] : availability.availableDays,
              })}
              style={ui.permanentRow}
            >
              <View style={[ui.checkBox, availability.isPermanent && ui.checkBoxSelected]}>
                {availability.isPermanent ? <MaterialCommunityIcons name="check" size={13} color="#FFFFFF" /> : null}
              </View>
              <Text style={ui.permanentText}>Permanent — available all days</Text>
            </Pressable>
            <View style={ui.dayChips}>
              {days.map((day) => {
                const selected = availability.isPermanent || availability.availableDays.includes(day);
                return (
                  <Pressable
                    key={day}
                    disabled={availability.isPermanent || availabilityLoading}
                    onPress={() => toggleDay(day)}
                    style={[ui.dayChip, selected && ui.dayChipSelected]}
                  >
                    <Text style={[ui.dayChipText, selected && ui.dayChipTextSelected]}>{day.slice(0, 3)}</Text>
                  </Pressable>
                );
              })}
            </View>
            <ActionButton title={availabilitySaving ? "Submitting…" : "Submit availability"} onPress={onSaveAvailability} disabled={availabilitySaving || availabilityLoading} />
          </>
        ) : (
          <Text style={ui.helperText}>
            {availability.isPermanent ? "You are available all days." : `Available: ${availability.availableDays.join(", ")}`}
            {" "}Only an administrator can change submitted availability.
          </Text>
        )}
      </InfoCard>
    </>
  );
}

function ScheduleSettingsModal({
  visible,
  settings,
  saving,
  onClose,
  onSave,
}: {
  visible: boolean;
  settings: ScheduleSettings;
  saving: boolean;
  onClose: () => void;
  onSave: (settings: ScheduleSettings) => Promise<void>;
}) {
  const [draft, setDraft] = useState(settings);
  const [error, setError] = useState("");
  useEffect(() => {
    if (visible) {
      setDraft({ ...settings, schoolDays: [...settings.schoolDays] });
      setError("");
    }
  }, [visible, settings]);
  const update = (key: keyof ScheduleSettings, value: string | number) => setDraft((current) => ({ ...current, [key]: value }));
  const toggleDay = (day: string) => setDraft((current) => ({
    ...current,
    schoolDays: current.schoolDays.includes(day)
      ? current.schoolDays.filter((item) => item !== day)
      : DAYS.filter((item) => current.schoolDays.includes(item) || item === day),
  }));
  const submit = async () => {
    if (!TIME_PATTERN.test(draft.schoolStartTime) || !TIME_PATTERN.test(draft.schoolEndTime) ||
      !TIME_PATTERN.test(draft.breakStart) || !TIME_PATTERN.test(draft.breakEnd)) {
      setError("Enter all schedule times in 24-hour HH:MM format.");
      return;
    }
    if (draft.schoolStartTime >= draft.schoolEndTime || draft.breakStart >= draft.breakEnd) {
      setError("End times must be later than their start times.");
      return;
    }
    if (!draft.schoolDays.length) {
      setError("Select at least one school day.");
      return;
    }
    if (!Number.isInteger(Number(draft.periodDurationMinutes)) || Number(draft.periodDurationMinutes) < 1 ||
      !Number.isInteger(Number(draft.periodsPerDay)) || Number(draft.periodsPerDay) < 1) {
      setError("Period length and periods per day must be positive whole numbers.");
      return;
    }
    try {
      await onSave({
        ...draft,
        periodDurationMinutes: Number(draft.periodDurationMinutes),
        periodsPerDay: Number(draft.periodsPerDay),
      });
    } catch (saveError) {
      setError(errorMessage(saveError));
    }
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={ui.modalShade}>
        <Pressable style={ui.modalBackdrop} onPress={onClose} />
        <View style={ui.modalCard}>
          <View style={ui.modalHeading}>
            <View style={ui.profileCopy}>
              <Text style={ui.modalTitle}>School schedule settings</Text>
              <Text style={ui.helperText}>These settings drive timetable generation.</Text>
            </View>
            <Pressable accessibilityLabel="Close settings" onPress={onClose} style={ui.iconButton}>
              <MaterialCommunityIcons name="close" size={18} color="#536258" />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={ui.modalContent}>
            <View style={ui.settingsGrid}>
              <SettingsField label="School starts (HH:MM)" value={draft.schoolStartTime} onChange={(value) => update("schoolStartTime", value)} />
              <SettingsField label="School ends (HH:MM)" value={draft.schoolEndTime} onChange={(value) => update("schoolEndTime", value)} />
              <SettingsField label="Break starts (HH:MM)" value={draft.breakStart} onChange={(value) => update("breakStart", value)} />
              <SettingsField label="Break ends (HH:MM)" value={draft.breakEnd} onChange={(value) => update("breakEnd", value)} />
              <SettingsField label="Period minutes" value={String(draft.periodDurationMinutes)} keyboardType="number-pad" onChange={(value) => update("periodDurationMinutes", Number(value) || 0)} />
              <SettingsField label="Periods per day" value={String(draft.periodsPerDay)} keyboardType="number-pad" onChange={(value) => update("periodsPerDay", Number(value) || 0)} />
            </View>
            <Text style={ui.formLabel}>School days</Text>
            <View style={ui.dayChips}>
              {DAYS.map((day) => {
                const selected = draft.schoolDays.includes(day);
                return (
                  <Pressable key={day} onPress={() => toggleDay(day)} style={[ui.dayChip, selected && ui.dayChipSelected]}>
                    <Text style={[ui.dayChipText, selected && ui.dayChipTextSelected]}>{day.slice(0, 3)}</Text>
                  </Pressable>
                );
              })}
            </View>
            {error ? <Text style={ui.errorText}>{error}</Text> : null}
            <View style={ui.modalActions}>
              <ActionButton title="Cancel" quiet onPress={onClose} disabled={saving} />
              <ActionButton title={saving ? "Saving…" : "Save settings"} onPress={submit} disabled={saving} />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function SettingsField({
  label,
  value,
  onChange,
  keyboardType = "default",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  keyboardType?: "default" | "number-pad";
}) {
  return (
    <View style={ui.settingsField}>
      <Text style={ui.formLabel}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} keyboardType={keyboardType} style={ui.textInput} />
    </View>
  );
}

function GenerationConfirmModal({
  mode,
  academicYear,
  settings,
  conflicts,
  generating,
  onClose,
  onConfirm,
}: {
  mode: "generate" | "repair" | null;
  academicYear: string;
  settings: ScheduleSettings;
  conflicts: RecordItem[];
  generating: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const repairing = mode === "repair";
  return (
    <Modal visible={Boolean(mode)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={ui.modalShade}>
        <Pressable style={ui.modalBackdrop} onPress={onClose} />
        <View style={ui.confirmCard}>
          <MaterialCommunityIcons name={repairing ? "autorenew" : "calendar-sync"} size={30} color={repairing ? "#B42318" : "#15803D"} />
          <Text style={ui.modalTitle}>{repairing ? "Fix timetable conflicts" : "Auto-generate timetable"}</Text>
          <Text style={ui.confirmText}>
            {repairing
              ? "The timetable will be regenerated to resolve as many remaining conflicts as possible."
              : `This replaces the current timetable for ${academicYear}. Continue with the saved schedule settings?`}
          </Text>
          <Text style={ui.helperText}>
            {settings.schoolDays.join(", ")} · {settings.periodsPerDay} periods per day · {settings.periodDurationMinutes} minutes each · {conflicts.length} current conflict(s)
          </Text>
          <View style={ui.modalActions}>
            <ActionButton title="Cancel" quiet onPress={onClose} disabled={generating} />
            <ActionButton title={generating ? "Generating…" : repairing ? "Fix conflicts" : "Generate"} onPress={onConfirm} disabled={generating} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const ui = StyleSheet.create({
  root: { width: "100%", gap: 13 },
  toolsCard: { gap: 10 },
  toolbar: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  statCard: { flexGrow: 1, flexBasis: "30%", minWidth: 124, minHeight: 110, justifyContent: "space-between", borderRadius: 14, borderWidth: 1, borderColor: "#E1E9E2", backgroundColor: "#FFFFFF", padding: 11 },
  statCardGreen: { backgroundColor: "#15803D", borderColor: "#15803D" },
  statLabel: { color: "#68756B", fontSize: 8, fontWeight: "900", letterSpacing: 0.6, marginTop: 6, textTransform: "uppercase" },
  statValue: { color: "#17231B", fontSize: 16, fontWeight: "900", marginTop: 4 },
  statNote: { color: "#68756B", fontSize: 9, marginTop: 3 },
  statTextGreen: { color: "#FFFFFF" },
  filtersCard: { gap: 11 },
  sectionTitle: { color: "#17231B", fontSize: 15, fontWeight: "900" },
  filtersGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  filterSelect: { flexGrow: 1, flexBasis: 145, minWidth: 135 },
  helperText: { color: "#68756B", fontSize: 10, lineHeight: 15 },
  successMessage: { color: "#14532D", backgroundColor: "#E8F5EC", borderWidth: 1, borderColor: "#C6E3CF", borderRadius: 10, padding: 10, fontSize: 10, lineHeight: 15 },
  viewTabs: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  viewTab: { borderWidth: 1, borderColor: "#E1E9E2", backgroundColor: "#FFFFFF", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  viewTabSelected: { borderColor: "#15803D", backgroundColor: "#15803D" },
  viewTabText: { color: "#536258", fontSize: 10, fontWeight: "800" },
  viewTabTextSelected: { color: "#FFFFFF" },
  entriesWrap: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  entryCard: { width: "100%", gap: 8, borderWidth: 1, borderColor: "#E1E9E2", borderRadius: 14, backgroundColor: "#FFFFFF", padding: 12 },
  entryTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  entryDayTime: { flex: 1 },
  entryDay: { color: "#17231B", fontSize: 14, fontWeight: "900" },
  entryTime: { color: "#68756B", fontSize: 10, marginTop: 3 },
  entryActions: { flexDirection: "row", gap: 5 },
  iconButton: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#F0F7F1" },
  deleteButton: { backgroundColor: "#FEF3F2" },
  entrySubject: { color: "#17231B", fontSize: 13, fontWeight: "900" },
  detailRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  detailText: { flex: 1, color: "#536258", fontSize: 10 },
  entryFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderTopWidth: 1, borderTopColor: "#E1E9E2", paddingTop: 8, marginTop: 2 },
  cycleBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5, fontSize: 9, fontWeight: "900", overflow: "hidden" },
  firstCycle: { color: "#1D4ED8", backgroundColor: "#DBEAFE" },
  secondCycle: { color: "#7E22CE", backgroundColor: "#F3E8FF" },
  rateText: { color: "#14532D", fontSize: 10, fontWeight: "900" },
  listFooter: { width: "100%", color: "#68756B", fontSize: 9, paddingHorizontal: 3 },
  loadMoreButton: { minHeight: 40, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: "#C6E3CF", borderRadius: 10, backgroundColor: "#F0F7F1", paddingHorizontal: 12 },
  loadMoreText: { color: "#14532D", fontSize: 10, fontWeight: "900" },
  dayGroups: { gap: 10 },
  dayCard: { gap: 9 },
  dayHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#E1E9E2", paddingBottom: 8 },
  dayTitle: { color: "#17231B", fontSize: 14, fontWeight: "900" },
  dayCount: { color: "#68756B", fontSize: 9, fontWeight: "700" },
  dayEntry: { flexDirection: "row", alignItems: "center", gap: 9, borderBottomWidth: 1, borderBottomColor: "#F0F2EF", paddingVertical: 8 },
  dayEntryTime: { width: 67 },
  dayEntryStart: { color: "#14532D", fontSize: 10, fontWeight: "900" },
  dayEntryEnd: { color: "#68756B", fontSize: 9, marginTop: 3 },
  dayEntryContent: { flex: 1, minWidth: 0 },
  dayEntrySubject: { color: "#17231B", fontSize: 11, fontWeight: "900" },
  dayEntrySub: { color: "#68756B", fontSize: 9, marginTop: 3 },
  emptyDay: { color: "#68756B", fontSize: 10, paddingVertical: 6 },
  matrixCard: { gap: 10 },
  matrixRow: { flexDirection: "row" },
  matrixAlternate: { backgroundColor: "#F7F9F7" },
  matrixHeaderCell: { width: 128, minHeight: 39, textAlign: "center", textAlignVertical: "center", color: "#FFFFFF", backgroundColor: "#17231B", borderWidth: 1, borderColor: "#17231B", fontSize: 10, fontWeight: "900", padding: 8 },
  matrixCell: { width: 128, minHeight: 66, justifyContent: "center", borderWidth: 1, borderColor: "#D6DED7", padding: 4 },
  matrixTimeCell: { width: 92, justifyContent: "center", backgroundColor: "#F3F5F3" },
  matrixSlotNumber: { color: "#17231B", fontSize: 9, fontWeight: "900", textAlign: "center" },
  matrixTimeText: { color: "#68756B", fontSize: 8, textAlign: "center", marginTop: 3 },
  matrixEntry: { borderWidth: 1, borderRadius: 7, padding: 5, marginVertical: 2 },
  matrixFirst: { backgroundColor: "#EFF6FF", borderColor: "#BFDBFE" },
  matrixSecond: { backgroundColor: "#FAF5FF", borderColor: "#E9D5FF" },
  matrixSubject: { color: "#17231B", fontSize: 9, fontWeight: "900" },
  matrixSecondary: { color: "#68756B", fontSize: 8, marginTop: 2 },
  matrixEmpty: { color: "#89948B", fontSize: 11, textAlign: "center" },
  exportCard: { gap: 10 },
  sectionHeading: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: 5 },
  legendRow: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  legendText: { color: "#68756B", fontSize: 9 },
  conflictCard: { gap: 9, borderColor: "#F4C7C3", backgroundColor: "#FFF8F7" },
  conflictHeading: { flexDirection: "row", alignItems: "center", gap: 7 },
  conflictTitle: { color: "#B42318", fontSize: 13, fontWeight: "900" },
  conflictText: { color: "#8A3A34", fontSize: 10, lineHeight: 15 },
  profileCard: { gap: 11 },
  profileHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "#E8F5EC" },
  avatarText: { color: "#14532D", fontSize: 15, fontWeight: "900" },
  profileCopy: { flex: 1, minWidth: 0 },
  profileName: { color: "#17231B", fontSize: 16, fontWeight: "900" },
  profileRole: { color: "#68756B", fontSize: 10, marginTop: 3 },
  profileSummary: { color: "#536258", fontSize: 10, lineHeight: 15, borderTopWidth: 1, borderTopColor: "#E1E9E2", paddingTop: 9 },
  availabilityCard: { gap: 11 },
  availabilityHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  availabilityBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5, fontSize: 9, fontWeight: "900", overflow: "hidden" },
  availabilitySubmitted: { color: "#14532D", backgroundColor: "#E8F5EC" },
  availabilityPending: { color: "#92400E", backgroundColor: "#FEF3C7" },
  permanentRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  checkBox: { width: 19, height: 19, borderRadius: 5, borderWidth: 1, borderColor: "#A8B6AA", alignItems: "center", justifyContent: "center" },
  checkBoxSelected: { backgroundColor: "#15803D", borderColor: "#15803D" },
  permanentText: { color: "#26352A", fontSize: 10, fontWeight: "700" },
  dayChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  dayChip: { borderWidth: 1, borderColor: "#E1E9E2", borderRadius: 9, backgroundColor: "#FFFFFF", paddingHorizontal: 10, paddingVertical: 7 },
  dayChipSelected: { borderColor: "#15803D", backgroundColor: "#15803D" },
  dayChipText: { color: "#536258", fontSize: 9, fontWeight: "800" },
  dayChipTextSelected: { color: "#FFFFFF" },
  modalShade: { flex: 1, justifyContent: "center", padding: 14 },
  modalBackdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "#101A12B8" },
  modalCard: { width: "100%", maxWidth: 520, maxHeight: "90%", alignSelf: "center", borderRadius: 19, backgroundColor: "#FFFFFF", padding: 16, gap: 12, elevation: 10 },
  modalHeading: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  modalTitle: { color: "#17231B", fontSize: 17, fontWeight: "900" },
  modalContent: { gap: 11, paddingBottom: 5 },
  settingsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  settingsField: { flexGrow: 1, flexBasis: "46%", minWidth: 135, gap: 5 },
  formLabel: { color: "#68756B", fontSize: 9, fontWeight: "900" },
  textInput: { minHeight: 42, borderWidth: 1, borderColor: "#D7E2D9", borderRadius: 9, color: "#17231B", fontSize: 12, paddingHorizontal: 10, backgroundColor: "#FFFFFF" },
  errorText: { color: "#B42318", fontSize: 10, lineHeight: 15 },
  modalActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, marginTop: 3 },
  confirmCard: { width: "100%", maxWidth: 460, alignSelf: "center", borderRadius: 18, backgroundColor: "#FFFFFF", padding: 17, gap: 11, elevation: 10 },
  confirmText: { color: "#536258", fontSize: 11, lineHeight: 17 },
});
