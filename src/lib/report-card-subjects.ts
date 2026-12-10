interface ClassAssignedSubject {
  id: string;
  name?: string;
  code?: string;
  classIds?: string[];
  teacherIds?: (string | { id?: string; _id?: string })[];
  classTeacherAssignments?: {
    classId: string;
    teacherIds: (string | { id?: string; _id?: string })[];
  }[];
  teacherId?: string | { id?: string; _id?: string };
  teacherName?: string;
  teacher?: { name?: string; fullName?: string };
}

interface ReportCardTeacher {
  id?: string;
  _id?: string;
  name?: string;
  fullName?: string;
  teacherName?: string;
}

function getId(value: string | { id?: string; _id?: string } | undefined): string {
  return typeof value === "string" ? value : String(value?._id || value?.id || "");
}

export function getClassSubjectTeacherNames<T extends ClassAssignedSubject>(
  subject: T,
  classId: string,
  teachers: ReportCardTeacher[],
): string {
  const hasClassAssignments = Array.isArray(subject.classTeacherAssignments) &&
    subject.classTeacherAssignments.length > 0;
  const classAssignment = subject.classTeacherAssignments?.find(
    (assignment) => String(assignment.classId) === classId,
  );
  const assignedTeacherIds = hasClassAssignments
    ? classAssignment?.teacherIds || []
    : subject.teacherIds || [];
  const teachersById = new Map(
    teachers.map((teacher) => [getId(teacher), teacher.name || teacher.fullName || teacher.teacherName || ""]),
  );
  const assignedNames = [...new Set(assignedTeacherIds
    .map((teacherId) => teachersById.get(getId(teacherId)))
    .filter((name): name is string => Boolean(name)))];

  if (assignedNames.length) return assignedNames.join(", ");
  if (hasClassAssignments) return "—";

  const legacyTeacherName = subject.teacherId
    ? teachersById.get(getId(subject.teacherId))
    : "";
  return legacyTeacherName || subject.teacherName || subject.teacher?.fullName || subject.teacher?.name || "—";
}

export function getClassReportSubjects<T extends ClassAssignedSubject>(
  subjects: T[],
  classId: string,
): (T & { reportSubjectIds: string[] })[] {
  const groups: {
    subject: T;
    ids: Set<string>;
    identity: string;
  }[] = [];
  const identityFor = (subject: T) =>
    (subject.code || subject.name || subject.id).trim().toLocaleLowerCase();

  subjects
    .filter((subject) =>
      (subject.classIds || []).some((assignedClassId) => String(assignedClassId) === classId)
    )
    .forEach((subject) => {
      const identity = identityFor(subject);
      const group = groups.find((candidate) => candidate.identity === identity);
      if (group) {
        group.ids.add(String(subject.id));
      } else {
        groups.push({
          subject,
          ids: new Set([String(subject.id)]),
          identity,
        });
      }
    });

  groups.forEach((group) => {
    subjects
      .filter((subject) => identityFor(subject) === group.identity)
      .forEach((subject) => group.ids.add(String(subject.id)));
  });

  return groups.map(({ subject, ids }) => ({
    ...subject,
    reportSubjectIds: [...ids],
  }));
}
