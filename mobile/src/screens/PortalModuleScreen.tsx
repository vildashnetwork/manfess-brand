import type { PageId } from "./PortalScreen";
import type { User } from "../types";
import { ClassListsScreen } from "./ClassListsScreen";
import { ClassesScreen } from "./ClassesScreen";
import { CashFlowScreen } from "./CashFlowScreen";
import { DashboardScreen } from "./DashboardScreen";
import { FeesScreen } from "./FeesScreen";
import { GalleryScreen } from "./GalleryScreen";
import { PayrollScreen } from "./PayrollScreen";
import { PromotionScreen } from "./PromotionScreen";
import { ReportCardsScreen } from "./ReportCardsScreen";
import { SchoolTimetableScreen } from "./SchoolTimetableScreen";
import { SettingsScreen } from "./SettingsScreen";
import { StudentAttendanceScreen } from "./StudentAttendanceScreen";
import { StudentIdCardsScreen } from "./StudentIdCardsScreen";
import { StudentsScreen } from "./StudentsScreen";
import { TeacherAttendanceScreen } from "./TeacherAttendanceScreen";
import { TeachersScreen } from "./TeachersScreen";
import { TeacherTimetableScreen } from "./TeacherTimetableScreen";
import { EmptyState, PageShell } from "./PortalUi";

export function PortalModuleScreen({
  page,
  user,
  onNavigate,
}: {
  page: PageId;
  user: User;
  onNavigate: (page: PageId) => void;
}) {
  if (page === "dashboard") return <DashboardScreen user={user} onNavigate={onNavigate} />;
  if (page === "students") return <StudentsScreen user={user} />;
  if (page === "student-id-cards") return <StudentIdCardsScreen user={user} />;
  if (page === "teachers") return <TeachersScreen user={user} />;
  if (page === "classes") return <ClassesScreen user={user} />;
  if (page === "student-attendance") return <StudentAttendanceScreen />;
  if (page === "timetable") return <SchoolTimetableScreen user={user} />;
  if (page === "teacher-timetable") return <TeacherTimetableScreen user={user} />;
  if (page === "fees") return <FeesScreen user={user} />;
  if (page === "gallery") return <GalleryScreen user={user} />;
  if (page === "cash-flow") {
    if (user.role !== "bursar") {
      return (
        <PageShell
          title="Bursar access only"
          subtitle="This page is available to the bursar account."
        >
          <EmptyState label="Sign in with the bursar account to open the school cash book." />
        </PageShell>
      );
    }
    return <CashFlowScreen user={user} />;
  }
  if (page === "teacher-salaries") return <PayrollScreen />;
  if (page === "teacher-attendance") return <TeacherAttendanceScreen user={user} />;
  if (page === "class-lists") return <ClassListsScreen />;
  if (page === "report-cards") return <ReportCardsScreen />;
  if (page === "promotion") return <PromotionScreen />;
  if (page === "settings") return <SettingsScreen user={user} />;
  return (
    <PageShell title="Mark Entry" subtitle="Open mark entry from the portal navigation.">
      <EmptyState label="Choose Mark Entry from the navigation menu to continue." />
    </PageShell>
  );
}
