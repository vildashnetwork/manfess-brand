import type { User } from "../types";
import { TimetableView } from "./TimetableView";

export function SchoolTimetableScreen({ user }: { user: User }) {
  return <TimetableView user={user} />;
}
