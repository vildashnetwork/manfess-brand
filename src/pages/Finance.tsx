import { useCallback, useEffect, useState, type ComponentType, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import axios from "axios";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CalendarDays,
  CheckCircle2,
  Download,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { currentUser } from "@/lib/auth";

const API_BASE = import.meta.env.VITE_API_URL ?? "https://manfess-back-akyo.onrender.com/api";
const EXPENSE_CATEGORIES = [
  { value: "school_supplies", label: "School supplies" },
  { value: "repairs", label: "Repairs" },
  { value: "transport", label: "Transport" },
  { value: "utilities", label: "Electricity or water" },
  { value: "food", label: "Food" },
  { value: "cleaning", label: "Cleaning" },
  { value: "other", label: "Other" },
] as const;
const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "mobile_money", label: "Mobile Money" },
  { value: "check", label: "Cheque" },
] as const;

type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["value"];
type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

interface ExpenseRecord {
  _id: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  spentAt: string;
  paymentMethod: PaymentMethod;
  receiptNumber?: string;
  notes?: string;
}

interface CashFlowSummary {
  month: number;
  year: number;
  totalFeesCollected: number;
  outstandingFees: number;
  totalSalariesPaid: number;
  totalExpenses: number;
  availableBalance: number;
  period: {
    feesCollected: number;
    salariesPaid: number;
    expenses: number;
    netCashFlow: number;
  };
  trend: {
    month: string;
    feesCollected: number;
    salariesPaid: number;
    expenses: number;
  }[];
  recentExpenses: ExpenseRecord[];
}

interface SalaryRecord {
  _id: string;
  teacherName: string;
  month: string;
  year: string;
  netSalary: number;
  status: string;
}

interface ExpenseForm {
  description: string;
  category: ExpenseCategory;
  amount: string;
  date: string;
  paymentMethod: PaymentMethod;
  receiptNumber: string;
  notes: string;
}

const getToday = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
};

const getCurrentMonth = () => getToday().slice(0, 7);
const formatAmount = (value: number) => `${(Number(value) || 0).toLocaleString()} XAF`;
const formatMonth = (value: string) => {
  const [year, month] = value.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: "short" });
};
const formatDate = (value: string) => {
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? "Date not available"
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};
const emptyExpenseForm = (): ExpenseForm => ({
  description: "",
  category: "school_supplies",
  amount: "",
  date: getToday(),
  paymentMethod: "cash",
  receiptNumber: "",
  notes: "",
});

const getErrorMessage = (error: unknown, fallback: string) => {
  if (axios.isAxiosError<{ message?: string }>(error)) {
    if (error.response?.status === 429) {
      return "The server is receiving too many requests. Wait a moment, then refresh.";
    }
    if (error.response?.status === 503) {
      return "The MANFESS server is unavailable or suspended. The administrator must restore it or configure an active API URL.";
    }
    return error.response?.data?.message || fallback;
  }
  return error instanceof Error ? error.message : fallback;
};

