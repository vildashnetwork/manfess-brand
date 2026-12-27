import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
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
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import * as Print from "expo-print";
import {
  fetchClassMarks,
  fetchClasses,
  fetchStudents,
  fetchSubjects,
  fetchTeachers,
  saveMarks,
} from "../api";
import { SchoolLogo } from "../components/SchoolLogo";
import { createMarksheetHtml } from "./MarkEntryPrint";
import type {
  Mark,
  MarksDraft,
  SchoolClass,
  Student,
  Subject,
  User,
} from "../types";

// Green only. Warnings use a dark green border and a ⚠ sign.
const COLORS = {
  green: "#166534",
  greenSoft: "#E8F6ED",
  ink: "#052E16",
  muted: "#3F6B4F",
  paper: "#F5FBF7",
  border: "#D3E8DA",
  white: "#FFFFFF",
};
const TERMS = [
  { start: 1, title: "First Term", detail: "1st & 2nd sequence" },
  { start: 3, title: "Second Term", detail: "3rd & 4th sequence" },
  { start: 5, title: "Third Term", detail: "5th & 6th sequence" },
];
const DRAFTS_KEY = "manfess-mobile-mark-drafts";
const AUTO_SAVE_DELAY_MS = 750;

type PickerOption = { id: string; title: string; subtitle?: string };
type PickerState = { label: string; value: string; options: PickerOption[] } | null;
type MarkFilter = "all" | "missing" | "below" | "passed";
type Field = "first" | "second";

const FILTERS: { key: MarkFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "missing", label: "Missing marks" },
  { key: "below", label: "Below 10" },
  { key: "passed", label: "All 10+" },
];

