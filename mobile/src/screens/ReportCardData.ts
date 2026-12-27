import { itemId, recordId, type RecordItem } from "./PortalUi";

export interface ReportTerm {
  id: "first" | "second" | "third" | "annual";
  label: string;
  sequences: string[];
  displayColumns: string[];
}

export const REPORT_TERMS: ReportTerm[] = [
  { id: "first", label: "First Term", sequences: ["1st seq", "2nd seq"], displayColumns: ["1st", "2nd"] },
  { id: "second", label: "Second Term", sequences: ["3rd seq", "4th seq"], displayColumns: ["3rd", "4th"] },
  { id: "third", label: "Third Term", sequences: ["1st seq", "2nd seq", "3rd seq", "4th seq", "5th seq", "6th seq"], displayColumns: ["1st Term", "2nd Term", "3rd Term"] },
  { id: "annual", label: "Annual", sequences: ["1st seq", "2nd seq", "3rd seq", "4th seq", "5th seq", "6th seq"], displayColumns: ["1st", "2nd", "3rd", "4th", "5th", "6th"] },
];

export interface ReportSubjectScore {
  subjectId: string;
  name: string;
  code: string;
  coefficient: number;
  sequenceScores: Record<string, number | null>;
  average: number;
  weightedTotal: number;
  classAverage: number;
  grade: string;
  remark: string;
  teacher: string;
}

export interface StudentReport {
  student: RecordItem;
  attendance: RecordItem;
  subjectScores: ReportSubjectScore[];
  overallAverage: number;
  totalWeighted: number;
  totalCoefficient: number;
  rank: number;
  status: "Promoted" | "Repeat";
}

function reportSubjects(subjects: RecordItem[], classId: string) {
  const groups: { subject: RecordItem; ids: Set<string>; identity: string }[] = [];
  const identityFor = (subject: RecordItem) =>
    String(subject.code || subject.name || recordId(subject)).trim().toLocaleLowerCase();

  subjects
    .filter((subject) =>
      Array.isArray(subject.classIds) && subject.classIds.some((id) => itemId(id) === classId),
    )
    .forEach((subject) => {
      const identity = identityFor(subject);
      const group = groups.find((candidate) => candidate.identity === identity);
      if (group) group.ids.add(recordId(subject));
      else groups.push({ subject, ids: new Set([recordId(subject)]), identity });
    });

  groups.forEach((group) => {
    subjects
      .filter((subject) => identityFor(subject) === group.identity)
      .forEach((subject) => group.ids.add(recordId(subject)));
  });

  return groups.map(({ subject, ids }) => ({
    subject,
    reportSubjectIds: [...ids],
  }));
}

function teacherNames(subject: RecordItem, classId: string, teachers: RecordItem[]): string {
  const assignments = Array.isArray(subject.classTeacherAssignments)
    ? subject.classTeacherAssignments.filter((value): value is RecordItem => Boolean(value) && typeof value === "object")
    : [];
  const hasClassAssignments = assignments.length > 0;
  const classAssignment = assignments.find((assignment) => itemId(assignment.classId) === classId);
  const assignedIds = hasClassAssignments
    ? Array.isArray(classAssignment?.teacherIds) ? classAssignment.teacherIds : []
    : Array.isArray(subject.teacherIds) ? subject.teacherIds : [];
  const names = [...new Set(assignedIds.map((id) => {
    const teacher = teachers.find((entry) => recordId(entry) === itemId(id));
    return String(teacher?.name ?? teacher?.fullName ?? teacher?.teacherName ?? "");
  }).filter(Boolean))];
  if (names.length) return names.join(", ");
  if (hasClassAssignments) return "—";
  const legacyId = itemId(subject.teacherId);
  const legacyTeacher = teachers.find((teacher) => recordId(teacher) === legacyId);
  return String(legacyTeacher?.name ?? subject.teacherName ?? "—");
}

function gradeFor(score: number): { grade: string; remark: string } {
  if (score >= 18) return { grade: "A", remark: "Excellent" };
  if (score >= 16) return { grade: "B", remark: "Very Good" };
  if (score >= 14) return { grade: "C", remark: "Good" };
  if (score >= 12) return { grade: "D", remark: "Fair" };
  if (score >= 10) return { grade: "E", remark: "Average" };
  return { grade: "F", remark: "Poor" };
}

