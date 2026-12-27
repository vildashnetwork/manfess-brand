import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { MarkEntryScreen } from "./MarkEntryScreen";
import { PortalModuleScreen } from "./PortalModuleScreen";
import { SchoolLogo } from "../components/SchoolLogo";
import type { Role, User } from "../types";

export type PageId =
  | "dashboard"
  | "students"
  | "student-id-cards"
  | "teachers"
  | "classes"
  | "mark-entry"
  | "student-attendance"
  | "teacher-timetable"
  | "teacher-attendance"
  | "report-cards"
  | "class-lists"
  | "promotion"
  | "fees"
  | "cash-flow"
  | "gallery"
  | "teacher-salaries"
  | "timetable"
  | "settings";

interface NavigationItem {
  id: PageId;
  label: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  roles: Role[];
}

const EVERYONE: Role[] = ["super_admin", "admin", "teacher", "bursar", "parent"];
const NAVIGATION: NavigationItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    icon: "view-dashboard-outline",
    roles: ["super_admin", "admin", "bursar", "parent"],
  },
  {
    id: "students",
    label: "Students",
    icon: "account-group-outline",
    roles: ["super_admin", "admin", "bursar"],
  },
  {
    id: "student-id-cards",
    label: "ID Cards",
    icon: "card-account-details-outline",
    roles: ["super_admin", "admin"],
  },
  { id: "teachers", label: "Teachers", icon: "human-male-board", roles: ["super_admin", "admin"] },
  {
    id: "classes",
    label: "Classes & Subjects",
    icon: "book-open-page-variant-outline",
    roles: ["super_admin", "admin"],
  },
  {
    id: "mark-entry",
    label: "Mark Entry",
    icon: "clipboard-edit-outline",
    roles: ["super_admin", "admin", "teacher"],
  },
  {
    id: "student-attendance",
    label: "Student Attendance",
    icon: "calendar-check-outline",
    roles: ["super_admin", "admin", "teacher"],
  },
  {
    id: "teacher-timetable",
    label: "Teacher Timetable",
    icon: "calendar-clock-outline",
    roles: ["teacher"],
  },
  {
    id: "teacher-attendance",
    label: "Teacher Attendance",
    icon: "account-check-outline",
    roles: ["super_admin", "admin"],
  },
  {
    id: "report-cards",
    label: "Report Cards",
    icon: "file-document-outline",
    roles: ["super_admin", "admin"],
  },
  {
    id: "class-lists",
    label: "Class Lists",
    icon: "format-list-bulleted",
    roles: ["super_admin", "admin", "bursar"],
  },
  {
    id: "promotion",
    label: "Promotion",
    icon: "arrow-up-bold-circle-outline",
    roles: ["super_admin", "admin"],
  },
  {
    id: "fees",
    label: "Fees & Finance",
    icon: "wallet-outline",
    roles: ["super_admin", "admin", "bursar"],
  },
  { id: "cash-flow", label: "Expenses & Cash Flow", icon: "cash-register", roles: ["bursar"] },
  { id: "gallery", label: "MANFESS Gallery", icon: "image-multiple-outline", roles: EVERYONE },
  {
    id: "teacher-salaries",
    label: "Teacher Salaries",
    icon: "cash-multiple",
    roles: ["super_admin", "admin", "bursar"],
  },
  {
    id: "timetable",
    label: "Timetable",
    icon: "calendar-month-outline",
    roles: ["super_admin", "admin"],
  },
  {
    id: "settings",
    label: "School Settings",
    icon: "cog-outline",
    roles: ["super_admin", "admin"],
  },
];

