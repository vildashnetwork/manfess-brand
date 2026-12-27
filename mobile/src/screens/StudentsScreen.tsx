import type { User } from "../types";
import { DirectoryView } from "./DirectoryView";

export function StudentsScreen({ user }: { user: User }) {
  return <DirectoryView kind="students" user={user} />;
}
