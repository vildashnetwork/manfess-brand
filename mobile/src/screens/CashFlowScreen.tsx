import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { apiDelete, apiGet, apiPost, apiPut } from "../api";
import type { User } from "../types";
import {
  ActionButton,
  COLORS,
  EmptyState,
  ErrorBanner,
  InfoCard,
  Loading,
  PageShell,
  errorMessage,
  recordId,
  type RecordItem,
} from "./PortalUi";

const CATEGORIES = [
  { value: "school_supplies", label: "School supplies", icon: "book-open-page-variant-outline" },
  { value: "repairs", label: "Repairs", icon: "wrench-outline" },
  { value: "transport", label: "Transport", icon: "bus" },
  { value: "utilities", label: "Electricity / water", icon: "lightning-bolt-outline" },
  { value: "food", label: "Food", icon: "food-outline" },
  { value: "cleaning", label: "Cleaning", icon: "broom" },
  { value: "other", label: "Other", icon: "dots-horizontal-circle-outline" },
] as const;

const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank" },
  { value: "mobile_money", label: "Mobile Money" },
  { value: "check", label: "Cheque" },
] as const;

type CategoryValue = (typeof CATEGORIES)[number]["value"];
type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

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
  pendingSalaries: RecordItem[];
  recentExpenses: RecordItem[];
}

interface ExpenseForm {
  description: string;
  category: CategoryValue;
  amount: string;
  date: string;
  paymentMethod: PaymentMethod;
  receiptNumber: string;
  notes: string;
}

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function localMonthString(date = new Date()) {
  return localDateString(date).slice(0, 7);
}

function money(value: unknown) {
  const amount = Number(value);
  return `${(Number.isFinite(amount) ? amount : 0).toLocaleString()} XAF`;
}

