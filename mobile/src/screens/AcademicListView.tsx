import { useEffect, useState } from "react";
import { Alert, Text } from "react-native";
import { apiPatch } from "../api";
import { ActionButton, ChoiceChips, EmptyState, ErrorBanner, InfoCard, Loading, PageShell, RecordRow, SearchInput, asRecords, entityName, errorMessage, itemId, recordId, styles, useRecords, type RecordItem } from "./PortalUi";

export function AcademicListView({ page }: { page: "class-lists" | "report-cards" | "promotion" }) {
  const classes = useRecords("/classes");
  const [classId, setClassId] = useState("");
  const [targetClassId, setTargetClassId] = useState("");
  const [query, setQuery] = useState("");
  const classStudents = useRecords(classId ? `/students/class/${encodeURIComponent(classId)}` : "/students");
  const marks = useRecords(classId && page === "report-cards" ? `/marks/class/${encodeURIComponent(classId)}` : "/marks");
  useEffect(() => {
    if (!classId && classes.items.length) setClassId(recordId(classes.items[0]));
  }, [classId, classes.items]);
  useEffect(() => {
    if (!targetClassId && classes.items.length > 1) {
      const next = classes.items.find((item) => recordId(item) !== classId);
      if (next) setTargetClassId(recordId(next));
    }
  }, [targetClassId, classId, classes.items]);
  const title = page === "report-cards" ? "Report Cards" : page === "promotion" ? "Student Promotion" : "Class Lists";
  const filtered = classStudents.items.filter((student) =>
    entityName(student).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const averageFor = (student: RecordItem) => {
    const studentMarks = marks.items.filter((mark) => itemId(mark.studentId) === recordId(student));
    const values = studentMarks.map((mark) => Number(mark.average ?? mark.marksObtained ?? mark.score)).filter(Number.isFinite);
    return values.length ? (values.reduce((total, value) => total + value, 0) / values.length).toFixed(1) : "—";
  };
  const promote = (student: RecordItem) => {
    if (!targetClassId) {
      Alert.alert("Choose a destination", "Select the class students should be moved into.");
      return;
    }
    Alert.alert("Promote student", `Move ${entityName(student)} to the selected class?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Promote",
        onPress: () => {
          void apiPatch(`/students/${recordId(student)}/update-class`, { classId: targetClassId })
            .then(classStudents.refresh)
            .catch((error: unknown) => Alert.alert("Promotion failed", errorMessage(error)));
        },
      },
    ]);
  };
  return (
    <PageShell title={title} subtitle={page === "report-cards" ? "Review sequence performance by class." : page === "promotion" ? "Move students to their next class." : "Browse students enrolled in each class."}>
      <ChoiceChips label="SOURCE CLASS" items={classes.items} selected={classId} onSelect={setClassId} />
      {page === "promotion" && <ChoiceChips label="PROMOTE TO" items={classes.items.filter((item) => recordId(item) !== classId)} selected={targetClassId} onSelect={setTargetClassId} />}
      <SearchInput value={query} onChangeText={setQuery} placeholder="Search this class…" />
      <ErrorBanner message={classes.error || classStudents.error || (page === "report-cards" ? marks.error : "")} onRetry={() => { classes.refresh(); classStudents.refresh(); marks.refresh(); }} />
      {classStudents.loading || (page === "report-cards" && marks.loading) ? <Loading /> : filtered.length ? (
        <InfoCard style={styles.listCard}>
          {filtered.map((student, index) => (
            <RecordRow
              key={recordId(student) || index}
              item={student}
              subtitle={`${String(student.admissionNumber ?? student.matricule ?? "No admission number")} · ${String(student.department ?? "")}`}
              details={page === "report-cards" ? `Marks average: ${averageFor(student)}/20 · Fees due: ${Number(student.feesDue ?? 0).toLocaleString()} XAF` : `Parent: ${String(student.parentName ?? "—")} · ${String(student.parentPhone ?? "")}`}
              actions={page === "promotion" ? <ActionButton title="Move" quiet onPress={() => promote(student)} /> : undefined}
            />
          ))}
        </InfoCard>
      ) : <EmptyState label="No students found in this class." />}
    </PageShell>
  );
}