export function PortalScreen({ user, onSignOut }: { user: User; onSignOut: () => Promise<void> }) {
  const [page, setPage] = useState<PageId>(user.role === "bursar" ? "cash-flow" : "dashboard");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const items = useMemo(
    () => NAVIGATION.filter((item) => item.roles.includes(user.role)),
    [user.role],
  );
  const current = items.find((item) => item.id === page) ?? items[0];

  const signOut = async () => {
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  if (!current) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>No portal pages are available for this account.</Text>
      </View>
    );
  }

  if (page === "mark-entry") {
    return <MarkEntryScreen user={user} onBack={() => setPage("dashboard")} onSignOut={signOut} />;
  }

  return (
    <View style={styles.screen}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityLabel="Open portal navigation"
          accessibilityRole="button"
          onPress={() => setDrawerOpen(true)}
          style={styles.menuButton}
        >
          <MaterialCommunityIcons name="menu" size={23} color={COLORS.ink} />
        </Pressable>
        <SchoolLogo size={40} />
        <View style={styles.brandCopy}>
          <Text style={styles.brandName}>MANFESS</Text>
          <Text style={styles.brandSubtitle}>EVENING SCHOOL · {current.label.toUpperCase()}</Text>
        </View>
        <Pressable
          accessibilityLabel="Sign out"
          accessibilityRole="button"
          disabled={signingOut}
          onPress={() => void signOut()}
          style={styles.signOutButton}
        >
          {signingOut ? (
            <ActivityIndicator color={COLORS.green} size="small" />
          ) : (
            <MaterialCommunityIcons name="logout" size={20} color="#555650" />
          )}
        </Pressable>
      </View>
      <PortalModuleScreen page={page} user={user} onNavigate={setPage} />
      <Modal
        animationType="fade"
        onRequestClose={() => setDrawerOpen(false)}
        transparent
        visible={drawerOpen}
      >
        <View style={styles.drawerRoot}>
          <Pressable
            accessibilityLabel="Close navigation"
            onPress={() => setDrawerOpen(false)}
            style={styles.drawerScrim}
          />
          <View style={styles.drawer}>
            <View style={styles.drawerHeader}>
              <View style={styles.drawerBrand}>
                <SchoolLogo size={48} />
                <View>
                  <Text style={styles.drawerSchool}>MANFESS</Text>
                  <Text style={styles.drawerSchoolSub}>EVENING SCHOOL</Text>
                </View>
              </View>
              <Pressable onPress={() => setDrawerOpen(false)} style={styles.closeButton}>
                <MaterialCommunityIcons name="close" size={21} color="#FFFFFF" />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.navList}>
              {items.map((item) => {
                const selected = item.id === page;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => {
                      setPage(item.id);
                      setDrawerOpen(false);
                    }}
                    style={[styles.navItem, selected && styles.navItemSelected]}
                  >
                    <MaterialCommunityIcons
                      name={item.icon}
                      size={19}
                      color={selected ? COLORS.green : "#FFFFFFA8"}
                    />
                    <Text style={[styles.navLabel, selected && styles.navLabelSelected]}>
                      {item.label}
                    </Text>
                    {selected && <View style={styles.activeDot} />}
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={styles.drawerFooter}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{user.name.trim().slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={styles.profileCopy}>
                <Text numberOfLines={1} style={styles.profileName}>
                  {user.name}
                </Text>
                <Text style={styles.profileRole}>{user.role.replace("_", " ").toUpperCase()}</Text>
              </View>
              <Pressable
                accessibilityLabel="Sign out"
                onPress={() => void signOut()}
                style={styles.footerSignOut}
              >
                <MaterialCommunityIcons name="logout" size={19} color="#FFFFFF9A" />
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const COLORS = {
  green: "#0F7A35",
  ink: "#121212",
  paper: "#F7F7F4",
  border: "#E8E8E3",
  white: "#FFFFFF",
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.paper },
  topBar: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 12,
    gap: 9,
  },
  menuButton: { width: 38, height: 40, alignItems: "center", justifyContent: "center" },
  brandCopy: { flex: 1, minWidth: 0 },
  brandName: { color: COLORS.ink, fontWeight: "900", fontSize: 12, letterSpacing: 0.2 },
  brandSubtitle: {
    color: "#777872",
    fontSize: 8,
    fontWeight: "700",
    letterSpacing: 0.75,
    marginTop: 2,
  },
  signOutButton: { width: 38, height: 40, alignItems: "center", justifyContent: "center" },
  drawerRoot: { flex: 1, flexDirection: "row" },
  drawerScrim: { ...StyleSheet.absoluteFill, backgroundColor: "#00000073" },
  drawer: {
    width: "84%",
    maxWidth: 340,
    backgroundColor: COLORS.ink,
    paddingTop: 8,
    paddingBottom: 8,
  },
  drawerHeader: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 17,
    borderBottomWidth: 1,
    borderBottomColor: "#FFFFFF12",
  },
  drawerBrand: { flexDirection: "row", alignItems: "center", gap: 10 },
  drawerSchool: { color: COLORS.white, fontWeight: "900", fontSize: 13, letterSpacing: 0.4 },
  drawerSchoolSub: {
    color: "#FFFFFF72",
    fontSize: 8,
    letterSpacing: 1.2,
    marginTop: 3,
    fontWeight: "700",
  },
  closeButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  navList: { paddingVertical: 12, paddingHorizontal: 10 },
  navItem: {
    minHeight: 46,
    borderRadius: 9,
    paddingHorizontal: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 3,
  },
  navItemSelected: { backgroundColor: "#0F7A3529" },
  navLabel: { flex: 1, color: "#FFFFFFAB", fontSize: 12, fontWeight: "600" },
  navLabelSelected: { color: COLORS.green, fontWeight: "800" },
  activeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.green },
  drawerFooter: {
    borderTopWidth: 1,
    borderTopColor: "#FFFFFF12",
    paddingHorizontal: 15,
    paddingTop: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#0F7A3540",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#78C78F", fontWeight: "900", fontSize: 13 },
  profileCopy: { flex: 1 },
  profileName: { color: COLORS.white, fontSize: 11, fontWeight: "700" },
  profileRole: { color: "#FFFFFF69", fontSize: 8, letterSpacing: 0.8, marginTop: 3 },
  footerSignOut: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  emptyText: { color: "#777872", textAlign: "center", fontSize: 14 },
});
