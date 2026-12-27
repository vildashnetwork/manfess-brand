import { useEffect, useMemo, useRef, useState } from "react";
import { Save, Wand2, Copy, Sparkles, Pencil, Loader2, CheckCircle, AlertCircle, CloudOff, Search, X, Download } from "lucide-react";
import { CompactPageLoader } from "@/components/CompactPageLoader";
import { toast } from "sonner";
import axios from "axios";
import jsPDF from "jspdf";
import { currentUser } from "@/lib/auth";

const API_BASE = import.meta.env.VITE_API_URL ?? "https://manfess-back-akyo.onrender.com/api";

interface Student {
  id: string;
  fullName: string;
  admissionNumber?: string;
  matricule?: string;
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
  const [generatingMarksheet, setGeneratingMarksheet] = useState(false);
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Filter states
  const [classId, setClassId] = useState<string>("");
  const [subjectId, setSubjectId] = useState<string>("");
  const [termSequence, setTermSequence] = useState<number>(1);
  const [searchTerm, setSearchTerm] = useState("");
  const [scoresSelectionKey, setScoresSelectionKey] = useState("");

  // Scores state
  const [scores, setScores] = useState<Record<string, string>>({});
  const [secondSequenceScores, setSecondSequenceScores] = useState<Record<string, string>>({});

  // Auto-save timer ref
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const saveInProgressRef = useRef(false);
  const scoreRevisionRef = useRef(0);
  const activeSelectionKeyRef = useRef("");
  const activeClassIdRef = useRef("");
  const autoSaveFailedKeyRef = useRef("");
  const persistScoresRef = useRef<(manual: boolean) => Promise<void>>(async () => {});

  const selectionKey = classId && subjectId ? `${classId}_${subjectId}_${termSequence}` : "";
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
          matricule: student.matricule || student.admissionNumber || "",
          admissionNumber: student.admissionNumber || student.matricule || "",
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

