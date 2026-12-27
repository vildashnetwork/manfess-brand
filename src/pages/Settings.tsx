import { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { Shield, Database, Plus, Pencil, Trash2, Search, X, Users, UserCog, Loader2, Save, CalendarClock, DollarSign, Mail, Server, LockKeyhole } from "lucide-react";
import { CompactPageLoader } from "@/components/CompactPageLoader";
import { useLanguage } from "@/lib/language";
import { currentUser, getAuthToken } from "@/lib/auth";
import axios from "axios";

const API_BASE = import.meta.env.VITE_API_URL ?? "https://manfess-back-akyo.onrender.com/api";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type SchoolSettingsForm = {
  academicYear: string;
  section: "englophone";
  schoolStartTime: string;
  schoolEndTime: string;
  breakStart: string;
  breakEnd: string;
  periodDurationMinutes: number;
  periodsPerDay: number;
  schoolDays: string[];
  teacherPaymentMode: "hourly" | "monthly";
};

type PayrollClass = {
  id: string;
  className: string;
  department: string;
  cycle: string;
  ratePerPeriod: number;
};

type AppAccessAction = "confirm-payment" | "block" | "unblock";
type AppAccessStatus = {
  amountUsd: number;
  cycleDays: number;
  dueAt: string;
  paymentConfirmedAt: string | null;
  manuallyBlocked: boolean;
  blocked: boolean;
  blockedReason: "manual" | "payment_due" | null;
};

function isAppAccessStatus(value: unknown): value is AppAccessStatus {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const status = value as Record<string, unknown>;
  return typeof status.blocked === "boolean" && typeof status.dueAt === "string";
}

function formatAccessDate(value: string | null): string {
  if (!value) return "No payment recorded yet";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

const currentAcademicYear = () => {
  const now = new Date();
  const year = now.getFullYear();
  return now.getMonth() >= 8 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
};

const DEFAULT_SCHOOL_SETTINGS: SchoolSettingsForm = {
  academicYear: currentAcademicYear(),
  section: "englophone",
  schoolStartTime: "08:00",
  schoolEndTime: "14:00",
  breakStart: "10:15",
  breakEnd: "10:30",
  periodDurationMinutes: 45,
  periodsPerDay: 6,
  schoolDays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
  teacherPaymentMode: "hourly",
};

interface User {
  id: string;
  name: string;
  username: string;
  phone: string;
  email?: string;
  role: "teacher" | "admin" | "bursar";
  qualification?: string;
  subjectIds?: string[];
  classIds?: string[];
  acedemicYear: string;
  monthlySalary?: number;
  createdAt?: string;
  updatedAt?: string;
}

export function SettingsPage() {
  const { section, t } = useLanguage();
  const isAdmin = ["admin", "super_admin"].includes(currentUser()?.role ?? "");
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<User | null>(null);
  const [editingEmail, setEditingEmail] = useState<User | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [deleteLoading, setDeleteLoading] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"school" | "users" | "email" | "app-access">("school");
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettingsForm>(() => ({
    ...DEFAULT_SCHOOL_SETTINGS,
    section: "englophone",
  }));
  const [classes, setClasses] = useState<PayrollClass[]>([]);
  const [monthlySalaryDrafts, setMonthlySalaryDrafts] = useState<Record<string, number>>({});
  const [savingSchoolSettings, setSavingSchoolSettings] = useState(false);
  const [savingClassRates, setSavingClassRates] = useState(false);
  const [savingTeacherRates, setSavingTeacherRates] = useState(false);
  const [appAccess, setAppAccess] = useState<AppAccessStatus | null>(null);
  const [appAccessLoading, setAppAccessLoading] = useState(true);
  const [appAccessError, setAppAccessError] = useState("");
  const [appAccessAction, setAppAccessAction] = useState<AppAccessAction | "">("");

  // Check if ID is a MongoDB ObjectId
  const isDatabaseId = (id: string) => {
    return /^[0-9a-fA-F]{24}$/.test(id);
  };

  // Fetch users
  const fetchUsers = async () => {
    try {
      setLoading(true);
      const response = await axios.get(`${API_BASE}/users`, { params: { section } });
      if (response.data.success) {
        const emailById = new Map<string, string>();
        const token = getAuthToken();
        if (token) {
          try {
            const emailResponse = await axios.get(`${API_BASE}/auth/staff-emails`, {
              params: { section },
              headers: { Authorization: `Bearer ${token}` },
            });
            if (emailResponse.data.success && Array.isArray(emailResponse.data.data)) {
              for (const staff of emailResponse.data.data) {
                if (staff && typeof staff.id === "string") {
                  emailById.set(staff.id, typeof staff.email === "string" ? staff.email : "");
                }
              }
            }
          } catch (error: any) {
            toast.error(error.response?.data?.message || t("Could not load staff email addresses"));
          }
        }
        const mappedUsers = response.data.data.map((user: any) => ({
          id: user._id,
          name: user.name,
          username: user.username,
          phone: user.phone,
          email: emailById.get(user._id) || "",
          role: user.role || "teacher",
          qualification: user.qualification || "",
          subjectIds: user.subjectIds || [],
          classIds: user.classIds || [],
          monthlySalary: Number(user.monthlySalary) || 0,
          acedemicYear: user.acedemicYear,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt
        }));
        setUsers(mappedUsers);
        console.log("📚 Users loaded:", mappedUsers.length);
      }
    } catch (error: any) {
      toast.error(error.response?.data?.message || t("Failed to fetch users"));
      console.error("Error fetching users:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveTab("school");
    fetchUsers();
    fetchSchoolSettings();
  }, [section]);

  useEffect(() => {
    let active = true;
    axios.get(`${API_BASE}/access-status`)
      .then((response) => {
        if (!isAppAccessStatus(response.data?.data)) {
          throw new Error("The server returned an invalid app access status.");
        }
        if (active) setAppAccess(response.data.data);
      })
      .catch((error: unknown) => {
        const message = axios.isAxiosError<{ message?: string }>(error)
          ? error.response?.data?.message || "Could not load server access status."
          : error instanceof Error ? error.message : "Could not load server access status.";
        if (active) setAppAccessError(message);
      })
      .finally(() => {
        if (active) setAppAccessLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const fetchSchoolSettings = async () => {
    try {
      const [settingsResponse, classesResponse] = await Promise.all([
        axios.get(`${API_BASE}/settings`, { params: { section } }),
        axios.get(`${API_BASE}/classes`, { params: { section } }),
      ]);
      if (settingsResponse.data.success) {
        setSchoolSettings({
          ...DEFAULT_SCHOOL_SETTINGS,
          ...settingsResponse.data.data,
          section,
          teacherPaymentMode: settingsResponse.data.data.teacherPaymentMode === "monthly" ? "monthly" : "hourly",
        });
      }
      if (classesResponse.data.success) {
        setClasses(classesResponse.data.data.map((item: any) => ({
          id: item._id,
          className: item.className,
          department: item.department,
          cycle: item.cycle,
          ratePerPeriod: Number(item.ratePerPeriod ?? (item.cycle === "1st Cycle" ? 500 : 700)),
        })));
      }
    } catch (error: any) {
      toast.error(error.response?.data?.message || t("Failed to load school settings"));
    }
  };

  useEffect(() => {
    setMonthlySalaryDrafts(Object.fromEntries(
      users.filter((user) => user.role === "teacher").map((teacher) => [teacher.id, Number(teacher.monthlySalary) || 0])
    ));
  }, [users]);

  const saveSchoolSettings = async () => {
    setSavingSchoolSettings(true);
    try {
      const response = await axios.post(`${API_BASE}/settings`, { ...schoolSettings, section: "englophone" });
      setSchoolSettings({ ...schoolSettings, ...response.data.data, section: "englophone" });
      toast.success(t("School settings saved"));
    } catch (error: any) {
      toast.error(error.response?.data?.message || t("Could not save school settings"));
    } finally {
      setSavingSchoolSettings(false);
    }
  };

  const saveClassRates = async () => {
    setSavingClassRates(true);
    try {
      await Promise.all(classes.map((schoolClass) => axios.put(
        `${API_BASE}/classes/${schoolClass.id}`,
        { ratePerPeriod: schoolClass.ratePerPeriod }
      )));
      toast.success(t("Class period rates saved"));
    } catch (error: any) {
      toast.error(error.response?.data?.message || t("Could not save class period rates"));
    } finally {
      setSavingClassRates(false);
    }
  };

  const saveTeacherMonthlyAmounts = async () => {
    const teachers = users.filter((user) => user.role === "teacher");
    if (teachers.some((teacher) => Number(monthlySalaryDrafts[teacher.id] ?? 0) <= 0)) {
      toast.error(t("Enter a positive monthly amount for every teacher"));
      return;
    }
    setSavingTeacherRates(true);
    try {
      await Promise.all(teachers.map((teacher) => axios.patch(
        `${API_BASE}/users/${teacher.id}`,
        { monthlySalary: Number(monthlySalaryDrafts[teacher.id]) }
      )));
      setUsers((previous) => previous.map((user) => user.role === "teacher"
        ? { ...user, monthlySalary: Number(monthlySalaryDrafts[user.id]) }
        : user
      ));
      toast.success(t("Monthly teacher amounts saved"));
    } catch (error: any) {
      toast.error(error.response?.data?.message || t("Could not save teacher monthly amounts"));
    } finally {
      setSavingTeacherRates(false);
    }
  };

  const updateAppAccess = async (action: AppAccessAction) => {
    const confirmation = {
      "confirm-payment": {
        title: "Confirm $10 server payment",
        body: "Only confirm after receiving the payment. This opens the app for non-admin users for a new 30-day period.",
      },
      block: {
        title: "Block app access now",
        body: "Teachers, bursars, and other non-admin users will be blocked immediately. Administrators remain exempt.",
      },
      unblock: {
        title: "Remove manual block",
        body: "If the 30-day payment period has expired, non-admin users will still need a confirmed payment to regain access.",
      },
    }[action];
    if (!window.confirm(`${confirmation.title}\n\n${confirmation.body}`)) return;

    setAppAccessAction(action);
    setAppAccessError("");
    try {
      const response = await axios.patch(`${API_BASE}/access-control`, { action });
      if (!isAppAccessStatus(response.data?.data)) {
        throw new Error("The server returned an invalid app access status.");
      }
      setAppAccess(response.data.data);
      toast.success(
        action === "confirm-payment"
          ? "The $10 server payment is recorded. Access is open for 30 days."
          : action === "block"
            ? "The app is blocked for non-admin users."
            : "The manual block is removed. Overdue access still requires payment confirmation.",
      );
    } catch (error: unknown) {
      const message = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message || "Could not update app access."
        : error instanceof Error ? error.message : "Could not update app access.";
      setAppAccessError(message);
      toast.error(message);
    } finally {
      setAppAccessAction("");
    }
  };

  // Filter users
  const filteredUsers = useMemo(() => {
    return users.filter((user) => {
      // Search filter
      if (searchTerm && !`${user.name} ${user.username} ${user.phone} ${user.email ?? ""}`.toLowerCase().includes(searchTerm.toLowerCase())) {
        return false;
      }
      // Role filter
      if (roleFilter !== "all" && user.role !== roleFilter) {
        return false;
      }
      return true;
    });
  }, [users, searchTerm, roleFilter]);

  // Create user
  const createUser = async (userData: any) => {
    try {
      const response = await axios.post(`${API_BASE}/users`, userData);
      if (response.data.success) {
        toast.success(t("User added successfully"));
        await fetchUsers();
        setShowNew(false);
        return true;
      }
    } catch (error: any) {
      console.error("Error creating user:", error);
      if (error.response?.data?.message) {
        toast.error(t(error.response.data.message));
      } else {
        toast.error(t("Failed to create user"));
      }
      return false;
    }
  };

  // Update user
  const updateUser = async (id: string, userData: any) => {
    try {
      const response = await axios.put(`${API_BASE}/users/${id}`, userData);
      if (response.data.success) {
        toast.success(t("User updated successfully"));
        await fetchUsers();
        setEditing(null);
        return true;
      }
    } catch (error: any) {
      console.error("Error updating user:", error);
      if (error.response?.data?.message) {
        toast.error(t(error.response.data.message));
      } else {
        toast.error(t("Failed to update user"));
      }
      return false;
    }
  };

  const updateStaffEmail = async (id: string, email: string) => {
    const token = getAuthToken();
    if (!token) {
      throw new Error(t("Sign in as an administrator to change staff emails."));
    }
    const response = await axios.patch(
      `${API_BASE}/auth/users/${encodeURIComponent(id)}/email`,
      { email },
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!response.data.success) {
      throw new Error(response.data.message || t("Could not update staff email"));
    }
    const savedEmail = String(response.data.data?.email || "");
    setUsers((current) => current.map((user) => user.id === id ? { ...user, email: savedEmail } : user));
    toast.success(t("Staff email updated"));
  };

  // Delete user
  const deleteUser = async (id: string, name: string) => {
    if (!window.confirm(`${t("Are you sure you want to delete")} "${name}"?`)) return;

    setDeleteLoading(id);
    try {
      const response = await axios.delete(`${API_BASE}/users/${id}`);
      if (response.data.success) {
        toast.success(t("User deleted successfully"));
        await fetchUsers();
      }
    } catch (error: any) {
      console.error("Error deleting user:", error);
      toast.error(error.response?.data?.message || t("Failed to delete user"));
    } finally {
      setDeleteLoading(null);
    }
  };

  // Handle save (create or update)
  const handleSave = async (user: User) => {
    const userData = {
      name: user.name,
      username: user.username,
      phone: user.phone,
      role: user.role,
      acedemicYear: user.acedemicYear,
      qualification: user.qualification || "",
      subjectIds: user.subjectIds || [],
      classIds: user.classIds || [],
      section
    };

    const isExisting = user.id && isDatabaseId(user.id);

    if (isExisting) {
      return await updateUser(user.id, userData);
    } else {
      return await createUser(userData);
    }
  };

  // Get role badge color
  const getRoleBadge = (role: string) => {
    switch (role) {
      case "admin":
        return "bg-purple-100 text-purple-700";
      case "bursar":
        return "bg-blue-100 text-blue-700";
      case "teacher":
        return "bg-green-100 text-green-700";
      default:
        return "bg-stone-100 text-stone-700";
    }
  };

  if (loading) {
    return <CompactPageLoader label={t("Loading users...")} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">{t("School Settings")}</h1>
          <p className="text-sm text-black/60 mt-1">{t("Configure the school calendar, teacher pay, and user access.")}</p>
        </div>
        <div className="inline-flex w-fit rounded-xl border border-stone-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab("school")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${activeTab === "school" ? "bg-[#121212] text-white" : "text-black/60 hover:bg-stone-50"}`}
          >
            {t("School Setup")}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("users")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${activeTab === "users" ? "bg-[#121212] text-white" : "text-black/60 hover:bg-stone-50"}`}
          >
            {t("User Management")}
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab("email")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${activeTab === "email" ? "bg-[#121212] text-white" : "text-black/60 hover:bg-stone-50"}`}
            >
              <Mail className="size-4" /> {t("Email Center")}
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab("app-access")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${activeTab === "app-access" ? "bg-[#121212] text-white" : "text-black/60 hover:bg-stone-50"}`}
            >
              <Server className="size-4" /> App Access
            </button>
          )}
        </div>
      </div>

      {activeTab === "school" ? (
        <div className="space-y-5">
          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <CalendarClock className="size-5 text-brand" />
                <div>
                  <h2 className="font-display font-bold">{t("School Schedule & Pay Mode")}</h2>
                  <p className="text-xs text-black/50">{t("Settings apply to the selected academic year.")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={saveSchoolSettings}
                disabled={savingSchoolSettings}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#121212] px-4 py-2 text-sm font-semibold text-white hover:bg-black disabled:opacity-50"
              >
                <Save className="size-4" /> {savingSchoolSettings ? t("Saving...") : t("Save School Settings")}
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <SettingsField label={t("Academic Year")}>
                <input value={schoolSettings.academicYear} onChange={(event) => setSchoolSettings((current) => ({ ...current, academicYear: event.target.value }))} className={settingsInputClass} placeholder="2026-2027" />
              </SettingsField>
              <SettingsField label={t("School System")}>
                <div className={`${settingsInputClass} text-black/60`}>{t("Anglophone")}</div>
              </SettingsField>
              <SettingsField label={t("School Starts")}>
                <input type="time" value={schoolSettings.schoolStartTime} onChange={(event) => setSchoolSettings((current) => ({ ...current, schoolStartTime: event.target.value }))} className={settingsInputClass} />
              </SettingsField>
              <SettingsField label={t("School Ends")}>
                <input type="time" value={schoolSettings.schoolEndTime} onChange={(event) => setSchoolSettings((current) => ({ ...current, schoolEndTime: event.target.value }))} className={settingsInputClass} />
              </SettingsField>
              <SettingsField label={t("Break Starts")}>
                <input type="time" value={schoolSettings.breakStart} onChange={(event) => setSchoolSettings((current) => ({ ...current, breakStart: event.target.value }))} className={settingsInputClass} />
              </SettingsField>
              <SettingsField label={t("Break Ends")}>
                <input type="time" value={schoolSettings.breakEnd} onChange={(event) => setSchoolSettings((current) => ({ ...current, breakEnd: event.target.value }))} className={settingsInputClass} />
              </SettingsField>
              <SettingsField label={t("Period Duration (minutes)")}>
                <input type="number" min={10} max={120} value={schoolSettings.periodDurationMinutes} onChange={(event) => setSchoolSettings((current) => ({ ...current, periodDurationMinutes: Number(event.target.value) }))} className={settingsInputClass} />
              </SettingsField>
              <SettingsField label={t("Periods Per Day")}>
                <input type="number" min={1} max={12} value={schoolSettings.periodsPerDay} onChange={(event) => setSchoolSettings((current) => ({ ...current, periodsPerDay: Number(event.target.value) }))} className={settingsInputClass} />
              </SettingsField>
              <SettingsField label={t("Teacher Payment")}>
                <select value={schoolSettings.teacherPaymentMode} onChange={(event) => setSchoolSettings((current) => ({ ...current, teacherPaymentMode: event.target.value as SchoolSettingsForm["teacherPaymentMode"] }))} className={settingsInputClass}>
                  <option value="hourly">{t("Per period")}</option>
                  <option value="monthly">{t("Monthly")}</option>
                </select>
              </SettingsField>
            </div>

            <div className="mt-4">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-black/50">{t("School Days")}</p>
              <div className="flex flex-wrap gap-2">
                {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day) => {
                  const selected = schoolSettings.schoolDays.includes(day);
                  return (
                    <label key={day} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${selected ? "border-brand/30 bg-brand/5 text-brand" : "border-stone-200 text-black/60"}`}>
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => setSchoolSettings((current) => ({
                          ...current,
                          schoolDays: selected ? current.schoolDays.filter((item) => item !== day) : [...current.schoolDays, day],
                        }))}
                        className="accent-emerald-600"
                      />
                      {day}
                    </label>
                  );
                })}
              </div>
            </div>
          </section>

          {schoolSettings.teacherPaymentMode === "hourly" ? (
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <DollarSign className="size-5 text-brand" />
                  <div>
                    <h2 className="font-display font-bold">{t("Rate Per Period by Class")}</h2>
                    <p className="text-xs text-black/50">{t("Hourly payroll uses the rate attached to each scheduled class.")}</p>
                  </div>
                </div>
                <button type="button" onClick={saveClassRates} disabled={savingClassRates || !classes.length} className="rounded-lg border border-stone-200 px-3 py-2 text-xs font-semibold hover:bg-stone-50 disabled:opacity-50">
                  {savingClassRates ? t("Saving...") : t("Save Rates")}
                </button>
              </div>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {classes.map((schoolClass) => (
                  <label key={schoolClass.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-stone-100 bg-stone-50/70 px-2 py-2.5 sm:gap-3 sm:px-3">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{schoolClass.className} {t(schoolClass.department)}</span>
                      <span className="text-[11px] text-black/45">{t(schoolClass.cycle)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <input type="number" min={0} step={50} value={schoolClass.ratePerPeriod} onChange={(event) => setClasses((current) => current.map((item) => item.id === schoolClass.id ? { ...item, ratePerPeriod: Math.max(0, Number(event.target.value) || 0) } : item))} className="w-20 rounded-lg border border-stone-200 bg-white px-1.5 py-1.5 text-right text-sm font-semibold sm:w-24 sm:px-2" aria-label={`${schoolClass.className} ${schoolClass.department} ${t("rate per period")}`} />
                      <span className="text-xs text-black/50">FRS</span>
                    </span>
                  </label>
                ))}
              </div>
            </section>
          ) : (
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <DollarSign className="size-5 text-brand" />
                  <div>
                    <h2 className="font-display font-bold">{t("Monthly Amount by Teacher")}</h2>
                    <p className="text-xs text-black/50">{t("Set each teacher’s monthly salary amount.")}</p>
                  </div>
                </div>
                <button type="button" onClick={saveTeacherMonthlyAmounts} disabled={savingTeacherRates} className="rounded-lg border border-stone-200 px-3 py-2 text-xs font-semibold hover:bg-stone-50 disabled:opacity-50">
                  {savingTeacherRates ? t("Saving...") : t("Save Amounts")}
                </button>
              </div>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {users.filter((user) => user.role === "teacher").map((teacher) => (
                  <label key={teacher.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-stone-100 bg-stone-50/70 px-2 py-2.5 sm:gap-3 sm:px-3">
                    <span className="block min-w-0 flex-1 truncate text-sm font-semibold">{teacher.name}</span>
                    <span className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                      <input type="number" min={0} step={1000} value={monthlySalaryDrafts[teacher.id] ?? 0} onChange={(event) => setMonthlySalaryDrafts((current) => ({ ...current, [teacher.id]: Math.max(0, Number(event.target.value) || 0) }))} className="w-20 rounded-lg border border-stone-200 bg-white px-1.5 py-1.5 text-right text-sm font-semibold sm:w-28 sm:px-2" aria-label={`${teacher.name} monthly amount`} />
                      <span className="text-xs text-black/50">FRS</span>
                    </span>
                  </label>
                ))}
              </div>
              {users.every((user) => user.role !== "teacher") && <p className="text-sm text-black/50">{t("No teachers available.")}</p>}
            </section>
          )}
        </div>
      ) : activeTab === "email" && isAdmin ? (
        <EmailCenter />
      ) : activeTab === "app-access" && isAdmin ? (
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-start gap-3">
            <Server className="mt-0.5 size-5 shrink-0 text-brand" />
            <div>
              <h2 className="font-display text-lg font-bold">MANFESS Server Access</h2>
              <p className="mt-1 text-sm text-black/55">The $10 server payment covers 30 days. Only record a payment after it has been received.</p>
            </div>
          </div>
          {appAccessError && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{appAccessError}</div>}
          {appAccessLoading ? (
            <div className="flex items-center gap-2 py-5 text-sm text-black/50"><Loader2 className="size-4 animate-spin" /> Loading access status…</div>
          ) : appAccess ? (
            <>
              <div className={`flex items-start gap-3 rounded-xl border p-4 ${appAccess.blocked ? "border-red-200 bg-red-50" : "border-emerald-200 bg-emerald-50"}`}>
                <LockKeyhole className={`mt-0.5 size-5 shrink-0 ${appAccess.blocked ? "text-red-700" : "text-emerald-700"}`} />
                <div>
                  <h3 className="font-bold">{appAccess.blocked ? "App access is blocked" : "App access is active"}</h3>
                  <p className="mt-1 text-sm text-black/55">
                    {appAccess.blockedReason === "manual"
                      ? "Access was blocked manually by an administrator."
                      : appAccess.blockedReason === "payment_due"
                        ? "The 30-day payment period has ended."
                        : "Administrators always retain access."}
                  </p>
                </div>
              </div>
              <div className="mt-4 grid gap-2 rounded-xl bg-stone-50 p-4 text-sm sm:grid-cols-2">
                <p><strong>Payment:</strong> $10 USD every 30 days</p>
                <p><strong>Next payment due:</strong> {formatAccessDate(appAccess.dueAt)}</p>
                <p className="sm:col-span-2"><strong>Last payment confirmed:</strong> {formatAccessDate(appAccess.paymentConfirmedAt)}</p>
              </div>
              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void updateAppAccess("confirm-payment")}
                  disabled={Boolean(appAccessAction)}
                  className="min-h-11 rounded-xl bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand/90 disabled:opacity-50"
                >
                  {appAccessAction === "confirm-payment" ? "Saving…" : "Confirm $10 payment"}
                </button>
                {(!appAccess.blocked || appAccess.manuallyBlocked) && (
                  <button
                    type="button"
                    onClick={() => void updateAppAccess(appAccess.manuallyBlocked ? "unblock" : "block")}
                    disabled={Boolean(appAccessAction)}
                    className={`min-h-11 rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-50 ${appAccess.manuallyBlocked ? "border-stone-300 bg-white text-black/70 hover:bg-stone-50" : "border-red-200 bg-red-50 text-red-800 hover:bg-red-100"}`}
                  >
                    {appAccessAction === "block" ? "Blocking…" : appAccess.manuallyBlocked ? "Remove manual block" : "Block app now"}
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-black/55">App access status is unavailable. Retry by reopening School Settings.</p>
          )}
        </section>
      ) : (
        <>

          {/* Users Section */}
          <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <UserCog className="size-5 text-brand" />
                <h3 className="font-display font-bold">{t("User Management")}</h3>
                <span className="text-xs text-black/40">({filteredUsers.length} {t("users")})</span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowNew(true)}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-brand text-white text-sm font-bold hover:bg-brand/90 transition-colors"
                >
                  <Plus className="size-4" /> {t("Add User")}
                </button>
              </div>
            </div>

            {/* Filters */}
            <div className="px-5 py-3 border-b border-stone-200 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-black/40" />
                <input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={t("Search by name, username, phone...")}
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand text-sm"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-stone-200 bg-white text-sm font-medium"
              >
                <option value="all">{t("All Roles")}</option>
                <option value="admin">{t("Admin")}</option>
                <option value="bursar">{t("Bursar")}</option>
                <option value="teacher">{t("Teacher")}</option>
              </select>
            </div>

            {/* Users Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-left text-[10px] uppercase tracking-widest text-black/50 font-bold">
                  <tr>
                    <th className="px-5 py-3">{t("Name")}</th>
                    <th className="px-5 py-3">{t("Username")}</th>
                    <th className="px-5 py-3">{t("Phone")}</th>
                    <th className="px-5 py-3">{t("Email")}</th>
                    <th className="px-5 py-3">{t("Role")}</th>
                    <th className="px-5 py-3">{t("Academic Year")}</th>
                    <th className="px-5 py-3 text-right">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-12 text-black/40">
                        {t("No users found matching your filters.")}
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((user) => (
                      <tr key={user.id} className="hover:bg-stone-50">
                        <td className="px-5 py-3 font-semibold">{user.name}</td>
                        <td className="px-5 py-3 text-sm">{user.username}</td>
                        <td className="px-5 py-3 text-sm">{user.phone}</td>
                        <td className="px-5 py-3 text-sm">{user.email || <span className="text-black/35">{t("Not set")}</span>}</td>
                        <td className="px-5 py-3">
                          <span className={`text-xs px-2 py-1 rounded-full font-bold ${getRoleBadge(user.role)}`}>
                            {t(user.role)}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-sm">{user.acedemicYear}</td>
                        <td className="px-5 py-3 text-right">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingEmail(user)}
                              disabled={!getAuthToken()}
                              aria-label={`${t("Change email for")} ${user.name}`}
                              title={t("Change email")}
                              className="size-8 grid place-items-center rounded-lg hover:bg-emerald-50 text-emerald-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Mail className="size-3.5" />
                            </button>
                            <button
                              onClick={() => setEditing(user)}
                              className="size-8 grid place-items-center rounded-lg hover:bg-stone-100 text-black/60 transition-colors"
                            >
                              <Pencil className="size-3.5" />
                            </button>
                            <button
                              onClick={() => deleteUser(user.id, user.name)}
                              disabled={deleteLoading === user.id}
                              className="size-8 grid place-items-center rounded-lg hover:bg-red-50 text-red-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {deleteLoading === user.id ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="size-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* System Cards */}
          <div className="grid gap-4">
            <Card icon={Shield} title={t("Security & Roles")} desc={t("Teachers see Mark Entry, Classes and Report Cards only. Settings, Teachers and Promotion are hidden from non-admin roles.")}>
              <span className="text-xs px-2 py-1 rounded-full bg-brand/10 text-brand font-bold">{t("Active")}</span>
            </Card>
          </div>
        </>
      )}

      {/* User Dialog */}
      {activeTab === "users" && editingEmail && (
        <StaffEmailDialog
          user={editingEmail}
          onSave={async (email) => {
            await updateStaffEmail(editingEmail.id, email);
            setEditingEmail(null);
          }}
          onCancel={() => setEditingEmail(null)}
        />
      )}
      {activeTab === "users" && (editing || showNew) && (
        <UserDialog
          initial={editing ?? {
            id: "u_" + Math.random().toString(36).slice(2, 9),
            name: "",
            username: "",
            phone: "",
            role: "teacher",
            acedemicYear: new Date().getFullYear() + "-" + (new Date().getFullYear() + 1),
            qualification: "",
            subjectIds: [],
            classIds: []
          }}
          onSave={handleSave}
          onCancel={() => { setEditing(null); setShowNew(false); }}
        />
      )}
    </div>
  );
}

type EmailRecipient = {
  id: string;
  name: string;
  username: string;
  role: string;
  email: string;
};

const EMAIL_ROLES = [
  { label: "Teachers", value: "teacher" },
  { label: "Bursars", value: "bursar" },
  { label: "Admins", value: "admin" },
  { label: "Super admins", value: "super_admin" },
];

function EmailCenter() {
  const [recipients, setRecipients] = useState<EmailRecipient[]>([]);
  const [loadingRecipients, setLoadingRecipients] = useState(true);
  const [recipientError, setRecipientError] = useState("");
  const [search, setSearch] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [heading, setHeading] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    const loadRecipients = async () => {
      setLoadingRecipients(true);
      setRecipientError("");
      const token = getAuthToken();
      if (!token) {
        setRecipientError("Sign in again as an administrator to send emails.");
        setLoadingRecipients(false);
        return;
      }
      try {
        const response = await axios.get(`${API_BASE}/auth/email/recipients`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.data.success || !Array.isArray(response.data.data)) {
          throw new Error(response.data.message || "The server returned an invalid recipient list.");
        }
        if (active) setRecipients(response.data.data);
      } catch (error: any) {
        if (active) setRecipientError(error.response?.data?.message || error.message || "Could not load staff recipients.");
      } finally {
        if (active) setLoadingRecipients(false);
      }
    };
    void loadRecipients();
    return () => {
      active = false;
    };
  }, []);

  const filteredRecipients = useMemo(() => {
    const query = search.trim().toLowerCase();
    return recipients.filter((recipient) =>
      !query || `${recipient.name} ${recipient.username} ${recipient.email} ${recipient.role}`.toLowerCase().includes(query)
    );
  }, [recipients, search]);

  const recipientCount = useMemo(() => {
    const addresses = new Set<string>();
    for (const recipient of recipients) {
      const selected = roles.includes(recipient.role) || userIds.includes(recipient.id);
      if (selected && EMAIL_PATTERN.test(recipient.email.trim())) addresses.add(recipient.email.trim().toLowerCase());
    }
    return addresses.size;
  }, [recipients, roles, userIds]);

  const toggleRole = (role: string) => {
    setRoles((current) => current.includes(role) ? current.filter((item) => item !== role) : [...current, role]);
  };
  const toggleUser = (id: string) => {
    setUserIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  const sendCampaign = async () => {
    if (recipientCount === 0) {
      toast.error("Choose at least one staff member with a valid email address.");
      return;
    }
    if (!subject.trim() || !heading.trim() || !body.trim()) {
      toast.error("Enter an email subject, heading, and message.");
      return;
    }
    if (!window.confirm(`Send this email to ${recipientCount} staff member${recipientCount === 1 ? "" : "s"}?`)) return;
    const token = getAuthToken();
    if (!token) {
      toast.error("Sign in again as an administrator to send emails.");
      return;
    }
    setSending(true);
    try {
      const response = await axios.post(
        `${API_BASE}/auth/email/send`,
        { subject, heading, body, roles, userIds },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!response.data.success) throw new Error(response.data.message || "Could not send email.");
      toast.success(response.data.message || `Email accepted for ${response.data.data?.recipientCount ?? recipientCount} recipients.`);
    } catch (error: any) {
      toast.error(error.response?.data?.message || error.message || "Could not send email.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)]">
      <section className="space-y-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Mail className="size-5" /></span>
          <div>
            <h2 className="font-display text-lg font-bold">Email Center</h2>
            <p className="mt-1 text-sm text-black/55">Write a school update and choose staff by role or by name. Only staff with an email address can receive it.</p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-bold text-black/60">Email subject</span>
            <input maxLength={160} value={subject} onChange={(event) => setSubject(event.target.value)} className={settingsInputClass} placeholder="A clear subject for your staff" />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-bold text-black/60">Large heading</span>
            <input maxLength={120} value={heading} onChange={(event) => setHeading(event.target.value)} className={settingsInputClass} placeholder="The title shown at the top of the email" />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-bold text-black/60">Message</span>
            <textarea
              maxLength={10000}
              rows={8}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              className={`${settingsInputClass} resize-y`}
              placeholder="Write your message here. Leave a blank line between paragraphs."
            />
          </label>
        </div>

        <div>
          <h3 className="mb-2 text-sm font-bold">Send to roles</h3>
          <div className="flex flex-wrap gap-2">
            {EMAIL_ROLES.map((role) => (
              <label key={role.value} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${roles.includes(role.value) ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-stone-200 text-black/60"}`}>
                <input type="checkbox" checked={roles.includes(role.value)} onChange={() => toggleRole(role.value)} className="accent-emerald-700" />
                {role.label}
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold">Or choose people</h3>
              <p className="text-xs text-black/50">You can combine individual people and roles.</p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-black/35" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} className={`${settingsInputClass} pl-9`} placeholder="Search staff" />
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto rounded-xl border border-stone-200 divide-y divide-stone-100">
            {loadingRecipients ? (
              <p className="p-4 text-sm text-black/50"><Loader2 className="mr-2 inline size-4 animate-spin" />Loading staff…</p>
            ) : recipientError ? (
              <p className="p-4 text-sm text-red-700">{recipientError}</p>
            ) : filteredRecipients.length ? filteredRecipients.map((recipient) => (
              <label key={recipient.id}               className={`flex items-center gap-3 px-3 py-2.5 ${EMAIL_PATTERN.test(recipient.email.trim()) ? "cursor-pointer hover:bg-stone-50" : "opacity-50"}`}>
                <input
                  type="checkbox"
                  checked={userIds.includes(recipient.id)}
              disabled={!EMAIL_PATTERN.test(recipient.email.trim())}
                  onChange={() => toggleUser(recipient.id)}
                  className="accent-emerald-700"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{recipient.name}</span>
              <span className="block truncate text-xs text-black/50">{EMAIL_PATTERN.test(recipient.email.trim()) ? recipient.email : "No valid email address set"}</span>
                </span>
                <span className="shrink-0 rounded-full bg-stone-100 px-2 py-1 text-[10px] font-bold capitalize text-black/55">
                  {roles.includes(recipient.role) ? `${recipient.role} role` : recipient.role.replace("_", " ")}
                </span>
              </label>
            )) : (
              <p className="p-4 text-sm text-black/50">No staff match your search.</p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void sendCampaign()}
          disabled={sending || recipientCount === 0 || recipientCount > 1000 || !subject.trim() || !heading.trim() || !body.trim()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f5130] px-4 py-3 text-sm font-bold text-white hover:bg-[#0b4227] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        >
          {sending ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
          {sending ? "Sending…" : recipientCount > 1000 ? "Select no more than 1,000 staff" : `Send to ${recipientCount} staff`}
        </button>
      </section>

      <aside className="h-fit overflow-hidden rounded-2xl border border-stone-200 bg-[#f1f5f2] shadow-sm">
        <div className="bg-[#0f5130] px-6 py-5 text-white">
          <p className="text-xs font-bold tracking-[0.2em] text-emerald-100">MANFESS</p>
          <p className="mt-1 text-[10px] tracking-widest text-emerald-50">EVENING SCHOOL</p>
        </div>
        <div className="m-3 rounded-xl bg-white p-6">
          <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">School update</p>
          <h2 className="mt-2 break-words font-display text-2xl font-bold text-[#17231b]">{heading || "Your email heading"}</h2>
          <p className="mt-4 text-sm text-black/70">Hello,</p>
          <p className="mt-3 min-h-24 whitespace-pre-wrap break-words text-sm leading-7 text-black/70">{body || "Your message preview will appear here."}</p>
          <span className="mt-5 inline-block rounded-lg bg-[#0f5130] px-4 py-2.5 text-xs font-bold text-white">Open MANFESS</span>
        </div>
        <p className="px-6 pb-5 text-[10px] leading-5 text-black/50">Preview only · emails are sent to each selected staff member separately.</p>
      </aside>
    </div>
  );
}

function StaffEmailDialog({
  user,
  onSave,
  onCancel,
}: {
  user: User;
  onSave: (email: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useLanguage();
  const [email, setEmail] = useState(user.email ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail && (normalizedEmail.length > 254 || !EMAIL_PATTERN.test(normalizedEmail))) {
      setError(t("Enter a valid email address."));
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(normalizedEmail);
    } catch (saveError) {
      const message = axios.isAxiosError<{ message?: string }>(saveError)
        ? saveError.response?.data?.message || saveError.message
        : saveError instanceof Error
          ? saveError.message
          : t("Could not update staff email");
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4" onClick={onCancel}>
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <h3 className="font-display font-bold text-xl mb-1">{t("Change staff email")}</h3>
        <p className="text-sm font-semibold text-black/75 mb-4">{user.name}</p>
        <label className="block text-[10px] uppercase tracking-widest font-bold text-black/50 mb-1">
          {t("Email address")}
        </label>
        <input
          autoComplete="email"
          autoFocus
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setError("");
          }}
          className="w-full px-3 py-2.5 rounded-lg border border-stone-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          placeholder="name@example.com"
        />
        <p className="mt-3 text-xs leading-5 text-black/55">
          {t("Directly changing this value removes the previous Google link. Emails entered here are not verified by Google.")}
        </p>
        {error && <p role="alert" className="mt-3 text-xs text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 mt-6">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="px-4 py-2.5 rounded-xl border border-stone-200 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50"
          >
            {t("Cancel")}
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand text-white text-sm font-semibold hover:bg-brand/90 disabled:opacity-50"
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            {saving ? t("Saving...") : t("Save email")}
          </button>
        </div>
      </div>
    </div>
  );
}

// User Dialog Component
function UserDialog({
  initial,
  onSave,
  onCancel
}: {
  initial: User;
  onSave: (user: User) => Promise<boolean | void>;
  onCancel: () => void;
}) {
  const { t } = useLanguage();
  const [form, setForm] = useState<User>(initial);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const set = <K extends keyof User>(k: K, v: User[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    // Clear error for this field
    if (errors[k]) {
      setErrors((e) => ({ ...e, [k]: "" }));
    }
  };

  const validate = () => {
    const newErrors: { [key: string]: string } = {};

    if (!form.name.trim()) {
      newErrors.name = t("Name is required");
    }
    if (!form.username.trim()) {
      newErrors.username = t("Username is required");
    } else if (form.username.length < 3) {
      newErrors.username = t("Username must be at least 3 characters");
    }
    if (!form.phone.trim()) {
      newErrors.phone = t("Phone number is required");
    } else if (!/^[0-9+\-\s()]{8,}$/.test(form.phone)) {
      newErrors.phone = t("Invalid phone number format");
    }
    if (!form.role) {
      newErrors.role = t("Role is required");
    }
    if (!form.acedemicYear) {
      newErrors.acedemicYear = t("Academic year is required");
    } else if (!/^\d{4}-\d{4}$/.test(form.acedemicYear)) {
      newErrors.acedemicYear = t("Use format YYYY-YYYY (e.g., 2024-2025)");
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) return;

    setSaving(true);
    try {
      await onSave(form);
    } catch (error) {
      console.error("Save error:", error);
    } finally {
      setSaving(false);
    }
  };

  const isEditing = initial.id && !initial.id.startsWith("u_");

  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4" onClick={onCancel}>
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-display font-bold text-xl mb-1">
          {isEditing ? t("Edit User") : t("Add User")}
        </h3>
        <p className="text-xs text-black/50 mb-5">
          {isEditing ? t("Update user details below.") : t("Create a new user account.")}
        </p>

        <div className="space-y-4">
          <div>
            <label className="block text-[10px] uppercase tracking-widest font-bold text-black/50">{t("Full Name")}*</label>
            <input
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              className={`w-full px-3 py-2 rounded-lg border ${errors.name ? 'border-red-500' : 'border-stone-200'} bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors`}
              placeholder={t("Example: Jean Dupont")}
            />
            {errors.name && <p className="text-xs text-red-500 mt-1">{errors.name}</p>}
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-widest font-bold text-black/50">{t("Username")}*</label>
            <input
              value={form.username}
              onChange={(e) => set("username", e.target.value)}
              className={`w-full px-3 py-2 rounded-lg border ${errors.username ? 'border-red-500' : 'border-stone-200'} bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors`}
              placeholder="johndoe"
            />
            {errors.username && <p className="text-xs text-red-500 mt-1">{errors.username}</p>}
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-widest font-bold text-black/50">{t("Phone")}*</label>
            <input
              value={form.phone}
              onChange={(e) => set("phone", e.target.value)}
              className={`w-full px-3 py-2 rounded-lg border ${errors.phone ? 'border-red-500' : 'border-stone-200'} bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors`}
              placeholder="+237 6XX XXX XXX"
            />
            {errors.phone && <p className="text-xs text-red-500 mt-1">{errors.phone}</p>}
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-widest font-bold text-black/50">{t("Role")}*</label>
            <select
              value={form.role}
              onChange={(e) => set("role", e.target.value as "teacher" | "admin" | "bursar")}
              className={`w-full px-3 py-2 rounded-lg border ${errors.role ? 'border-red-500' : 'border-stone-200'} bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors`}
            >
              <option value="teacher">{t("Teacher")}</option>
              <option value="admin">{t("Admin")}</option>
              <option value="bursar">{t("Bursar")}</option>
            </select>
            {errors.role && <p className="text-xs text-red-500 mt-1">{errors.role}</p>}
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-widest font-bold text-black/50">{t("Academic Year")}*</label>
            <input
              value={form.acedemicYear}
              onChange={(e) => set("acedemicYear", e.target.value)}
              className={`w-full px-3 py-2 rounded-lg border ${errors.acedemicYear ? 'border-red-500' : 'border-stone-200'} bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition-colors`}
              placeholder="2024-2025"
            />
            {errors.acedemicYear && <p className="text-xs text-red-500 mt-1">{errors.acedemicYear}</p>}
          </div>

          {form.role === "teacher" && (
            <div className="p-3 bg-stone-50 rounded-lg text-xs text-black/60">
              <p>{t("Teachers can access: Mark Entry, Classes, Report Cards")}</p>
            </div>
          )}
          {form.role === "admin" && (
            <div className="p-3 bg-purple-50 rounded-lg text-xs text-purple-700">
              <p>{t("Admins have full access to all features and settings.")}</p>
            </div>
          )}
          {form.role === "bursar" && (
            <div className="p-3 bg-blue-50 rounded-lg text-xs text-blue-700">
              <p>{t("Bursars can manage fees, payments, and financial reports.")}</p>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-6">
          <button
            onClick={onCancel}
            className="px-4 py-2.5 rounded-xl border border-stone-200 text-sm font-semibold hover:bg-stone-50 transition-colors"
            disabled={saving}
          >
            {t("Cancel")}
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand text-white text-sm font-semibold hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            {saving ? t("Saving...") : isEditing ? t("Update User") : t("Create User")}
          </button>
        </div>
      </div>
    </div>
  );
}

function Card({ icon: Icon, title, desc, children }: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  desc: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-stone-200 rounded-2xl p-5 flex items-start gap-4">
      <div className="size-10 rounded-xl bg-brand/10 text-brand grid place-items-center shrink-0">
        <Icon className="size-5" />
      </div>
      <div className="flex-1 min-w-0">
        <h3 className="font-display font-bold">{title}</h3>
        <p className="text-xs text-black/60 mt-1 max-w-md">{desc}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

const settingsInputClass = "w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand";

function SettingsField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[10px] font-bold uppercase tracking-widest text-black/50">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}