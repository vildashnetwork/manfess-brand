import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { apiPost } from "../api";
import type { User } from "../types";
import { uploadStudentPhoto } from "../studentPhoto";
import { downloadReportPdf } from "./ReportCardDownload";
import { AcademicSelect } from "./AcademicSelect";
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
  itemId,
  recordId,
  useRecords,
  type EditForm,
  type FormReviewItem,
  type RecordItem,
} from "./PortalUi";

type FeeType = "tuition" | "registration";
type FeeFilter = "all" | "fully-paid" | "partial" | "debtors";
type ExportAction = "" | "pdf" | "csv" | "print";

interface FeePlan {
  tuitionFee: number;
  tuitionFeePaid: number;
  tuitionInstallments: number;
  tuitionInstallmentsPaid: number;
  registrationFeeRequired: boolean;
  registrationFeeAmount: number;
  registrationFeePaid: number;
  registrationDue: number;
  tuitionDue: number;
  totalFee: number;
}

interface FeeRow {
  student: RecordItem;
  schoolClass?: RecordItem;
  plan: FeePlan;
  feesPaid: number;
  feesDue: number;
  status: "Fully Paid" | "Partial" | "Owing";
  hasPayment: boolean;
}

interface ReceiptInfo {
  studentName: string;
  className?: string;
  matricule?: string;
  feeType: "tuition" | "registration" | "enrollment";
  installmentNumber?: number;
  amountPaid: number;
  newBalance: number;
  totalFee: number;
  receiptNo: string;
  paidAt: Date | string;
}

const COLORS = {
  ink: "#17231B",
  muted: "#68756B",
  line: "#E1E9E2",
  white: "#FFFFFF",
  soft: "#F6FAF6",
  green: "#15803D",
  darkGreen: "#14532D",
  greenSoft: "#E8F5EC",
  red: "#B42318",
  redSoft: "#FEF3F2",
  gold: "#D5AF52",
  amber: "#B45309",
  amberSoft: "#FFF7ED",
};