  // Load both sequence mark sets for the selected term.
  useEffect(() => {
    if (!classId || !subjectId || !termSequence || loadedClassId !== classId) return;

    const firstSequenceKey = `${classId}_${subjectId}_${termSequence}`;
    const secondSequenceKey = `${classId}_${subjectId}_${termSequence + 1}`;
    if (scoresSelectionKey === firstSequenceKey) return;

    const savedDrafts = JSON.parse(localStorage.getItem(MARKS_STORAGE_KEY) || "{}");
    const loadSequenceScores = (sequenceNumber: number, draftKey: string) => {
      if (savedDrafts[draftKey]) return savedDrafts[draftKey] as Record<string, string>;
      const sequenceScores: Record<string, string> = {};
      for (const student of classStudents) {
        const existingMark = marks.find(
          (mark) =>
            mark.studentId === student.id &&
            mark.subjectId === subjectId &&
            mark.sequence === formatSequence(sequenceNumber)
        );
        sequenceScores[student.id] = existingMark ? String(existingMark.score) : "";
      }
      return sequenceScores;
    };

    const firstDraft = savedDrafts[firstSequenceKey];
    const secondDraft = savedDrafts[secondSequenceKey];
    setScores(loadSequenceScores(termSequence, firstSequenceKey));
    setSecondSequenceScores(loadSequenceScores(termSequence + 1, secondSequenceKey));
    setScoresSelectionKey(firstSequenceKey);
    setHasUnsavedChanges(Boolean(firstDraft || secondDraft));
    setAutoSaveStatus("idle");
    setLastSaved(null);
  }, [classStudents, subjectId, termSequence, marks, classId, loadedClassId, scoresSelectionKey]);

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
      savedDrafts[`${classId}_${subjectId}_${termSequence + 1}`] = secondSequenceScores;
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
  }, [scores, secondSequenceScores, scoresSelectionKey, hasUnsavedChanges, saving, selectionKey, classId, subjectId, termSequence]);

  // Keep timers from saving a previous selection after the user switches class, subject, or sequence.
  useEffect(() => () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
  }, []);

  // Stats
  const numericScores = useMemo(
    () =>
      [...Object.values(scores), ...Object.values(secondSequenceScores)]
        .filter((value) => value.trim() !== "")
        .map((x) => Number(x))
        .filter((n) => !isNaN(n)),
    [scores, secondSequenceScores]
  );
  const avg = numericScores.length
    ? numericScores.reduce((a, b) => a + b, 0) / numericScores.length
    : 0;
  const highest = numericScores.length ? Math.max(...numericScores) : 0;
  const lowest = numericScores.length ? Math.min(...numericScores) : 0;
  const firstSequenceSubmitted = Object.values(scores).filter((value) => value.trim() !== "").length;
  const secondSequenceSubmitted = Object.values(secondSequenceScores).filter((value) => value.trim() !== "").length;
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

  const updateScore = (studentId: string, sequenceNumber: number, raw: string) => {
    if (raw !== "") {
      const n = Number(raw);
      if (isNaN(n) || n < 0 || n > 20) {
        toast.error("Marks must be 0–20");
        return;
      }
    }
    scoreRevisionRef.current += 1;
    autoSaveFailedKeyRef.current = "";
    const update = sequenceNumber === termSequence ? setScores : setSecondSequenceScores;
    update((currentScores) => ({ ...currentScores, [studentId]: raw }));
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

    const targetSelectionKey = `${classId}_${subjectId}_${termSequence}`;
    if (scoresSelectionKey !== targetSelectionKey || loadedClassId !== classId) return;
    const savedRevision = scoreRevisionRef.current;
    const sequenceEntries = [
      { number: termSequence, sequenceScores: scores },
      { number: termSequence + 1, sequenceScores: secondSequenceScores },
    ];
    const recordedBy = teacher?.name || user?.name || "Unknown";
    const selectedClass = classes.find((schoolClass) => schoolClass.id === classId);
    const academicYear = selectedClass?.acedemicYear ||
      teacher?.acedemicYear ||
      new Date().getFullYear() + "-" + (new Date().getFullYear() + 1);
    const existingBySequence = new Map(
      sequenceEntries.map(({ number }) => [
        number,
        new Map(
          marks
            .filter((mark) =>
              mark.subjectId === subjectId &&
              mark.classId === classId &&
              mark.sequence === formatSequence(number) &&
              mark.academicyear === academicYear
            )
            .map((mark) => [mark.studentId, mark])
        ),
      ])
    );
    const newMarks: Omit<Mark, "id">[] = [];
    const updates: { id: string; score: number; recordedBy: string }[] = [];
    const deletes: string[] = [];
    let changedCount = 0;

    setSaving(true);
    saveInProgressRef.current = true;
    setAutoSaveStatus("saving");

    try {
      for (const { number, sequenceScores } of sequenceEntries) {
        const existingByStudent = existingBySequence.get(number)!;
        for (const mark of existingByStudent.values()) {
          if (Object.prototype.hasOwnProperty.call(sequenceScores, mark.studentId) &&
            sequenceScores[mark.studentId] === "") {
            if (!mark.id) {
              throw new Error(`Cannot clear ${mark.studentId}'s mark because its record ID is missing.`);
            }
            deletes.push(mark.id);
            changedCount += 1;
          }
        }

        for (const [studentId, rawScore] of Object.entries(sequenceScores)) {
          if (rawScore === "") continue;

          const score = Number(rawScore);
          const existingMark = existingByStudent.get(studentId);
          if (existingMark) {
            if (Number(existingMark.score) !== score) {
              if (!existingMark.id) {
                throw new Error(`Cannot update ${studentId}'s mark because its record ID is missing.`);
              }
              updates.push({ id: existingMark.id, score, recordedBy });
              changedCount += 1;
            }
          } else {
            newMarks.push({
              studentId,
              subjectId,
              classId,
              sequence: formatSequence(number),
              academicyear: academicYear,
              score,
              recordedBy,
            });
          }
        }
      }

      changedCount += newMarks.length;
      let createdMarks: (Mark & { _id?: string })[] = [];
      if (changedCount > 0) {
        const response = await axios.post(`${API_BASE}/marks/batch-save`, {
          updates,
          creates: newMarks,
          deletes,
        });
        if (!response.data.success) {
          throw new Error(response.data.message || "The server could not save one or more marks.");
        }
        createdMarks = response.data.data.created || [];
      }

      if (activeClassIdRef.current === classId && changedCount > 0) {
        const updatedMarks = new Map(marks.map((mark) => [mark.id, mark]));
        for (const id of deletes) updatedMarks.delete(id);
        for (const update of updates) {
          const existingMark = updatedMarks.get(update.id);
          if (existingMark) {
            updatedMarks.set(update.id, { ...existingMark, score: update.score, recordedBy });
          }
        }
        for (const createdMark of createdMarks) {
          updatedMarks.set(String(createdMark._id || createdMark.id), {
            ...createdMark,
            id: String(createdMark._id || createdMark.id),
            studentId: String(createdMark.studentId),
            subjectId: String(createdMark.subjectId),
            classId: String(createdMark.classId),
            academicyear: createdMark.academicyear,
          });
        }
        setMarks([...updatedMarks.values()]);
      }

      if (
        activeSelectionKeyRef.current === targetSelectionKey &&
        scoreRevisionRef.current === savedRevision
      ) {
        try {
          const savedDrafts = JSON.parse(localStorage.getItem(MARKS_STORAGE_KEY) || "{}");
          delete savedDrafts[targetSelectionKey];
          delete savedDrafts[`${classId}_${subjectId}_${termSequence + 1}`];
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
    if (saveInProgressRef.current) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    void persistScoresRef.current(true);
  };

  const copyFromPrevious = () => {
    if (termSequence === 1) {
      toast.info("There is no previous term to copy from");
      return;
    }
    const previousFirstSequence = termSequence - 2;
    const nextScores: Record<string, string> = { ...scores };
    const nextSecondSequenceScores: Record<string, string> = { ...secondSequenceScores };
    let count = 0;
    for (const student of classStudents) {
      const previousFirstMark = marks.find(
        (m) =>
          m.studentId === student.id &&
          m.subjectId === subjectId &&
          m.sequence === formatSequence(previousFirstSequence)
      );
      const previousSecondMark = marks.find(
        (m) =>
          m.studentId === student.id &&
          m.subjectId === subjectId &&
          m.sequence === formatSequence(previousFirstSequence + 1)
      );
      if (previousFirstMark) {
        nextScores[student.id] = String(previousFirstMark.score);
        count += 1;
      }
      if (previousSecondMark) {
        nextSecondSequenceScores[student.id] = String(previousSecondMark.score);
        count++;
      }
    }
    scoreRevisionRef.current += 1;
    autoSaveFailedKeyRef.current = "";
    setScores(nextScores);
    setSecondSequenceScores(nextSecondSequenceScores);
    setHasUnsavedChanges(true);
    setAutoSaveStatus("idle");
    toast.success(`Copied ${count} marks from the previous term`);
  };

  const fillRandom = () => {
    const nextScores: Record<string, string> = { ...scores };
    const nextSecondSequenceScores: Record<string, string> = { ...secondSequenceScores };
    for (const student of classStudents) {
      nextScores[student.id] = (Math.round((7 + Math.random() * 12) * 100) / 100).toString();
      nextSecondSequenceScores[student.id] = (Math.round((7 + Math.random() * 12) * 100) / 100).toString();
    }
    scoreRevisionRef.current += 1;
    autoSaveFailedKeyRef.current = "";
    setScores(nextScores);
    setSecondSequenceScores(nextSecondSequenceScores);
    setHasUnsavedChanges(true);
    setAutoSaveStatus("idle");
    toast.success("Filled draft marks");
  };

  const downloadMarksheet = async () => {
    if (!classId || !subjectId || classDataLoading || !loadedClassId) {
      toast.error("Wait for the selected class marks to finish loading.");
      return;
    }

    const selectedClass = classes.find((schoolClass) => schoolClass.id === classId);
    const selectedSubject = allowedSubjects.find((item) => item.id === subjectId);
    if (!selectedClass || !selectedSubject) {
      toast.error("Select a valid class and subject before downloading.");
      return;
    }

    setGeneratingMarksheet(true);
    try {
      const teacherName = teacher?.name || user?.name || "—";
      const teacherQualification = teacher?.qualification || "";
      const teacherPhone = teacher?.phone || "";
      const termName = termSequence === 1
        ? "First Term"
        : termSequence === 3
          ? "Second Term"
          : "Third Term";
      const sequenceLabels = [formatSequence(termSequence), formatSequence(termSequence + 1)];
      const allClassStudents = students
        .filter((student) => student.classId === classId)
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
      const escapeHtml = (value: unknown) => String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
      const rowsPerPage = 28;
      const totalPages = Math.max(1, Math.ceil(allClassStudents.length / rowsPerPage));
      const pageWidth = 800;
      const pageHeight = 1131;
      const green = "#15803D";
      const greenDark = "#14532D";
      const gold = "#d2ad4b";
      const { default: html2canvas } = await import("html2canvas-pro");

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

      for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
        const pageStudents = allClassStudents.slice(pageIndex * rowsPerPage, (pageIndex + 1) * rowsPerPage);
        const rows = Array.from({ length: rowsPerPage }, (_, slot) => {
          const student = pageStudents[slot];
          if (!student) {
            return `<tr><td style="height:26px;border:1px solid ${greenDark};"></td><td style="border:1px solid ${greenDark};"></td><td style="border:1px solid ${greenDark};"></td><td style="border:1px solid ${greenDark};"></td><td style="border:1px solid ${greenDark};"></td><td style="border:1px solid ${greenDark};"></td></tr>`;
          }
          const index = pageIndex * rowsPerPage + slot + 1;
          const firstMark = scores[student.id] ?? "";
          const secondMark = secondSequenceScores[student.id] ?? "";
          const sex = /^m/i.test(student.gender) ? "M" : /^f/i.test(student.gender) ? "F" : "";
          return `
            <tr style="background:${slot % 2 === 1 ? "#F6FBF7" : "#ffffff"};">
              <td style="height:26px;border:1px solid ${greenDark};padding:0 6px;text-align:center;font-weight:700;font-size:10px;">${index}</td>
              <td style="border:1px solid ${greenDark};padding:0 6px;font-family:monospace;font-size:9.5px;">${escapeHtml(student.matricule || student.admissionNumber || "")}</td>
              <td style="border:1px solid ${greenDark};padding:0 6px;font-weight:700;font-size:10.5px;">${escapeHtml(student.fullName)}</td>
              <td style="border:1px solid ${greenDark};padding:0 6px;text-align:center;font-size:10.5px;">${sex}</td>
              <td style="border:1px solid ${greenDark};padding:0 6px;text-align:center;font-weight:700;font-size:11px;">${escapeHtml(firstMark)}</td>
              <td style="border:1px solid ${greenDark};padding:0 6px;text-align:center;font-weight:700;font-size:11px;">${escapeHtml(secondMark)}</td>
            </tr>`;
        }).join("");

        const container = document.createElement("div");
        container.style.cssText = `position:fixed;left:-9999px;top:0;width:${pageWidth}px;height:${pageHeight}px;overflow:hidden;background:#fff;z-index:-1;`;
        container.innerHTML = `
          <div style="box-sizing:border-box;width:${pageWidth}px;height:${pageHeight}px;display:flex;flex-direction:column;overflow:hidden;font-family:'Segoe UI',Arial,sans-serif;color:#14352A;background:#fff;border:1px solid #BFE0CA;border-top:8px solid ${green};">
            <div style="display:grid;grid-template-columns:1fr auto 1fr;gap:12px;align-items:center;padding:12px 16px;border-bottom:3px solid ${gold};font-size:8.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;">
              <div style="text-align:left;line-height:1.5;color:${green};">
                République du Cameroun<br/>
                <span style="font-weight:600;font-style:italic;text-transform:none;color:#6b756d;">Paix — Travail — Patrie</span><br/>
                Ministère des Enseignements Secondaires
              </div>
              <div style="display:flex;flex-direction:column;align-items:center;gap:3px;max-width:250px;">
                <img src="/manfess-school-crest.png" alt="MANFESS school crest" style="width:46px;height:46px;object-fit:contain;border:2px solid ${gold};border-radius:50%;background:#fff;" />
                <div style="font-size:10.5px;font-weight:900;color:${green};text-transform:none;text-align:center;line-height:1.25;">MANDUM FAVOURED EVENING SECONDARY SCHOOL (MANFESS)</div>
              </div>
              <div style="text-align:right;line-height:1.5;color:${green};">
                Republic of Cameroon<br/>
                <span style="font-weight:600;font-style:italic;text-transform:none;color:#6b756d;">Peace — Work — Fatherland</span><br/>
                Ministry of Secondary Education
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;margin:12px 16px 8px;padding:8px 14px;background:#E8F5EC;border-left:5px solid ${green};">
              <div style="font-size:16px;font-weight:800;color:${green};text-transform:uppercase;">Teacher Marksheet · ${escapeHtml(termName)}</div>
              <div style="text-align:right;font-size:9.5px;font-weight:700;color:#52665a;">ACADEMIC YEAR<br/><span style="font-size:12.5px;color:#183328;">${escapeHtml(selectedClass.acedemicYear || teacher?.acedemicYear || "—")}</span></div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px 18px;margin:0 16px 8px;font-size:10.5px;">
              <div><b style="color:#718076;">CLASS</b><br/><span style="font-weight:700;color:#183328;">${escapeHtml(selectedClass.className)}</span></div>
              <div><b style="color:#718076;">DEPARTMENT</b><br/><span style="font-weight:700;color:#183328;">${escapeHtml(selectedClass.department || "—")}</span></div>
              <div><b style="color:#718076;">SUBJECT</b><br/><span style="font-weight:700;color:#183328;">${escapeHtml(selectedSubject.name)}</span></div>
              <div><b style="color:#718076;">TERM TYPE</b><br/><span style="font-weight:700;color:#183328;">${escapeHtml(termName)}</span></div>
              <div><b style="color:#718076;">ENROLLED STUDENTS</b><br/><span style="font-weight:700;color:#183328;">${allClassStudents.length}</span></div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;margin:2px 16px 10px;">
              <div style="display:flex;align-items:flex-end;gap:6px;"><span style="font-size:9.5px;font-weight:700;color:${greenDark};white-space:nowrap;text-transform:uppercase;">Subject</span><span style="flex:1;border-bottom:1px dotted #333;height:14px;"></span></div>
              <div style="display:flex;align-items:flex-end;gap:6px;"><span style="font-size:9.5px;font-weight:700;color:${greenDark};white-space:nowrap;text-transform:uppercase;">Teacher</span><span style="flex:1;border-bottom:1px dotted #333;height:14px;"></span></div>
              <div style="display:flex;align-items:flex-end;gap:6px;"><span style="font-size:9.5px;font-weight:700;color:${greenDark};white-space:nowrap;text-transform:uppercase;">Date</span><span style="flex:1;border-bottom:1px dotted #333;height:14px;"></span></div>
            </div>

            <div style="margin:0 16px;">
              <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
                <colgroup>
                  <col style="width:6%;"/><col style="width:16%;"/><col style="width:38%;"/><col style="width:6%;"/><col style="width:17%;"/><col style="width:17%;"/>
                </colgroup>
                <thead>
                  <tr>
                    <th style="border:1px solid ${greenDark};padding:6px 4px;font-size:10px;font-weight:700;text-align:center;background:${green};color:#fff;">N°</th>
                    <th style="border:1px solid ${greenDark};padding:6px 4px;font-size:10px;font-weight:700;text-align:center;background:${green};color:#fff;">Matricule</th>
                    <th style="border:1px solid ${greenDark};padding:6px 4px;font-size:10px;font-weight:700;text-align:left;background:${green};color:#fff;">Full name</th>
                    <th style="border:1px solid ${greenDark};padding:6px 4px;font-size:10px;font-weight:700;text-align:center;background:${green};color:#fff;">Sex</th>
                    <th style="border:1px solid ${greenDark};padding:6px 4px;font-size:10px;font-weight:700;text-align:center;background:${green};color:#fff;">${escapeHtml(sequenceLabels[0])}<br/><span style="font-size:8.5px;font-weight:500;">/20</span></th>
                    <th style="border:1px solid ${greenDark};padding:6px 4px;font-size:10px;font-weight:700;text-align:center;background:${green};color:#fff;">${escapeHtml(sequenceLabels[1])}<br/><span style="font-size:8.5px;font-weight:500;">/20</span></th>
                  </tr>
                </thead>
                <tbody>${rows}</tbody>
              </table>
            </div>

            <div style="margin-top:auto;padding:0 16px 10px;">
              <div style="margin-bottom:7px;font-size:9.5px;color:#52665a;">
                <b>Teacher:</b> ${escapeHtml(teacherName)}${teacherQualification ? ` · ${escapeHtml(teacherQualification)}` : ""}${teacherPhone ? ` · ${escapeHtml(teacherPhone)}` : ""}
              </div>
              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px;text-align:center;font-size:10px;margin-bottom:8px;">
                <div><div style="height:22px;border-bottom:1px dashed #000;"></div><div style="margin-top:3px;font-weight:600;">Subject Teacher</div></div>
                <div><div style="height:22px;border-bottom:1px dashed #000;"></div><div style="margin-top:3px;font-weight:600;">Class Master</div></div>
                <div><div style="height:22px;border-bottom:1px dashed #000;"></div><div style="margin-top:3px;font-weight:600;">Principal</div></div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid ${greenDark};padding-top:5px;font-size:8.5px;font-weight:700;">
                <span>MANFESS · ${escapeHtml(selectedClass.className)} · Printed ${new Date().toLocaleDateString()}</span>
                <span>Page ${pageIndex + 1} / ${totalPages}</span>
              </div>
            </div>
          </div>`;
        document.body.appendChild(container);
        try {
          await new Promise((resolve) => setTimeout(resolve, 60));
          const canvas = await html2canvas(container, {
            scale: 2,
            useCORS: true,
            backgroundColor: "#ffffff",
            logging: false,
            width: pageWidth,
            height: pageHeight,
          });
          if (pageIndex > 0) doc.addPage();
          doc.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, 210, 297);
        } finally {
          document.body.removeChild(container);
        }
      }

      const safeClass = selectedClass.className.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
      const safeSubject = selectedSubject.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
      doc.save(`marksheet-${safeClass}-${safeSubject}-${termName.toLowerCase().replace(/\s+/g, "-")}.pdf`);
      toast.success(`${termName} marksheet downloaded.`);
    } catch (error) {
      console.error("Error generating teacher marksheet:", error);
      toast.error("Could not generate the marksheet PDF.");
    } finally {
      setGeneratingMarksheet(false);
    }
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
                ? "Saving marks"
                : autoSaveStatus === "error"
                  ? "Marks could not be saved"
                  : autoSaveStatus === "saved"
                    ? "Marks saved successfully"
                    : "Unsaved mark changes"}
            </p>
            <p className="mt-0.5 text-xs leading-5 sm:text-sm">
              {saving
                ? "You can keep entering marks while this save finishes."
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
              className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-stone-50 sm:flex-none sm:gap-2 sm:px-4 sm:py-2.5 sm:text-sm"
            >
              <Copy className="size-3.5 sm:size-4" /> <span className="hidden xs:inline">Copy prev.</span>
            </button>
            {!isTeacher && (
              <button
                onClick={fillRandom}
                className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-stone-50 sm:flex-none sm:gap-2 sm:px-4 sm:py-2.5 sm:text-sm"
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
            <button
              type="button"
              onClick={downloadMarksheet}
              disabled={!classId || !subjectId || classDataLoading || !loadedClassId || generatingMarksheet}
              className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-brand/30 bg-white px-3 py-2 text-xs font-semibold text-brand hover:bg-brand/5 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:gap-2 sm:px-4 sm:py-2.5 sm:text-sm"
            >
              {generatingMarksheet
                ? <Loader2 className="size-3.5 animate-spin sm:size-4" />
                : <Download className="size-3.5 sm:size-4" />}
              <span>{generatingMarksheet ? "Preparing..." : "Download PDF"}</span>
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
          label="Term"
          value={String(termSequence)}
          onChange={(v) => setTermSequence(Number(v))}
          disabled={isSaveInProgress}
          options={[
            { value: "1", label: "First Term · Sequences 1 & 2" },
            { value: "3", label: "Second Term · Sequences 3 & 4" },
            { value: "5", label: "Third Term · Sequences 5 & 6" },
          ]}
        />
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-black/40" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search students by name, parent, or admission number..."
          className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-10 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
        />
        {searchTerm && (
          <button
            onClick={() => setSearchTerm("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-black/40 hover:text-black/70"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {/* Stats - responsive grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        <Stat
          label={`Submitted · Seq. ${termSequence} / ${termSequence + 1}`}
          value={`${firstSequenceSubmitted}/${classStudents.length} · ${secondSequenceSubmitted}/${classStudents.length}`}
        />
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

        <div>
          <table className="w-full table-fixed text-xs sm:text-sm">
            <thead className="bg-stone-50 text-left text-[10px] uppercase tracking-widest text-black/50 font-bold">
              <tr>
                <th className="hidden px-2 py-2 sm:table-cell sm:w-[6%] sm:px-5 sm:py-3">#</th>
                <th className="w-[46%] px-1 py-2 sm:w-[38%] sm:px-5 sm:py-3">Student</th>
                <th className="w-[27%] px-1 py-2 text-center sm:w-[28%] sm:px-5 sm:py-3">
                  <span className="sm:hidden">Seq {termSequence}</span>
                  <span className="hidden sm:inline">{formatSequence(termSequence).replace(" seq", " Sequence")}</span>
                </th>
                <th className="w-[27%] px-1 py-2 text-center sm:w-[28%] sm:px-5 sm:py-3">
                  <span className="sm:hidden">Seq {termSequence + 1}</span>
                  <span className="hidden sm:inline">{formatSequence(termSequence + 1).replace(" seq", " Sequence")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {classStudents.map((student, i) => {
                const firstSequenceScore = scores[student.id] ?? "";
                const secondSequenceScore = secondSequenceScores[student.id] ?? "";
                return (
                  <tr key={student.id} className="hover:bg-stone-50">
                    <td className="hidden px-2 py-2 font-mono text-xs text-black/40 sm:table-cell sm:px-5">{i + 1}</td>
                    <td className="whitespace-normal break-words px-1 py-2 font-semibold text-xs leading-tight sm:px-5 sm:text-sm">
                      {student.fullName}
                    </td>
                    <td className="px-1 py-2 text-center sm:px-5">
                      <input
                        ref={(el) => {
                          if (el) inputsRef.current[i * 2] = el;
                        }}
                        aria-label={`${student.fullName}, Sequence ${termSequence}`}
                        value={firstSequenceScore}
                        onChange={(e) => updateScore(student.id, termSequence, e.target.value)}
                        onKeyDown={(e) => handleKeyDown(e, i * 2)}
                        onFocus={(e) => e.currentTarget.select()}
                        type="number"
                        step="0.25"
                        min={0}
                        max={20}
                        className="w-full max-w-16 rounded-lg border border-stone-200 bg-stone-50 px-1 py-1 text-center font-display text-xs font-bold focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/30 sm:max-w-24 sm:px-3 sm:py-1.5 sm:text-sm"
                        placeholder="—"
                      />
                    </td>
                    <td className="px-1 py-2 text-center sm:px-5">
                      <input
                        ref={(el) => {
                          if (el) inputsRef.current[i * 2 + 1] = el;
                        }}
                        aria-label={`${student.fullName}, Sequence ${termSequence + 1}`}
                        value={secondSequenceScore}
                        onChange={(e) => updateScore(student.id, termSequence + 1, e.target.value)}
                        onKeyDown={(e) => handleKeyDown(e, i * 2 + 1)}
                        onFocus={(e) => e.currentTarget.select()}
                        type="number"
                        step="0.25"
                        min={0}
                        max={20}
                        className="w-full max-w-16 rounded-lg border border-stone-200 bg-stone-50 px-1 py-1 text-center font-display text-xs font-bold focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/30 sm:max-w-24 sm:px-3 sm:py-1.5 sm:text-sm"
                        placeholder="—"
                      />
                    </td>
                  </tr>
                );
              })}
              {classStudents.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-center py-8 sm:py-12 text-black/40 text-xs sm:text-sm">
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