function monthTitle(value: string) {
  const [year, month] = value.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

function displayDate(value: unknown) {
  const text = String(value ?? "").slice(0, 10);
  const date = new Date(`${text}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? "Date not available"
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function initialExpense(): ExpenseForm {
  return {
    description: "",
    category: "school_supplies",
    amount: "",
    date: localDateString(),
    paymentMethod: "cash",
    receiptNumber: "",
    notes: "",
  };
}

export function CashFlowScreen({ user }: { user: User }) {
  const [period, setPeriod] = useState(localMonthString);
  const [summary, setSummary] = useState<CashFlowSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [screenError, setScreenError] = useState("");
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [expense, setExpense] = useState<ExpenseForm>(initialExpense);
  const [savingExpense, setSavingExpense] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [workingId, setWorkingId] = useState("");

  const loadData = useCallback(async () => {
    const [year, month] = period.split("-");
    setLoading(true);
    setScreenError("");
    try {
      const data = await apiGet<CashFlowSummary>(
        `/finance/summary?month=${encodeURIComponent(String(Number(month)))}&year=${encodeURIComponent(year)}`,
      );
      if (!data || !Array.isArray(data.pendingSalaries) || !Array.isArray(data.recentExpenses)) {
        throw new Error(
          "The cash-flow service returned incomplete data. Update the MANFESS backend and try again.",
        );
      }
      setSummary(data);
    } catch (error) {
      setSummary(null);
      setScreenError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const moveMonth = (amount: number) => {
    const [year, month] = period.split("-").map(Number);
    const date = new Date(year, month - 1 + amount, 1);
    setPeriod(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
  };

  const saveExpense = async () => {
    const amount = Number(expense.amount);
    if (!expense.description.trim()) {
      Alert.alert("Add a description", "Write what the school paid for.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      Alert.alert("Check the amount", "Enter an amount greater than zero.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expense.date)) {
      Alert.alert("Check the date", "Use the date format YYYY-MM-DD.");
      return;
    }

    setSavingExpense(true);
    setScreenError("");
    try {
      await apiPost<RecordItem>("/finance/expenses", {
        description: expense.description.trim(),
        category: expense.category,
        amount,
        spentAt: expense.date,
        paymentMethod: expense.paymentMethod,
        receiptNumber: expense.receiptNumber.trim(),
        notes: expense.notes.trim(),
        recordedBy: user.name,
      });
      setExpenseOpen(false);
      setExpense(initialExpense());
      await loadData();
      Alert.alert("Saved", "The expense was added to the school cash book.");
    } catch (error) {
      setScreenError(errorMessage(error));
    } finally {
      setSavingExpense(false);
    }
  };

  const deleteExpense = (item: RecordItem) => {
    const id = recordId(item);
    if (!id) return;
    Alert.alert(
      "Remove expense?",
      `Remove ${money(item.amount)} for ${String(item.description || "this item")}? The balance will be recalculated.`,
      [
        { text: "Keep it", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () =>
            void (async () => {
              setWorkingId(id);
              try {
                await apiDelete(`/finance/expenses/${encodeURIComponent(id)}`);
                await loadData();
              } catch (error) {
                setScreenError(errorMessage(error));
              } finally {
                setWorkingId("");
              }
            })(),
        },
      ],
    );
  };

  const confirmSalaryPayment = (salary: RecordItem) => {
    const id = recordId(salary);
    if (!id) return;
    const teacherName = String(salary.teacherName || "Teacher");
    const amount = money(salary.netSalary);
    Alert.alert(
      "Mark salary as paid?",
      `This records ${teacherName}'s salary of ${amount} as paid today.`,
      [
        { text: "Not now", style: "cancel" },
        {
          text: "Mark paid",
          onPress: () =>
            void (async () => {
              setWorkingId(id);
              try {
                await apiPut(`/salary/pay/${encodeURIComponent(id)}`, {
                  paymentMethod,
                  notes: "Marked as paid from mobile Cash Flow",
                });
                await loadData();
              } catch (error) {
                setScreenError(errorMessage(error));
              } finally {
                setWorkingId("");
              }
            })(),
        },
      ],
    );
  };

  const title = monthTitle(period);
  const expenses = summary?.recentExpenses ?? [];
  const pendingSalaries = summary?.pendingSalaries ?? [];

  return (
    <>
      <PageShell
        title="Expenses & Cash Flow"
        subtitle="See money received, salaries paid, school expenses, and what is left."
        action={
          <ActionButton
            title="+ Add expense"
            onPress={() => setExpenseOpen(true)}
            disabled={loading || !summary}
          />
        }
      >
        <ErrorBanner message={screenError} onRetry={() => void loadData()} />
        {loading && !summary ? <Loading label="Loading the school cash book…" /> : null}
        {!loading && !summary ? (
          <InfoCard>
            <Text style={styles.emptyTitle}>Cash flow is not available yet.</Text>
            <Text style={styles.helperText}>
              Check the server address and make sure the MANFESS backend has been updated.
            </Text>
            <ActionButton title="Try again" onPress={() => void loadData()} />
          </InfoCard>
        ) : null}

        {summary ? (
          <>
            <InfoCard style={styles.periodCard}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                onPress={() => moveMonth(-1)}
                style={styles.monthButton}
              >
                <MaterialCommunityIcons name="chevron-left" size={25} color={COLORS.ink} />
              </Pressable>
              <View style={styles.monthCopy}>
                <Text style={styles.monthLabel}>CASH FLOW FOR</Text>
                <Text style={styles.monthTitle}>{title}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next month"
                onPress={() => moveMonth(1)}
                style={styles.monthButton}
              >
                <MaterialCommunityIcons name="chevron-right" size={25} color={COLORS.ink} />
              </Pressable>
            </InfoCard>

            <View style={styles.balanceCard}>
              <View style={styles.balanceIcon}>
                <MaterialCommunityIcons name="wallet-outline" size={23} color="#FFFFFF" />
              </View>
              <Text style={styles.balanceLabel}>MONEY LEFT</Text>
              <Text style={styles.balanceValue}>{money(summary.availableBalance)}</Text>
              <Text style={styles.balanceHint}>
                Total fees received minus salaries and other expenses
              </Text>
            </View>

            <View style={styles.statsGrid}>
              <SummaryCard
                icon="cash-plus"
                label="Fees collected"
                amount={summary.totalFeesCollected}
                color="#E7F4EC"
              />
              <SummaryCard
                icon="cash-minus"
                label="Salaries paid"
                amount={summary.totalSalariesPaid}
                color="#EAF1FB"
              />
              <SummaryCard
                icon="receipt-text-outline"
                label="Other expenses"
                amount={summary.totalExpenses}
                color="#FFF2E7"
              />
              <SummaryCard
                icon="alert-circle-outline"
                label="Fees still owed"
                amount={summary.outstandingFees}
                color="#FFF8DF"
              />
            </View>

            <InfoCard>
              <Text style={styles.sectionTitle}>Money in and out · {title}</Text>
              <Text style={styles.helperText}>This month's real payments and spending.</Text>
              <View style={styles.flowLine}>
                <Text style={styles.flowLabel}>Fees received</Text>
                <Text style={[styles.flowAmount, styles.income]}>
                  {money(summary.period.feesCollected)}
                </Text>
              </View>
              <View style={styles.flowLine}>
                <Text style={styles.flowLabel}>Teacher salaries paid</Text>
                <Text style={styles.flowAmount}>{money(summary.period.salariesPaid)}</Text>
              </View>
              <View style={styles.flowLine}>
                <Text style={styles.flowLabel}>Other expenses</Text>
                <Text style={styles.flowAmount}>{money(summary.period.expenses)}</Text>
              </View>
              <View style={styles.monthTotal}>
                <Text style={styles.monthTotalLabel}>Change this month</Text>
                <Text
                  style={[
                    styles.monthTotalValue,
                    summary.period.netCashFlow < 0 && styles.negative,
                  ]}
                >
                  {money(summary.period.netCashFlow)}
                </Text>
              </View>
            </InfoCard>

            <InfoCard>
              <Text style={styles.sectionTitle}>Recent expenses</Text>
              <Text style={styles.helperText}>Items recorded in {title}.</Text>
              {expenses.length ? (
                expenses.map((item, index) => (
                  <View key={recordId(item) || `expense-${index}`} style={styles.listRow}>
                    <View style={styles.rowIcon}>
                      <MaterialCommunityIcons
                        name="receipt-text-outline"
                        size={20}
                        color="#B45309"
                      />
                    </View>
                    <View style={styles.rowCopy}>
                      <Text numberOfLines={2} style={styles.rowTitle}>
                        {String(item.description || "Expense")}
                      </Text>
                      <Text style={styles.rowSubtitle}>
                        {categoryLabel(item.category)} · {displayDate(item.spentAt)}
                        {item.receiptNumber ? ` · Receipt ${String(item.receiptNumber)}` : ""}
                      </Text>
                    </View>
                    <View style={styles.rowEnd}>
                      <Text style={styles.rowAmount}>{money(item.amount)}</Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove expense ${String(item.description || "")}`}
                        disabled={workingId === recordId(item)}
                        onPress={() => deleteExpense(item)}
                        style={styles.removeButton}
                      >
                        <MaterialCommunityIcons
                          name="delete-outline"
                          size={19}
                          color={COLORS.red}
                        />
                      </Pressable>
                    </View>
                  </View>
                ))
              ) : (
                <EmptyState
                  label={`No expenses recorded for ${title}. Add one when the school pays for something.`}
                />
              )}
            </InfoCard>

            <InfoCard>
              <Text style={styles.sectionTitle}>Pay teacher salaries</Text>
              <Text style={styles.helperText}>
                Choose how you paid, then mark the salary as paid.
              </Text>
              <View style={styles.chipWrap}>
                {PAYMENT_METHODS.map((method) => (
                  <Pressable
                    key={method.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: paymentMethod === method.value }}
                    onPress={() => setPaymentMethod(method.value)}
                    style={[
                      styles.methodChip,
                      paymentMethod === method.value && styles.methodChipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.methodText,
                        paymentMethod === method.value && styles.methodTextSelected,
                      ]}
                    >
                      {method.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {pendingSalaries.length ? (
                pendingSalaries.map((salary, index) => {
                  const id = recordId(salary);
                  return (
                    <View key={id || `salary-${index}`} style={styles.salaryRow}>
                      <View style={styles.rowCopy}>
                        <Text style={styles.rowTitle}>
                          {String(salary.teacherName || "Teacher")}
                        </Text>
                        <Text style={styles.rowSubtitle}>
                          {String(salary.month || title)} {String(salary.year || "")} ·{" "}
                          {salary.status === "partially_paid" ? "Partly paid" : "Not marked paid"}
                        </Text>
                        <Text style={styles.salaryAmount}>{money(salary.netSalary)}</Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        disabled={workingId === id}
                        onPress={() => confirmSalaryPayment(salary)}
                        style={[styles.payButton, workingId === id && styles.disabledButton]}
                      >
                        {workingId === id ? (
                          <ActivityIndicator color="#FFFFFF" size="small" />
                        ) : (
                          <Text style={styles.payButtonText}>Mark paid</Text>
                        )}
                      </Pressable>
                    </View>
                  );
                })
              ) : (
                <EmptyState label="All salary records for this month are marked paid." />
              )}
            </InfoCard>

            <InfoCard>
              <Text style={styles.sectionTitle}>Recent months</Text>
              <Text style={styles.helperText}>Fees collected compared with payments made.</Text>
              {summary.trend.map((item) => {
                const total = item.feesCollected + item.salariesPaid + item.expenses;
                const scale = Math.max(
                  total,
                  ...summary.trend.map(
                    (entry) => entry.feesCollected + entry.salariesPaid + entry.expenses,
                  ),
                  1,
                );
                return (
                  <View key={item.month} style={styles.trendRow}>
                    <Text style={styles.trendMonth}>{shortMonth(item.month)}</Text>
                    <View style={styles.trendTrack}>
                      <View
                        style={[
                          styles.trendIncome,
                          { width: `${Math.max(2, (item.feesCollected / scale) * 100)}%` },
                        ]}
                      />
                      <View
                        style={[
                          styles.trendOutflow,
                          {
                            width: `${Math.max(2, ((item.salariesPaid + item.expenses) / scale) * 100)}%`,
                          },
                        ]}
                      />
                    </View>
                    <Text style={styles.trendAmount}>{formatShort(total)}</Text>
                  </View>
                );
              })}
              <Text style={styles.chartNote}>
                Green is fees received. Blue is salaries and expenses paid.
              </Text>
            </InfoCard>
          </>
        ) : null}
      </PageShell>

      <Modal
        animationType="slide"
        onRequestClose={() => setExpenseOpen(false)}
        transparent
        visible={expenseOpen}
      >
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityLabel="Close expense form"
            onPress={() => setExpenseOpen(false)}
            style={styles.modalScrim}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.rowCopy}>
                <Text style={styles.modalTitle}>Add an expense</Text>
                <Text style={styles.helperText}>Enter what the school paid for.</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close expense form"
                onPress={() => setExpenseOpen(false)}
                style={styles.closeButton}
              >
                <MaterialCommunityIcons name="close" size={23} color={COLORS.ink} />
              </Pressable>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.formContent}
            >
              <Text style={styles.fieldLabel}>What was the money spent on?</Text>
              <TextInput
                maxLength={120}
                onChangeText={(value) =>
                  setExpense((current) => ({ ...current, description: value }))
                }
                placeholder="For example: classroom books"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
                value={expense.description}
              />
              <Text style={styles.fieldLabel}>Type of expense</Text>
              <View style={styles.categoryList}>
                {CATEGORIES.map((category) => (
                  <Pressable
                    key={category.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: expense.category === category.value }}
                    onPress={() =>
                      setExpense((current) => ({ ...current, category: category.value }))
                    }
                    style={[
                      styles.categoryOption,
                      expense.category === category.value && styles.categoryOptionSelected,
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={category.icon}
                      size={18}
                      color={expense.category === category.value ? COLORS.green : COLORS.muted}
                    />
                    <Text
                      style={[
                        styles.categoryText,
                        expense.category === category.value && styles.categoryTextSelected,
                      ]}
                    >
                      {category.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Amount paid (XAF)</Text>
              <TextInput
                keyboardType="numeric"
                onChangeText={(value) =>
                  setExpense((current) => ({ ...current, amount: value.replace(/[^\d.]/g, "") }))
                }
                placeholder="For example: 25000"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
                value={expense.amount}
              />
              <Text style={styles.fieldLabel}>Date paid (YYYY-MM-DD)</Text>
              <TextInput
                autoCapitalize="none"
                onChangeText={(value) => setExpense((current) => ({ ...current, date: value }))}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
                value={expense.date}
              />
              <Text style={styles.fieldLabel}>How was it paid?</Text>
              <View style={styles.chipWrap}>
                {PAYMENT_METHODS.map((method) => (
                  <Pressable
                    key={method.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: expense.paymentMethod === method.value }}
                    onPress={() =>
                      setExpense((current) => ({ ...current, paymentMethod: method.value }))
                    }
                    style={[
                      styles.methodChip,
                      expense.paymentMethod === method.value && styles.methodChipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.methodText,
                        expense.paymentMethod === method.value && styles.methodTextSelected,
                      ]}
                    >
                      {method.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Receipt number (optional)</Text>
              <TextInput
                maxLength={80}
                onChangeText={(value) =>
                  setExpense((current) => ({ ...current, receiptNumber: value }))
                }
                placeholder="Receipt or transaction number"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
                value={expense.receiptNumber}
              />
              <Text style={styles.fieldLabel}>Extra note (optional)</Text>
              <TextInput
                maxLength={500}
                multiline
                onChangeText={(value) => setExpense((current) => ({ ...current, notes: value }))}
                placeholder="Add a short note"
                placeholderTextColor={COLORS.muted}
                style={[styles.input, styles.notesInput]}
                textAlignVertical="top"
                value={expense.notes}
              />
              <ActionButton
                title={savingExpense ? "Saving…" : "Save expense"}
                onPress={() => void saveExpense()}
                disabled={savingExpense}
              />
              {savingExpense ? (
                <ActivityIndicator color={COLORS.green} style={styles.savingIndicator} />
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

function SummaryCard({
  icon,
  label,
  amount,
  color,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  label: string;
  amount: number;
  color: string;
}) {
  return (
    <View style={[styles.summaryCard, { backgroundColor: color }]}>
      <MaterialCommunityIcons name={icon} size={21} color={COLORS.green} />
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryAmount}>{money(amount)}</Text>
    </View>
  );
}

function categoryLabel(value: unknown) {
  return CATEGORIES.find((category) => category.value === value)?.label || "Other";
}

function shortMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: "short" });
}

function formatShort(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return value.toLocaleString();
}

const styles = StyleSheet.create({
  periodCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
  },
  monthButton: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: "#F1F3F0",
  },
  monthCopy: { alignItems: "center", flex: 1 },
  monthLabel: { color: COLORS.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.2 },
  monthTitle: { color: COLORS.ink, fontSize: 17, fontWeight: "900", marginTop: 3 },
  balanceCard: { backgroundColor: COLORS.ink, borderRadius: 18, padding: 19, marginBottom: 12 },
  balanceIcon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: COLORS.green,
    marginBottom: 13,
  },
  balanceLabel: { color: "#FFFFFF9C", fontSize: 10, fontWeight: "800", letterSpacing: 1.2 },
  balanceValue: { color: "#FFFFFF", fontSize: 28, fontWeight: "900", marginTop: 5 },
  balanceHint: { color: "#FFFFFFB0", fontSize: 12, lineHeight: 18, marginTop: 5 },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  summaryCard: {
    width: "48.5%",
    minHeight: 110,
    borderRadius: 15,
    padding: 13,
    marginBottom: 10,
    justifyContent: "center",
  },
  summaryLabel: { color: "#59645C", fontSize: 11, fontWeight: "700", marginTop: 6 },
  summaryAmount: { color: COLORS.ink, fontSize: 16, fontWeight: "900", marginTop: 3 },
  sectionTitle: { color: COLORS.ink, fontSize: 17, fontWeight: "900" },
  helperText: { color: COLORS.muted, fontSize: 12, lineHeight: 17, marginTop: 4, marginBottom: 9 },
  flowLine: {
    minHeight: 39,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  flowLabel: { color: "#464A45", fontSize: 13, flex: 1 },
  flowAmount: { color: COLORS.ink, fontSize: 13, fontWeight: "800", textAlign: "right" },
  income: { color: COLORS.green },
  monthTotal: {
    marginTop: 10,
    backgroundColor: COLORS.greenSoft,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  monthTotalLabel: { color: COLORS.ink, fontSize: 13, fontWeight: "800", flex: 1 },
  monthTotalValue: { color: COLORS.green, fontSize: 16, fontWeight: "900" },
  negative: { color: COLORS.red },
  listRow: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingVertical: 9,
    gap: 9,
  },
  rowIcon: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: "#FFF2E7",
  },
  rowCopy: { flex: 1, minWidth: 0 },
  rowTitle: { color: COLORS.ink, fontSize: 13, fontWeight: "800" },
  rowSubtitle: { color: COLORS.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  rowEnd: { alignItems: "flex-end", flexShrink: 0 },
  rowAmount: { color: COLORS.ink, fontSize: 12, fontWeight: "900", textAlign: "right" },
  removeButton: { paddingHorizontal: 5, paddingVertical: 4, marginTop: 3 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginVertical: 8 },
  methodChip: {
    minHeight: 37,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
  },
  methodChipSelected: { backgroundColor: COLORS.greenSoft, borderColor: COLORS.green },
  methodText: { color: "#555B55", fontSize: 11, fontWeight: "700" },
  methodTextSelected: { color: COLORS.green, fontWeight: "900" },
  salaryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingVertical: 12,
  },
  salaryAmount: { color: COLORS.ink, fontSize: 14, fontWeight: "900", marginTop: 5 },
  payButton: {
    minHeight: 42,
    backgroundColor: COLORS.green,
    borderRadius: 10,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  payButtonText: { color: COLORS.white, fontSize: 11, fontWeight: "900" },
  disabledButton: { opacity: 0.6 },
  trendRow: { minHeight: 35, flexDirection: "row", alignItems: "center", gap: 8 },
  trendMonth: { width: 34, color: COLORS.muted, fontSize: 11, fontWeight: "700" },
  trendTrack: {
    flex: 1,
    height: 13,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#F1F3F0",
    flexDirection: "row",
  },
  trendIncome: { height: "100%", backgroundColor: COLORS.green },
  trendOutflow: { height: "100%", backgroundColor: "#2F6EAA" },
  trendAmount: {
    minWidth: 40,
    color: COLORS.ink,
    fontSize: 10,
    fontWeight: "800",
    textAlign: "right",
  },
  chartNote: { color: COLORS.muted, fontSize: 10, marginTop: 7 },
  emptyTitle: { color: COLORS.ink, fontSize: 16, fontWeight: "900" },
  modalRoot: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000055" },
  modalScrim: { ...StyleSheet.absoluteFill },
  modalCard: {
    maxHeight: "92%",
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 17,
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  modalHeader: { flexDirection: "row", alignItems: "center", paddingBottom: 10 },
  modalTitle: { color: COLORS.ink, fontSize: 21, fontWeight: "900" },
  closeButton: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
    backgroundColor: "#F2F3F0",
  },
  formContent: { paddingBottom: 20 },
  fieldLabel: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: "800",
    marginTop: 10,
    marginBottom: 6,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    backgroundColor: COLORS.white,
    paddingHorizontal: 12,
    color: COLORS.ink,
    fontSize: 15,
  },
  notesInput: { minHeight: 78, paddingTop: 10 },
  categoryList: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  categoryOption: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 20,
    paddingHorizontal: 10,
    backgroundColor: COLORS.white,
  },
  categoryOptionSelected: { backgroundColor: COLORS.greenSoft, borderColor: COLORS.green },
  categoryText: { color: "#555B55", fontSize: 10, fontWeight: "700" },
  categoryTextSelected: { color: COLORS.green, fontWeight: "900" },
  savingIndicator: { marginTop: 10 },
});
