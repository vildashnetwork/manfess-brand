import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../api";
import type { User } from "../types";
import { AcademicSelect } from "./AcademicSelect";
import { EmailCampaignTab } from "./EmailCampaignTab";
import {
  ActionButton,
  EmptyState,
  ErrorBanner,
  FormSheet,
  InfoCard,
  Loading,
  PageShell,
  SearchInput,
  entityName,
  errorMessage,
  recordId,
  type EditForm,
  type RecordItem,
  useRecords,
} from "./PortalUi";

const SCHOOL_SECTION = "englophone";
const SCHOOL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLE_OPTIONS = [
  { label: "Teacher", value: "teacher" },
  { label: "Admin", value: "admin" },
  { label: "Bursar", value: "bursar" },
];

type UserTab = "school" | "users" | "email" | "server-access";
type AppAccessAction = "confirm-payment" | "block" | "unblock";
type AppAccessStatus = {
  amountUsd: number;
  cycleDays: number;
  cycleStartedAt: string;
  dueAt: string;
  paymentConfirmedAt: string | null;
  manuallyBlocked: boolean;
  blocked: boolean;
  blockedReason: "manual" | "payment_due" | null;
};
type SchoolSettings = {
  academicYear: string;
  section: string;
  schoolStartTime: string;
  schoolEndTime: string;
  breakStart: string;
  breakEnd: string;
  periodDurationMinutes: number;
  periodsPerDay: number;
  schoolDays: string[];
  teacherPaymentMode: "hourly" | "monthly";
};

const currentAcademicYear = () => {
  const now = new Date();
  const year = now.getFullYear();
  return now.getMonth() >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
};

const DEFAULT_SETTINGS: SchoolSettings = {
  academicYear: currentAcademicYear(),
  section: SCHOOL_SECTION,
  schoolStartTime: "08:00",
  schoolEndTime: "14:00",
  breakStart: "10:15",
  breakEnd: "10:30",
  periodDurationMinutes: 45,
  periodsPerDay: 6,
  schoolDays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
  teacherPaymentMode: "hourly",
};

