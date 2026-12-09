import { useEffect, useMemo, useRef, useState } from "react";
import { Save, Wand2, Copy, Sparkles, Pencil, Loader2, CheckCircle, AlertCircle, CloudOff, Search, X } from "lucide-react";
import { CompactPageLoader } from "@/components/CompactPageLoader";
import { toast } from "sonner";
import axios from "axios";
import { currentUser } from "@/lib/auth";

const API_BASE = import.meta.env.VITE_API_URL ?? "https://manfess-back.onrender.com/api";

interface Student {
  id: string;
  fullName: string;
  admissionNumber?: string;
  gender: string;
  dob: string;
  classId: string;
  department: string;
  parentName: string;
  parentPhone: string;
  address: string;
  photoUrl?: string;
  registrationDate: string;
  feesPaid: number;
  feesDue: number;
}

interface Subject {
  id: string;
  name: string;
  code: string;
  coefficient: number;
  cycle: string;
  classIds: string[];
  teacherIds: string[];
  classTeacherAssignments?: { classId: string; teacherIds: string[] }[];
}

function teacherAssignedToPair(subject: Subject, teacher: Teacher, classId: string): boolean {
  if (Array.isArray(subject.classTeacherAssignments) && subject.classTeacherAssignments.length > 0) {
    return subject.classTeacherAssignments.some(
      (assignment) => assignment.classId === classId && assignment.teacherIds.includes(teacher.id)
    );
  }
  return subject.classIds.includes(classId) &&
    teacher.subjectIds.includes(subject.id) &&
    teacher.classIds.includes(classId);
}

interface Class {
  id: string;
  className: string;
  department: string;
  cycle: string;
  acedemicYear: string;
  classMasterId: string;
}

interface Mark {
  id?: string;
  studentId: string;
  subjectId: string;
  classId: string;
  sequence: string;
  academicyear: string;
  score: number;
  recordedBy: string;
}

interface Teacher {
  id: string;
  name: string;
  username: string;
  phone: string;
  role: string;
  qualification: string;
  subjectIds: string[];
  classIds: string[];
  acedemicYear: string;
}

// Grade function
function gradeFor(score: number): { grade: string; remark: string } {
  if (score >= 16) return { grade: "A", remark: "Excellent" };
  if (score >= 14) return { grade: "B", remark: "Very Good" };
  if (score >= 12) return { grade: "C", remark: "Good" };
  if (score >= 10) return { grade: "D", remark: "Average" };
  if (score >= 8) return { grade: "E", remark: "Below Average" };
  return { grade: "F", remark: "Fail" };
}

// Helper to format sequence
const formatSequence = (seq: number): string => {
  const suffixes = ["st", "nd", "rd", "th", "th", "th"];
  return `${seq}${suffixes[seq - 1] || "th"} seq`;
};

// Local storage keys
const MARKS_STORAGE_KEY = "mams-draft-marks";