export function FinancePage() {
  const user = currentUser();
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonth);
  const [summary, setSummary] = useState<CashFlowSummary | null>(null);
  const [pendingSalaries, setPendingSalaries] = useState<SalaryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [expenseForm, setExpenseForm] = useState<ExpenseForm>(emptyExpenseForm);
  const [savingExpense, setSavingExpense] = useState(false);
  const [salaryPaymentMethod, setSalaryPaymentMethod] = useState<PaymentMethod>("cash");
  const [payingSalaryId, setPayingSalaryId] = useState("");

  const loadData = useCallback(async () => {
    const [year, month] = selectedMonth.split("-");
    setLoading(true);
    setError("");
    try {
      const [summaryResponse, salaryResponse] = await Promise.all([
        axios.get<{ success: boolean; data: CashFlowSummary; message?: string }>(
          `${API_BASE}/finance/summary`,
          { params: { month, year } },
        ),
        axios.get<{ success: boolean; data: Array<Record<string, unknown>>; message?: string }>(
          `${API_BASE}/salary`,
          { params: { month: Number(month), year } },
        ),
      ]);

      if (!summaryResponse.data.success || !summaryResponse.data.data) {
        throw new Error(
          summaryResponse.data.message || "The cash-flow summary could not be loaded",
        );
      }
      if (!salaryResponse.data.success || !Array.isArray(salaryResponse.data.data)) {
        throw new Error(
          salaryResponse.data.message || "The monthly salary list could not be loaded",
        );
      }

      const unpaid = salaryResponse.data.data
        .filter((record) => record.status !== "paid")
        .map((record) => {
          const teacher = record.teacherId;
          const populatedTeacher =
            typeof teacher === "object" && teacher !== null ? (teacher as { name?: string }) : null;
          return {
            _id: String(record._id || record.id || ""),
            teacherName: String(record.teacherName || populatedTeacher?.name || "Teacher"),
            month: String(record.month || ""),
            year: String(record.year || year),
            netSalary: Number(record.netSalary) || 0,
            status: String(record.status || "pending"),
          };
        })
        .filter((record) => record._id);

      setSummary(summaryResponse.data.data);
      setPendingSalaries(unpaid);
    } catch (loadError) {
      setSummary(null);
      setPendingSalaries([]);
      setError(
        getErrorMessage(loadError, "We could not load the money records. Please try again."),
      );
    } finally {
      setLoading(false);
    }
  }, [selectedMonth]);

  useEffect(() => {
    if (user?.role === "bursar") void loadData();
  }, [loadData, user?.role]);

  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== "bursar") return <Navigate to="/app" replace />;

  const submitExpense = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(expenseForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Please enter an amount greater than zero.");
      return;
    }
    setSavingExpense(true);
    try {
      const response = await axios.post<{ success: boolean; message?: string }>(
        `${API_BASE}/finance/expenses`,
        {
          description: expenseForm.description.trim(),
          category: expenseForm.category,
          amount,
          spentAt: expenseForm.date,
          paymentMethod: expenseForm.paymentMethod,
          receiptNumber: expenseForm.receiptNumber.trim(),
          notes: expenseForm.notes.trim(),
          recordedBy: user.name,
        },
      );
      if (!response.data.success)
        throw new Error(response.data.message || "The expense was not saved");
      setShowExpenseForm(false);
      setExpenseForm(emptyExpenseForm());
      toast.success("Expense saved.");
      await loadData();
    } catch (saveError) {
      toast.error(getErrorMessage(saveError, "Could not save this expense. Please try again."));
    } finally {
      setSavingExpense(false);
    }
  };

  const removeExpense = async (expense: ExpenseRecord) => {
    const confirmed = window.confirm(
      `Remove the ${formatAmount(expense.amount)} expense for "${expense.description}"? The cash balance will be updated.`,
    );
    if (!confirmed) return;
    try {
      const response = await axios.delete<{ success: boolean; message?: string }>(
        `${API_BASE}/finance/expenses/${expense._id}`,
      );
      if (!response.data.success)
        throw new Error(response.data.message || "The expense was not removed");
      toast.success("Expense removed.");
      await loadData();
    } catch (removeError) {
      toast.error(getErrorMessage(removeError, "Could not remove this expense."));
    }
  };

  const markSalaryPaid = async (salary: SalaryRecord) => {
    const confirmed = window.confirm(
      `Mark ${salary.teacherName}'s ${salary.month} ${salary.year} salary (${formatAmount(salary.netSalary)}) as paid today?`,
    );
    if (!confirmed) return;
    setPayingSalaryId(salary._id);
    try {
      const response = await axios.put<{ success: boolean; message?: string }>(
        `${API_BASE}/salary/pay/${salary._id}`,
        { paymentMethod: salaryPaymentMethod, notes: "Marked as paid from Cash Flow" },
      );
      if (!response.data.success)
        throw new Error(response.data.message || "The salary was not updated");
      toast.success(`${salary.teacherName}'s salary marked as paid.`);
      await loadData();
    } catch (paymentError) {
      toast.error(getErrorMessage(paymentError, "Could not update this salary."));
    } finally {
      setPayingSalaryId("");
    }
  };

  const downloadReport = () => {
    if (!summary) return;
    const cell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const rows: (string | number)[][] = [
      [
        "MANFESS school cash-flow report",
        `${summary.year}-${String(summary.month).padStart(2, "0")}`,
      ],
      ["Current balance", summary.availableBalance],
      ["Fees collected this month", summary.period.feesCollected],
      ["Teacher salaries paid this month", summary.period.salariesPaid],
      ["Other expenses this month", summary.period.expenses],
      ["Monthly change", summary.period.netCashFlow],
      [],
      ["Recent expense", "Category", "Date", "Amount", "Payment method", "Receipt number"],
      ...summary.recentExpenses.map((expense) => [
        expense.description,
        EXPENSE_CATEGORIES.find((item) => item.value === expense.category)?.label || "Other",
        formatDate(expense.spentAt),
        expense.amount,
        PAYMENT_METHODS.find((item) => item.value === expense.paymentMethod)?.label || "Cash",
        expense.receiptNumber || "",
      ]),
    ];
    const csv = rows.map((row) => row.map((value) => cell(value ?? "")).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `manfess-cash-flow-${summary.year}-${String(summary.month).padStart(2, "0")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const monthTitle = selectedMonth
    ? new Date(`${selectedMonth}-01T12:00:00`).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      })
    : "this month";

  if (loading && !summary) {
    return (
      <div className="mx-auto max-w-7xl rounded-2xl border border-stone-200 bg-white p-8 text-lg font-semibold text-stone-600">
        Loading the school money records…
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-white p-6 sm:p-8">
        <h1 className="text-2xl font-extrabold">Cash Flow</h1>
        <p role="alert" className="mt-3 text-lg text-rose-700">
          {error}
        </p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand px-5 text-base font-bold text-white hover:bg-brand/90"
        >
          <RefreshCw className="size-5" /> Try again
        </button>
      </div>
    );
  }

  if (!summary) return null;

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-5 sm:space-y-7">
      <div className="flex flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-brand/10 px-3 py-1 text-xs font-bold uppercase tracking-wide text-brand">
            <Wallet className="size-4" /> Bursar cash book
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
            School Cash Flow
          </h1>
          <p className="mt-1 text-base text-stone-600">
            A simple picture of money received, spent, and still available.
          </p>
        </div>
        <div className="no-print flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="flex min-h-12 items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm font-semibold">
            <CalendarDays className="size-5 shrink-0 text-stone-500" />
            <span className="sr-only">Choose month</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(event) => setSelectedMonth(event.target.value || getCurrentMonth())}
              className="min-w-0 bg-transparent text-base outline-none"
            />
          </label>
          <button
            type="button"
            onClick={downloadReport}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-stone-200 px-4 text-base font-bold hover:bg-stone-50"
          >
            <Download className="size-5" /> Download report
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-base text-rose-800"
        >
          <span>{error} Showing the last information that loaded.</span>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-rose-300 bg-white px-3 font-bold"
          >
            <RefreshCw className="size-4" /> Refresh
          </button>
        </div>
      )}

      <section aria-label="Money overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon={Wallet}
          label="Money left"
          value={formatAmount(summary.availableBalance)}
          detail="Fees collected minus paid salaries and expenses"
          featured
          negative={summary.availableBalance < 0}
        />
        <MetricCard
          icon={ArrowDownLeft}
          label="Fees collected"
          value={formatAmount(summary.totalFeesCollected)}
          detail="Total received from students"
        />
        <MetricCard
          icon={ArrowUpRight}
          label="Money spent"
          value={formatAmount(summary.totalSalariesPaid + summary.totalExpenses)}
          detail={`${formatAmount(summary.totalSalariesPaid)} salaries · ${formatAmount(summary.totalExpenses)} other costs`}
        />
        <MetricCard
          icon={Activity}
          label={`${monthTitle} change`}
          value={formatAmount(summary.period.netCashFlow)}
          detail="This month's fees minus money paid out"
          negative={summary.period.netCashFlow < 0}
        />
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,0.8fr)]">
        <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-5">
            <h2 className="text-xl font-extrabold sm:text-2xl">Money in and out</h2>
            <p className="mt-1 text-base text-stone-600">
              For {monthTitle}: see what came in and where it went.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <MonthlyAmount
              icon={ArrowDownLeft}
              label="Fees received"
              amount={summary.period.feesCollected}
              tone="green"
            />
            <MonthlyAmount
              icon={Banknote}
              label="Teacher salaries paid"
              amount={summary.period.salariesPaid}
              tone="blue"
            />
            <MonthlyAmount
              icon={Receipt}
              label="Other expenses"
              amount={summary.period.expenses}
              tone="orange"
            />
          </div>
          <div
            className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 ${summary.period.netCashFlow < 0 ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-900"}`}
          >
            <span className="text-base font-bold">Change this month</span>
            <span className="text-xl font-extrabold tabular-nums">
              {formatAmount(summary.period.netCashFlow)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="text-xl font-extrabold sm:text-2xl">Still owed by students</h2>
          <p className="mt-1 text-base text-stone-600">Fees not yet received from all students.</p>
          <div className="mt-5 rounded-xl bg-amber-50 p-4 text-amber-950">
            <div className="text-sm font-bold uppercase tracking-wide text-amber-800">
              Outstanding fees
            </div>
            <div className="mt-1 break-words text-2xl font-extrabold tabular-nums sm:text-3xl">
              {formatAmount(summary.outstandingFees)}
            </div>
          </div>
          <p className="mt-3 text-sm text-stone-500">
            This amount is not included in the money left until it is collected.
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand">
            <Activity className="size-6" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold sm:text-2xl">Six-month money picture</h2>
            <p className="mt-1 text-base text-stone-600">
              Compare student fees received with salaries and other costs.
            </p>
          </div>
        </div>
        <div className="h-[300px] min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={summary.trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
              <XAxis dataKey="month" tickFormatter={formatMonth} tick={{ fontSize: 13 }} />
              <YAxis width={78} tickFormatter={formatShortAmount} tick={{ fontSize: 11 }} />
              <Tooltip
                formatter={(value) => formatAmount(Number(value))}
                labelFormatter={(label) => formatMonth(String(label))}
              />
              <Legend />
              <Bar
                dataKey="feesCollected"
                name="Fees received"
                fill="#16844a"
                radius={[5, 5, 0, 0]}
              />
              <Bar
                dataKey="salariesPaid"
                name="Salaries paid"
                fill="#155da8"
                radius={[5, 5, 0, 0]}
              />
              <Bar dataKey="expenses" name="Other costs" fill="#e18b2c" radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-sm text-stone-500">
          The chart uses dated payment records. Older fees without payment dates still count in the
          total fees received above.
        </p>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="grid size-11 place-items-center rounded-xl bg-orange-50 text-orange-700">
                <Receipt className="size-6" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold sm:text-2xl">Other expenses</h2>
                <p className="text-sm text-stone-600">
                  Record supplies, repairs, transport and more.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowExpenseForm(true)}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-base font-bold text-white hover:bg-brand/90"
            >
              <Plus className="size-5" /> Add expense
            </button>
          </div>
          {summary.recentExpenses.length === 0 ? (
            <div className="rounded-xl bg-stone-50 p-6 text-center">
              <CheckCircle2 className="mx-auto size-8 text-emerald-600" />
              <p className="mt-2 text-base font-bold">No expenses recorded for {monthTitle}.</p>
              <p className="mt-1 text-sm text-stone-600">
                When you pay for something, add it here.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {summary.recentExpenses.map((expense) => (
                <li
                  key={expense._id}
                  className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="grid size-10 shrink-0 place-items-center rounded-full bg-orange-50 text-orange-700">
                    <Receipt className="size-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-bold">{expense.description}</div>
                    <div className="text-sm text-stone-500">
                      {EXPENSE_CATEGORIES.find((item) => item.value === expense.category)?.label ||
                        "Other"}{" "}
                      · {formatDate(expense.spentAt)}
                      {expense.receiptNumber ? ` · Receipt ${expense.receiptNumber}` : ""}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-base font-extrabold tabular-nums">
                      {formatAmount(expense.amount)}
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeExpense(expense)}
                      className="no-print mt-1 inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-sm font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="size-4" /> Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="grid size-11 place-items-center rounded-xl bg-blue-50 text-blue-800">
                <Banknote className="size-6" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold sm:text-2xl">Pay teacher salaries</h2>
                <p className="text-sm text-stone-600">
                  For salary records in {monthTitle}. Payments are dated today.
                </p>
              </div>
            </div>
          </div>
          <label className="mb-4 block text-sm font-bold text-stone-700">
            How will the salary be paid?
            <select
              value={salaryPaymentMethod}
              onChange={(event) => setSalaryPaymentMethod(event.target.value as PaymentMethod)}
              className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 text-base font-medium"
            >
              {PAYMENT_METHODS.map((method) => (
                <option key={method.value} value={method.value}>
                  {method.label}
                </option>
              ))}
            </select>
          </label>
          {pendingSalaries.length === 0 ? (
            <div className="rounded-xl bg-stone-50 p-6 text-center">
              <CheckCircle2 className="mx-auto size-8 text-emerald-600" />
              <p className="mt-2 text-base font-bold">All salary records are marked paid.</p>
              <p className="mt-1 text-sm text-stone-600">
                If you add a salary record, it will appear here.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {pendingSalaries.map((salary) => (
                <li
                  key={salary._id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-3 sm:p-4"
                >
                  <div className="min-w-0">
                    <div className="truncate text-base font-bold">{salary.teacherName}</div>
                    <div className="mt-1 text-sm text-stone-500">
                      {salary.month} {salary.year} salary ·{" "}
                      {salary.status === "partially_paid" ? "Partly paid" : "Not marked paid"}
                    </div>
                    <div className="mt-1 text-lg font-extrabold tabular-nums">
                      {formatAmount(salary.netSalary)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={payingSalaryId === salary._id}
                    onClick={() => void markSalaryPaid(salary)}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-800 px-4 text-base font-bold text-white hover:bg-blue-900 disabled:cursor-wait disabled:opacity-60"
                  >
                    <CheckCircle2 className="size-5" />
                    {payingSalaryId === salary._id ? "Saving…" : "Mark as paid"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {showExpenseForm && (
        <div
          className="no-print fixed inset-0 z-[100] flex items-end justify-center overflow-y-auto bg-black/50 p-0 sm:items-center sm:p-4"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="expense-dialog-title"
            className="w-full max-w-xl rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-7"
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 id="expense-dialog-title" className="text-2xl font-extrabold">
                  Add an expense
                </h2>
                <p className="mt-1 text-base text-stone-600">
                  Enter what was paid for and the amount.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExpenseForm(false)}
                aria-label="Close expense form"
                className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-stone-100"
              >
                <X className="size-6" />
              </button>
            </div>
            <form onSubmit={(event) => void submitExpense(event)} className="space-y-4">
              <label className="block text-base font-bold">
                What was the money spent on?
                <input
                  required
                  maxLength={120}
                  autoFocus
                  value={expenseForm.description}
                  onChange={(event) =>
                    setExpenseForm((current) => ({ ...current, description: event.target.value }))
                  }
                  placeholder="For example: classroom books"
                  className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 px-3 text-base font-normal outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-base font-bold">
                  Type of expense
                  <select
                    value={expenseForm.category}
                    onChange={(event) =>
                      setExpenseForm((current) => ({
                        ...current,
                        category: event.target.value as ExpenseCategory,
                      }))
                    }
                    className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 text-base font-normal"
                  >
                    {EXPENSE_CATEGORIES.map((category) => (
                      <option key={category.value} value={category.value}>
                        {category.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-base font-bold">
                  Amount paid (XAF)
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    inputMode="numeric"
                    value={expenseForm.amount}
                    onChange={(event) =>
                      setExpenseForm((current) => ({ ...current, amount: event.target.value }))
                    }
                    placeholder="For example: 25000"
                    className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 px-3 text-base font-normal"
                  />
                </label>
                <label className="block text-base font-bold">
                  Date paid
                  <input
                    type="date"
                    required
                    value={expenseForm.date}
                    onChange={(event) =>
                      setExpenseForm((current) => ({ ...current, date: event.target.value }))
                    }
                    className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 text-base font-normal"
                  />
                </label>
                <label className="block text-base font-bold">
                  How was it paid?
                  <select
                    value={expenseForm.paymentMethod}
                    onChange={(event) =>
                      setExpenseForm((current) => ({
                        ...current,
                        paymentMethod: event.target.value as PaymentMethod,
                      }))
                    }
                    className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 text-base font-normal"
                  >
                    {PAYMENT_METHODS.map((method) => (
                      <option key={method.value} value={method.value}>
                        {method.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block text-base font-bold">
                Receipt number <span className="font-normal text-stone-500">(optional)</span>
                <input
                  maxLength={80}
                  value={expenseForm.receiptNumber}
                  onChange={(event) =>
                    setExpenseForm((current) => ({ ...current, receiptNumber: event.target.value }))
                  }
                  className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 px-3 text-base font-normal"
                />
              </label>
              <label className="block text-base font-bold">
                Extra note <span className="font-normal text-stone-500">(optional)</span>
                <textarea
                  maxLength={500}
                  rows={2}
                  value={expenseForm.notes}
                  onChange={(event) =>
                    setExpenseForm((current) => ({ ...current, notes: event.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-base font-normal"
                />
              </label>
              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowExpenseForm(false)}
                  className="min-h-12 rounded-xl border border-stone-300 px-5 text-base font-bold hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingExpense}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-base font-bold text-white hover:bg-brand/90 disabled:opacity-60"
                >
                  <Plus className="size-5" /> {savingExpense ? "Saving…" : "Save expense"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  detail,
  featured = false,
  negative = false,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: string;
  detail: string;
  featured?: boolean;
  negative?: boolean;
}) {
  return (
    <div
      className={`min-w-0 rounded-2xl border p-4 shadow-sm sm:p-5 ${featured ? (negative ? "border-rose-700 bg-rose-700 text-white" : "border-[#155da8] bg-[#155da8] text-white") : "border-stone-200 bg-white"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div
          className={`text-sm font-bold uppercase tracking-wide ${featured ? "text-white/75" : "text-stone-500"}`}
        >
          {label}
        </div>
        <Icon className={`size-5 shrink-0 ${featured ? "text-white/80" : "text-brand"}`} />
      </div>
      <div
        className={`mt-3 break-words text-2xl font-extrabold tabular-nums sm:text-3xl ${negative ? (featured ? "text-white" : "text-rose-700") : ""} ${featured && !negative ? "text-white" : ""}`}
      >
        {value}
      </div>
      <div className={`mt-2 text-sm ${featured ? "text-white/75" : "text-stone-500"}`}>
        {detail}
      </div>
    </div>
  );
}

function MonthlyAmount({
  icon: Icon,
  label,
  amount,
  tone,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  amount: number;
  tone: "green" | "blue" | "orange";
}) {
  const tones = {
    green: "bg-emerald-50 text-emerald-900",
    blue: "bg-blue-50 text-blue-900",
    orange: "bg-orange-50 text-orange-900",
  };
  return (
    <div className={`min-w-0 rounded-xl p-4 ${tones[tone]}`}>
      <Icon className="size-5" />
      <div className="mt-3 text-sm font-semibold">{label}</div>
      <div className="mt-1 break-words text-xl font-extrabold tabular-nums">
        {formatAmount(amount)}
      </div>
    </div>
  );
}

function formatShortAmount(value: number) {
  const amount = Number(value) || 0;
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `${Math.round(amount / 1_000)}k`;
  return amount.toLocaleString();
}
