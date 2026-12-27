import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as ExpoLinking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { apiGet, apiPost, signIn } from "../api";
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
const STAFF_ROLES: Role[] = ["super_admin", "admin", "teacher", "bursar"];
const GOOGLE_RETURN_URL = ExpoLinking.createURL("google-email-linked");
const ACCESS_STATUS_POLL_MS = 30_000;

type AppAccessStatus = {
  blocked: boolean;
  dueAt: string;
  blockedReason: "manual" | "payment_due" | null;
};

function isAppAccessStatus(value: unknown): value is AppAccessStatus {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const status = value as Record<string, unknown>;
  return typeof status.blocked === "boolean" && typeof status.dueAt === "string";
}

function formatAccessDueDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
}

WebBrowser.maybeCompleteAuthSession();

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

export function PortalScreen({
  user,
  onSignOut,
  onUserUpdated,
}: {
  user: User;
  onSignOut: () => Promise<void>;
  onUserUpdated: (user: User) => Promise<void>;
}) {
  const [page, setPage] = useState<PageId>(user.role === "bursar" ? "cash-flow" : "dashboard");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [profileStatus, setProfileStatus] = useState<"loading" | "ready" | "error">("loading");
  const [profileError, setProfileError] = useState("");
  const [linkError, setLinkError] = useState("");
  const [linkingGoogle, setLinkingGoogle] = useState(false);
  const [appAccessStatus, setAppAccessStatus] = useState<AppAccessStatus | null>(null);
  const [appAccessState, setAppAccessState] = useState<"loading" | "ready" | "error">("loading");
  const [appAccessError, setAppAccessError] = useState("");
  const isAdmin = user.role === "admin" || user.role === "super_admin";
  const requiresGoogleEmail = STAFF_ROLES.includes(user.role) && !user.email?.trim();
  const googleLinkModalVisible = requiresGoogleEmail;

  const refreshAppAccessStatus = useCallback(async () => {
    try {
      const status = await apiGet<unknown>("/access-status");
      if (!isAppAccessStatus(status)) {
        throw new Error("The server returned an invalid app access status.");
      }
      setAppAccessStatus(status);
      setAppAccessError("");
      setAppAccessState("ready");
    } catch (error) {
      setAppAccessError(error instanceof Error ? error.message : "Could not check MANFESS server access.");
      setAppAccessState((current) => current === "ready" ? "ready" : "error");
    }
  }, []);

  useEffect(() => {
    void refreshAppAccessStatus();
    const timer = setInterval(() => void refreshAppAccessStatus(), ACCESS_STATUS_POLL_MS);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshAppAccessStatus();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [refreshAppAccessStatus]);

  const refreshProfile = useCallback(async () => {
    setProfileStatus("loading");
    setProfileError("");
    try {
      const profile = await apiGet<User>("/auth/me");
      await onUserUpdated(profile);
      setProfileStatus("ready");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not verify your MANFESS account.";
      if (/session (?:has expired|is invalid)|sign in to MANFESS/i.test(message)) {
        try {
          const renewedUser = await signIn(user.username);
          await onUserUpdated(renewedUser);
          setProfileStatus("ready");
          return;
        } catch (signInError) {
          const signInMessage =
            signInError instanceof Error ? signInError.message : "Could not refresh your MANFESS session.";
          setProfileError(signInMessage);
          setProfileStatus("error");
          return;
        }
      }
      setProfileError(message);
      setProfileStatus("error");
    }
  }, [onUserUpdated, user.username]);

  useEffect(() => {
    if (
      STAFF_ROLES.includes(user.role) &&
      (isAdmin || (appAccessState === "ready" && !appAccessStatus?.blocked))
    ) {
      void refreshProfile();
    }
  }, [appAccessState, appAccessStatus?.blocked, isAdmin, refreshProfile, user.role]);

  const linkGoogleAccount = useCallback(async () => {
    setLinkingGoogle(true);
    setLinkError("");
    try {
      const { authorizationUrl } = await apiPost<{ authorizationUrl: string }>(
        "/auth/google/link/start",
        { returnUrl: GOOGLE_RETURN_URL },
      );
      if (!authorizationUrl) {
        throw new Error("The MANFESS server did not provide a Google sign-in link.");
      }

      const result = await WebBrowser.openAuthSessionAsync(authorizationUrl, GOOGLE_RETURN_URL);
      if (result.type !== "success" || !result.url) return;

      const callback = new URL(result.url);
      const status = callback.searchParams.get("status");
      if (status !== "success") {
        const reason = callback.searchParams.get("reason");
        throw new Error(googleLinkErrorMessage(reason));
      }

      const profile = await apiGet<User>("/auth/me");
      if (!profile.email?.trim()) {
        throw new Error("Google sign-in finished, but MANFESS did not save an email to your account.");
      }
      await onUserUpdated(profile);
      setProfileStatus("ready");
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : "Could not link the Google account.");
    } finally {
      setLinkingGoogle(false);
    }
  }, [onUserUpdated]);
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

  if (!isAdmin && appAccessState === "loading") {
    return <AccessGateLoading signingOut={signingOut} onSignOut={signOut} />;
  }

  if (!isAdmin && appAccessState === "error") {
    return (
      <AccessGateMessage
        title="Can’t check MANFESS access"
        message={appAccessError || "The server payment status could not be checked. Try again or contact your administrator."}
        icon="cloud-alert"
        actionLabel="Try again"
        onAction={() => void refreshAppAccessStatus()}
        signingOut={signingOut}
        onSignOut={() => void signOut()}
      />
    );
  }

  if (!isAdmin && appAccessStatus?.blocked) {
    const message = appAccessStatus.blockedReason === "payment_due"
      ? "The $10 MANFESS server payment has not yet been confirmed. Please contact your administrator to confirm payment and restore app access."
      : "MANFESS access has been paused. Please contact your administrator about the $10 server payment.";
    return (
      <AccessGateMessage
        title="MANFESS is temporarily unavailable"
        message={message}
        icon="lock-alert-outline"
        detail={appAccessStatus.blockedReason === "payment_due" ? `Payment due since ${formatAccessDueDate(appAccessStatus.dueAt)}.` : undefined}
        actionLabel="Sign out"
        onAction={() => void signOut()}
        signingOut={signingOut}
      />
    );
  }

  if (!current) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>No portal pages are available for this account.</Text>
      </View>
    );
  }

  if (page === "mark-entry") {
    return (
      <>
        <MarkEntryScreen user={user} onBack={() => setPage("dashboard")} onSignOut={signOut} />
        <GoogleEmailRequiredModal
          visible={googleLinkModalVisible || (requiresGoogleEmail && profileStatus === "error")}
          user={user}
          loading={linkingGoogle}
          checkingProfile={profileStatus === "loading"}
          profileError={profileError}
          linkError={linkError}
          onRetry={() => void refreshProfile()}
          onLink={() => void linkGoogleAccount()}
        />
      </>
    );
  }

  return (
    <>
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
      <GoogleEmailRequiredModal
        visible={googleLinkModalVisible || (requiresGoogleEmail && profileStatus === "error")}
        user={user}
        loading={linkingGoogle}
        checkingProfile={profileStatus === "loading"}
        profileError={profileError}
        linkError={linkError}
        onRetry={() => void refreshProfile()}
        onLink={() => void linkGoogleAccount()}
      />
    </>
  );
}