function objectRecord(value: unknown): value is RecordItem {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function amount(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function cycleDefault(schoolClass: RecordItem): number {
  return String(schoolClass.cycle ?? "").toLowerCase().includes("first") ||
    String(schoolClass.cycle ?? "").toLowerCase().includes("1st")
    ? 500
    : 700;
}

function userRole(user: RecordItem): string {
  return String(user.role ?? "teacher").trim().toLowerCase();
}

function userFullName(user: RecordItem): string {
  return String(user.name ?? user.fullName ?? entityName(user));
}

function readAppAccessStatus(value: unknown): AppAccessStatus {
  if (!objectRecord(value) || typeof value.blocked !== "boolean" || typeof value.dueAt !== "string") {
    throw new Error("The server returned an invalid app access status.");
  }
  return {
    amountUsd: Number(value.amountUsd) || 10,
    cycleDays: Number(value.cycleDays) || 30,
    cycleStartedAt: String(value.cycleStartedAt ?? ""),
    dueAt: value.dueAt,
    paymentConfirmedAt: typeof value.paymentConfirmedAt === "string" ? value.paymentConfirmedAt : null,
    manuallyBlocked: value.manuallyBlocked === true,
    blocked: value.blocked,
    blockedReason: value.blockedReason === "manual" || value.blockedReason === "payment_due"
      ? value.blockedReason
      : null,
  };
}

function formatAccessDate(value: string | null): string {
  if (!value) return "No payment recorded yet";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

export function SettingsScreen({ user }: { user: User }) {
  const users = useRecords(`/users?section=${SCHOOL_SECTION}`);
  const classes = useRecords(`/classes?section=${SCHOOL_SECTION}`);
  const isAdmin = user.role === "admin" || user.role === "super_admin";
  const [activeTab, setActiveTab] = useState<UserTab>("school");
  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SETTINGS);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [schoolDaysError, setSchoolDaysError] = useState("");
  const [classRates, setClassRates] = useState<Record<string, string>>({});
  const [monthlyAmounts, setMonthlyAmounts] = useState<Record<string, string>>({});
  const [savingRates, setSavingRates] = useState(false);
  const [savingMonthlyAmounts, setSavingMonthlyAmounts] = useState(false);
  const [form, setForm] = useState<EditForm | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [savingUser, setSavingUser] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [settingsRefresh, setSettingsRefresh] = useState(0);
  const [emailRefresh, setEmailRefresh] = useState(0);
  const [emailError, setEmailError] = useState("");
  const [userEmails, setUserEmails] = useState<Record<string, string>>({});
  const [appAccess, setAppAccess] = useState<AppAccessStatus | null>(null);
  const [appAccessLoading, setAppAccessLoading] = useState(true);
  const [appAccessError, setAppAccessError] = useState("");
  const [appAccessAction, setAppAccessAction] = useState<AppAccessAction | "">("");
  const [appAccessRefresh, setAppAccessRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setAppAccessLoading(true);
    setAppAccessError("");
    apiGet<unknown>("/access-status")
      .then((data) => {
        const status = readAppAccessStatus(data);
        if (active) setAppAccess(status);
      })
      .catch((error: unknown) => {
        if (active) setAppAccessError(errorMessage(error));
      })
      .finally(() => {
        if (active) setAppAccessLoading(false);
      });
    return () => {
      active = false;
    };
  }, [appAccessRefresh]);

  useEffect(() => {
    let active = true;
    setSettingsLoading(true);
    setSettingsError("");
    apiGet<unknown>(`/settings?section=${SCHOOL_SECTION}`)
      .then((data) => {
        if (!active || !objectRecord(data)) return;
        setSettings({
          ...DEFAULT_SETTINGS,
          ...data,
          section: SCHOOL_SECTION,
          schoolDays: Array.isArray(data.schoolDays)
            ? data.schoolDays.filter((day): day is string => typeof day === "string" && SCHOOL_DAYS.includes(day))
            : DEFAULT_SETTINGS.schoolDays,
          teacherPaymentMode: data.teacherPaymentMode === "monthly" ? "monthly" : "hourly",
          periodDurationMinutes: Number(data.periodDurationMinutes) || DEFAULT_SETTINGS.periodDurationMinutes,
          periodsPerDay: Number(data.periodsPerDay) || DEFAULT_SETTINGS.periodsPerDay,
        });
      })
      .catch((error: unknown) => {
        if (active) setSettingsError(errorMessage(error));
      })
      .finally(() => {
        if (active) setSettingsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [settingsRefresh]);

  useEffect(() => {
    let active = true;
    setEmailError("");
    apiGet<unknown>(`/auth/staff-emails?section=${SCHOOL_SECTION}`)
      .then((data) => {
        if (!Array.isArray(data)) throw new Error("The server returned an invalid staff email list.");
        const nextEmails: Record<string, string> = {};
        for (const item of data) {
          if (!objectRecord(item)) continue;
          const id = String(item.id ?? "");
          if (id) nextEmails[id] = String(item.email ?? "");
        }
        if (active) setUserEmails(nextEmails);
      })
      .catch((error: unknown) => {
        if (active) setEmailError(errorMessage(error));
      });
    return () => {
      active = false;
    };
  }, [emailRefresh]);

  useEffect(() => {
    setClassRates(Object.fromEntries(classes.items.map((schoolClass) => [
      recordId(schoolClass),
      String(amount(schoolClass.ratePerPeriod ?? cycleDefault(schoolClass))),
    ])));
  }, [classes.items]);

  useEffect(() => {
    setMonthlyAmounts(Object.fromEntries(users.items
      .filter((user) => userRole(user) === "teacher")
      .map((teacher) => [recordId(teacher), String(amount(teacher.monthlySalary))])));
  }, [users.items]);

  const teachers = useMemo(
    () => users.items.filter((user) => userRole(user) === "teacher"),
    [users.items],
  );
  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.items.filter((user) => {
      if (roleFilter !== "all" && userRole(user) !== roleFilter) return false;
      if (!query) return true;
      return `${userFullName(user)} ${String(user.username ?? "")} ${String(user.phone ?? "")} ${userEmails[recordId(user)] ?? ""}`
        .toLowerCase()
        .includes(query);
    });
  }, [users.items, roleFilter, search, userEmails]);

  const refresh = () => {
    setSettingsRefresh((current) => current + 1);
    setEmailRefresh((current) => current + 1);
    setAppAccessRefresh((current) => current + 1);
    users.refresh();
    classes.refresh();
  };

  const updateAppAccess = async (action: AppAccessAction) => {
    setAppAccessAction(action);
    setActionError("");
    setActionMessage("");
    setAppAccessError("");
    try {
      const result = await apiPatch<unknown>("/access-control", { action });
      const status = readAppAccessStatus(result);
      setAppAccess(status);
      setActionMessage(
        action === "confirm-payment"
          ? "The $10 server payment is recorded. App access is open for 30 days."
          : action === "block"
            ? "The app is blocked for non-admin users."
            : "The manual block is removed. Overdue access still requires payment confirmation.",
      );
    } catch (error) {
      setAppAccessError(`Could not update app access: ${errorMessage(error)}`);
    } finally {
      setAppAccessAction("");
    }
  };

  const confirmAppAccessAction = (action: AppAccessAction) => {
    const details = {
      "confirm-payment": {
        title: "Confirm $10 payment",
        message: "Only confirm after the $10 server payment has been received. This starts a new 30-day period and restores access for non-admin users.",
        button: "Confirm payment",
      },
      block: {
        title: "Block app access now",
        message: "Teachers, bursars, and other non-admin users will be blocked immediately. Administrators will still have access.",
        button: "Block app",
      },
      unblock: {
        title: "Remove manual block",
        message: "If the 30-day payment period has expired, users will remain blocked until the $10 payment is confirmed.",
        button: "Remove block",
      },
    }[action];
    const runAction = () => void updateAppAccess(action);

    if (Platform.OS === "web") {
      if (window.confirm(`${details.title}\n\n${details.message}`)) runAction();
      return;
    }
    Alert.alert(details.title, details.message, [
      { text: "Cancel", style: "cancel" },
      {
        text: details.button,
        style: action === "block" ? "destructive" : "default",
        onPress: runAction,
      },
    ]);
  };

  const saveSchoolSettings = async () => {
    setActionError("");
    setActionMessage("");
    if (!/^\d{4}-\d{4}$/.test(settings.academicYear)) {
      setActionError("Enter the academic year using YYYY-YYYY format.");
      return;
    }
    if (!TIME_PATTERN.test(settings.schoolStartTime) || !TIME_PATTERN.test(settings.schoolEndTime) ||
      !TIME_PATTERN.test(settings.breakStart) || !TIME_PATTERN.test(settings.breakEnd)) {
      setActionError("Enter schedule times in 24-hour HH:MM format.");
      return;
    }
    if (settings.schoolStartTime >= settings.schoolEndTime || settings.breakStart >= settings.breakEnd) {
      setActionError("School and break end times must be later than their start times.");
      return;
    }
    if (!settings.schoolDays.length) {
      setSchoolDaysError("Select at least one school day.");
      return;
    }
    if (!Number.isInteger(settings.periodDurationMinutes) || settings.periodDurationMinutes < 10 || settings.periodDurationMinutes > 120) {
      setActionError("Period duration must be between 10 and 120 minutes.");
      return;
    }
    if (!Number.isInteger(settings.periodsPerDay) || settings.periodsPerDay < 1 || settings.periodsPerDay > 12) {
      setActionError("Periods per day must be between 1 and 12.");
      return;
    }

    setSettingsSaving(true);
    try {
      const saved = await apiPost<unknown>("/settings", { ...settings, section: SCHOOL_SECTION });
      if (objectRecord(saved)) {
        setSettings((current) => ({
          ...current,
          ...saved,
          section: SCHOOL_SECTION,
          schoolDays: Array.isArray(saved.schoolDays) ? saved.schoolDays as string[] : current.schoolDays,
          teacherPaymentMode: saved.teacherPaymentMode === "monthly" ? "monthly" : "hourly",
        }));
      }
      setActionMessage("School settings saved.");
    } catch (error) {
      setActionError(`Could not save school settings: ${errorMessage(error)}`);
    } finally {
      setSettingsSaving(false);
    }
  };

  const saveClassRates = async () => {
    setSavingRates(true);
    setActionError("");
    setActionMessage("");
    try {
      const updates = classes.items.map((schoolClass) => {
        const rate = Number(classRates[recordId(schoolClass)]);
        if (!Number.isFinite(rate) || rate < 0) {
          throw new Error(`Enter a valid non-negative rate for ${String(schoolClass.className ?? entityName(schoolClass))}.`);
        }
        const id = recordId(schoolClass);
        if (!id) throw new Error("A class is missing its record ID; its rate cannot be saved.");
        return apiPut(`/classes/${encodeURIComponent(id)}`, { ratePerPeriod: rate });
      });
      await Promise.all(updates);
      classes.refresh();
      setActionMessage("Class period rates saved.");
    } catch (error) {
      setActionError(`Could not save class period rates: ${errorMessage(error)}`);
    } finally {
      setSavingRates(false);
    }
  };

  const saveMonthlyAmounts = async () => {
    setSavingMonthlyAmounts(true);
    setActionError("");
    setActionMessage("");
    try {
      for (const teacher of teachers) {
        const salary = Number(monthlyAmounts[recordId(teacher)] ?? 0);
        if (!Number.isFinite(salary) || salary <= 0) {
          throw new Error(`Enter a positive monthly salary for ${userFullName(teacher)}.`);
        }
        if (!recordId(teacher)) throw new Error(`${userFullName(teacher)} is missing a record ID.`);
      }
      await Promise.all(teachers.map((teacher) =>
        apiPatch(`/users/${encodeURIComponent(recordId(teacher))}`, {
          monthlySalary: Number(monthlyAmounts[recordId(teacher)]),
        }),
      ));
      users.refresh();
      setActionMessage("Monthly teacher amounts saved.");
    } catch (error) {
      setActionError(`Could not save monthly teacher amounts: ${errorMessage(error)}`);
    } finally {
      setSavingMonthlyAmounts(false);
    }
  };

  const openUserForm = (existing?: RecordItem, defaultRole = "teacher") => {
    const editing = Boolean(existing);
    setActionError("");
    setActionMessage("");
    setForm({
      title: editing ? "Edit user" : defaultRole === "admin" ? "Add administrator" : "Add user",
      fields: [
        { key: "name", label: "Full name", required: true },
        { key: "username", label: "Username", required: true },
        { key: "phone", label: "Phone number", required: true, keyboard: "phone-pad" },
        { key: "role", label: "Role", required: true, options: ROLE_OPTIONS },
        { key: "acedemicYear", label: "Academic year (YYYY-YYYY)", required: true },
        { key: "qualification", label: "Qualification (optional)" },
      ],
      initial: {
        name: userFullName(existing ?? {}),
        username: String(existing?.username ?? ""),
        phone: String(existing?.phone ?? ""),
        role: String(existing?.role ?? defaultRole),
        acedemicYear: String(existing?.acedemicYear ?? settings.academicYear),
        qualification: String(existing?.qualification ?? ""),
      },
      onSave: async (data) => {
        const name = String(data.name ?? "").trim();
        const username = String(data.username ?? "").trim();
        const phone = String(data.phone ?? "").trim();
        const role = String(data.role ?? "");
        const academicYear = String(data.acedemicYear ?? "").trim();
        if (!name) throw new Error("Name is required.");
        if (username.length < 3) throw new Error("Username must be at least 3 characters.");
        if (!/^[0-9+\-\s()]{8,}$/.test(phone)) throw new Error("Enter a valid phone number.");
        if (!ROLE_OPTIONS.some((option) => option.value === role)) throw new Error("Choose a valid user role.");
        if (!/^\d{4}-\d{4}$/.test(academicYear)) throw new Error("Use academic year format YYYY-YYYY.");
        const payload = {
          name,
          username,
          phone,
          role,
          acedemicYear: academicYear,
          qualification: String(data.qualification ?? "").trim(),
          subjectIds: Array.isArray(existing?.subjectIds) ? existing.subjectIds : [],
          classIds: Array.isArray(existing?.classIds) ? existing.classIds : [],
          section: SCHOOL_SECTION,
        };
        setSavingUser(true);
        setActionError("");
        try {
          const id = existing ? recordId(existing) : "";
          if (id) await apiPut(`/users/${encodeURIComponent(id)}`, payload);
          else await apiPost("/users", payload);
          users.refresh();
          setForm(null);
          setActionMessage(role === "admin" ? "Administrator account saved." : "User account saved.");
        } catch (error) {
          setActionError(`Could not save user: ${errorMessage(error)}`);
          throw error;
        } finally {
          setSavingUser(false);
        }
      },
    });
  };

  const openEmailForm = (user: RecordItem) => {
    const id = recordId(user);
    if (!id) {
      setActionError("This user is missing a record ID, so the email cannot be changed.");
      return;
    }
    setActionError("");
    setActionMessage("");
    setForm({
      title: "Change staff email",
      description: "Direct changes remove the previous Google link. Emails entered here are not verified by Google.",
      fields: [{ key: "email", label: "Email address", keyboard: "email-address" }],
      initial: { email: userEmails[id] ?? "" },
      onSave: async (data) => {
        const email = String(data.email ?? "").trim().toLowerCase();
        if (email && (email.length > 254 || !EMAIL_PATTERN.test(email))) {
          throw new Error("Enter a valid email address.");
        }
        const result = await apiPatch<{ id: string; email: string }>(
          `/auth/users/${encodeURIComponent(id)}/email`,
          { email },
        );
        setUserEmails((current) => ({ ...current, [id]: result.email }));
        setActionMessage(email ? "Staff email updated." : "Staff email removed.");
      },
    });
  };

  const deleteUser = async (user: RecordItem) => {
    const id = recordId(user);
    if (!id) {
      setActionError("This user is missing a record ID and cannot be deleted.");
      return;
    }
    setDeletingId(id);
    setActionError("");
    try {
      await apiDelete(`/users/${encodeURIComponent(id)}`);
      users.refresh();
      setActionMessage(`${userFullName(user)} deleted.`);
    } catch (error) {
      setActionError(`Could not delete ${userFullName(user)}: ${errorMessage(error)}`);
    } finally {
      setDeletingId("");
    }
  };

  const confirmDelete = (user: RecordItem) => {
    const message = `Delete ${userFullName(user)}? This cannot be undone.`;
    if (Platform.OS === "web") {
      if (window.confirm(message)) void deleteUser(user);
      return;
    }
    Alert.alert("Delete user", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void deleteUser(user) },
    ]);
  };

  const relevantError = [
    settingsError,
    activeTab === "users" ? users.error : classes.error,
    activeTab === "users" ? emailError : "",
    activeTab === "server-access" ? appAccessError : "",
    actionError,
  ].filter(Boolean).join("\n");
  const roleFilterOptions = [
    { label: "All roles", value: "all" },
    ...ROLE_OPTIONS,
  ];

  return (
    <PageShell
      title="School Settings"
      subtitle="Configure the school calendar, teacher pay, and user access."
    >
      <View style={screen.root}>
        <ErrorBanner message={relevantError} onRetry={refresh} />
        {actionMessage ? <Text style={screen.success}>{actionMessage}</Text> : null}
        <View style={screen.tabs}>
          <TabButton label="School Setup" selected={activeTab === "school"} onPress={() => setActiveTab("school")} />
          <TabButton label="User Management" selected={activeTab === "users"} onPress={() => setActiveTab("users")} />
          {isAdmin ? <TabButton label="Email Center" selected={activeTab === "email"} onPress={() => setActiveTab("email")} /> : null}
          {isAdmin ? <TabButton label="App Access" selected={activeTab === "server-access"} onPress={() => setActiveTab("server-access")} /> : null}
        </View>

        {activeTab === "school" ? (
          settingsLoading ? <Loading /> : (
            <>
              <InfoCard style={screen.card}>
                <View style={screen.cardHeader}>
                  <View style={screen.cardIcon}><MaterialCommunityIcons name="calendar-clock" size={19} color="#15803D" /></View>
                  <View style={screen.flexCopy}>
                    <Text style={screen.cardTitle}>School Schedule & Pay Mode</Text>
                    <Text style={screen.cardSubtitle}>Settings apply to the selected academic year.</Text>
                  </View>
                </View>
                <View style={screen.fieldGrid}>
                  <SettingsField label="Academic year" value={settings.academicYear} onChange={(value) => setSettings((current) => ({ ...current, academicYear: value }))} placeholder="2026-2027" />
                  <SettingsField label="School system" value="Anglophone" editable={false} />
                  <SettingsField label="School starts (HH:MM)" value={settings.schoolStartTime} onChange={(value) => setSettings((current) => ({ ...current, schoolStartTime: value }))} placeholder="08:00" />
                  <SettingsField label="School ends (HH:MM)" value={settings.schoolEndTime} onChange={(value) => setSettings((current) => ({ ...current, schoolEndTime: value }))} placeholder="14:00" />
                  <SettingsField label="Break starts (HH:MM)" value={settings.breakStart} onChange={(value) => setSettings((current) => ({ ...current, breakStart: value }))} placeholder="10:15" />
                  <SettingsField label="Break ends (HH:MM)" value={settings.breakEnd} onChange={(value) => setSettings((current) => ({ ...current, breakEnd: value }))} placeholder="10:30" />
                  <SettingsField label="Period duration (minutes)" value={String(settings.periodDurationMinutes)} keyboardType="number-pad" onChange={(value) => setSettings((current) => ({ ...current, periodDurationMinutes: Number(value) || 0 }))} />
                  <SettingsField label="Periods per day" value={String(settings.periodsPerDay)} keyboardType="number-pad" onChange={(value) => setSettings((current) => ({ ...current, periodsPerDay: Number(value) || 0 }))} />
                  <View style={screen.field}>
                    <Text style={screen.fieldLabel}>Teacher payment mode</Text>
                    <AcademicSelect
                      label="Payment mode"
                      value={settings.teacherPaymentMode}
                      options={[{ label: "Per period", value: "hourly" }, { label: "Monthly", value: "monthly" }]}
                      onChange={(value) => setSettings((current) => ({ ...current, teacherPaymentMode: value === "monthly" ? "monthly" : "hourly" }))}
                    />
                  </View>
                </View>
                <View style={screen.daysSection}>
                  <Text style={screen.fieldLabel}>School days</Text>
                  <View style={screen.chips}>
                    {SCHOOL_DAYS.map((day) => {
                      const selected = settings.schoolDays.includes(day);
                      return (
                        <Pressable
                          key={day}
                          onPress={() => {
                            setSchoolDaysError("");
                            setSettings((current) => ({
                              ...current,
                              schoolDays: selected
                                ? current.schoolDays.filter((item) => item !== day)
                                : SCHOOL_DAYS.filter((item) => current.schoolDays.includes(item) || item === day),
                            }));
                          }}
                          style={[screen.chip, selected && screen.chipSelected]}
                        >
                          <Text style={[screen.chipText, selected && screen.chipTextSelected]}>{day}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  {schoolDaysError ? <Text style={screen.errorText}>{schoolDaysError}</Text> : null}
                </View>
                <ActionButton title={settingsSaving ? "Saving…" : "Save School Settings"} onPress={() => void saveSchoolSettings()} disabled={settingsSaving} />
              </InfoCard>

              {settings.teacherPaymentMode === "hourly" ? (
                <InfoCard style={screen.card}>
                  <View style={screen.cardHeader}>
                    <View style={screen.cardIcon}><MaterialCommunityIcons name="cash-clock" size={19} color="#15803D" /></View>
                    <View style={screen.flexCopy}>
                      <Text style={screen.cardTitle}>Rate Per Period by Class</Text>
                      <Text style={screen.cardSubtitle}>Hourly payroll uses the rate attached to each scheduled class.</Text>
                    </View>
                  </View>
                  {classes.loading ? <Loading /> : classes.items.length ? (
                    <>
                      <View style={screen.rateGrid}>
                        {classes.items.map((schoolClass) => {
                          const id = recordId(schoolClass);
                          return (
                            <View key={id} style={screen.rateRow}>
                              <View style={screen.flexCopy}>
                                <Text numberOfLines={2} style={screen.rateClass}>{String(schoolClass.className ?? entityName(schoolClass))} {String(schoolClass.department ?? "")}</Text>
                                <Text style={screen.cardSubtitle}>{String(schoolClass.cycle ?? "")}</Text>
                              </View>
                              <View style={screen.moneyInputWrap}>
                                <TextInput
                                  accessibilityLabel={`${String(schoolClass.className ?? entityName(schoolClass))} rate per period`}
                                  keyboardType="number-pad"
                                  onChangeText={(value) => setClassRates((current) => ({ ...current, [id]: value.replace(/[^\d]/g, "") }))}
                                  style={screen.moneyInput}
                                  value={classRates[id] ?? "0"}
                                />
                                <Text style={screen.currency}>FRS</Text>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                      <ActionButton title={savingRates ? "Saving…" : "Save Rates"} onPress={() => void saveClassRates()} disabled={savingRates || !classes.items.length} />
                    </>
                  ) : <EmptyState label="No classes found to configure period rates." />}
                </InfoCard>
              ) : (
                <InfoCard style={screen.card}>
                  <View style={screen.cardHeader}>
                    <View style={screen.cardIcon}><MaterialCommunityIcons name="cash-multiple" size={19} color="#15803D" /></View>
                    <View style={screen.flexCopy}>
                      <Text style={screen.cardTitle}>Monthly Amount by Teacher</Text>
                      <Text style={screen.cardSubtitle}>Set each teacher’s monthly salary amount.</Text>
                    </View>
                  </View>
                  {users.loading ? <Loading /> : teachers.length ? (
                    <>
                      <View style={screen.rateGrid}>
                        {teachers.map((teacher) => {
                          const id = recordId(teacher);
                          return (
                            <View key={id} style={screen.rateRow}>
                              <View style={screen.flexCopy}>
                                <Text numberOfLines={2} style={screen.rateClass}>{userFullName(teacher)}</Text>
                              </View>
                              <View style={screen.moneyInputWrap}>
                                <TextInput
                                  accessibilityLabel={`${userFullName(teacher)} monthly salary`}
                                  keyboardType="number-pad"
                                  onChangeText={(value) => setMonthlyAmounts((current) => ({ ...current, [id]: value.replace(/[^\d]/g, "") }))}
                                  style={screen.moneyInput}
                                  value={monthlyAmounts[id] ?? "0"}
                                />
                                <Text style={screen.currency}>FRS</Text>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                      <ActionButton title={savingMonthlyAmounts ? "Saving…" : "Save Amounts"} onPress={() => void saveMonthlyAmounts()} disabled={savingMonthlyAmounts} />
                    </>
                  ) : <EmptyState label="No teachers available." />}
                </InfoCard>
              )}
            </>
          )
        ) : activeTab === "users" ? (
          <InfoCard style={screen.userCard}>
            <View style={screen.userHeader}>
              <View style={screen.flexCopy}>
                <Text style={screen.cardTitle}>User Management</Text>
                <Text style={screen.cardSubtitle}>{filteredUsers.length} user{filteredUsers.length === 1 ? "" : "s"}</Text>
              </View>
              <View style={screen.userActions}>
                <ActionButton title="＋ Add Admin" onPress={() => openUserForm(undefined, "admin")} disabled={savingUser} />
                <ActionButton title="＋ Add User" quiet onPress={() => openUserForm()} disabled={savingUser} />
              </View>
            </View>
            <View style={screen.filterGrid}>
              <View style={screen.searchWrap}>
                <SearchInput value={search} onChangeText={setSearch} placeholder="Search name, username, phone or email" />
              </View>
              <View style={screen.roleSelect}>
                <AcademicSelect label="Role" value={roleFilter} options={roleFilterOptions} onChange={setRoleFilter} />
              </View>
            </View>
            {users.loading ? <Loading /> : filteredUsers.length ? (
              <View style={screen.userList}>
                {filteredUsers.map((user, index) => (
                  <View key={recordId(user) || index} style={screen.userRow}>
                    <View style={screen.userIdentity}>
                      <View style={[screen.userAvatar, userRole(user) === "admin" && screen.adminAvatar]}>
                        <MaterialCommunityIcons
                          name={userRole(user) === "admin" ? "shield-account" : userRole(user) === "bursar" ? "cash-register" : "account"}
                          size={18}
                          color={userRole(user) === "admin" ? "#7E22CE" : "#15803D"}
                        />
                      </View>
                      <View style={screen.flexCopy}>
                        <Text numberOfLines={1} style={screen.userName}>{userFullName(user)}</Text>
                        <Text numberOfLines={1} style={screen.userDetail}>
                          {String(user.username ?? "")}{user.phone ? ` · ${String(user.phone)}` : ""}
                        </Text>
                        <Text numberOfLines={1} style={screen.userDetail}>
                          {userEmails[recordId(user)] || "No email address set"}
                        </Text>
                        <Text style={screen.userDetail}>Academic year: {String(user.acedemicYear ?? "—")}</Text>
                      </View>
                    </View>
                    <View style={screen.rowActions}>
                      <Text style={[screen.roleBadge, userRole(user) === "admin" ? screen.adminRole : userRole(user) === "bursar" ? screen.bursarRole : screen.teacherRole]}>
                        {userRole(user)}
                      </Text>
                      <Pressable accessibilityLabel={`Change email for ${userFullName(user)}`} onPress={() => openEmailForm(user)} style={screen.iconButton}>
                        <MaterialCommunityIcons name="email-edit-outline" size={17} color="#15803D" />
                      </Pressable>
                      <Pressable accessibilityLabel={`Edit ${userFullName(user)}`} onPress={() => openUserForm(user)} style={screen.iconButton}>
                        <MaterialCommunityIcons name="pencil-outline" size={17} color="#15803D" />
                      </Pressable>
                      <Pressable
                        accessibilityLabel={`Delete ${userFullName(user)}`}
                        disabled={deletingId === recordId(user)}
                        onPress={() => confirmDelete(user)}
                        style={[screen.iconButton, screen.deleteIconButton, deletingId === recordId(user) && screen.disabled]}
                      >
                        <MaterialCommunityIcons name="delete-outline" size={17} color="#B42318" />
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <EmptyState label={users.items.length ? "No users match the selected filters." : "No users were found."} />
            )}
          </InfoCard>
        ) : activeTab === "server-access" && isAdmin ? (
          <InfoCard style={screen.card}>
            <View style={screen.cardHeader}>
              <View style={screen.cardIcon}><MaterialCommunityIcons name="server-security" size={19} color="#15803D" /></View>
              <View style={screen.flexCopy}>
                <Text style={screen.cardTitle}>MANFESS Server Access</Text>
                <Text style={screen.cardSubtitle}>The $10 server payment covers 30 days. Only record a payment after it has been received.</Text>
              </View>
            </View>
            {appAccessLoading ? <Loading /> : appAccess ? (
              <>
                <View style={[screen.accessStatus, appAccess.blocked ? screen.accessBlocked : screen.accessActive]}>
                  <MaterialCommunityIcons
                    name={appAccess.blocked ? "lock-outline" : "check-circle-outline"}
                    size={20}
                    color={appAccess.blocked ? "#B42318" : "#15803D"}
                  />
                  <View style={screen.flexCopy}>
                    <Text style={screen.accessStatusTitle}>{appAccess.blocked ? "App access is blocked" : "App access is active"}</Text>
                    <Text style={screen.cardSubtitle}>
                      {appAccess.blockedReason === "manual"
                        ? "Access was blocked manually by an administrator."
                        : appAccess.blockedReason === "payment_due"
                          ? "The 30-day payment period has ended."
                          : "Administrators always retain access."}
                    </Text>
                  </View>
                </View>
                <View style={screen.accessDetails}>
                  <Text style={screen.accessDetail}>Payment: $10 USD every 30 days</Text>
                  <Text style={screen.accessDetail}>Next payment due: {formatAccessDate(appAccess.dueAt)}</Text>
                  <Text style={screen.accessDetail}>Last payment confirmed: {formatAccessDate(appAccess.paymentConfirmedAt)}</Text>
                </View>
                <View style={screen.accessActions}>
                  <ActionButton
                    title={appAccessAction === "confirm-payment" ? "Saving…" : "Confirm $10 payment"}
                    onPress={() => confirmAppAccessAction("confirm-payment")}
                    disabled={Boolean(appAccessAction)}
                  />
                  {(!appAccess.blocked || appAccess.manuallyBlocked) ? (
                    <ActionButton
                      title={appAccessAction === "block" ? "Blocking…" : appAccess.manuallyBlocked ? "Remove manual block" : "Block app now"}
                      quiet={!appAccess.manuallyBlocked}
                      onPress={() => confirmAppAccessAction(appAccess.manuallyBlocked ? "unblock" : "block")}
                      disabled={Boolean(appAccessAction)}
                    />
                  ) : null}
                </View>
              </>
            ) : (
              <EmptyState label="App access status is unavailable." />
            )}
          </InfoCard>
        ) : isAdmin ? <EmailCampaignTab /> : null}
      </View>
      <FormSheet form={form} onClose={() => setForm(null)} />
    </PageShell>
  );
}

function TabButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[screen.tab, selected && screen.tabSelected]}>
      <Text style={[screen.tabText, selected && screen.tabTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function SettingsField({
  label,
  value,
  onChange,
  placeholder,
  keyboardType = "default",
  editable = true,
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "number-pad";
  editable?: boolean;
}) {
  return (
    <View style={screen.field}>
      <Text style={screen.fieldLabel}>{label}</Text>
      <TextInput
        editable={editable}
        keyboardType={keyboardType}
        onChangeText={onChange}
        placeholder={placeholder}
        style={[screen.textInput, !editable && screen.readOnlyInput]}
        value={value}
      />
    </View>
  );
}

const screen = StyleSheet.create({
  root: { width: "100%", gap: 13 },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 7, borderRadius: 12, borderWidth: 1, borderColor: "#E1E9E2", backgroundColor: "#FFFFFF", padding: 5 },
  tab: { minHeight: 38, justifyContent: "center", borderRadius: 9, paddingHorizontal: 13, paddingVertical: 8 },
  tabSelected: { backgroundColor: "#17231B" },
  tabText: { color: "#68756B", fontSize: 10, fontWeight: "800" },
  tabTextSelected: { color: "#FFFFFF" },
  success: { borderWidth: 1, borderColor: "#C6E3CF", borderRadius: 10, backgroundColor: "#E8F5EC", color: "#14532D", padding: 10, fontSize: 10, lineHeight: 15 },
  card: { gap: 13 },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#E8F5EC" },
  flexCopy: { flex: 1, minWidth: 0 },
  cardTitle: { color: "#17231B", fontSize: 14, fontWeight: "900" },
  cardSubtitle: { color: "#68756B", fontSize: 9, lineHeight: 14, marginTop: 3 },
  accessStatus: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 11, padding: 12 },
  accessBlocked: { borderColor: "#F2C8C5", backgroundColor: "#FFF4F2" },
  accessActive: { borderColor: "#C6E3CF", backgroundColor: "#F0FAF2" },
  accessStatusTitle: { color: "#17231B", fontSize: 12, fontWeight: "900" },
  accessDetails: { gap: 6, padding: 11, borderRadius: 10, backgroundColor: "#F7F9F7" },
  accessDetail: { color: "#34443A", fontSize: 10, lineHeight: 15, fontWeight: "700" },
  accessActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  fieldGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  field: { flexGrow: 1, flexBasis: "46%", minWidth: 140, gap: 5 },
  fieldLabel: { color: "#68756B", fontSize: 9, fontWeight: "900", letterSpacing: 0.3 },
  textInput: { minHeight: 42, borderWidth: 1, borderColor: "#D7E2D9", borderRadius: 9, backgroundColor: "#FFFFFF", color: "#17231B", fontSize: 12, paddingHorizontal: 10 },
  readOnlyInput: { backgroundColor: "#F5F7F5", color: "#68756B" },
  daysSection: { gap: 7 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderColor: "#E1E9E2", borderRadius: 9, backgroundColor: "#FFFFFF", paddingHorizontal: 10, paddingVertical: 7 },
  chipSelected: { borderColor: "#15803D", backgroundColor: "#E8F5EC" },
  chipText: { color: "#68756B", fontSize: 9, fontWeight: "800" },
  chipTextSelected: { color: "#14532D" },
  errorText: { color: "#B42318", fontSize: 10, lineHeight: 14 },
  rateGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  rateRow: { flexGrow: 1, flexBasis: "46%", minWidth: 160, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#EDF1ED", borderRadius: 10, backgroundColor: "#F8FAF8", padding: 9 },
  rateClass: { color: "#26352A", fontSize: 10, fontWeight: "800" },
  moneyInputWrap: { flexDirection: "row", alignItems: "center", gap: 5 },
  moneyInput: { width: 76, height: 38, borderWidth: 1, borderColor: "#D7E2D9", borderRadius: 8, backgroundColor: "#FFFFFF", color: "#17231B", fontSize: 12, fontWeight: "900", paddingHorizontal: 8, textAlign: "right" },
  currency: { color: "#68756B", fontSize: 8, fontWeight: "800" },
  userCard: { gap: 12 },
  userHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  userActions: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  filterGrid: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: 10 },
  searchWrap: { flexGrow: 2, flexBasis: 220 },
  roleSelect: { flexGrow: 1, flexBasis: 135 },
  userList: { gap: 8 },
  userRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderWidth: 1, borderColor: "#E8EEE8", borderRadius: 12, backgroundColor: "#FFFFFF", padding: 10 },
  userIdentity: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 9 },
  userAvatar: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: "#E8F5EC" },
  adminAvatar: { backgroundColor: "#F3E8FF" },
  userName: { color: "#17231B", fontSize: 11, fontWeight: "900" },
  userDetail: { color: "#68756B", fontSize: 8, marginTop: 3 },
  rowActions: { flexDirection: "row", alignItems: "center", gap: 5 },
  roleBadge: { overflow: "hidden", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4, fontSize: 8, fontWeight: "900", textTransform: "capitalize" },
  adminRole: { color: "#7E22CE", backgroundColor: "#F3E8FF" },
  bursarRole: { color: "#1D4ED8", backgroundColor: "#DBEAFE" },
  teacherRole: { color: "#15803D", backgroundColor: "#E8F5EC" },
  iconButton: { width: 31, height: 31, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#E8F5EC" },
  deleteIconButton: { backgroundColor: "#FEF3F2" },
  disabled: { opacity: 0.5 },
});