export function MarkEntry() {
  const user = currentUser();
  const role = user?.role;
  const isTeacher = role === "teacher";

  // State
  const [students, setStudents] = useState<Student[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [loading, setLoading] = useState(true);
  const [classDataLoading, setClassDataLoading] = useState(false);
  const [loadedClassId, setLoadedClassId] = useState("");
  const [saving, setSaving] = useState(false);
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Filter states
  const [classId, setClassId] = useState<string>("");
  const [subjectId, setSubjectId] = useState<string>("");
  const [sequence, setSequence] = useState<number>(1);
  const [searchTerm, setSearchTerm] = useState("");
  const [scoresSelectionKey, setScoresSelectionKey] = useState("");

  // Scores state
  const [scores, setScores] = useState<Record<string, string>>({});

  // Auto-save timer ref
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const saveInProgressRef = useRef(false);
  const scoreRevisionRef = useRef(0);
  const activeSelectionKeyRef = useRef("");
  const activeClassIdRef = useRef("");
  const autoSaveFailedKeyRef = useRef("");
  const persistScoresRef = useRef<(manual: boolean) => Promise<void>>(async () => {});

  const selectionKey = classId && subjectId ? `${classId}_${subjectId}_${sequence}` : "";
  activeSelectionKeyRef.current = selectionKey;
  activeClassIdRef.current = classId;

  // Get teacher profile from localStorage
  useEffect(() => {
    if (user && isTeacher) {
      const fetchTeacher = async () => {
        try {
          const response = await axios.get(`${API_BASE}/users`);
          if (response.data.success) {
            const teacherData = response.data.data.find((u: any) => u.username === user.username);
            if (teacherData) {
              setTeacher({
                id: teacherData._id,
                name: teacherData.name,
                username: teacherData.username,
                phone: teacherData.phone,
                role: teacherData.role,
                qualification: teacherData.qualification || "",
                subjectIds: teacherData.subjectIds || [],
                classIds: teacherData.classIds || [],
                acedemicYear: teacherData.acedemicYear || ""
              });
            }
          }
        } catch (error) {
          console.error("Error fetching teacher:", error);
        }
      };
      fetchTeacher();
    }
  }, [user, isTeacher]);

  // Fetch all data
  const fetchData = async () => {
    try {
      setLoading(true);
      const [subjectsRes, classesRes] = await Promise.all([
        axios.get(`${API_BASE}/subjects`),
        axios.get(`${API_BASE}/classes`),
      ]);

      if (subjectsRes.data.success) {
        const mappedSubjects = subjectsRes.data.data.map((s: any) => ({
          ...s,
          id: s._id || s.id
        }));
        setSubjects(mappedSubjects);
      }

      if (classesRes.data.success) {
        const mappedClasses = classesRes.data.data.map((c: any) => ({
          ...c,
          id: c._id || c.id,
          className: c.className || c.name,
          acedemicYear: c.acedemicYear || c.academicYear || ""
        }));
        setClasses(mappedClasses);
      }

    } catch (error: any) {
      console.error("Error fetching data:", error);
      toast.error(error.response?.data?.message || "Failed to fetch data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Filter classes for teacher
  const allowedClasses = useMemo(() => {
    if (!isTeacher) return classes;
    if (!teacher) return [];
    return classes.filter((schoolClass) =>
      subjects.some((subject) => teacherAssignedToPair(subject, teacher, schoolClass.id))
    );
  }, [isTeacher, teacher, classes, subjects]);

  // Filter subjects for teacher
  const allowedSubjects = useMemo(() => {
    let subs = subjects;
    if (isTeacher && teacher) {
      subs = subs.filter((subject) =>
        subject.classIds.some((assignedClassId) =>
          teacherAssignedToPair(subject, teacher, assignedClassId)
        )
      );
    }
    if (classId) {
      subs = subs.filter((subject) => {
        if (!subject.classIds.includes(classId)) return false;
        return !isTeacher || !teacher || teacherAssignedToPair(subject, teacher, classId);
      });
    }
    return subs;
  }, [subjects, isTeacher, teacher, classId]);

  // Get students for selected class with search
  const classStudents = useMemo(() => {
    let filtered = students
      .filter((s) => s.classId === classId)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    // Apply search filter
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase().trim();
      filtered = filtered.filter((s) =>
        s.fullName.toLowerCase().includes(term) ||
        s.parentName?.toLowerCase().includes(term) ||
        s.admissionNumber?.toLowerCase().includes(term)
      );
    }

    return filtered;
  }, [students, classId, searchTerm]);

  // Set default class and subject
  useEffect(() => {
    if (allowedClasses.length > 0 && !classId) {
      setClassId(allowedClasses[0].id);
    }
  }, [allowedClasses, classId]);

  useEffect(() => {
    if (!classId) {
      setStudents([]);
      setMarks([]);
      setLoadedClassId("");
      setClassDataLoading(false);
      return;
    }

    let cancelled = false;
    setClassDataLoading(true);
    setLoadedClassId("");
    Promise.all([
      axios.get(`${API_BASE}/students/class/${classId}`),
      axios.get(`${API_BASE}/marks`, { params: { classId } }),
    ]).then(([studentsRes, marksRes]) => {
      if (cancelled) return;
      if (studentsRes.data.success) {
        setStudents(studentsRes.data.data.map((student: any) => ({
          ...student,
          id: String(student._id || student.id),
          classId: String(student.classId),
        })));
      }
      if (marksRes.data.success) {
        setMarks(marksRes.data.data.map((mark: any) => ({
          ...mark,
          id: mark._id || mark.id,
          studentId: String(mark.studentId),
          subjectId: String(mark.subjectId),
          classId: String(mark.classId),
          academicyear: mark.academicyear || mark.academicYear || "",
        })));
      }
      if (studentsRes.data.success && marksRes.data.success) {
        setLoadedClassId(classId);
      }
    }).catch((error: any) => {
      if (!cancelled) {
        console.error("Error fetching selected class marks:", error);
        toast.error(error.response?.data?.message || "Failed to fetch marks for this class");
      }
    }).finally(() => {
      if (!cancelled) setClassDataLoading(false);
    });

    return () => { cancelled = true; };
  }, [classId]);

  useEffect(() => {
    if (allowedSubjects.length === 0) {
      if (subjectId) setSubjectId("");
      return;
    }

    if (!allowedSubjects.some((subject) => subject.id === subjectId)) {
      setSubjectId(allowedSubjects[0].id);
    }
  }, [allowedSubjects, subjectId]);

  // Load marks for current selection
  useEffect(() => {
    if (!classId || !subjectId || !sequence || loadedClassId !== classId) return;

    const draftKey = `${classId}_${subjectId}_${sequence}`;
    if (scoresSelectionKey === draftKey) return;

    const savedDrafts = JSON.parse(localStorage.getItem(MARKS_STORAGE_KEY) || "{}");
    const draftData = savedDrafts[draftKey];

    if (draftData) {
      setScores(draftData);
      setScoresSelectionKey(draftKey);
      setHasUnsavedChanges(true);
      setAutoSaveStatus("idle");
      setLastSaved(null);
    } else {
      const nextScores: Record<string, string> = {};
      for (const student of classStudents) {
        const existingMark = marks.find(
          (m) =>
            m.studentId === student.id &&
            m.subjectId === subjectId &&
            m.sequence === formatSequence(sequence)
        );
        nextScores[student.id] = existingMark ? String(existingMark.score) : "";
      }
      setScores(nextScores);
      setScoresSelectionKey(draftKey);
      setHasUnsavedChanges(false);
      setAutoSaveStatus("idle");
      setLastSaved(null);
    }
  }, [classStudents, subjectId, sequence, marks, classId, loadedClassId, scoresSelectionKey]);

  // Keep a local recovery copy, then sync the selected marks to the server after typing pauses.
  useEffect(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }

    if (autoSaveFailedKeyRef.current !== selectionKey) {
      autoSaveFailedKeyRef.current = "";
    }

    if (!selectionKey || scoresSelectionKey !== selectionKey || !hasUnsavedChanges) return;

    try {
      const savedDrafts = JSON.parse(localStorage.getItem(MARKS_STORAGE_KEY) || "{}");
      savedDrafts[selectionKey] = scores;
      localStorage.setItem(MARKS_STORAGE_KEY, JSON.stringify(savedDrafts));
    } catch (error) {
      console.error("Unable to keep a local backup of mark changes:", error);
    }

    if (saving || autoSaveFailedKeyRef.current === selectionKey) return;

    autoSaveTimerRef.current = setTimeout(() => {
      void persistScoresRef.current(false);
    }, 1200);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [scores, scoresSelectionKey, hasUnsavedChanges, saving, selectionKey]);

  // Keep timers from saving a previous selection after the user switches class, subject, or sequence.
  useEffect(() => () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
  }, []);

  // Stats
  const numericScores = useMemo(
    () =>
      Object.values(scores)
        .filter((value) => value.trim() !== "")
        .map((x) => Number(x))
        .filter((n) => !isNaN(n)),
    [scores]
  );
  const avg = numericScores.length
    ? numericScores.reduce((a, b) => a + b, 0) / numericScores.length
    : 0;
  const highest = numericScores.length ? Math.max(...numericScores) : 0;
  const lowest = numericScores.length ? Math.min(...numericScores) : 0;
  const submitted = numericScores.length;
  const isSaveInProgress = saving;

  // Input refs for keyboard navigation
  const inputsRef = useRef<HTMLInputElement[]>([]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, idx: number) => {
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      inputsRef.current[idx + 1]?.focus();
      inputsRef.current[idx + 1]?.select();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      inputsRef.current[idx - 1]?.focus();
      inputsRef.current[idx - 1]?.select();
    }
  };

  const updateScore = (studentId: string, raw: string) => {
    if (isSaveInProgress) return;
    if (raw !== "") {
      const n = Number(raw);
      if (isNaN(n) || n < 0 || n > 20) {
        toast.error("Marks must be 0–20");
        return;
      }
    }
    scoreRevisionRef.current += 1;
    autoSaveFailedKeyRef.current = "";
    setScores((currentScores) => ({ ...currentScores, [studentId]: raw }));
    setHasUnsavedChanges(true);
    setAutoSaveStatus("idle");
  };

  const persistScores = async (manual: boolean) => {
    if (saveInProgressRef.current) return;
    if (!subjectId) {
      if (manual) toast.error("Pick a subject first");
      return;
    }
    if (!classId) {
      if (manual) toast.error("Pick a class first");
      return;
    }

    const targetSelectionKey = `${classId}_${subjectId}_${sequence}`;
    if (scoresSelectionKey !== targetSelectionKey || loadedClassId !== classId) return;
    const savedRevision = scoreRevisionRef.current;
    const savedScores = scores;
    const formattedSequence = formatSequence(sequence);
    const recordedBy = teacher?.name || user?.name || "Unknown";
    const selectedClass = classes.find((schoolClass) => schoolClass.id === classId);
    const academicYear = selectedClass?.acedemicYear ||
      teacher?.acedemicYear ||
      new Date().getFullYear() + "-" + (new Date().getFullYear() + 1);
    const existingMarks = marks.filter((mark) =>
      mark.subjectId === subjectId &&
      mark.classId === classId &&
      mark.sequence === formattedSequence &&
      mark.academicyear === academicYear
    );
    const existingByStudent = new Map(existingMarks.map((mark) => [mark.studentId, mark]));
    const newMarks: Omit<Mark, "id">[] = [];
    const writes: Promise<{ data: { success: boolean; message?: string } }>[] = [];
    let changedCount = 0;

    setSaving(true);
    saveInProgressRef.current = true;
    setAutoSaveStatus("saving");

    try {
      for (const mark of existingMarks) {
        if (Object.prototype.hasOwnProperty.call(savedScores, mark.studentId) &&
          savedScores[mark.studentId] === "") {
          if (!mark.id) {
            throw new Error(`Cannot clear ${mark.studentId}'s mark because its record ID is missing.`);
          }
          writes.push(axios.delete(`${API_BASE}/marks/${mark.id}`));
          changedCount += 1;
        }
      }

      for (const [studentId, rawScore] of Object.entries(savedScores)) {
        if (rawScore === "") continue;

        const score = Number(rawScore);
        const existingMark = existingByStudent.get(studentId);
        if (existingMark) {
          if (Number(existingMark.score) !== score) {
            if (!existingMark.id) {
              throw new Error(`Cannot update ${studentId}'s mark because its record ID is missing.`);
            }
            writes.push(axios.patch(`${API_BASE}/marks/${existingMark.id}`, { score, recordedBy }));
            changedCount += 1;
          }
        } else {
          newMarks.push({
            studentId,
            subjectId,
            classId,
            sequence: formattedSequence,
            academicyear: academicYear,
            score,
            recordedBy,
          });
        }
      }

      if (newMarks.length > 0) {
        writes.push(axios.post(`${API_BASE}/marks/bulk`, newMarks));
        changedCount += newMarks.length;
      }

      const outcomes = await Promise.allSettled(writes.map(async (write) => {
        const response = await write;
        if (!response.data.success) {
          throw new Error(response.data.message || "The server could not save one or more marks.");
        }
      }));

      const marksRes = await axios.get(`${API_BASE}/marks`, { params: { classId } });
      if (!marksRes.data.success) {
        throw new Error(marksRes.data.message || "Marks were saved, but the updated class marks could not be reloaded.");
      }
      const mappedMarks = marksRes.data.data.map((mark: any) => ({
        ...mark,
        id: mark._id || mark.id,
        studentId: String(mark.studentId),
        subjectId: String(mark.subjectId),
        classId: String(mark.classId),
        academicyear: mark.academicyear || mark.academicYear || "",
      }));
      if (activeClassIdRef.current === classId) {
        setMarks(mappedMarks);
      }

      const failedWrite = outcomes.find((outcome) => outcome.status === "rejected");
      if (failedWrite?.status === "rejected") {
        throw failedWrite.reason;
      }

      if (
        activeSelectionKeyRef.current === targetSelectionKey &&
        scoreRevisionRef.current === savedRevision
      ) {
        try {
          const savedDrafts = JSON.parse(localStorage.getItem(MARKS_STORAGE_KEY) || "{}");
          delete savedDrafts[targetSelectionKey];
          localStorage.setItem(MARKS_STORAGE_KEY, JSON.stringify(savedDrafts));
        } catch (error) {
          console.error("Unable to clear the local mark backup after server save:", error);
        }
        setHasUnsavedChanges(false);
        setAutoSaveStatus("saved");
        setLastSaved(new Date().toLocaleTimeString());
        autoSaveFailedKeyRef.current = "";
      }

      if (manual) toast.success(`Saved ${changedCount} mark change${changedCount === 1 ? "" : "s"} to the server.`);
    } catch (error: any) {
      console.error("Error saving marks to server:", error);
      const errorMessage = error.response?.data?.message || error.message || "Failed to save marks";
      const errorDetails = error.response?.data?.error || "";
      if (manual) toast.error(`${errorMessage}${errorDetails ? `: ${errorDetails}` : ""}`);
      setAutoSaveStatus("error");
      autoSaveFailedKeyRef.current = targetSelectionKey;
      setHasUnsavedChanges(true);
    } finally {
      saveInProgressRef.current = false;
      setSaving(false);
    }
  };
  persistScoresRef.current = persistScores;

  const saveAll = () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    void persistScoresRef.current(true);
  };

  const copyFromPrevious = () => {
    if (isSaveInProgress) return;
    if (sequence === 1) {
      toast.info("No previous sequence");
      return;
    }
    const prev = sequence - 1;
    const nextScores: Record<string, string> = { ...scores };
    let count = 0;
    for (const student of classStudents) {
      const existingMark = marks.find(
        (m) =>
          m.studentId === student.id &&
          m.subjectId === subjectId &&
          m.sequence === formatSequence(prev)
      );
      if (existingMark) {
        nextScores[student.id] = String(existingMark.score);
        count++;
      }
    }
    scoreRevisionRef.current += 1;
    autoSaveFailedKeyRef.current = "";
    setScores(nextScores);
    setHasUnsavedChanges(true);
    setAutoSaveStatus("idle");
    toast.success(`Copied ${count} marks from Sequence ${prev}`);
  };

  const fillRandom = () => {
    if (isSaveInProgress) return;
    const nextScores: Record<string, string> = { ...scores };
    for (const student of classStudents) {
      nextScores[student.id] = (Math.round((7 + Math.random() * 12) * 100) / 100).toString();
    }
    scoreRevisionRef.current += 1;
    autoSaveFailedKeyRef.current = "";
    setScores(nextScores);
    setHasUnsavedChanges(true);
    setAutoSaveStatus("idle");
    toast.success("Filled draft marks");
  };

  if (loading) {
    return <CompactPageLoader label="Loading marks and classes..." />;
  }

  if (isTeacher && allowedClasses.length === 0) {
    return (
      <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 text-center">
        <h2 className="font-display font-bold text-xl">No classes assigned</h2>
        <p className="text-sm text-black/60 mt-2">Ask an admin to assign you to subjects and classes.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5 px-2 sm:px-0">
      {(hasUnsavedChanges || saving || autoSaveStatus === "saved") && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={`sticky top-2 z-30 -mx-2 flex items-start gap-3 rounded-xl border px-3 py-3 shadow-lg sm:mx-0 sm:px-4 ${
            saving
              ? "border-blue-300 bg-blue-50 text-blue-900"
              : autoSaveStatus === "error"
                ? "border-red-300 bg-red-50 text-red-900"
                : autoSaveStatus === "saved"
                  ? "border-green-300 bg-green-50 text-green-900"
                  : "border-amber-300 bg-amber-50 text-amber-950"
          }`}
        >
          {saving ? (
            <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin" />
          ) : autoSaveStatus === "error" ? (
            <AlertCircle className="mt-0.5 size-5 shrink-0" />
          ) : autoSaveStatus === "saved" ? (
            <CheckCircle className="mt-0.5 size-5 shrink-0" />
          ) : (
            <CloudOff className="mt-0.5 size-5 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-bold sm:text-base">
              {saving
                ? "Saving marks — please wait"
                : autoSaveStatus === "error"
                  ? "Marks could not be saved"
                  : autoSaveStatus === "saved"
                    ? "Marks saved successfully"
                    : "Unsaved mark changes"}
            </p>
            <p className="mt-0.5 text-xs leading-5 sm:text-sm">
              {saving
                ? "Editing is paused until the server confirms the save."
                : autoSaveStatus === "error"
                  ? "Your marks are still on screen. Tap Save to retry."
                  : autoSaveStatus === "saved"
                    ? `All changes are on the server${lastSaved ? ` (${lastSaved})` : ""}.`
                    : "Your changes will save automatically in a moment."}
            </p>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
            Mark Entry <Pencil className="size-5 text-brand" />
          </h1>
          <p className="text-sm text-black/60 mt-1">
            {isTeacher && teacher ? `Welcome ${teacher.name}` : "Record & edit student marks"}
          </p>
        </div>

        {/* Status and buttons - mobile friendly */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <button
              onClick={copyFromPrevious}
              disabled={isSaveInProgress}
              className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:gap-2 sm:px-4 sm:py-2.5 sm:text-sm"
            >
              <Copy className="size-3.5 sm:size-4" /> <span className="hidden xs:inline">Copy prev.</span>
            </button>
            {!isTeacher && (
              <button
                onClick={fillRandom}
                disabled={isSaveInProgress}
                className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:gap-2 sm:px-4 sm:py-2.5 sm:text-sm"
              >
                <Wand2 className="size-3.5 sm:size-4" /> <span className="hidden xs:inline">Demo fill</span>
              </button>
            )}
            <button
              onClick={saveAll}
              disabled={isSaveInProgress || !hasUnsavedChanges}
              className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:gap-2 sm:px-4 sm:py-2.5 sm:text-sm"
            >
              {saving ? <Loader2 className="size-3.5 sm:size-4 animate-spin" /> : <Save className="size-3.5 sm:size-4" />}
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      </div>

      {/* Filters - responsive grid */}
      <div className="bg-white rounded-2xl border border-stone-200 p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Select
          label="Class"
          value={classId}
          onChange={setClassId}
          disabled={isSaveInProgress}
          options={allowedClasses.map((c) => ({ value: c.id, label: c.className + " " + c?.department }))}
        />
        <Select
          label="Subject"
          value={subjectId}
          onChange={setSubjectId}
          disabled={isSaveInProgress}
          options={allowedSubjects.map((s) => ({
            value: s.id,
            label: `${s.name} (coef ${s.coefficient})`
          }))}
        />
        <Select
          label="Sequence"
          value={String(sequence)}
          onChange={(v) => setSequence(Number(v))}
          disabled={isSaveInProgress}
          options={[1, 2, 3, 4, 5, 6].map((n) => ({
            value: String(n),
            label: `Sequence ${n}`
          }))}
        />
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-black/40" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          disabled={isSaveInProgress}
          placeholder="Search students by name, parent, or admission number..."
          className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-10 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-60"
        />
        {searchTerm && (
          <button
            onClick={() => setSearchTerm("")}
            disabled={isSaveInProgress}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-black/40 hover:text-black/70"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {/* Stats - responsive grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        <Stat label="Submitted" value={`${submitted}/${classStudents.length}`} />
        <Stat
          label="Class Average"
          value={avg ? avg.toFixed(2) : "—"}
          tone={avg >= 10 ? "good" : avg ? "warn" : undefined}
        />
        <Stat label="Highest" value={highest ? highest.toFixed(2) : "—"} />
        <Stat label="Lowest" value={lowest ? lowest.toFixed(2) : "—"} />
      </div>

      {/* Table - responsive */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-3 sm:px-5 py-3 sm:py-4 border-b border-stone-200 flex flex-wrap items-center gap-2 text-xs text-black/60">
          <Sparkles className="size-3.5 text-brand shrink-0" />
          <span>Press <kbd className="px-1.5 py-0.5 bg-stone-100 rounded font-mono text-[10px] border border-stone-200">Enter</kbd> to jump to next student</span>
          {searchTerm && (
            <span className="ml-auto text-brand font-medium">
              {classStudents.length} result{classStudents.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm">
            <thead className="bg-stone-50 text-left text-[10px] uppercase tracking-widest text-black/50 font-bold">
              <tr>
                <th className="px-2 sm:px-5 py-2 sm:py-3 w-8 sm:w-12">#</th>
                <th className="px-2 sm:px-5 py-2 sm:py-3">Student</th>
                <th className="px-2 sm:px-5 py-2 sm:py-3 w-24 sm:w-32">Mark</th>
                <th className="px-2 sm:px-5 py-2 sm:py-3 w-16 sm:w-24">Grade</th>
                <th className="px-2 sm:px-5 py-2 sm:py-3 hidden sm:table-cell">Remark</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {classStudents.map((student, i) => {
                const raw = scores[student.id] ?? "";
                const n = Number(raw);
                const has = raw !== "" && !isNaN(n);
                const g = has ? gradeFor(n) : null;
                return (
                  <tr key={student.id} className="hover:bg-stone-50">
                    <td className="px-2 sm:px-5 py-2 text-black/40 font-mono text-[10px] sm:text-xs">{i + 1}</td>
                    <td className="px-2 sm:px-5 py-2 font-semibold text-xs sm:text-sm">{student.fullName}</td>
                    <td className="px-2 sm:px-5 py-2">
                      <input
                        ref={(el) => {
                          if (el) inputsRef.current[i] = el;
                        }}
                        value={raw}
                        onChange={(e) => updateScore(student.id, e.target.value)}
                        onKeyDown={(e) => handleKeyDown(e, i)}
                        onFocus={(e) => e.currentTarget.select()}
                        disabled={isSaveInProgress}
                        type="number"
                        step="0.25"
                        min={0}
                        max={20}
                        className="w-16 rounded-lg border border-stone-200 bg-stone-50 px-2 py-1 text-center font-display text-xs font-bold focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-60 sm:w-24 sm:px-3 sm:py-1.5 sm:text-sm"
                        placeholder="—"
                      />
                    </td>
                    <td className="px-2 sm:px-5 py-2">
                      {g && (
                        <span
                          className={`inline-grid place-items-center size-6 sm:size-7 rounded-full font-bold text-[10px] sm:text-xs ${g.grade === "F"
                            ? "bg-red-100 text-red-700"
                            : "bg-brand/10 text-brand"
                            }`}
                        >
                          {g.grade}
                        </span>
                      )}
                    </td>
                    <td className="px-2 sm:px-5 py-2 text-[10px] sm:text-xs text-black/60 hidden sm:table-cell">
                      {g?.remark ?? ""}
                    </td>
                  </tr>
                );
              })}
              {classStudents.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center py-8 sm:py-12 text-black/40 text-xs sm:text-sm">
                    {classDataLoading ? "Loading this class's students and marks..." : searchTerm ? `No students found matching "${searchTerm}"` : "No students in this class."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// Select component - responsive
function Select({
  label,
  value,
  onChange,
  disabled,
  options
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-widest font-bold text-black/50">
        {label}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-2 py-2 text-xs font-semibold focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-60 sm:px-3 sm:py-2.5 sm:text-sm"
      >
        {options.length === 0 && <option value="">— none —</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// Stat component - responsive
function Stat({
  label,
  value,
  tone
}: {
  label: string;
  value: string;
  tone?: "good" | "warn";
}) {
  const color =
    tone === "good"
      ? "text-brand"
      : tone === "warn"
        ? "text-red-600"
        : "text-[#121212]";
  return (
    <div className="bg-white rounded-2xl border border-stone-200 p-2 sm:p-4">
      <div className="text-[8px] sm:text-[10px] uppercase tracking-widest font-bold text-black/40">
        {label}
      </div>
      <div className={`font-display text-base sm:text-2xl font-extrabold mt-0.5 sm:mt-1 ${color}`}>
        {value}
      </div>
    </div>
  );
}