function rankWithTies(values: { id: string; average: number }[]): Record<string, number> {
  const sorted = [...values].sort((first, second) => second.average - first.average);
  const ranks: Record<string, number> = {};
  let previousAverage = Number.POSITIVE_INFINITY;
  let previousRank = 0;
  sorted.forEach((entry, index) => {
    if (entry.average < previousAverage) {
      previousAverage = entry.average;
      previousRank = index + 1;
    }
    ranks[entry.id] = previousRank;
  });
  return ranks;
}

export function buildStudentReports({
  classId,
  students,
  subjects,
  marks,
  teachers,
  attendanceByStudent,
  term,
}: {
  classId: string;
  students: RecordItem[];
  subjects: RecordItem[];
  marks: RecordItem[];
  teachers: RecordItem[];
  attendanceByStudent: Record<string, RecordItem>;
  term: ReportTerm;
}): StudentReport[] {
  const classStudents = students.filter((student) => itemId(student.classId) === classId);
  const classStudentIds = new Set(classStudents.map(recordId));
  const subjectsForClass = reportSubjects(subjects, classId);
  const isThirdTerm = term.id === "third";
  const data = classStudents.map((student) => {
    const studentId = recordId(student);
    let totalWeighted = 0;
    let totalCoefficient = 0;
    const subjectScores: ReportSubjectScore[] = subjectsForClass.map(({ subject, reportSubjectIds }) => {
      const subjectMarks = marks.filter((mark) =>
        itemId(mark.studentId) === studentId &&
        reportSubjectIds.includes(itemId(mark.subjectId)) &&
        term.sequences.includes(String(mark.sequence ?? "")),
      );
      const sequenceScores: Record<string, number | null> = {};
      for (const sequence of term.sequences) {
        const mark = subjectMarks.find((entry) => String(entry.sequence ?? "") === sequence);
        sequenceScores[sequence] = mark ? Number(mark.score) : null;
      }

      let average = 0;
      if (isThirdTerm) {
        const termAverages: number[] = [];
        for (let index = 0; index < term.sequences.length; index += 2) {
          const scores = term.sequences.slice(index, index + 2)
            .map((sequence) => sequenceScores[sequence])
            .filter((score): score is number => score !== null && score !== undefined);
          termAverages.push(scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0);
        }
        term.displayColumns.forEach((column, index) => {
          sequenceScores[column] = termAverages[index] ?? null;
        });
        const completedTerms = termAverages.filter((score) => score > 0);
        average = completedTerms.length
          ? completedTerms.reduce((sum, score) => sum + score, 0) / completedTerms.length
          : 0;
      } else {
        const scores = subjectMarks.map((mark) => Number(mark.score)).filter(Number.isFinite);
        average = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0;
      }

      const classMarks = marks.filter((mark) =>
        reportSubjectIds.includes(itemId(mark.subjectId)) &&
        classStudentIds.has(itemId(mark.studentId)) &&
        term.sequences.includes(String(mark.sequence ?? "")),
      );
      const coefficient = Number(subject.coefficient) || 0;
      const grade = average > 0 ? gradeFor(average) : { grade: "-", remark: "-" };
      if (average > 0) {
        totalWeighted += average * coefficient;
        totalCoefficient += coefficient;
      }
      return {
        subjectId: recordId(subject),
        name: String(subject.name ?? "Subject"),
        code: String(subject.code ?? ""),
        coefficient,
        sequenceScores,
        average,
        weightedTotal: average * coefficient,
        classAverage: classMarks.length
          ? classMarks.reduce((sum, mark) => sum + Number(mark.score || 0), 0) / classMarks.length
          : 0,
        grade: grade.grade,
        remark: grade.remark,
        teacher: teacherNames(subject, classId, teachers),
      };
    });
    return {
      student,
      attendance: attendanceByStudent[studentId] ?? {
        present: 0,
        absent: 0,
        late: 0,
        excused: 0,
        schoolDays: 0,
        sessions: 0,
        attendanceRate: 0,
      },
      subjectScores,
      overallAverage: totalCoefficient ? totalWeighted / totalCoefficient : 0,
      totalWeighted,
      totalCoefficient,
    };
  });

  const ranks = rankWithTies(data.map((entry) => ({
    id: recordId(entry.student),
    average: entry.overallAverage,
  })));
  return data
    .map((entry) => ({
      ...entry,
      rank: ranks[recordId(entry.student)] ?? 0,
      status: (entry.overallAverage >= 10 ? "Promoted" : "Repeat") as StudentReport["status"],
    }))
    .sort((first, second) =>
      first.rank - second.rank ||
      String(first.student.fullName ?? "").localeCompare(String(second.student.fullName ?? "")),
    );
}
