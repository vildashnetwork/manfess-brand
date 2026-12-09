interface ClassAssignedSubject {
  id: string;
  name?: string;
  code?: string;
  classIds?: string[];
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