// The school year starts in September, so January 2027 still belongs to 2026-2027.
function currentSchoolYear(now = new Date()): string {
  const start = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${start + 1}`;
}

// Alert buttons do nothing on web, so use the browser dialog there.
function confirmAction(title: string, message: string, action: string, onConfirm: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: action, style: "destructive", onPress: onConfirm },
  ]);
}

function idOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "_id" in value) {
    return String((value as { _id: unknown })._id);
  }
  return "";
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(idOf).filter(Boolean) : [];
}

function sequenceLabel(sequence: number): string {
  const suffix = sequence === 1 ? "st" : sequence === 2 ? "nd" : sequence === 3 ? "rd" : "th";
  return `${sequence}${suffix} seq`;
}

function teacherAssigned(subject: Subject, teacher: User, classId: string): boolean {
  if (subject.classTeacherAssignments?.length) {
    return subject.classTeacherAssignments.some(
      (assignment) => assignment.classId === classId && assignment.teacherIds.includes(teacher.id),
    );
  }
  return subject.classIds.includes(classId) &&
    (teacher.subjectIds ?? []).includes(subject.id) &&
    (teacher.classIds ?? []).includes(classId);
}

function normalizeClass(raw: Record<string, unknown>): SchoolClass {
  const className = String(raw.className || raw.name || raw.fullName || "Class");
  return {
    id: idOf(raw._id ?? raw.id),
    className,
    fullName: String(raw.fullName || [className, raw.department].filter(Boolean).join(" ")),
    department: raw.department ? String(raw.department) : undefined,
    acedemicYear: raw.acedemicYear ? String(raw.acedemicYear) : undefined,
    academicYear: raw.academicYear ? String(raw.academicYear) : undefined,
  };
}

function normalizeSubject(raw: Record<string, unknown>): Subject {
  const classTeacherAssignments = Array.isArray(raw.classTeacherAssignments)
    ? raw.classTeacherAssignments.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const assignment = item as Record<string, unknown>;
      return [{
        classId: idOf(assignment.classId),
        teacherIds: stringList(assignment.teacherIds),
      }];
    })
    : [];
  return {
    id: idOf(raw._id ?? raw.id),
    name: String(raw.name || "Subject"),
    code: raw.code ? String(raw.code) : undefined,
    classIds: stringList(raw.classIds),
    teacherIds: stringList(raw.teacherIds),
    classTeacherAssignments,
  };
}

function normalizeStudent(raw: Record<string, unknown>): Student {
  return {
    id: idOf(raw._id ?? raw.id),
    fullName: String(raw.fullName || "Student"),
    admissionNumber: raw.admissionNumber ? String(raw.admissionNumber) : undefined,
    matricule: raw.matricule ? String(raw.matricule) : undefined,
    photoUrl: [raw.photoUrl, raw.photoCloudinaryUrl, raw.photoLocalUrl, raw.photo, raw.imageUrl, raw.photo_url, raw.image]
      .find((value): value is string => typeof value === "string" && value.trim().length > 0),
    classId: idOf(raw.classId),
    parentName: raw.parentName ? String(raw.parentName) : undefined,
  };
}

function normalizeMark(raw: Record<string, unknown>): Mark {
  return {
    id: idOf(raw._id ?? raw.id) || undefined,
    studentId: idOf(raw.studentId),
    subjectId: idOf(raw.subjectId),
    classId: idOf(raw.classId),
    sequence: String(raw.sequence || ""),
    academicyear: String(raw.academicyear || raw.academicYear || ""),
    score: Number(raw.score),
    recordedBy: raw.recordedBy ? String(raw.recordedBy) : undefined,
  };
}

function blankScores(students: Student[], subjectId: string, marks: Mark[], sequence: number, year: string) {
  return Object.fromEntries(students.map((student) => {
    const mark = marks.find(
      (item) => item.studentId === student.id &&
        item.subjectId === subjectId &&
        item.academicyear === year &&
        item.sequence === sequenceLabel(sequence),
    );
    return [student.id, mark ? String(mark.score) : ""];
  }));
}

export function MarkEntryScreen({
  user,
  onSignOut,
  onBack,
}: {
  user: User;
  onSignOut: () => Promise<void>;
  onBack?: () => void;
}) {
  const { width } = useWindowDimensions();
  const isWide = width >= 760;
  const isTeacher = user.role === "teacher";
  const canEnterMarks = user.role === "teacher" || user.role === "admin" || user.role === "super_admin";
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [teacher, setTeacher] = useState<User | null>(null);
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [termStart, setTermStart] = useState(1);
  const [scores, setScores] = useState<MarksDraft>({ first: {}, second: {} });
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [classLoading, setClassLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [picker, setPicker] = useState<PickerState>(null);
  const [screenError, setScreenError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [readyKey, setReadyKey] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [filter, setFilter] = useState<MarkFilter>("all");
  const [filterRun, setFilterRun] = useState(0);
  const [loadedClassId, setLoadedClassId] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const mounted = useRef(true);
  const activeKeyRef = useRef("");
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveAttemptRef = useRef("");
  const saveInFlightRef = useRef(false);
  const savedDraftsRef = useRef<Record<string, MarksDraft>>({});
  const draftsLoadRef = useRef<Promise<void> | null>(null);
  const hydratedKeyRef = useRef("");
  const scoresRef = useRef(scores);
  const inputsRef = useRef(new Map<string, TextInput>());
  const listRef = useRef<FlatList<Student>>(null);
  const selectedTerm = TERMS.find((term) => term.start === termStart) ?? TERMS[0];
  const selectionKey = classId && subjectId ? `${classId}_${subjectId}_${termStart}` : "";
  activeKeyRef.current = selectionKey;
  scoresRef.current = scores;
  const ready = Boolean(selectionKey) && readyKey === selectionKey && loadedClassId === classId;

  const showMessage = useCallback((text: string, isError = false) => {
    setSaveMessage(text);
    setMessageIsError(isError);
  }, []);

  const allowedClasses = useMemo(() => {
    if (!isTeacher) return classes;
    if (!teacher) return [];
    return classes.filter((schoolClass) =>
      subjects.some((subject) => teacherAssigned(subject, teacher, schoolClass.id)),
    );
  }, [classes, isTeacher, subjects, teacher]);

  const allowedSubjects = useMemo(() => {
    let list = subjects;
    if (isTeacher && teacher) {
      list = list.filter((subject) =>
        subject.classIds.some((assignedId) => teacherAssigned(subject, teacher, assignedId)),
      );
    }
    if (classId) {
      list = list.filter((subject) =>
        subject.classIds.includes(classId) &&
        (!isTeacher || !teacher || teacherAssigned(subject, teacher, classId)),
      );
    }
    return list;
  }, [classId, isTeacher, subjects, teacher]);

  // Recalculated on search or filter changes, not on each keystroke,
  // so a row never disappears while its mark is being typed.
  const visibleStudents = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return students
      .filter((student) => {
        if (needle && ![student.fullName, student.parentName, student.admissionNumber, student.matricule]
          .some((text) => text?.toLocaleLowerCase().includes(needle))) return false;
        if (filter === "all") return true;
        const values = [scoresRef.current.first[student.id] ?? "", scoresRef.current.second[student.id] ?? ""];
        if (filter === "missing") return values.some((value) => !value);
        if (filter === "below") return values.some((value) => value !== "" && Number(value) < 10);
        return values.every((value) => value !== "" && Number(value) >= 10);
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [search, students, filter, filterRun, readyKey]);

  const currentClass = classes.find((item) => item.id === classId);
  const currentSubject = subjects.find((item) => item.id === subjectId);
  const academicYear = currentClass?.acedemicYear ||
    currentClass?.academicYear ||
    teacher?.acedemicYear ||
    currentSchoolYear();
  const entered = (field: Field) =>
    ready ? students.filter((student) => (scores[field][student.id] ?? "") !== "").length : 0;
  const numericScores = ready
    ? students.flatMap((student) => [scores.first[student.id], scores.second[student.id]])
      .filter((value): value is string => Boolean(value))
      .map(Number)
    : [];
  const average = numericScores.length
    ? numericScores.reduce((sum, value) => sum + value, 0) / numericScores.length
    : 0;

  // What Save would send. Also drives the button label and the delete warning.
  const changes = useMemo(() => {
    const recordedBy = teacher?.name || user.name || "Unknown";
    const updates: { id: string; score: number; recordedBy: string }[] = [];
    const creates: Omit<Mark, "id">[] = [];
    const deletes: string[] = [];
    let missingId = false;
    if (ready) {
      const entries = [
        { sequence: sequenceLabel(termStart), values: scores.first },
        { sequence: sequenceLabel(termStart + 1), values: scores.second },
      ];
      const existing = new Map(marks
        .filter((mark) => mark.subjectId === subjectId && mark.classId === classId && mark.academicyear === academicYear)
        .map((mark) => [`${mark.sequence}:${mark.studentId}`, mark]));
      for (const { sequence, values } of entries) {
        for (const student of students) {
          const raw = values[student.id] ?? "";
          const prior = existing.get(`${sequence}:${student.id}`);
          if (!raw.trim()) {
            if (!prior) continue;
            if (prior.id) deletes.push(prior.id);
            else missingId = true;
            continue;
          }
          const score = Number(raw);
          if (!prior) {
            creates.push({ studentId: student.id, subjectId, classId, sequence, academicyear: academicYear, score, recordedBy });
          } else if (prior.score !== score) {
            if (prior.id) updates.push({ id: prior.id, score, recordedBy });
            else missingId = true;
          }
        }
      }
    }
    return { updates, creates, deletes, missingId, recordedBy, total: updates.length + creates.length + deletes.length };
  }, [academicYear, classId, marks, ready, scores, students, subjectId, teacher, termStart, user]);
  const autoSaveSignature = JSON.stringify([selectionKey, changes.updates, changes.creates]);
  const hasAutoSaveChanges = changes.updates.length + changes.creates.length > 0;

  useEffect(() => {
    mounted.current = true;
    draftsLoadRef.current = AsyncStorage.getItem(DRAFTS_KEY)
      .then((value) => {
        if (value) savedDraftsRef.current = JSON.parse(value) as Record<string, MarksDraft>;
      })
      .catch((error: unknown) => {
        console.error("Unable to load saved mark drafts:", error);
        setScreenError("Could not load saved mark drafts from this device.");
      });

    Promise.all([
      fetchClasses(),
      fetchSubjects(),
      isTeacher ? fetchTeachers() : Promise.resolve([]),
    ])
      .then(([classData, subjectData, teacherData]) => {
        if (!mounted.current) return;
        const mappedClasses = classData.map(normalizeClass).filter((item) => item.id);
        const mappedSubjects = subjectData.map(normalizeSubject).filter((item) => item.id);
        setClasses(mappedClasses);
        setSubjects(mappedSubjects);

        if (isTeacher) {
          const profile = teacherData.find(
            (item) => String(item.username || "") === user.username,
          );
          if (profile) {
            setTeacher({
              ...user,
              id: idOf(profile._id ?? profile.id),
              name: String(profile.name || user.name),
              subjectIds: stringList(profile.subjectIds),
              classIds: stringList(profile.classIds),
              acedemicYear: profile.acedemicYear ? String(profile.acedemicYear) : user.acedemicYear,
              qualification: profile.qualification ? String(profile.qualification) : user.qualification,
            });
          } else {
            setScreenError("Your teacher profile could not be found. Contact your school administrator.");
          }
        }
      })
      .catch((error: unknown) => {
        if (mounted.current) {
          setScreenError(error instanceof Error ? error.message : "Could not load school data.");
        }
      })
      .finally(() => {
        if (mounted.current) setLoading(false);
      });

    return () => {
      mounted.current = false;
    };
  }, [isTeacher, user]);

  useEffect(() => {
    if (allowedClasses.length && !allowedClasses.some((item) => item.id === classId)) {
      setClassId(allowedClasses[0].id);
    }
    if (!allowedClasses.length && classId) setClassId("");
  }, [allowedClasses, classId]);

  useEffect(() => {
    if (allowedSubjects.length && !allowedSubjects.some((item) => item.id === subjectId)) {
      setSubjectId(allowedSubjects[0].id);
    }
    if (!allowedSubjects.length && subjectId) setSubjectId("");
  }, [allowedSubjects, subjectId]);

  useEffect(() => {
    setStudents([]);
    setMarks([]);
    setReadyKey("");
    setLoadedClassId("");
    setScreenError((current) => (classId ? "" : current));
    if (!classId) {
      setClassLoading(false);
      return;
    }
    let cancelled = false;
    setClassLoading(true);
    Promise.all([fetchStudents(classId), fetchClassMarks(classId)])
      .then(([studentData, markData]) => {
        if (cancelled) return;
        setStudents(studentData.map(normalizeStudent).filter((item) => item.id));
        setMarks(markData.map(normalizeMark));
        setLoadedClassId(classId);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setScreenError(error instanceof Error ? error.message : "Could not load this class.");
        }
      })
      .finally(() => {
        if (!cancelled) setClassLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classId, reloadKey]);

  useEffect(() => {
    if (!selectionKey || classLoading || loadedClassId !== classId) return;
    let cancelled = false;
    const selectedKey = selectionKey;
    const hydrate = async () => {
      await draftsLoadRef.current;
      if (cancelled || activeKeyRef.current !== selectedKey) return;
      const draft = savedDraftsRef.current[selectedKey];
      setScores(draft ?? {
        first: blankScores(students, subjectId, marks, termStart, academicYear),
        second: blankScores(students, subjectId, marks, termStart + 1, academicYear),
      });
      setReadyKey(selectedKey);
      // Keep the "saved" message when marks refresh after a save.
      if (hydratedKeyRef.current !== selectedKey) {
        hydratedKeyRef.current = selectedKey;
        showMessage(draft ? "Unsaved draft restored from this device" : "");
      }
    };
    hydrate().catch((error: unknown) => {
      if (!cancelled) {
        console.error("Unable to restore selected marks:", error);
        setScreenError("Could not restore the saved marks for this class.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [academicYear, classId, classLoading, loadedClassId, marks, selectionKey, showMessage, students, subjectId, termStart]);

  const storeDrafts = useCallback(
    () => AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(savedDraftsRef.current)),
    [],
  );

  const updateScore = (studentId: string, field: Field, input: string) => {
    const value = input.replace(",", "."); // French keyboards type a comma.
    if (value && (!/^\d{1,2}(?:\.\d{0,2})?$/.test(value) || Number(value) > 20)) {
      showMessage("Enter a score from 0 to 20", true);
      return;
    }
    if (!ready) return;
    autoSaveAttemptRef.current = "";
    const current = scoresRef.current;
    const nextScores = { ...current, [field]: { ...current[field], [studentId]: value } };
    scoresRef.current = nextScores;
    setScores(nextScores);
    savedDraftsRef.current = { ...savedDraftsRef.current, [selectionKey]: nextScores };
    void storeDrafts().catch((error: unknown) => {
      console.error("Unable to save marks draft:", error);
      showMessage("Draft could not be saved on this device", true);
    });
    showMessage("Changes will save automatically when you pause typing.");
  };

  const submitMarks = useCallback(async ({
    automatic = false,
    includeDeletions = true,
  }: {
    automatic?: boolean;
    includeDeletions?: boolean;
  } = {}) => {
    if (saveInFlightRef.current || !ready) return;
    const { updates, creates, recordedBy } = changes;
    const deletes = includeDeletions ? changes.deletes : [];
    if (!updates.length && !creates.length && !deletes.length) return;

    const savedKey = selectionKey;
    const submittedScores = scoresRef.current;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (!automatic) autoSaveAttemptRef.current = autoSaveSignature;
    saveInFlightRef.current = true;
    setSaving(true);
    showMessage(automatic ? "Saving marks automatically…" : "Saving marks…");
    try {
      const result = await saveMarks({ updates, creates, deletes });
      const createdMarks = (result.created ?? []).map((mark) => ({
        ...mark,
        id: String(mark.id || (mark as Mark & { _id?: string })._id || ""),
        studentId: String(mark.studentId),
        subjectId: String(mark.subjectId),
        classId: String(mark.classId),
        academicyear: mark.academicyear || academicYear,
      }));
      const deletedSet = new Set(deletes);
      const updatedById = new Map(updates.map((item) => [item.id, item]));
      const drafts = { ...savedDraftsRef.current };
      const stillEditingSavedSelection = activeKeyRef.current === savedKey;
      const scoresUnchangedDuringSave = scoresRef.current === submittedScores;
      const canClearDraft = stillEditingSavedSelection &&
        scoresUnchangedDuringSave &&
        (includeDeletions || changes.deletes.length === 0);
      if (canClearDraft) delete drafts[savedKey];
      savedDraftsRef.current = drafts;
      setMarks((current) => [
        ...current
          .filter((mark) => !mark.id || !deletedSet.has(mark.id))
          .map((mark) => {
            const update = mark.id ? updatedById.get(mark.id) : undefined;
            return update ? { ...mark, score: update.score, recordedBy } : mark;
          }),
        ...createdMarks,
      ]);
      if (!scoresUnchangedDuringSave) {
        showMessage("Saved. Syncing your latest changes…");
      } else if (!includeDeletions && changes.deletes.length) {
        showMessage("Marks saved. Confirm cleared marks with Save.");
      } else {
        showMessage("✓ All marks saved");
      }
      try {
        await storeDrafts();
      } catch (error) {
        console.error("Marks were saved, but local draft cleanup failed:", error);
        showMessage("Marks saved to MANFESS. The local draft could not be cleared.", true);
      }
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not save marks. Try again.", true);
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  }, [autoSaveSignature, changes, ready, selectionKey, showMessage, storeDrafts]);

  useEffect(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (!ready || saving || !hasAutoSaveChanges) {
      if (ready && changes.missingId && !hasAutoSaveChanges) {
        showMessage("A saved mark is missing its record ID. Refresh the class before editing.");
      } else if (ready && changes.deletes.length && !hasAutoSaveChanges) {
        showMessage("Cleared marks need your confirmation. Tap Save to delete them.");
      }
      return;
    }
    if (autoSaveAttemptRef.current === autoSaveSignature) return;

    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (saveInFlightRef.current || activeKeyRef.current !== selectionKey) return;
      autoSaveAttemptRef.current = autoSaveSignature;
      void submitMarks({ automatic: true, includeDeletions: false });
    }, AUTO_SAVE_DELAY_MS);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    autoSaveSignature,
    changes.deletes.length,
    changes.missingId,
    hasAutoSaveChanges,
    ready,
    saving,
    selectionKey,
    showMessage,
    submitMarks,
  ]);

  const handleSave = () => {
    if (!ready || saving || saveInFlightRef.current) return;
    if (changes.missingId) {
      showMessage("A saved mark is missing its record ID. Refresh the class before editing.", true);
      return;
    }
    if (!changes.total) return;
    if (changes.deletes.length) {
      confirmAction(
        "Delete saved marks?",
        `${changes.deletes.length} mark(s) you cleared will be deleted.`,
        "Save and delete",
        () => void submitMarks({ includeDeletions: true }),
      );
      return;
    }
    void submitMarks({ includeDeletions: true });
  };

  const discardDraft = () => confirmAction(
    "Discard changes?",
    "Unsaved marks for this subject and term will be replaced by the saved ones.",
    "Discard",
    () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      autoSaveAttemptRef.current = "";
      const drafts = { ...savedDraftsRef.current };
      delete drafts[selectionKey];
      savedDraftsRef.current = drafts;
      setScores({
        first: blankScores(students, subjectId, marks, termStart, academicYear),
        second: blankScores(students, subjectId, marks, termStart + 1, academicYear),
      });
      setFilterRun((run) => run + 1);
      showMessage("");
      void storeDrafts().catch((error: unknown) => console.error("Unable to clear draft:", error));
    },
  );

  // The keyboard's Next key moves down the same sequence column.
  const focusNext = (index: number, field: Field) => {
    const next = visibleStudents[index + 1];
    if (!next) {
      Keyboard.dismiss();
      return;
    }
    listRef.current?.scrollToIndex({ index: index + 1, viewPosition: 0.4, animated: true });
    inputsRef.current.get(`${next.id}:${field}`)?.focus();
  };

  const registerInput = (key: string, input: TextInput | null) => {
    if (input) inputsRef.current.set(key, input);
    else inputsRef.current.delete(key);
  };

  const openClassPicker = () => setPicker({
    label: "Choose class",
    value: classId,
    options: allowedClasses.map((item) => ({
      id: item.id,
      title: item.fullName || item.className,
      subtitle: item.acedemicYear || item.academicYear,
    })),
  });
  const openSubjectPicker = () => setPicker({
    label: "Choose subject",
    value: subjectId,
    options: allowedSubjects.map((item) => ({
      id: item.id,
      title: item.name,
      subtitle: item.code,
    })),
  });

  const handlePrintMarksheet = async () => {
    if (!currentClass || !currentSubject || !ready) {
      setScreenError("Select a class and subject and wait for marks to finish loading before printing.");
      return;
    }

    const printStudents = [...students]
      .sort((a, b) => a.fullName.localeCompare(b.fullName))
      .map((student) => ({
        fullName: student.fullName,
        matricule: student.matricule || student.admissionNumber || "—",
        firstScore: scores.first[student.id] ?? "",
        secondScore: scores.second[student.id] ?? "",
      }));
    const html = createMarksheetHtml({
      className: currentClass.className,
      department: currentClass.department || "—",
      subjectName: currentSubject.name,
      academicYear: currentClass.acedemicYear || currentClass.academicYear || "—",
      termName: selectedTerm.title,
      sequenceLabels: [sequenceLabel(termStart), sequenceLabel(termStart + 1)],
      students: printStudents,
    });

    setPrinting(true);
    setScreenError("");
    try {
      if (Platform.OS === "web") {
        const printWindow = window.open("", "_blank");
        if (!printWindow) throw new Error("Allow pop-ups to print the marksheet.");
        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
        window.setTimeout(() => {
          printWindow.focus();
          printWindow.print();
        }, 300);
        return;
      }
      await Print.printAsync({ html });
    } catch (error) {
      setScreenError(error instanceof Error ? error.message : "Could not print the marksheet.");
    } finally {
      setPrinting(false);
    }
  };

  const roleLabel = user.role.replace("_", " ");

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <View style={styles.topBar}>
        {onBack && (
          <Pressable
            accessibilityLabel="Back to portal"
            accessibilityRole="button"
            onPress={onBack}
            style={styles.signOutButton}
          >
            <MaterialCommunityIcons name="arrow-left" size={20} color={COLORS.ink} />
          </Pressable>
        )}
        <View style={styles.brandRow}>
          <SchoolLogo size={42} />
          <View>
            <Text style={styles.brandName}>MANFESS</Text>
            <Text style={styles.brandSub}>EVENING SCHOOL</Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => confirmAction("Sign out", "Sign out of MANFESS on this device?", "Sign out", () => void onSignOut())}
          style={styles.signOutButton}
        >
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </View>

      {!canEnterMarks ? (
        <View style={styles.restricted}>
          <Text style={styles.restrictedTitle}>Mark entry unavailable</Text>
          <Text style={styles.restrictedCopy}>
            Mark entry is available to teachers and school administrators. Your {roleLabel} account can still sign out here.
          </Text>
          <Pressable onPress={() => void onSignOut()} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Sign out</Text>
          </Pressable>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.fill}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
        >
          <FlatList
            ref={listRef}
            data={visibleStudents}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            onScrollToIndexFailed={({ index, averageItemLength }) =>
              listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: true })}
            contentContainerStyle={[styles.content, isWide && styles.wideContent]}
            ListHeaderComponent={
              <View style={styles.header}>
                <View>
                  <Text style={styles.title}>Mark entry</Text>
                  <Text style={styles.hint}>{user.name} · {academicYear} · scores out of 20</Text>
                </View>

                <View style={[styles.filters, !isWide && styles.stack]}>
                  <PickerButton
                    label="CLASS"
                    value={currentClass?.fullName || currentClass?.className || "Select class"}
                    onPress={openClassPicker}
                    disabled={saving}
                    wide={isWide}
                  />
                  <PickerButton
                    label="SUBJECT"
                    value={currentSubject?.name || "Select subject"}
                    onPress={openSubjectPicker}
                    disabled={saving || !classId || !allowedSubjects.length}
                    wide={isWide}
                  />
                </View>

                <View style={styles.termTabs}>
                  {TERMS.map((term) => {
                    const active = termStart === term.start;
                    return (
                      <Pressable
                        key={term.start}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        disabled={saving}
                        onPress={() => {
                          setTermStart(term.start);
                          setSearch("");
                          setFilter("all");
                          showMessage("");
                        }}
                        style={[styles.termTab, active && styles.active]}
                      >
                        <Text style={[styles.termTabTitle, active && styles.onDark]}>{term.title}</Text>
                        <Text style={[styles.termTabDetail, active && styles.onDark]}>Seq {term.start} & {term.start + 1}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.summary}>
                  <Stat label={sequenceLabel(termStart)} value={`${entered("first")}/${students.length}`} />
                  <Stat label={sequenceLabel(termStart + 1)} value={`${entered("second")}/${students.length}`} />
                  <Stat label="Average" value={numericScores.length ? average.toFixed(1) : "—"} />
                </View>

                <TextInput
                  accessibilityLabel="Search students"
                  onChangeText={setSearch}
                  placeholder="Search name, number or parent"
                  placeholderTextColor={COLORS.muted}
                  returnKeyType="search"
                  style={styles.searchInput}
                  value={search}
                />
                <View style={styles.chipRow}>
                  {FILTERS.map((item) => (
                    <Pressable
                      key={item.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: filter === item.key }}
                      onPress={() => { setFilter(item.key); setFilterRun((run) => run + 1); }}
                      style={[styles.chip, filter === item.key && styles.active]}
                    >
                      <Text style={[styles.chipText, filter === item.key && styles.onDark]}>{item.label}</Text>
                    </Pressable>
                  ))}
                  <Pressable
                    accessibilityRole="button"
                    disabled={printing || !ready}
                    onPress={() => void handlePrintMarksheet()}
                    style={[styles.chip, styles.printChip, (printing || !ready) && styles.disabled]}
                  >
                    <MaterialCommunityIcons name="printer-outline" size={17} color={COLORS.green} />
                    <Text style={styles.chipText}>{printing ? "Preparing…" : "Print"}</Text>
                  </Pressable>
                </View>

                {!!screenError && (
                  <View style={styles.errorBanner}>
                    <Text style={styles.errorBannerText}>⚠ {screenError}</Text>
                    {!!classId && loadedClassId !== classId && !classLoading && (
                      <Pressable onPress={() => setReloadKey((key) => key + 1)}><Text style={styles.link}>Retry</Text></Pressable>
                    )}
                    <Pressable onPress={() => setScreenError("")}><Text style={styles.link}>Dismiss</Text></Pressable>
                  </View>
                )}

                {(loading || classLoading) && (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator color={COLORS.green} />
                    <Text style={styles.hint}>{loading ? "Loading your school data…" : "Loading students and marks…"}</Text>
                  </View>
                )}

                <View style={styles.tableHeader}>
                  <Text style={[styles.columnLabel, styles.fill]}>STUDENT ({visibleStudents.length})</Text>
                  <Text style={[styles.columnLabel, styles.scoreColumn]}>{sequenceLabel(termStart)}</Text>
                  <Text style={[styles.columnLabel, styles.scoreColumn]}>{sequenceLabel(termStart + 1)}</Text>
                </View>
              </View>
            }
            renderItem={({ item, index }) => (
              <StudentRow
                student={item}
                firstValue={ready ? scores.first[item.id] ?? "" : ""}
                secondValue={ready ? scores.second[item.id] ?? "" : ""}
                disabled={!ready}
                onChange={(field, value) => updateScore(item.id, field, value)}
                onNext={(field) => focusNext(index, field)}
                register={(field, input) => registerInput(`${item.id}:${field}`, input)}
              />
            )}
            ListEmptyComponent={
              !loading && !classLoading
                ? <Text style={styles.emptyList}>
                  {!allowedClasses.length
                    ? "No classes are assigned to your account."
                    : !classId
                      ? "Choose a class to load its students."
                      : search || filter !== "all"
                        ? "No students match your search or filter."
                        : "No students are enrolled in this class."}
                </Text>
                : undefined
            }
          />
          <View style={styles.saveBar}>
            <View style={[styles.saveInner, isWide && styles.saveInnerWide]}>
              {!!saveMessage && (
                <Text style={[styles.saveMessage, messageIsError && styles.saveMessageError]}>
                  {messageIsError ? "⚠ " : ""}{saveMessage}
                </Text>
              )}
              <View style={styles.saveRow}>
                {changes.total > 0 && (
                  <Pressable accessibilityRole="button" disabled={saving} onPress={discardDraft} style={styles.discardButton}>
                    <Text style={styles.link}>Discard</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  disabled={saving || !ready || (!changes.total && !changes.missingId)}
                  onPress={handleSave}
                  style={({ pressed }) => [
                    styles.saveButton,
                    (pressed || saving || (!changes.total && !changes.missingId)) && styles.disabled,
                  ]}
                >
                  {saving
                    ? <ActivityIndicator color={COLORS.white} />
                    : <Text style={styles.saveButtonText}>
                      {changes.missingId && !changes.total
                        ? "Refresh class"
                        : changes.deletes.length
                          ? `Review deletions (${changes.deletes.length})`
                          : changes.total
                            ? `Save now (${changes.total})`
                            : "All marks saved"}
                    </Text>}
                </Pressable>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      <Modal
        animationType="slide"
        onRequestClose={() => setPicker(null)}
        transparent
        visible={Boolean(picker)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setPicker(null)}>
          <Pressable style={styles.pickerSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{picker?.label}</Text>
            <ScrollView style={styles.optionsList}>
              {(picker?.options ?? []).map((option) => (
                <Pressable
                  key={option.id}
                  onPress={() => {
                    if (picker?.label === "Choose class") {
                      setClassId(option.id);
                      setSubjectId("");
                    } else {
                      setSubjectId(option.id);
                    }
                    setPicker(null);
                    setSearch("");
                    setFilter("all");
                    showMessage("");
                  }}
                  style={styles.optionRow}
                >
                  <View style={styles.optionCopy}>
                    <Text style={styles.optionTitle}>{option.title}</Text>
                    {!!option.subtitle && <Text style={styles.optionSubtitle}>{option.subtitle}</Text>}
                  </View>
                  {option.id === picker?.value && <Text style={styles.optionCheck}>✓</Text>}
                </Pressable>
              ))}
              {!picker?.options.length && (
                <Text style={styles.emptyOptions}>No options available for this account.</Text>
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function PickerButton({
  label,
  value,
  onPress,
  disabled = false,
  wide,
}: {
  label: string;
  value: string;
  onPress: () => void;
  disabled?: boolean;
  wide: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.pickerButton, wide && styles.fill, disabled && styles.disabled]}
    >
      <Text style={styles.pickerLabel}>{label}</Text>
      <Text numberOfLines={1} style={styles.pickerValue}>{value}</Text>
      <Text style={styles.chevron}>⌄</Text>
    </Pressable>
  );
}

function StudentRow({
  student,
  firstValue,
  secondValue,
  disabled,
  onChange,
  onNext,
  register,
}: {
  student: Student;
  firstValue: string;
  secondValue: string;
  disabled: boolean;
  onChange: (field: Field, value: string) => void;
  onNext: (field: Field) => void;
  register: (field: Field, input: TextInput | null) => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <View style={styles.studentRow}>
      <View style={styles.studentInfo}>
        <View style={styles.studentAvatar}>
          {student.photoUrl && !imageFailed
            ? <Image source={{ uri: student.photoUrl }} onError={() => setImageFailed(true)} style={styles.studentAvatar} />
            : <Text style={styles.studentAvatarText}>{student.fullName.trim().slice(0, 1).toUpperCase()}</Text>}
        </View>
        <View style={styles.studentCopy}>
          <Text numberOfLines={2} style={styles.studentName}>{student.fullName}</Text>
          <Text numberOfLines={1} style={styles.hint}>
            {student.admissionNumber || student.matricule || "STUDENT"}
          </Text>
        </View>
      </View>
      {(["first", "second"] as const).map((field) => {
        const value = field === "first" ? firstValue : secondValue;
        return (
          <View key={field} style={styles.scoreColumn}>
            <TextInput
              ref={(input) => { register(field, input); }}
              accessibilityLabel={`${student.fullName}, ${field} sequence mark out of 20`}
              editable={!disabled}
              // The iOS number pad has no Next key.
              keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "decimal-pad"}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => onNext(field)}
              maxLength={5}
              onChangeText={(text) => onChange(field, text)}
              placeholder="—"
              placeholderTextColor={COLORS.muted}
              selectTextOnFocus
              style={[
                styles.scoreInput,
                value !== "" && styles.scoreInputFilled,
                value !== "" && Number(value) < 10 && styles.scoreInputLow,
                disabled && styles.disabled,
              ]}
              value={value}
            />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.paper },
  fill: { flex: 1 },
  topBar: { minHeight: 64, backgroundColor: COLORS.white, borderBottomColor: COLORS.border, borderBottomWidth: 1, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  brandRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  brandName: { color: COLORS.ink, fontSize: 15, fontWeight: "900" },
  brandSub: { color: COLORS.muted, fontSize: 10, letterSpacing: 1.2, fontWeight: "700" },
  signOutButton: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 10, borderColor: COLORS.border, borderWidth: 1 },
  signOutText: { color: COLORS.ink, fontWeight: "700", fontSize: 13 },
  content: { padding: 14, width: "100%", alignSelf: "center" },
  wideContent: { maxWidth: 920, paddingHorizontal: 28 },
  header: { gap: 12 },
  title: { color: COLORS.ink, fontSize: 24, fontWeight: "900" },
  hint: { color: COLORS.muted, fontSize: 12 },
  link: { color: COLORS.green, fontSize: 13, fontWeight: "800" },
  onDark: { color: COLORS.white },
  active: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  disabled: { opacity: 0.5 },
  filters: { flexDirection: "row", gap: 10 },
  stack: { flexDirection: "column" },
  pickerButton: { minHeight: 60, backgroundColor: COLORS.white, borderColor: COLORS.border, borderWidth: 1, borderRadius: 12, paddingLeft: 14, paddingRight: 34, justifyContent: "center" },
  pickerLabel: { color: COLORS.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  pickerValue: { color: COLORS.ink, fontSize: 15, fontWeight: "700", marginTop: 3 },
  chevron: { position: "absolute", right: 13, top: 18, color: COLORS.green, fontSize: 18 },
  termTabs: { flexDirection: "row", gap: 8 },
  termTab: { flex: 1, minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  termTabTitle: { color: COLORS.ink, fontWeight: "800", fontSize: 13 },
  termTabDetail: { color: COLORS.muted, fontSize: 11, marginTop: 2 },
  summary: { flexDirection: "row", backgroundColor: COLORS.greenSoft, borderRadius: 14, paddingVertical: 12 },
  stat: { flex: 1, alignItems: "center" },
  statValue: { color: COLORS.ink, fontSize: 19, fontWeight: "900" },
  statLabel: { color: COLORS.muted, fontSize: 11, marginTop: 2 },
  searchInput: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white, paddingHorizontal: 14, fontSize: 15, color: COLORS.ink },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 38, justifyContent: "center", alignItems: "center", paddingHorizontal: 13, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  chipText: { color: COLORS.ink, fontSize: 13, fontWeight: "700" },
  printChip: { flexDirection: "row", gap: 6, borderColor: COLORS.green },
  errorBanner: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 2, borderColor: COLORS.green, backgroundColor: COLORS.greenSoft, padding: 12, borderRadius: 12 },
  errorBannerText: { color: COLORS.ink, fontSize: 13, fontWeight: "700", flex: 1 },
  loadingRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 9, paddingVertical: 16 },
  tableHeader: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.greenSoft, minHeight: 40, paddingHorizontal: 10, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  columnLabel: { color: COLORS.green, fontSize: 11, fontWeight: "800", textAlign: "center" },
  scoreColumn: { width: 66, alignItems: "center" },
  studentRow: { flexDirection: "row", minHeight: 68, backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border, alignItems: "center", paddingHorizontal: 10, paddingVertical: 8 },
  studentInfo: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 8 },
  studentAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.greenSoft, alignItems: "center", justifyContent: "center" },
  studentAvatarText: { color: COLORS.green, fontSize: 14, fontWeight: "800" },
  studentCopy: { flex: 1, minWidth: 0 },
  studentName: { color: COLORS.ink, fontSize: 14, fontWeight: "700" },
  scoreInput: { height: 44, width: 58, backgroundColor: COLORS.paper, borderColor: COLORS.border, borderWidth: 1, borderRadius: 10, color: COLORS.ink, fontWeight: "800", fontSize: 16, textAlign: "center", padding: 0 },
  scoreInputFilled: { backgroundColor: COLORS.greenSoft, borderColor: COLORS.green },
  scoreInputLow: { backgroundColor: COLORS.white, borderColor: COLORS.ink, borderWidth: 2, borderStyle: "dashed" },
  emptyList: { color: COLORS.muted, fontSize: 13, textAlign: "center", padding: 28, backgroundColor: COLORS.white },
  saveBar: { backgroundColor: COLORS.white, borderTopWidth: 1, borderTopColor: COLORS.border, padding: 12 },
  saveInner: { width: "100%", alignSelf: "center", gap: 8 },
  saveInnerWide: { maxWidth: 864 },
  saveMessage: { color: COLORS.green, fontSize: 13, fontWeight: "700", textAlign: "center" },
  saveMessageError: { color: COLORS.ink },
  saveRow: { flexDirection: "row", gap: 10 },
  discardButton: { minHeight: 50, justifyContent: "center", paddingHorizontal: 18, borderRadius: 12, borderWidth: 1, borderColor: COLORS.green },
  saveButton: { flex: 1, minHeight: 50, borderRadius: 12, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center" },
  saveButtonText: { color: COLORS.white, fontSize: 16, fontWeight: "900" },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#052E1699" },
  pickerSheet: { backgroundColor: COLORS.white, paddingTop: 9, paddingHorizontal: 18, paddingBottom: 25, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: "75%", width: "100%", maxWidth: 640, alignSelf: "center" },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: "center", marginBottom: 17 },
  sheetTitle: { color: COLORS.ink, fontSize: 18, fontWeight: "900", marginBottom: 8 },
  optionsList: { flexGrow: 0 },
  optionRow: { minHeight: 58, borderBottomColor: COLORS.border, borderBottomWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 9 },
  optionCopy: { flex: 1 },
  optionTitle: { color: COLORS.ink, fontSize: 15, fontWeight: "700" },
  optionSubtitle: { color: COLORS.muted, fontSize: 12, marginTop: 3 },
  optionCheck: { color: COLORS.green, fontSize: 18, fontWeight: "900", paddingHorizontal: 8 },
  emptyOptions: { color: COLORS.muted, textAlign: "center", paddingVertical: 25, fontSize: 13 },
  restricted: { flex: 1, justifyContent: "center", alignItems: "center", padding: 28 },
  restrictedTitle: { color: COLORS.ink, fontWeight: "900", fontSize: 21 },
  restrictedCopy: { color: COLORS.muted, fontSize: 14, lineHeight: 21, textAlign: "center", marginTop: 8, maxWidth: 330 },
  primaryButton: { minHeight: 48, alignSelf: "stretch", justifyContent: "center", alignItems: "center", backgroundColor: COLORS.green, borderRadius: 12, marginTop: 18 },
  primaryButtonText: { color: COLORS.white, fontSize: 14, fontWeight: "800" },
});