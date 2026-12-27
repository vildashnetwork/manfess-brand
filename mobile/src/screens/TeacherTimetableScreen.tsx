import type { User } from "../types";
import { TimetableView } from "./TimetableView";

export function TeacherTimetableScreen({ user }: { user: User }) {
  return <TimetableView user={user} teacherOnly />;
}