function numeric(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

function getFeePlan(student: RecordItem, schoolClass?: RecordItem): FeePlan {
  const tuitionFee = numeric(student.tuitionFee ?? schoolClass?.tuitionFee);
  const tuitionFeePaid = numeric(student.tuitionFeePaid ?? student.feesPaid);
  const tuitionInstallments = Math.max(1, numeric(student.tuitionInstallments ?? schoolClass?.tuitionInstallments) || 1);
  const tuitionInstallmentsPaid = numeric(student.tuitionInstallmentsPaid);
  const registrationFeeRequired = Boolean(student.registrationFeeRequired ?? schoolClass?.registrationFeeRequired);
  const registrationFeeAmount = registrationFeeRequired
    ? numeric(student.registrationFeeAmount ?? schoolClass?.registrationFeeAmount)
    : 0;
  const registrationFeePaid = numeric(student.registrationFeePaid);
  return {
    tuitionFee,
    tuitionFeePaid,
    tuitionInstallments,
    tuitionInstallmentsPaid,
    registrationFeeRequired,
    registrationFeeAmount,
    registrationFeePaid,
    registrationDue: Math.max(0, registrationFeeAmount - registrationFeePaid),
    tuitionDue: Math.max(0, tuitionFee - tuitionFeePaid),
    totalFee: tuitionFee + registrationFeeAmount,
  };
}

function makeReceiptNo(): string {
  const date = new Date();
  const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  return `MAN-${ymd}-${Math.floor(1000 + Math.random() * 9000)}`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? "").replace(/\r?\n/g, " ").trim();
  const safe = /^[\t ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function localDateString(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function classNameOf(schoolClass?: RecordItem): string {
  return String(schoolClass?.className ?? schoolClass?.fullName ?? schoolClass?.name ?? "—");
}

function receiptDescription(receipt: ReceiptInfo): string {
  if (receipt.feeType === "registration") return "Registration fee";
  if (receipt.feeType === "enrollment") return "Enrollment / upfront payment";
  return `Tuition installment ${receipt.installmentNumber ?? ""}`.trim();
}

function receiptHtml(receipt: ReceiptInfo): string {
  const paidAt = new Date(receipt.paidAt);
  const paidDate = Number.isNaN(paidAt.getTime()) ? new Date().toLocaleString() : paidAt.toLocaleString();
  const paidInFull = receipt.newBalance <= 0;
  return `<!doctype html>
    <html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
    <style>
      @page{size:A4 portrait;margin:16mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#141414;padding:0}
      .head{background:#0a3d2e;color:#fff;padding:18px 20px;border-radius:10px 10px 0 0}
      .head h1{margin:0;font-size:20px;letter-spacing:1px}.head p{margin:4px 0 0;font-size:12px;opacity:.9}
      .meta{display:flex;justify-content:space-between;gap:10px;font-size:11px;padding:10px 18px;background:#f3f5f4;border-bottom:1px solid #e3e6e5}
      .body{border:1px solid #e3e6e5;border-top:0;border-radius:0 0 10px 10px;padding:20px}
      .muted{color:#6b6b6b}.row{display:flex;justify-content:space-between;gap:12px;padding:8px 0;font-size:12px;border-bottom:1px dashed #ececec}
      .row strong{text-align:right}.amount{margin:18px 0;background:#f3f5f4;border-radius:10px;padding:16px 18px;display:flex;justify-content:space-between;align-items:center}
      .amount .label{font-size:11px;color:#6b6b6b;text-transform:uppercase;letter-spacing:1px}.amount .value{font-size:20px;font-weight:800}
      .status{display:inline-block;margin-top:10px;padding:6px 12px;border-radius:999px;font-size:10px;font-weight:800;letter-spacing:1px}
      .paid{background:#dcfce7;color:#15803d}.partial{background:#fef3c7;color:#b45309}
      .sign{margin-top:32px;border-top:1px solid #ddd;width:180px;padding-top:6px;font-size:10px;color:#6b6b6b}
      .foot{margin-top:22px;font-size:10px;color:#8a8a8a}
    </style></head><body>
      <div class="head"><h1>MANFESS SCHOOL</h1><p>Official Fee Payment Receipt</p></div>
      <div class="meta"><span>Receipt No: <strong>${escapeHtml(receipt.receiptNo)}</strong></span><span>Date: ${escapeHtml(paidDate)}</span></div>
      <div class="body">
        <div class="muted" style="font-size:11px">Received with thanks from</div>
        <div style="font-size:18px;font-weight:800;margin:4px 0 12px">${escapeHtml(receipt.studentName)}</div>
        ${receipt.className ? `<div class="row"><span class="muted">Class</span><strong>${escapeHtml(receipt.className)}</strong></div>` : ""}
        ${receipt.matricule ? `<div class="row"><span class="muted">Matricule</span><strong>${escapeHtml(receipt.matricule)}</strong></div>` : ""}
        <div class="row"><span class="muted">Payment for</span><strong>${escapeHtml(receiptDescription(receipt))}</strong></div>
        <div class="row"><span class="muted">Total fees</span><strong>${receipt.totalFee.toLocaleString()} XAF</strong></div>
        <div class="amount"><span class="label">Amount Paid</span><span class="value">${receipt.amountPaid.toLocaleString()} XAF</span></div>
        <div class="row"><span class="muted">Balance remaining</span><strong>${receipt.newBalance.toLocaleString()} XAF</strong></div>
        <span class="status ${paidInFull ? "paid" : "partial"}">${paidInFull ? "FULLY PAID" : "PARTIAL PAYMENT"}</span>
        <div class="sign">Authorised Signature</div>
        <div class="foot">This is a computer-generated receipt. Keep it for your records. · MANFESS School</div>
      </div>
    </body></html>`;
}

function notice(title: string, message: string) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

export function FeesScreen({ user }: { user: User }) {
  const students = useRecords("/students");
  const classes = useRecords("/classes");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [feeFilter, setFeeFilter] = useState<FeeFilter>("all");
  const [payingStudent, setPayingStudent] = useState<RecordItem | null>(null);
  const [paymentType, setPaymentType] = useState<FeeType>("tuition");
  const [paymentAmountText, setPaymentAmountText] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);
  const [studentForm, setStudentForm] = useState<EditForm | null>(null);
  const [savingStudent, setSavingStudent] = useState(false);
  const [exporting, setExporting] = useState<ExportAction>("");
  const [exportError, setExportError] = useState("");
  const [exportMessage, setExportMessage] = useState("");
  const [width, setWidth] = useState(0);

  const isWide = width >= 760;
  const classById = useMemo(
    () => new Map(classes.items.map((schoolClass) => [recordId(schoolClass), schoolClass])),
    [classes.items],
  );
  const getRow = (student: RecordItem): FeeRow => {
    const schoolClass = classById.get(itemId(student.classId));
    const plan = getFeePlan(student, schoolClass);
    const feesPaid = Math.max(0, numeric(
      student.feesPaid ?? plan.tuitionFeePaid + plan.registrationFeePaid,
    ));
    const feesDue = Math.max(0, numeric(student.feesDue ?? plan.totalFee - feesPaid));
    const status: FeeRow["status"] = feesDue <= 0
      ? "Fully Paid"
      : feesDue < plan.totalFee
        ? "Partial"
        : "Owing";
    const payments = Array.isArray(student.feePayments) ? student.feePayments : [];
    return {
      student,
      schoolClass,
      plan,
      feesPaid,
      feesDue,
      status,
      hasPayment: feesPaid > 0 || payments.length > 0,
    };
  };

  const classStudents = useMemo(() => students.items.filter((student) =>
    classFilter === "all" || itemId(student.classId) === classFilter,
  ), [classFilter, students.items]);
  const stats = useMemo(() => {
    const rows = classStudents.map(getRow);
    const totalPaid = rows.reduce((sum, row) => sum + row.feesPaid, 0);
    const totalDue = rows.reduce((sum, row) => sum + row.feesDue, 0);
    const totalFees = totalPaid + totalDue;
    const debtors = rows.filter((row) => row.feesDue > 0);
    return {
      totalStudents: rows.length,
      totalPaid,
      totalDue,
      totalFees,
      fullyPaidCount: rows.filter((row) => row.feesDue === 0).length,
      debtorsCount: debtors.length,
      collectionRate: totalFees > 0 ? (totalPaid / totalFees) * 100 : 0,
      averageDue: rows.length ? totalDue / rows.length : 0,
    };
  }, [classStudents, classById]);

  const feeRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return classStudents
      .map(getRow)
      .filter((row) => {
        const student = row.student;
        if (query && ![
          entityName(student),
          student.parentName,
          student.parentPhone,
          student.admissionNumber,
          student.matricule,
        ].some((value) => String(value ?? "").toLowerCase().includes(query))) return false;
        if (feeFilter === "debtors" && row.feesDue === 0) return false;
        if (feeFilter === "fully-paid" && row.feesDue > 0) return false;
        if (feeFilter === "partial" && (row.feesDue === 0 || row.feesDue >= row.plan.totalFee)) return false;
        return true;
      })
      .sort((first, second) => entityName(first.student).localeCompare(entityName(second.student)));
  }, [classStudents, classById, feeFilter, search]);

  const loading = students.loading || classes.loading;
  const loadError = students.error || classes.error;
  const paymentAmount = Math.max(0, numeric(paymentAmountText));
  const paymentPlan = payingStudent
    ? getFeePlan(payingStudent, classById.get(itemId(payingStudent.classId)))
    : null;
  const installmentNumber = paymentPlan ? paymentPlan.tuitionInstallmentsPaid + 1 : 1;
  const expectedTuitionInstallment = paymentPlan
    ? installmentNumber >= paymentPlan.tuitionInstallments
      ? paymentPlan.tuitionDue
      : Math.min(
        paymentPlan.tuitionDue,
        Math.round((paymentPlan.tuitionFee / paymentPlan.tuitionInstallments) * 100) / 100,
      )
    : 0;
  const maxPayment = paymentPlan
    ? paymentType === "registration" ? paymentPlan.registrationDue : paymentPlan.tuitionDue
    : 0;
  const remainingAfterPayment = Math.max(0, maxPayment - paymentAmount);

  const refresh = () => {
    students.refresh();
    classes.refresh();
  };

  const startPayment = (student: RecordItem) => {
    const plan = getFeePlan(student, classById.get(itemId(student.classId)));
    if (plan.registrationDue > 0) {
      setPaymentType("registration");
      setPaymentAmountText(String(plan.registrationDue));
    } else if (plan.tuitionDue > 0) {
      const nextInstallment = plan.tuitionInstallmentsPaid + 1;
      const suggested = nextInstallment >= plan.tuitionInstallments
        ? plan.tuitionDue
        : Math.min(plan.tuitionDue, Math.round((plan.tuitionFee / plan.tuitionInstallments) * 100) / 100);
      setPaymentType("tuition");
      setPaymentAmountText(String(suggested));
    } else {
      notice("Fees up to date", "This student has no remaining fees.");
      return;
    }
    setPayingStudent(student);
  };

  const changePaymentType = (nextType: FeeType) => {
    if (!paymentPlan) return;
    if (nextType === "registration") {
      setPaymentAmountText(String(paymentPlan.registrationDue));
    } else {
      setPaymentAmountText(String(expectedTuitionInstallment));
    }
    setPaymentType(nextType);
  };

  const paymentTypes: FeeType[] = paymentPlan
    ? [
      ...(paymentPlan.registrationDue > 0 ? ["registration" as const] : []),
      ...(paymentPlan.registrationDue <= 0 && paymentPlan.tuitionDue > 0 ? ["tuition" as const] : []),
    ]
    : [];

  const makeReceiptInfo = (
    student: RecordItem,
    fields: Partial<ReceiptInfo>,
  ): ReceiptInfo => {
    const plan = getFeePlan(student, classById.get(itemId(student.classId)));
    return {
      studentName: entityName(student),
      className: classNameOf(classById.get(itemId(student.classId))),
      matricule: String(student.matricule ?? student.admissionNumber ?? ""),
      feeType: fields.feeType ?? "enrollment",
      installmentNumber: fields.installmentNumber,
      amountPaid: numeric(fields.amountPaid),
      newBalance: numeric(fields.newBalance),
      totalFee: numeric(fields.totalFee ?? plan.totalFee),
      receiptNo: fields.receiptNo ?? makeReceiptNo(),
      paidAt: fields.paidAt ?? new Date(),
    };
  };

  const printReceipt = async (receipt: ReceiptInfo) => {
    await Print.printAsync({ html: receiptHtml(receipt) });
  };

  const downloadReceipt = async (receipt: ReceiptInfo) => {
    const result = await downloadReportPdf({
      html: receiptHtml(receipt),
      title: `receipt-${receipt.receiptNo}.pdf`,
    });
    if (result === "cancelled") notice("Receipt not saved", "The PDF save was cancelled.");
    else notice("Receipt ready", result === "saved" ? "Receipt saved as a PDF." : "Receipt is ready to share or print.");
  };

  const recordPayment = async (withPrint: boolean) => {
    if (!payingStudent || !paymentPlan || savingPayment) return;
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      notice("Invalid amount", "Enter an amount greater than zero.");
      return;
    }
    if (paymentAmount > maxPayment) {
      notice(
        "Amount is too high",
        `The maximum outstanding ${paymentType} fee is ${maxPayment.toLocaleString()} XAF.`,
      );
      return;
    }
    const student = payingStudent;
    const plan = paymentPlan;
    const feeType = paymentType;
    setSavingPayment(true);
    let response: RecordItem;
    try {
      response = await apiPost<RecordItem>(
        `/students/${encodeURIComponent(recordId(student))}/pay-fees`,
        {
          amount: paymentAmount,
          feeType,
          installmentNumber: feeType === "tuition" ? installmentNumber : undefined,
          recordedBy: user.name || user.username || "admin",
        },
      );
    } catch (error) {
      notice("Could not record payment", errorMessage(error));
      return;
    } finally {
      setSavingPayment(false);
    }

    setPayingStudent(null);
    students.refresh();
    const emailNotificationWarning = String(response.emailNotificationWarning ?? "");
    let receiptWarning = "";
    if (withPrint) {
      const savedReceipt = response && typeof response === "object" ? response : {};
      try {
        await printReceipt(makeReceiptInfo(student, {
          feeType,
          installmentNumber: Number(savedReceipt.installmentNumber ?? installmentNumber),
          amountPaid: numeric(savedReceipt.paymentAmount ?? paymentAmount),
          newBalance: numeric(savedReceipt.newBalance ?? Math.max(0, getRow(student).feesDue - paymentAmount)),
          totalFee: plan.totalFee,
          paidAt: savedReceipt.paidAt ? String(savedReceipt.paidAt) : new Date(),
        }));
      } catch (error) {
        receiptWarning = `Receipt could not be printed: ${errorMessage(error)}`;
      }
    }
    if (emailNotificationWarning || receiptWarning) {
      notice("Payment recorded with an issue", [emailNotificationWarning, receiptWarning].filter(Boolean).join("\n\n"));
    } else if (!withPrint) {
      notice(
        "Payment recorded",
        feeType === "registration"
          ? "Registration fee payment recorded successfully."
          : `Tuition installment ${installmentNumber} recorded successfully.`,
      );
    }
  };

  const reprintReceipt = async (student: RecordItem) => {
    const row = getRow(student);
    const payments = Array.isArray(student.feePayments) ? student.feePayments : [];
    const last = payments.length && payments[payments.length - 1] && typeof payments[payments.length - 1] === "object"
      ? payments[payments.length - 1] as RecordItem
      : null;
    if (!last && !row.feesPaid) {
      notice("No receipt available", "No payment has been recorded for this student yet.");
      return;
    }
    try {
      await downloadReceipt(makeReceiptInfo(student, {
        feeType: String(last?.feeType ?? "enrollment") as ReceiptInfo["feeType"],
        installmentNumber: numeric(last?.installmentNumber) || undefined,
        amountPaid: numeric(last?.amount ?? row.feesPaid),
        newBalance: row.feesDue,
        totalFee: row.plan.totalFee,
        paidAt: String(last?.paidAt ?? student.registrationDate ?? new Date()),
      }));
    } catch (error) {
      notice("Receipt export failed", errorMessage(error));
    }
  };

  const createStudent = async (data: Record<string, unknown>) => {
    const fullName = String(data.fullName ?? "").trim();
    const parentPhone = String(data.parentPhone ?? "").trim();
    const dob = String(data.dob ?? "").trim();
    const registrationDate = String(data.registrationDate ?? "").trim();
    const classId = String(data.classId ?? "");
    if (!fullName || !parentPhone || !classId) {
      throw new Error("Student name, parent phone, and class are required.");
    }
    if (!isRealDate(dob) || !isRealDate(registrationDate)) {
      throw new Error("Enter valid dates for the student and registration.");
    }
    const schoolClass = classById.get(classId);
    if (!schoolClass) throw new Error("Select a class before enrolling the student.");
    const plan = getFeePlan({}, schoolClass);
    if (classNameOf(schoolClass) !== "Graduated" && plan.tuitionFee <= 0) {
      throw new Error("Configure this class's tuition in Classes & Subjects before enrolling students.");
    }
    const upfrontPayment = numeric(data.upfrontPayment);
    if (upfrontPayment < 0 || upfrontPayment > plan.totalFee) {
      throw new Error("The amount paid cannot be greater than the class fees.");
    }
    const registrationFeePaid = plan.registrationFeeRequired
      ? Math.min(plan.registrationFeeAmount, upfrontPayment)
      : 0;
    const tuitionFeePaid = Math.max(0, upfrontPayment - registrationFeePaid);
    const feesPaid = tuitionFeePaid + registrationFeePaid;
    const feesDue = Math.max(0, plan.totalFee - feesPaid);
    const payload = {
      fullName,
      gender: String(data.gender ?? "male").toLowerCase(),
      section: String(schoolClass.schoolSection ?? schoolClass.section ?? "englophone"),
      dob,
      classId,
      department: String(data.department ?? schoolClass.department ?? ""),
      parentName: String(data.parentName ?? "").trim(),
      parentPhone,
      address: String(data.address ?? "").trim(),
      photoUrl: String(data.photoUrl ?? ""),
      registrationDate,
      feesPaid,
      feesDue,
      tuitionFee: plan.tuitionFee,
      tuitionInstallments: plan.tuitionInstallments,
      tuitionFeePaid,
      tuitionInstallmentsPaid: 0,
      registrationFeeRequired: plan.registrationFeeRequired,
      registrationFeeAmount: plan.registrationFeeRequired ? plan.registrationFeeAmount : 0,
      registrationFeePaid,
    };

    setSavingStudent(true);
    try {
      const response = await apiPost<RecordItem>("/students", payload);
      students.refresh();
      if (feesPaid > 0) {
        const createdStudent = response && typeof response === "object" ? response : {};
        try {
          await downloadReceipt(makeReceiptInfo({
            ...payload,
            ...createdStudent,
            fullName,
            classId,
            feesPaid,
            feesDue,
          }, {
            feeType: "enrollment",
            amountPaid: feesPaid,
            newBalance: feesDue,
            totalFee: plan.totalFee,
          }));
        } catch (receiptError) {
          notice("Student added; receipt export failed", errorMessage(receiptError));
        }
      } else {
        notice("Student added", "Student enrollment was saved successfully.");
      }
    } finally {
      setSavingStudent(false);
    }
  };

  const openAddStudent = () => {
    const classOptions = classes.items.map((schoolClass) => ({
      label: `${classNameOf(schoolClass)}${schoolClass.department ? ` · ${String(schoolClass.department)}` : ""}`,
      value: recordId(schoolClass),
    }));
    const getClassPlan = (id: string) => {
      const schoolClass = classById.get(id);
      return { schoolClass, plan: getFeePlan({}, schoolClass) };
    };
    const fields: EditForm["fields"] = [
      { key: "fullName", label: "Student full name", required: true },
      { key: "gender", label: "Gender", required: true, options: [{ label: "Male", value: "male" }, { label: "Female", value: "female" }] },
      { key: "dob", label: "Date of birth", required: true, date: true },
      {
        key: "classId",
        label: "Class",
        required: true,
        options: classOptions,
        onSelect: (id): Record<string, string> => {
          const schoolClass = classById.get(id);
          return schoolClass ? { department: String(schoolClass.department ?? "") } : {};
        },
      },
      { key: "department", label: "Department", required: true },
      { key: "upfrontPayment", label: "Total amount paid so far (XAF)", keyboard: "numeric", required: true },
      { key: "parentName", label: "Parent / guardian", required: true },
      { key: "parentPhone", label: "Parent phone", keyboard: "phone-pad", required: true },
      { key: "address", label: "Address", required: true },
      { key: "registrationDate", label: "Registration date", required: true, date: true },
      { key: "photoUrl", label: "Student photo", image: true },
    ];
    const studentReview = (values: Record<string, string>): FormReviewItem[] => {
      const { schoolClass, plan } = getClassPlan(values.classId ?? "");
      const paid = Math.max(0, numeric(values.upfrontPayment));
      return [
        { label: "Student", value: values.fullName ?? "" },
        { label: "Gender", value: String(values.gender).toLowerCase() === "male" ? "Male" : "Female" },
        { label: "Date of birth", value: values.dob ?? "" },
        { label: "Class", value: `${classNameOf(schoolClass)} · ${values.department ?? ""}` },
        { label: "Tuition", value: `${plan.tuitionFee.toLocaleString()} XAF` },
        { label: "Registration fee", value: plan.registrationFeeRequired ? `${plan.registrationFeeAmount.toLocaleString()} XAF` : "Not required" },
        { label: "Paid so far", value: `${paid.toLocaleString()} XAF` },
        { label: "Balance", value: `${Math.max(0, plan.totalFee - paid).toLocaleString()} XAF` },
        { label: "Parent / guardian", value: values.parentName ?? "" },
        { label: "Parent phone", value: values.parentPhone ?? "" },
        { label: "Address", value: values.address ?? "" },
        { label: "Registration date", value: values.registrationDate ?? "" },
        { label: "Photo", value: values.photoUrl ? "Added" : "Not added" },
      ];
    };
    setStudentForm({
      title: "Add Student",
      fields,
      initial: {
        gender: "male",
        registrationDate: localDateString(),
        upfrontPayment: 0,
        photoUrl: "",
        section: "englophone",
      },
      steps: [
        { title: "Student", fields: ["fullName", "gender", "dob"] },
        { title: "Class & Fees", fields: ["classId", "department", "upfrontPayment"] },
        { title: "Family & Dates", fields: ["parentName", "parentPhone", "address", "registrationDate"] },
        { title: "Photo", fields: ["photoUrl"], optional: true },
        { title: "Review", fields: [], review: true },
      ],
      validateStep: (stepIndex, values) => {
        if (stepIndex === 0 && !isRealDate(String(values.dob ?? ""))) {
          return "Choose a valid date of birth.";
        }
        if (stepIndex === 1) {
          const { schoolClass, plan } = getClassPlan(String(values.classId ?? ""));
          if (!schoolClass) return "Select a class before continuing.";
          if (classNameOf(schoolClass) !== "Graduated" && plan.tuitionFee <= 0) {
            return "Configure this class's tuition before enrolling a student.";
          }
          const paid = Number(values.upfrontPayment);
          if (!Number.isFinite(paid) || paid < 0) return "Enter a valid amount paid.";
          if (paid > plan.totalFee) return "The amount paid cannot be greater than the class fees.";
        }
        if (stepIndex === 2 && !isRealDate(String(values.registrationDate ?? ""))) {
          return "Choose a valid registration date.";
        }
        return undefined;
      },
      stepSummary: (stepIndex, values) => {
        if (stepIndex !== 1) return null;
        const { schoolClass, plan } = getClassPlan(String(values.classId ?? ""));
        if (!schoolClass) return { title: "Class fee plan", rows: [{ label: "Class", value: "Choose a class to see its fees" }] };
        const paid = Math.max(0, numeric(values.upfrontPayment));
        return {
          title: `Fee plan · ${classNameOf(schoolClass)}`,
          rows: [
            { label: "Tuition", value: `${plan.tuitionFee.toLocaleString()} XAF` },
            { label: "Installments", value: `${plan.tuitionInstallments} equal payments` },
            { label: "Registration fee", value: plan.registrationFeeRequired ? `${plan.registrationFeeAmount.toLocaleString()} XAF` : "Not required" },
            { label: "Total required", value: `${plan.totalFee.toLocaleString()} XAF` },
            { label: "Total paid", value: `${paid.toLocaleString()} XAF` },
            { label: "Balance", value: `${Math.max(0, plan.totalFee - paid).toLocaleString()} XAF` },
          ],
        };
      },
      review: studentReview,
      uploadImage: uploadStudentPhoto,
      onSave: createStudent,
    });
  };

  const exportPdf = async () => {
    setExporting("pdf");
    setExportError("");
    setExportMessage("");
    try {
      const rows = feeRows.map((row, index) => `
        <tr><td>${index + 1}</td><td>${escapeHtml(entityName(row.student))}</td>
        <td>${escapeHtml(classNameOf(row.schoolClass))}</td><td>${escapeHtml(row.student.parentName ?? "—")}</td>
        <td>${escapeHtml(row.student.parentPhone ?? "—")}</td><td>${row.plan.tuitionFee.toLocaleString()}</td>
        <td>${row.feesPaid.toLocaleString()}</td><td>${row.feesDue.toLocaleString()}</td><td>${row.status}</td></tr>`).join("");
      const html = `<!doctype html><html><head><meta charset="utf-8"/><style>
        @page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#17231b}
        h1{color:#14532d;font-size:20px;margin:0}p{color:#68756b;font-size:10px}
        .summary{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:16px 0}
        .stat{padding:10px;border:1px solid #e1e9e2;border-radius:8px;font-size:9px}.stat strong{display:block;font-size:14px;margin-top:5px}
        table{width:100%;border-collapse:collapse;font-size:8px}th,td{border:1px solid #dce5dd;padding:6px;text-align:left}
        th{background:#14532d;color:#fff}tr:nth-child(even){background:#f6faf6}
      </style></head><body>
        <h1>Fees & Finance Report</h1><p>Generated ${new Date().toLocaleString()} · ${escapeHtml(classFilter === "all" ? "All classes" : classNameOf(classById.get(classFilter)))}</p>
        <div class="summary">
          <div class="stat">Collected<strong>${stats.totalPaid.toLocaleString()} XAF</strong></div>
          <div class="stat">Outstanding<strong>${stats.totalDue.toLocaleString()} XAF</strong></div>
          <div class="stat">Collection rate<strong>${stats.collectionRate.toFixed(1)}%</strong></div>
          <div class="stat">Students<strong>${stats.totalStudents}</strong></div>
        </div>
        <table><thead><tr><th>#</th><th>Student</th><th>Class</th><th>Parent</th><th>Phone</th><th>Tuition Plan</th><th>Paid</th><th>Due</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>
      </body></html>`;
      const result = await downloadReportPdf({ html, title: `fees-report-${localDateString()}.pdf` });
      setExportMessage(result === "cancelled" ? "PDF export cancelled." : "Fees report PDF is ready.");
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting("");
    }
  };

  const exportCsv = async () => {
    setExporting("csv");
    setExportError("");
    setExportMessage("");
    try {
      const rows: unknown[][] = [
        ["Full Name", "Class", "Parent Name", "Parent Phone", "Tuition", "Registration", "Fees Paid", "Fees Due", "Status"],
        ...feeRows.map((row) => [
          entityName(row.student),
          classNameOf(row.schoolClass),
          row.student.parentName ?? "",
          row.student.parentPhone ?? "",
          row.plan.tuitionFee,
          row.plan.registrationFeeAmount,
          row.feesPaid,
          row.feesDue,
          row.status,
        ]),
      ];
      const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(",")).join("\r\n")}`;
      const filename = `fees-report-${localDateString()}.csv`;
      if (Platform.OS === "web") {
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      } else if (Platform.OS === "android") {
        const directory = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!directory.granted) {
          setExportMessage("CSV save cancelled.");
          return;
        }
        const destination = await FileSystem.StorageAccessFramework.createFileAsync(directory.directoryUri, filename, "text/csv");
        await FileSystem.StorageAccessFramework.writeAsStringAsync(destination, csv, {
          encoding: FileSystem.EncodingType.UTF8,
        });
      } else {
        const cache = FileSystem.cacheDirectory;
        if (!cache) throw new Error("A temporary folder is unavailable for the CSV export.");
        const uri = `${cache}${filename}`;
        await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 });
        if (!await Sharing.isAvailableAsync()) throw new Error("Sharing is not available on this device to save CSV.");
        await Sharing.shareAsync(uri, { mimeType: "text/csv", dialogTitle: "Fees & Finance CSV" });
      }
      setExportMessage(`Exported ${feeRows.length} fee records to CSV.`);
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting("");
    }
  };

  const printDebtors = async () => {
    const debtors = feeRows.filter((row) => row.feesDue > 0);
    if (!debtors.length) {
      notice("No debtors", "There are no students with outstanding fees in the current list.");
      return;
    }
    setExporting("print");
    setExportError("");
    try {
      const totalDue = debtors.reduce((sum, row) => sum + row.feesDue, 0);
      const averageDue = totalDue / debtors.length;
      const rows = debtors.map((row, index) => `
        <tr><td>${index + 1}</td><td>${escapeHtml(entityName(row.student))}</td>
        <td>${escapeHtml(classNameOf(row.schoolClass))}</td><td>${escapeHtml(row.student.parentName ?? "")}</td>
        <td>${escapeHtml(row.student.parentPhone ?? "")}</td><td>${row.feesPaid.toLocaleString()}</td>
        <td class="due">${row.feesDue.toLocaleString()}</td><td>${row.status}</td></tr>`).join("");
      const html = `<!doctype html><html><head><meta charset="utf-8"/><style>
        @page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;color:#17231b}
        h1{color:#14532d;border-bottom:2px solid #d7e6da;padding-bottom:8px}
        .summary{background:#f5f7f5;padding:12px;border-radius:8px;font-size:12px}
        table{width:100%;border-collapse:collapse;margin-top:18px;font-size:9px}
        th,td{border:1px solid #ddd;padding:7px;text-align:left}th{background:#f5f5f5}
        tr:nth-child(even){background:#f8faf8}.due{color:#dc2626;font-weight:bold}
      </style></head><body>
        <h1>Outstanding Fees Report</h1><p>Generated: ${new Date().toLocaleString()}</p>
        <div class="summary"><strong>${debtors.length} students owe</strong><br/>
          Total outstanding: ${totalDue.toLocaleString()} XAF · Average due: ${averageDue.toLocaleString()} XAF
        </div>
        <table><thead><tr><th>#</th><th>Student</th><th>Class</th><th>Parent</th><th>Phone</th><th>Paid</th><th>Due</th><th>Status</th></tr></thead>
        <tbody>${rows}</tbody></table>
      </body></html>`;
      await Print.printAsync({ html });
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting("");
    }
  };

  const feeFilters: { key: FeeFilter; label: string }[] = [
    { key: "all", label: "All Students" },
    { key: "fully-paid", label: "Fully Paid" },
    { key: "partial", label: "Partial Payment" },
    { key: "debtors", label: "Owing" },
  ];
  const classOptions = [
    { label: "All classes", value: "all" },
    ...classes.items.map((schoolClass) => ({ label: classNameOf(schoolClass), value: recordId(schoolClass) })),
  ];
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
  const currentPlanForStudent = payingStudent && paymentPlan
    ? getRow(payingStudent)
    : null;

  return (
    <PageShell
      title="Fees & Finance"
      subtitle="Track payments, issue receipts, and enroll students."
      action={
        <ActionButton
          title="＋ Add Student"
          onPress={openAddStudent}
          disabled={loading || savingStudent || !classes.items.length}
        />
      }
    >
      <View style={ui.root} onLayout={onLayout}>
        {loading ? <Loading label="Loading fees data…" /> : (
          <>
            <View style={ui.statsGrid}>
              <StatCard
                label="Collected"
                value={`${stats.totalPaid.toLocaleString()} XAF`}
                note={`${stats.fullyPaidCount} fully paid`}
                tone="green"
                icon="wallet-outline"
              />
              <StatCard
                label="Outstanding"
                value={`${stats.totalDue.toLocaleString()} XAF`}
                note={`${stats.debtorsCount} students owe`}
                tone="red"
                icon="alert-outline"
              />
              <StatCard
                label="Collection Rate"
                value={`${stats.collectionRate.toFixed(1)}%`}
                note={`${stats.totalStudents} total students`}
                icon="chart-donut"
              />
              <StatCard
                label="Average Due"
                value={`${Math.round(stats.averageDue).toLocaleString()} XAF`}
                note="per student"
                icon="calculator-variant-outline"
              />
            </View>

            <InfoCard style={ui.filterCard}>
              <SearchInput value={search} onChangeText={setSearch} placeholder="Search student or parent…" />
              <View style={ui.filterSelect}>
                <AcademicSelect
                  label="CLASS"
                  value={classFilter}
                  options={classOptions}
                  onChange={setClassFilter}
                />
                <AcademicSelect
                  label="FEE STATUS"
                  value={feeFilter}
                  options={feeFilters.map((filter) => ({ label: filter.label, value: filter.key }))}
                  onChange={(value) => setFeeFilter(value as FeeFilter)}
                />
              </View>
              <View style={ui.exportActions}>
                <ActionButton
                  title={exporting === "print" ? "Preparing…" : "Print Debtors"}
                  quiet
                  disabled={Boolean(exporting)}
                  onPress={() => void printDebtors()}
                />
                <ActionButton
                  title={exporting === "csv" ? "Exporting…" : "CSV"}
                  quiet
                  disabled={Boolean(exporting)}
                  onPress={() => void exportCsv()}
                />
                <ActionButton
                  title={exporting === "pdf" ? "Preparing…" : "PDF"}
                  quiet
                  disabled={Boolean(exporting)}
                  onPress={() => void exportPdf()}
                />
              </View>
            </InfoCard>

            <ErrorBanner message={loadError} onRetry={refresh} />
            <ErrorBanner message={exportError} />
            {exportMessage ? <Text style={ui.exportMessage}>{exportMessage}</Text> : null}

            <InfoCard style={ui.listCard}>
              <View style={ui.listHeading}>
                <Text style={ui.listTitle}>Students with fees</Text>
                <Text style={ui.listCount}>{feeRows.length} shown</Text>
              </View>
              {feeRows.length ? (
                <View style={[ui.feeGrid, isWide && ui.feeGridWide]}>
                  {feeRows.map((row, index) => (
                    <FeeStudentCard
                      key={recordId(row.student) || index}
                      row={row}
                      half={isWide}
                      onReceipt={() => void reprintReceipt(row.student)}
                      onPayment={() => startPayment(row.student)}
                    />
                  ))}
                </View>
              ) : (
                <EmptyState label="No students match your filters." />
              )}
            </InfoCard>
          </>
        )}

        <ErrorBanner message={students.error || classes.error} onRetry={refresh} />
        {payingStudent && paymentPlan && currentPlanForStudent ? (
          <PaymentModal
            student={payingStudent}
            plan={paymentPlan}
            row={currentPlanForStudent}
            feeType={paymentType}
            amountText={paymentAmountText}
            amount={paymentAmount}
            maxAmount={maxPayment}
            remaining={remainingAfterPayment}
            installmentNumber={installmentNumber}
            expectedTuitionInstallment={expectedTuitionInstallment}
            availableTypes={paymentTypes}
            saving={savingPayment}
            onAmountChange={setPaymentAmountText}
            onFeeTypeChange={changePaymentType}
            onClose={() => !savingPayment && setPayingStudent(null)}
            onSave={() => void recordPayment(false)}
            onSaveAndPrint={() => void recordPayment(true)}
          />
        ) : null}
        <FormSheet form={studentForm} onClose={() => setStudentForm(null)} />
      </View>
    </PageShell>
  );
}

function StatCard({
  label,
  value,
  note,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  note: string;
  icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
  tone?: "green" | "red" | "neutral";
}) {
  const isGreen = tone === "green";
  const isRed = tone === "red";
  return (
    <View style={[ui.statCard, isGreen && ui.statCardGreen, isRed && ui.statCardRed]}>
      <MaterialCommunityIcons
        name={icon}
        size={20}
        color={isGreen ? COLORS.white : isRed ? COLORS.red : COLORS.green}
      />
      <Text style={[ui.statLabel, isGreen && ui.statTextGreen, isRed && ui.statTextRed]}>{label}</Text>
      <Text numberOfLines={2} style={[ui.statValue, isGreen && ui.statTextGreen, isRed && ui.statValueRed]}>
        {value}
      </Text>
      <Text style={[ui.statNote, isGreen && ui.statTextGreen, isRed && ui.statNoteRed]}>{note}</Text>
    </View>
  );
}

function FeeStudentCard({
  row,
  half,
  onReceipt,
  onPayment,
}: {
  row: FeeRow;
  half: boolean;
  onReceipt: () => void;
  onPayment: () => void;
}) {
  const statusStyle = row.status === "Fully Paid"
    ? ui.statusPaid
    : row.status === "Partial"
      ? ui.statusPartial
      : ui.statusOwing;
  return (
    <View style={[ui.studentCard, half && ui.studentCardHalf]}>
      <View style={ui.studentHeading}>
        <View style={ui.studentIdentity}>
          <Text style={ui.studentName}>{entityName(row.student)}</Text>
          <Text style={ui.studentSub}>
            {classNameOf(row.schoolClass)} · {String(row.student.parentName ?? "No parent listed")}
          </Text>
          {!!row.student.parentPhone && (
            <Text style={ui.studentSub}>{String(row.student.parentPhone)}</Text>
          )}
        </View>
        <Text style={[ui.statusBadge, statusStyle]}>{row.status}</Text>
      </View>

      <View style={ui.feeDetailsGrid}>
        <Detail label="Tuition plan">
          <Text style={ui.detailValue}>{row.plan.tuitionFee.toLocaleString()} XAF</Text>
          <Text style={ui.detailHint}>{row.plan.tuitionInstallmentsPaid}/{row.plan.tuitionInstallments} installments paid</Text>
        </Detail>
        <Detail label="Registration">
          {row.plan.registrationFeeRequired ? (
            <>
              <Text style={ui.detailValue}>{row.plan.registrationFeeAmount.toLocaleString()} XAF</Text>
              <Text style={ui.detailHint}>{row.plan.registrationFeePaid.toLocaleString()} paid</Text>
            </>
          ) : <Text style={ui.detailHint}>Not required</Text>}
        </Detail>
        <Detail label="Paid">
          <Text style={[ui.detailValue, ui.paidText]}>{row.feesPaid.toLocaleString()} XAF</Text>
        </Detail>
        <Detail label="Due">
          <Text style={[ui.detailValue, row.feesDue > 0 ? ui.dueText : ui.paidText]}>
            {row.feesDue.toLocaleString()} XAF
          </Text>
        </Detail>
      </View>

      <View style={ui.cardActions}>
        <ActionButton title="Receipt" quiet disabled={!row.hasPayment} onPress={onReceipt} />
        <ActionButton title="Record payment" disabled={row.feesDue <= 0} onPress={onPayment} />
      </View>
    </View>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={ui.detailBox}>
      <Text style={ui.detailLabel}>{label}</Text>
      {children}
    </View>
  );
}

function PaymentModal({
  student,
  plan,
  row,
  feeType,
  amountText,
  amount,
  maxAmount,
  remaining,
  installmentNumber,
  expectedTuitionInstallment,
  availableTypes,
  saving,
  onAmountChange,
  onFeeTypeChange,
  onClose,
  onSave,
  onSaveAndPrint,
}: {
  student: RecordItem;
  plan: FeePlan;
  row: FeeRow;
  feeType: FeeType;
  amountText: string;
  amount: number;
  maxAmount: number;
  remaining: number;
  installmentNumber: number;
  expectedTuitionInstallment: number;
  availableTypes: FeeType[];
  saving: boolean;
  onAmountChange: (value: string) => void;
  onFeeTypeChange: (value: FeeType) => void;
  onClose: () => void;
  onSave: () => void;
  onSaveAndPrint: () => void;
}) {
  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible>
      <View style={ui.modalShade}>
        <Pressable accessibilityLabel="Close payment dialog" onPress={onClose} style={ui.modalBackdrop} />
        <ScrollView contentContainerStyle={ui.modalScroll} keyboardShouldPersistTaps="handled">
          <View style={ui.modalCard}>
            <View style={ui.modalHeading}>
              <View style={ui.modalHeadingCopy}>
                <Text style={ui.modalTitle}>Record Fee Payment</Text>
                <Text numberOfLines={2} style={ui.modalSubtitle}>
                  {entityName(student)} · {classNameOf(row.schoolClass)}
                </Text>
              </View>
              <Pressable accessibilityLabel="Close payment dialog" onPress={onClose} style={ui.closeButton}>
                <MaterialCommunityIcons name="close" size={20} color={COLORS.muted} />
              </Pressable>
            </View>
            <View style={ui.balanceGrid}>
              <View style={ui.balanceTile}>
                <Text style={ui.detailLabel}>TUITION DUE</Text>
                <Text style={ui.balanceValue}>{plan.tuitionDue.toLocaleString()} XAF</Text>
              </View>
              <View style={ui.balanceTile}>
                <Text style={ui.detailLabel}>REGISTRATION DUE</Text>
                <Text style={ui.balanceValue}>{plan.registrationDue.toLocaleString()} XAF</Text>
              </View>
            </View>

            <Text style={ui.fieldLabel}>PAYMENT CATEGORY</Text>
            <View style={ui.paymentTypes}>
              {availableTypes.map((type) => {
                const selected = feeType === type;
                return (
                  <Pressable
                    key={type}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => onFeeTypeChange(type)}
                    style={[ui.paymentType, selected && ui.paymentTypeSelected]}
                  >
                    <Text style={[ui.paymentTypeText, selected && ui.paymentTypeTextSelected]}>
                      {type === "registration"
                        ? "Registration fee"
                        : `Tuition installment ${installmentNumber} of ${plan.tuitionInstallments}`}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={ui.fieldLabel}>
              {feeType === "registration"
                ? "REGISTRATION PAYMENT (XAF)"
                : `TUITION PAYMENT (XAF) · INSTALLMENT ${installmentNumber} OF ${plan.tuitionInstallments}`}
            </Text>
            <TextInput
              accessibilityLabel="Payment amount"
              keyboardType="decimal-pad"
              maxLength={12}
              onChangeText={onAmountChange}
              placeholder="Enter payment amount"
              placeholderTextColor="#96978F"
              value={amountText}
              style={ui.amountInput}
            />
            <Text style={ui.detailHint}>
              Pay any amount. Suggested installment: {expectedTuitionInstallment.toLocaleString()} XAF · Maximum: {maxAmount.toLocaleString()} XAF
            </Text>
            <View style={ui.paymentSummary}>
              <View style={ui.summaryRow}>
                <Text style={ui.summaryLabel}>Amount paying now</Text>
                <Text style={ui.summaryValue}>{amount.toLocaleString()} XAF</Text>
              </View>
              <View style={ui.summaryRow}>
                <Text style={ui.summaryLabel}>Balance after this payment</Text>
                <Text style={[ui.summaryValue, remaining > 0 ? ui.dueText : ui.paidText]}>
                  {remaining.toLocaleString()} XAF
                </Text>
              </View>
            </View>
            <View style={ui.modalActions}>
              <ActionButton title="Cancel" quiet disabled={saving} onPress={onClose} />
              <ActionButton
                title={saving ? "Saving…" : "Save"}
                disabled={saving || amount <= 0 || amount > maxAmount}
                onPress={onSave}
              />
              <ActionButton
                title={saving ? "Saving…" : "Save & Print"}
                disabled={saving || amount <= 0 || amount > maxAmount}
                onPress={onSaveAndPrint}
              />
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const ui = StyleSheet.create({
  root: { width: "100%", gap: 13 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  statCard: { flexGrow: 1, flexBasis: "46%", minWidth: 130, minHeight: 124, justifyContent: "space-between", borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, padding: 13 },
  statCardGreen: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  statCardRed: { backgroundColor: COLORS.white },
  statLabel: { color: COLORS.muted, fontSize: 9, fontWeight: "900", letterSpacing: 0.75, textTransform: "uppercase", marginTop: 8 },
  statValue: { color: COLORS.ink, fontSize: 17, fontWeight: "900", marginTop: 4 },
  statValueRed: { color: COLORS.red },
  statNote: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  statTextGreen: { color: COLORS.white },
  statTextRed: { color: COLORS.red },
  statNoteRed: { color: "#8A3A34" },
  filterCard: { gap: 11 },
  filterSelect: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  exportActions: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  exportMessage: { color: COLORS.darkGreen, fontSize: 11, fontWeight: "700" },
  listCard: { gap: 10, padding: 12 },
  listHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingHorizontal: 2 },
  listTitle: { color: COLORS.ink, fontSize: 14, fontWeight: "900" },
  listCount: { color: COLORS.muted, fontSize: 10 },
  feeGrid: { gap: 9 },
  feeGridWide: { flexDirection: "row", flexWrap: "wrap" },
  studentCard: { width: "100%", gap: 11, borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingVertical: 13, paddingHorizontal: 2 },
  studentCardHalf: { width: "49%", flexGrow: 1, paddingHorizontal: 10, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: COLORS.line },
  studentHeading: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 9 },
  studentIdentity: { flex: 1, minWidth: 0 },
  studentName: { color: COLORS.ink, fontSize: 13, fontWeight: "900" },
  studentSub: { color: COLORS.muted, fontSize: 10, marginTop: 3 },
  statusBadge: { overflow: "hidden", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5, fontSize: 9, fontWeight: "900" },
  statusPaid: { color: COLORS.green, backgroundColor: COLORS.greenSoft },
  statusPartial: { color: COLORS.amber, backgroundColor: "#FEF3C7" },
  statusOwing: { color: COLORS.red, backgroundColor: COLORS.redSoft },
  feeDetailsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  detailBox: { flexGrow: 1, flexBasis: "46%", minWidth: 110, borderRadius: 10, backgroundColor: COLORS.soft, padding: 9 },
  detailLabel: { color: COLORS.muted, fontSize: 8, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase" },
  detailValue: { color: COLORS.ink, fontSize: 11, fontWeight: "800", marginTop: 4 },
  detailHint: { color: COLORS.muted, fontSize: 9, lineHeight: 14, marginTop: 3 },
  paidText: { color: COLORS.green },
  dueText: { color: COLORS.red },
  cardActions: { flexDirection: "row", gap: 8 },
  modalShade: { flex: 1, justifyContent: "center", padding: 14 },
  modalBackdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "#101A12B8" },
  modalScroll: { flexGrow: 1, justifyContent: "center", paddingVertical: 12 },
  modalCard: { width: "100%", maxWidth: 480, alignSelf: "center", borderRadius: 20, backgroundColor: COLORS.white, padding: 17, gap: 11, elevation: 10 },
  modalHeading: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  modalHeadingCopy: { flex: 1, minWidth: 0 },
  modalTitle: { color: COLORS.ink, fontSize: 17, fontWeight: "900" },
  modalSubtitle: { color: COLORS.muted, fontSize: 11, marginTop: 4 },
  closeButton: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: COLORS.soft },
  balanceGrid: { flexDirection: "row", gap: 8, backgroundColor: COLORS.soft, padding: 10, borderRadius: 12 },
  balanceTile: { flex: 1, gap: 5 },
  balanceValue: { color: COLORS.ink, fontSize: 12, fontWeight: "900" },
  fieldLabel: { color: COLORS.muted, fontSize: 9, fontWeight: "900", letterSpacing: 0.65, marginTop: 2 },
  paymentTypes: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  paymentType: { minHeight: 38, justifyContent: "center", paddingHorizontal: 11, borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, backgroundColor: COLORS.white },
  paymentTypeSelected: { borderColor: COLORS.green, backgroundColor: COLORS.greenSoft },
  paymentTypeText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  paymentTypeTextSelected: { color: COLORS.darkGreen, fontWeight: "900" },
  amountInput: { minHeight: 46, borderWidth: 1, borderColor: "#B7D8C0", borderRadius: 10, paddingHorizontal: 12, color: COLORS.ink, backgroundColor: COLORS.white, fontSize: 15, fontWeight: "800" },
  paymentSummary: { gap: 9, borderRadius: 12, borderWidth: 1, borderColor: "#C6E3CF", backgroundColor: "#EFF9F1", padding: 12 },
  summaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  summaryLabel: { flex: 1, color: COLORS.muted, fontSize: 10 },
  summaryValue: { color: COLORS.ink, fontSize: 11, fontWeight: "900" },
  modalActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 7, marginTop: 4 },
});