function AccessGateLoading({
  signingOut,
  onSignOut,
}: {
  signingOut: boolean;
  onSignOut: () => void;
}) {
  return (
    <View style={styles.accessGate}>
      <View style={styles.accessGateCard}>
        <ActivityIndicator color={COLORS.green} size="large" />
        <Text style={styles.accessGateTitle}>Checking MANFESS access…</Text>
        <Pressable
          accessibilityRole="button"
          disabled={signingOut}
          onPress={onSignOut}
          style={[styles.accessGateSecondaryButton, signingOut && styles.disabledButton]}
        >
          <Text style={styles.accessGateSecondaryText}>{signingOut ? "Signing out…" : "Sign out"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function AccessGateMessage({
  title,
  message,
  icon,
  detail,
  actionLabel,
  onAction,
  signingOut,
  onSignOut,
}: {
  title: string;
  message: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  detail?: string;
  actionLabel: string;
  onAction: () => void;
  signingOut: boolean;
  onSignOut?: () => void;
}) {
  return (
    <View style={styles.accessGate}>
      <View style={styles.accessGateCard}>
        <SchoolLogo size={58} />
        <View style={styles.accessGateIcon}>
          <MaterialCommunityIcons name={icon} size={25} color="#B42318" />
        </View>
        <Text style={styles.accessGateEyebrow}>MANFESS EVENING SCHOOL</Text>
        <Text style={styles.accessGateTitle}>{title}</Text>
        <Text style={styles.accessGateMessage}>{message}</Text>
        {detail ? <Text style={styles.accessGateDetail}>{detail}</Text> : null}
        <Pressable
          accessibilityRole="button"
          disabled={signingOut}
          onPress={onAction}
          style={[styles.accessGateButton, signingOut && styles.disabledButton]}
        >
          {signingOut && <ActivityIndicator color={COLORS.white} size="small" />}
          <Text style={styles.googlePrimaryText}>{signingOut ? "Signing out…" : actionLabel}</Text>
        </Pressable>
        {actionLabel !== "Sign out" && onSignOut ? (
          <Pressable
            accessibilityRole="button"
            disabled={signingOut}
            onPress={onSignOut}
            style={[styles.accessGateSecondaryButton, signingOut && styles.disabledButton]}
          >
            <Text style={styles.accessGateSecondaryText}>Sign out</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function googleLinkErrorMessage(reason: string | null) {
  switch (reason) {
    case "google_sign_in_cancelled":
      return "Finish signing in with Google to connect your MANFESS account.";
    case "google_email_not_verified":
      return "Choose a Google account with a verified email address.";
    case "google_email_already_linked":
      return "That Google email is already connected to another MANFESS account.";
    case "manfess_account_already_has_email":
      return "This MANFESS account already has a different email address linked.";
    case "invalid_or_expired_state":
      return "This sign-in link expired. Start again to get a new one.";
    case "server_not_configured":
      return "Google sign-in is not configured on the MANFESS server yet.";
    default:
      return "Google sign-in could not be completed. Please try again.";
  }
}

function GoogleEmailRequiredModal({
  visible,
  user,
  loading,
  checkingProfile,
  profileError,
  linkError,
  onRetry,
  onLink,
}: {
  visible: boolean;
  user: User;
  loading: boolean;
  checkingProfile: boolean;
  profileError: string;
  linkError: string;
  onRetry: () => void;
  onLink: () => void;
}) {
  return (
    <Modal
      animationType="fade"
      onRequestClose={() => {}}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <View style={styles.googleModalBackdrop}>
        <View style={styles.googleModalCard}>
          <View style={styles.googleIcon}>
            <MaterialCommunityIcons name="google" size={26} color="#4285F4" />
          </View>
          <Text style={styles.googleEyebrow}>ONE QUICK STEP</Text>
          <Text style={styles.googleTitle}>Connect your Google account</Text>
          <Text style={styles.googleDescription}>
            Sign in to Google to add its verified email to your MANFESS staff account.
          </Text>
          <View style={styles.googleUserCard}>
            <MaterialCommunityIcons name="account-circle-outline" size={22} color={COLORS.green} />
            <View style={styles.googleUserCopy}>
              <Text style={styles.googleUserLabel}>MANFESS ACCOUNT</Text>
              <Text numberOfLines={1} style={styles.googleUsername}>
                {user.name} · @{user.username}
              </Text>
            </View>
          </View>
          <Text style={styles.googleRequiredNote}>
            This step is required before you can continue in the app.
          </Text>
          {!!profileError && <Text style={styles.googleError}>{profileError}</Text>}
          {!!linkError && <Text style={styles.googleError}>{linkError}</Text>}
          {profileError ? (
            <Pressable
              accessibilityRole="button"
              disabled={loading || checkingProfile}
              onPress={onRetry}
              style={[styles.googlePrimaryButton, (loading || checkingProfile) && styles.disabledButton]}
            >
              {checkingProfile ? (
                <ActivityIndicator color={COLORS.white} size="small" />
              ) : (
                <MaterialCommunityIcons name="refresh" size={18} color={COLORS.white} />
              )}
              <Text style={styles.googlePrimaryText}>
                {checkingProfile ? "Checking account…" : "Check account again"}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={loading || checkingProfile}
              onPress={onLink}
              style={({ pressed }) => [
                styles.googlePrimaryButton,
                (pressed || loading || checkingProfile) && styles.disabledButton,
              ]}
            >
              {loading || checkingProfile ? (
                <ActivityIndicator color={COLORS.white} size="small" />
              ) : (
                <MaterialCommunityIcons name="google" size={18} color={COLORS.white} />
              )}
              <Text style={styles.googlePrimaryText}>
                {checkingProfile
                  ? "Checking MANFESS account…"
                  : loading
                    ? "Opening Google sign-in…"
                    : "Continue with Google"}
              </Text>
            </Pressable>
          )}
          <View style={styles.googleSecureNote}>
            <MaterialCommunityIcons name="lock-outline" size={14} color="#777872" />
            <Text style={styles.googleSecureText}>Your email is saved only to this MANFESS account.</Text>
          </View>
        </View>
      </View>
    </Modal>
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
  accessGate: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 22,
    backgroundColor: COLORS.paper,
  },
  accessGateCard: {
    width: "100%",
    maxWidth: 450,
    alignItems: "center",
    padding: 25,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 24,
    backgroundColor: COLORS.white,
  },
  accessGateIcon: {
    width: 54,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 18,
    borderRadius: 18,
    backgroundColor: "#FFF1F0",
  },
  accessGateEyebrow: { marginTop: 14, color: COLORS.green, fontSize: 9, fontWeight: "900", letterSpacing: 1.2 },
  accessGateTitle: { marginTop: 8, color: COLORS.ink, fontSize: 20, lineHeight: 26, fontWeight: "900", textAlign: "center" },
  accessGateMessage: { marginTop: 10, color: "#555650", fontSize: 13, lineHeight: 20, textAlign: "center" },
  accessGateDetail: { marginTop: 9, color: "#777872", fontSize: 11, fontWeight: "700", textAlign: "center" },
  accessGateButton: {
    width: "100%",
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 20,
    borderRadius: 12,
    backgroundColor: COLORS.ink,
  },
  accessGateSecondaryButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
    paddingHorizontal: 16,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  accessGateSecondaryText: { color: "#555650", fontSize: 12, fontWeight: "800" },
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
  googleModalBackdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 22,
    backgroundColor: "#000000A8",
  },
  googleModalCard: {
    width: "100%",
    maxWidth: 440,
    alignItems: "center",
    padding: 24,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  googleIcon: {
    width: 54,
    height: 54,
    marginBottom: 14,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F0F5FF",
  },
  googleEyebrow: { color: COLORS.green, fontSize: 9, fontWeight: "900", letterSpacing: 1.5 },
  googleTitle: {
    marginTop: 7,
    color: COLORS.ink,
    fontSize: 21,
    lineHeight: 27,
    fontWeight: "900",
    textAlign: "center",
  },
  googleDescription: {
    maxWidth: 340,
    marginTop: 8,
    color: "#686A63",
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
  },
  googleUserCard: {
    width: "100%",
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 18,
    paddingHorizontal: 12,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#F7F9F6",
  },
  googleUserCopy: { flex: 1, minWidth: 0 },
  googleUserLabel: { color: "#85877F", fontSize: 8, fontWeight: "900", letterSpacing: 0.9 },
  googleUsername: { marginTop: 3, color: COLORS.ink, fontSize: 11, fontWeight: "800" },
  googleRequiredNote: {
    marginTop: 14,
    color: "#65675F",
    fontSize: 10,
    lineHeight: 15,
    textAlign: "center",
  },
  googleError: {
    width: "100%",
    marginTop: 11,
    padding: 10,
    borderRadius: 10,
    backgroundColor: "#FFF1F0",
    color: "#9B2C25",
    fontSize: 10,
    lineHeight: 15,
    textAlign: "center",
  },
  googlePrimaryButton: {
    width: "100%",
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    marginTop: 17,
    borderRadius: 12,
    backgroundColor: COLORS.ink,
  },
  googlePrimaryText: { color: COLORS.white, fontSize: 12, fontWeight: "900" },
  googleSecureNote: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    marginTop: 13,
  },
  googleSecureText: { color: "#777872", fontSize: 9 },
  disabledButton: { opacity: 0.65 },
});
