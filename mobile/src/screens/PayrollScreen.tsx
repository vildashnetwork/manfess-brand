import { useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { AcademicSelect } from "./AcademicSelect";
import {
  ActionButton,
  EmptyState,
  ErrorBanner,
  InfoCard,
  Loading,
  PageShell,
  SearchInput,
  entityName,
  errorMessage,
  recordId,
  useRecords,
} from "./PortalUi";
import { downloadReportPdf } from "./ReportCardDownload";

const DRAFTS_KEY = "manfess.teacher-salary-period-drafts.v1";
const RATE_500 = 500;
const RATE_700 = 700;
const EMPTY_DRAFT: PeriodCounts = { at500: "", at700: "" };
const MONTHS = Array.from({ length: 12 }, (_, index) => ({
  label: new Date(2024, index, 1).toLocaleString("en", { month: "long" }),
  value: String(index + 1).padStart(2, "0"),
}));

type PeriodCounts = { at500: string; at700: string };
type Drafts = Record<string, Record<string, PeriodCounts>>;
type ExportKind = "" | "pdf" | "word" | "print";

interface TeacherRow {
  id: string;
  name: string;
  qualification: string;
}

interface SalaryRow extends TeacherRow {
  periods500: number;
  amount500: number;
  periods700: number;
  amount700: number;
  totalPeriods: number;
  bonus: number;
  total: number;
}

function objectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function fortuneBonus(name: string): number {
  const normalizedName = name.trim().toLowerCase().replace(/\./g, "").replace(/^(mr|mister)\s+/, "");
  return normalizedName === "fortune" ? 5000 : 0;
}

function readDrafts(value: string | null): Drafts {
  if (!value) return {};
  const parsed: unknown = JSON.parse(value);
  if (!objectRecord(parsed)) return {};
  const result: Drafts = {};
  for (const [period, teacherDrafts] of Object.entries(parsed)) {
    if (!objectRecord(teacherDrafts)) continue;
    const entries: Record<string, PeriodCounts> = {};
    for (const [teacherId, input] of Object.entries(teacherDrafts)) {
      if (!objectRecord(input)) continue;
      const at500 = String(input.at500 ?? "");
      const at700 = String(input.at700 ?? "");
      entries[teacherId] = {
        at500: /^\d*$/.test(at500) ? at500 : "",
        at700: /^\d*$/.test(at700) ? at700 : "",
      };
    }
    result[period] = entries;
  }
  return result;
}

function countValue(value: string): number {
  const count = Number(value);
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

function money(value: number): string {
  return `${value.toLocaleString()} FRS`;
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

function buildSalaryHtml(rows: SalaryRow[], month: string, year: string): string {
  const monthName = MONTHS.find((option) => option.value === month)?.label ?? month;
  const totalPeriods = rows.reduce((sum, row) => sum + row.totalPeriods, 0);
  const totalBonus = rows.reduce((sum, row) => sum + row.bonus, 0);
  const totalSalary = rows.reduce((sum, row) => sum + row.total, 0);
  const body = rows.map((row, index) => `
    <tr>
      <td>${index + 1}</td>
      <td><strong>${escapeHtml(row.name)}</strong>${row.qualification ? `<small>${escapeHtml(row.qualification)}</small>` : ""}</td>
      <td class="number">${row.periods500}</td>
      <td class="number">${money(row.amount500)}</td>
      <td class="number">${row.periods700}</td>
      <td class="number">${money(row.amount700)}</td>
      <td class="number">${row.totalPeriods}</td>
      <td class="number">${row.bonus ? money(row.bonus) : "—"}</td>
      <td class="number total">${money(row.total)}</td>
    </tr>`).join("");

  return `<!doctype html>
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
    <head><meta charset="utf-8"/><title>MANFESS Teacher Salary List</title>
      <style>
        @page{size:A4 landscape;margin:12mm}
        body{font-family:Arial,sans-serif;color:#17231b;font-size:10px}
        h1{color:#14532d;font-size:21px;margin:0 0 4px}
        h2{font-size:15px;margin:0 0 5px}
        .subtitle{color:#68756b;margin:0 0 16px}
        .summary{display:flex;gap:22px;margin:0 0 14px;padding:10px;background:#f0f7f1}
        .summary strong{color:#14532d;margin-left:5px}
        table{border-collapse:collapse;width:100%;font-size:9px}
        th,td{border:1px solid #cedbd0;padding:6px;text-align:left;vertical-align:top}
        th{background:#14532d;color:white}
        tbody tr:nth-child(even){background:#f7faf7}
        .number{text-align:right;white-space:nowrap}
        .total{font-weight:bold;color:#14532d}
        small{display:block;color:#68756b;margin-top:3px}
        tfoot td{font-weight:bold;background:#edf5ee}
        .signatures{display:flex;justify-content:space-between;margin-top:35px}
        .signature{width:30%;border-top:1px solid #444;padding-top:7px;text-align:center}
        @media print{thead{display:table-header-group}tr{page-break-inside:avoid}}
      </style>
    </head>
    <body>
      <h1>MANFESS EVENING SCHOOL</h1>
      <h2>Teacher Salary List · ${escapeHtml(monthName)} ${escapeHtml(year)}</h2>
      <p class="subtitle">Period pay rates: OL 4 / OL 3 / Beginners — 500 FRS; OL 5 / AL — 700 FRS. Mr Fortune receives a 5,000 FRS salary bonus. Prepared ${escapeHtml(new Date().toLocaleDateString())}.</p>
      <div class="summary">
        <span>Teachers: <strong>${rows.length}</strong></span>
        <span>Total periods: <strong>${totalPeriods.toLocaleString()}</strong></span>
        <span>Mr Fortune bonus: <strong>${money(totalBonus)}</strong></span>
        <span>Total salary: <strong>${money(totalSalary)}</strong></span>
      </div>
      <table class="report-card">
        <thead><tr>
          <th>#</th><th>Teacher</th>
          <th>OL 4 / OL 3 / Beginners periods · 500 FRS</th><th>Amount</th>
          <th>OL 5 / AL periods · 700 FRS</th><th>Amount</th>
          <th>Total periods</th><th>Bonus</th><th>Total salary</th>
        </tr></thead>
        <tbody>${body || '<tr><td colspan="9">No teachers available.</td></tr>'}</tbody>
        <tfoot><tr>
          <td colspan="2">TOTAL</td>
          <td class="number">${rows.reduce((sum, row) => sum + row.periods500, 0).toLocaleString()}</td>
          <td class="number">${money(rows.reduce((sum, row) => sum + row.amount500, 0))}</td>
          <td class="number">${rows.reduce((sum, row) => sum + row.periods700, 0).toLocaleString()}</td>
          <td class="number">${money(rows.reduce((sum, row) => sum + row.amount700, 0))}</td>
          <td class="number">${totalPeriods.toLocaleString()}</td><td class="number">${money(totalBonus)}</td>
          <td class="number total">${money(totalSalary)}</td>
        </tr></tfoot>
      </table>
      <div class="signatures"><div class="signature">Prepared by</div><div class="signature">Checked by</div><div class="signature">Approved by administrator</div></div>
    </body></html>`;
}

function periodKeyFor(month: string, year: string): string {
  return `${year}-${month}`;
}

export function PayrollScreen() {
  const teachers = useRecords("/users?role=teacher");
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1).padStart(2, "0"));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [search, setSearch] = useState("");
  const [drafts, setDrafts] = useState<Drafts>({});
  const [draftsReady, setDraftsReady] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [storageError, setStorageError] = useState("");
  const [draftStatus, setDraftStatus] = useState("Loading saved salary entries…");
  const [exporting, setExporting] = useState<ExportKind>("");
  const [exportMessage, setExportMessage] = useState("");
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(DRAFTS_KEY)
      .then((stored) => {
        if (active) setDrafts(readDrafts(stored));
      })
      .catch((error: unknown) => {
        if (!active) return;
        setStorageAvailable(false);
        setStorageError(errorMessage(error));
      })
      .finally(() => {
        if (active) {
          setDraftsReady(true);
          setDraftStatus("Changes are saved on this device.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!draftsReady || !storageAvailable) return undefined;
    const timer = setTimeout(() => {
      AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts))
        .then(() => {
          setStorageError("");
          setDraftStatus("Changes are saved on this device.");
        })
        .catch((error: unknown) => {
          setStorageError(errorMessage(error));
          setDraftStatus("Could not save this device's salary draft.");
        });
    }, 300);
    return () => clearTimeout(timer);
  }, [drafts, draftsReady, storageAvailable]);

  const teacherRows = useMemo(() => teachers.items
    .filter((teacher) => String(teacher.role ?? "teacher").trim().toLowerCase() === "teacher")
    .map((teacher, index): TeacherRow => {
      return {
        id: recordId(teacher) || `${entityName(teacher)}-${index}`,
        name: entityName(teacher),
        qualification: String(teacher.qualification ?? ""),
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name)), [teachers.items]);

  const periodKey = periodKeyFor(month, year);
  const periodDraft = drafts[periodKey] ?? {};
  const salaryRows = useMemo(() => teacherRows.map((teacher): SalaryRow => {
    const counts = periodDraft[teacher.id] ?? EMPTY_DRAFT;
    const periods500 = countValue(counts.at500);
    const periods700 = countValue(counts.at700);
    const amount500 = periods500 * RATE_500;
    const amount700 = periods700 * RATE_700;
    const bonus = fortuneBonus(teacher.name);
    return {
      ...teacher,
      periods500,
      amount500,
      periods700,
      amount700,
      totalPeriods: periods500 + periods700,
      bonus,
      total: amount500 + amount700 + bonus,
    };
  }), [teacherRows, periodDraft]);

  const visibleRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return salaryRows;
    return salaryRows.filter((row) =>
      `${row.name} ${row.qualification}`.toLowerCase().includes(query),
    );
  }, [salaryRows, search]);

  const totalPeriods = salaryRows.reduce((sum, row) => sum + row.totalPeriods, 0);
  const totalSalary = salaryRows.reduce((sum, row) => sum + row.total, 0);
  const total500Periods = salaryRows.reduce((sum, row) => sum + row.periods500, 0);
  const total700Periods = salaryRows.reduce((sum, row) => sum + row.periods700, 0);
  const total500Salary = salaryRows.reduce((sum, row) => sum + row.amount500, 0);
  const total700Salary = salaryRows.reduce((sum, row) => sum + row.amount700, 0);
  const totalBonus = salaryRows.reduce((sum, row) => sum + row.bonus, 0);
  const loading = teachers.loading;
  const loadError = teachers.error;
  const monthOptions = MONTHS;
  const yearOptions = Array.from({ length: 6 }, (_, index) => now.getFullYear() - 2 + index)
    .map((value) => ({ label: String(value), value: String(value) }));

  const updateCount = (teacherId: string, rate: "at500" | "at700", value: string) => {
    if (!/^\d*$/.test(value)) return;
    setDraftStatus("Saving salary entries…");
    setDrafts((current) => {
      const currentMonth = current[periodKey] ?? {};
      const currentCounts = currentMonth[teacherId] ?? EMPTY_DRAFT;
      return {
        ...current,
        [periodKey]: {
          ...currentMonth,
          [teacherId]: { ...currentCounts, [rate]: value },
        },
      };
    });
  };

  const prepareHtml = () => buildSalaryHtml(salaryRows, month, year);
  const filename = `manfess-teacher-salaries-${year}-${month}`;

  const exportPdf = async () => {
    setExporting("pdf");
    setExportError("");
    setExportMessage("");
    try {
      const html = prepareHtml();
      if (Platform.OS === "web") {
        const printWindow = window.open("", "_blank");
        if (!printWindow) throw new Error("The print window was blocked. Allow pop-ups and try again.");
        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
        printWindow.focus();
        printWindow.print();
        setExportMessage("Print dialog opened. Choose Save as PDF to download a PDF copy.");
      } else {
        const result = await downloadReportPdf({ html, title: `${filename}.pdf` });
        setExportMessage(result === "cancelled" ? "PDF export cancelled." : "Salary list PDF is ready.");
      }
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting("");
    }
  };

  const exportWord = async () => {
    setExporting("word");
    setExportError("");
    setExportMessage("");
    try {
      const html = `\uFEFF${prepareHtml()}`;
      if (Platform.OS === "web") {
        const url = URL.createObjectURL(new Blob([html], { type: "application/msword;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `${filename}.doc`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setExportMessage("Word-compatible salary document downloaded.");
      } else if (Platform.OS === "android") {
        const directory = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!directory.granted) {
          setExportMessage("Word export cancelled.");
          return;
        }
        const destination = await FileSystem.StorageAccessFramework.createFileAsync(
          directory.directoryUri,
          `${filename}.doc`,
          "application/msword",
        );
        await FileSystem.StorageAccessFramework.writeAsStringAsync(destination, html, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        setExportMessage("Word-compatible salary document saved.");
      } else {
        if (!FileSystem.cacheDirectory) throw new Error("A temporary folder is not available on this device.");
        const path = `${FileSystem.cacheDirectory}${filename}.doc`;
        await FileSystem.writeAsStringAsync(path, html, { encoding: FileSystem.EncodingType.UTF8 });
        if (!(await Sharing.isAvailableAsync())) {
          throw new Error("Sharing is not available on this device to open the Word document.");
        }
        await Sharing.shareAsync(path, {
          mimeType: "application/msword",
          dialogTitle: "Share teacher salary list",
          UTI: "com.microsoft.word.doc",
        });
        setExportMessage("Word-compatible salary document is ready to share.");
      }
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting("");
    }
  };

  const printList = async () => {
    setExporting("print");
    setExportError("");
    setExportMessage("");
    try {
      await Print.printAsync({ html: prepareHtml() });
      setExportMessage("Salary list sent to the print service.");
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting("");
    }
  };

  const rateDescription = (rate: 500 | 700) => rate === RATE_500
    ? "OL 4 · OL 3 · Beginners"
    : "OL 5 · AL";

  return (
    <PageShell
      title="Teacher Salaries"
      subtitle="Enter periods for every teacher. Salary totals are calculated automatically."
    >
      <View style={ui.root}>
        <ErrorBanner
          message={loadError}
          onRetry={teachers.refresh}
        />
        {storageError ? <ErrorBanner message={`Salary draft storage: ${storageError}`} onRetry={() => setStorageError("")} /> : null}

        <InfoCard style={ui.periodCard}>
          <Text style={ui.sectionTitle}>Salary period</Text>
          <View style={ui.periodSelectors}>
            <View style={ui.periodSelect}>
              <AcademicSelect label="Month" value={month} options={monthOptions} onChange={setMonth} />
            </View>
            <View style={ui.periodSelect}>
              <AcademicSelect label="Year" value={year} options={yearOptions} onChange={setYear} />
            </View>
          </View>
          <Text style={ui.policyNote}>
            Fixed rates: OL 4, OL 3 and Beginners = 500 FRS per period; OL 5 and AL = 700 FRS per period.
            Enter each teacher’s periods in the matching rate band.
          </Text>
        </InfoCard>

        <View style={ui.summaryGrid}>
          <SummaryCard
            icon="account-group"
            label="Teachers"
            value={salaryRows.length.toLocaleString()}
            note="Included in this list"
          />
          <SummaryCard
            icon="book-open-page-variant"
            label="Periods"
            value={totalPeriods.toLocaleString()}
            note={`${total500Periods.toLocaleString()} at 500 · ${total700Periods.toLocaleString()} at 700`}
          />
          <SummaryCard
            icon="cash-multiple"
            label="Total salary"
            value={money(totalSalary)}
            note={`${money(total500Salary)} + ${money(total700Salary)} + ${money(totalBonus)} bonus`}
            prominent
          />
        </View>

        <InfoCard style={ui.breakdownCard}>
          <View style={ui.breakdownRow}>
            <Text style={ui.breakdownTitle}>{rateDescription(RATE_500)}</Text>
            <Text style={ui.breakdownAmount}>
              {total500Periods.toLocaleString()} × {RATE_500.toLocaleString()} = {money(total500Salary)}
            </Text>
          </View>
          <View style={ui.breakdownRow}>
            <Text style={ui.breakdownTitle}>{rateDescription(RATE_700)}</Text>
            <Text style={ui.breakdownAmount}>
              {total700Periods.toLocaleString()} × {RATE_700.toLocaleString()} = {money(total700Salary)}
            </Text>
          </View>
          <View style={[ui.breakdownRow, ui.breakdownRowLast]}>
            <Text style={ui.breakdownTitle}>Mr Fortune salary bonus</Text>
            <Text style={ui.breakdownAmount}>{money(totalBonus)}</Text>
          </View>
        </InfoCard>

        <InfoCard style={ui.listCard}>
          <View style={ui.listHeader}>
            <View style={ui.listHeading}>
              <Text style={ui.sectionTitle}>Teacher period register</Text>
              <Text style={ui.muted}>
                {visibleRows.length} shown · {salaryRows.length} teachers · {MONTHS.find((item) => item.value === month)?.label} {year}
              </Text>
            </View>
            <Text style={ui.savedStatus}>{draftStatus}</Text>
          </View>
          <SearchInput value={search} onChangeText={setSearch} placeholder="Search teachers" />

          {loading ? <Loading /> : loadError ? null : salaryRows.length === 0 ? (
            <EmptyState label="No teacher accounts were found." />
          ) : visibleRows.length === 0 ? (
            <EmptyState label="No teachers match your search." />
          ) : (
            <View style={ui.teacherList}>
              {visibleRows.map((row) => {
                const counts = periodDraft[row.id] ?? EMPTY_DRAFT;
                return (
                  <View key={row.id} style={ui.teacherCard}>
                    <View style={ui.teacherHeading}>
                      <View style={ui.teacherIdentity}>
                        <Text numberOfLines={2} style={ui.teacherName}>{row.name}</Text>
                        <Text style={ui.teacherClasses}>{row.qualification || "Teacher"}</Text>
                      </View>
                      <View style={ui.totalBadge}>
                        <Text style={ui.totalBadgeLabel}>TOTAL</Text>
                        <Text style={ui.totalBadgeValue}>{money(row.total)}</Text>
                      </View>
                    </View>

                    <View style={ui.rateInputs}>
                      <RateInput
                        label={rateDescription(RATE_500)}
                        rate={RATE_500}
                        value={counts.at500}
                        amount={row.amount500}
                        disabled={!draftsReady}
                        onChange={(value) => updateCount(row.id, "at500", value)}
                      />
                      <RateInput
                        label={rateDescription(RATE_700)}
                        rate={RATE_700}
                        value={counts.at700}
                        amount={row.amount700}
                        disabled={!draftsReady}
                        onChange={(value) => updateCount(row.id, "at700", value)}
                      />
                    </View>
                    <Text style={ui.rowTotal}>
                      {row.totalPeriods.toLocaleString()} periods · {money(row.amount500)} + {money(row.amount700)}
                      {row.bonus ? ` + ${money(row.bonus)} Mr Fortune bonus` : ""}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
        </InfoCard>

        <InfoCard style={ui.exportsCard}>
          <Text style={ui.sectionTitle}>Export salary list</Text>
          <Text style={ui.muted}>Exports include all teachers for {MONTHS.find((item) => item.value === month)?.label} {year}, not only search results.</Text>
          <View style={ui.exportActions}>
            <ActionButton
              title={exporting === "pdf" ? "Preparing PDF…" : "Download PDF"}
              disabled={Boolean(exporting) || !draftsReady}
              onPress={() => void exportPdf()}
            />
            <ActionButton
              title={exporting === "word" ? "Preparing Word…" : "Download Word"}
              quiet
              disabled={Boolean(exporting) || !draftsReady}
              onPress={() => void exportWord()}
            />
            <ActionButton
              title={exporting === "print" ? "Opening print…" : "Print list"}
              quiet
              disabled={Boolean(exporting) || !draftsReady}
              onPress={() => void printList()}
            />
          </View>
          {exportMessage ? <Text style={ui.successMessage}>{exportMessage}</Text> : null}
          {exportError ? <Text accessibilityRole="alert" style={ui.errorMessage}>{exportError}</Text> : null}
          <Text style={ui.storageNote}>
            Period entries are automatically saved on this device. Word export is in .doc format and opens in Microsoft Word.
          </Text>
        </InfoCard>
      </View>
    </PageShell>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  note,
  prominent = false,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  label: string;
  value: string;
  note: string;
  prominent?: boolean;
}) {
  return (
    <View style={[ui.summaryCard, prominent && ui.summaryCardProminent]}>
      <MaterialCommunityIcons name={icon} size={19} color={prominent ? "#FFFFFF" : "#15803D"} />
      <Text style={[ui.summaryLabel, prominent && ui.summaryTextProminent]}>{label}</Text>
      <Text numberOfLines={2} style={[ui.summaryValue, prominent && ui.summaryTextProminent]}>{value}</Text>
      <Text style={[ui.summaryNote, prominent && ui.summaryTextProminent]}>{note}</Text>
    </View>
  );
}

function RateInput({
  label,
  rate,
  value,
  amount,
  disabled,
  onChange,
}: {
  label: string;
  rate: number;
  value: string;
  amount: number;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <View style={ui.rateCard}>
      <View style={ui.rateHeading}>
        <Text style={ui.rateLabel}>{label}</Text>
        <Text style={ui.rateValue}>{rate.toLocaleString()} FRS / period</Text>
      </View>
      <View style={ui.rateEntry}>
        <TextInput
          accessibilityLabel={`${label} period count`}
          editable={!disabled}
          keyboardType="number-pad"
          onChangeText={onChange}
          placeholder="0"
          placeholderTextColor="#89948B"
          selectTextOnFocus
          style={[ui.periodInput, disabled && ui.periodInputDisabled]}
          value={value}
        />
        <View style={ui.rateCalculation}>
          <Text style={ui.rateCalculationLabel}>Line total</Text>
          <Text style={ui.rateCalculationValue}>{money(amount)}</Text>
        </View>
      </View>
    </View>
  );
}

const ui = StyleSheet.create({
  root: { width: "100%", gap: 13 },
  periodCard: { gap: 11 },
  sectionTitle: { color: "#17231B", fontSize: 15, fontWeight: "900" },
  periodSelectors: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  periodSelect: { flexGrow: 1, flexBasis: 145 },
  policyNote: { color: "#536258", fontSize: 11, lineHeight: 17, backgroundColor: "#F0F7F1", borderRadius: 10, padding: 11 },
  summaryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  summaryCard: { flexGrow: 1, flexBasis: "30%", minWidth: 120, minHeight: 115, justifyContent: "space-between", borderRadius: 15, borderWidth: 1, borderColor: "#E1E9E2", backgroundColor: "#FFFFFF", padding: 12 },
  summaryCardProminent: { backgroundColor: "#15803D", borderColor: "#15803D" },
  summaryLabel: { color: "#68756B", fontSize: 9, fontWeight: "900", letterSpacing: 0.7, marginTop: 7, textTransform: "uppercase" },
  summaryValue: { color: "#17231B", fontSize: 16, fontWeight: "900", marginTop: 4 },
  summaryNote: { color: "#68756B", fontSize: 9, lineHeight: 13, marginTop: 4 },
  summaryTextProminent: { color: "#FFFFFF" },
  breakdownCard: { gap: 10 },
  breakdownRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 6, borderBottomWidth: 1, borderBottomColor: "#E1E9E2", paddingBottom: 9 },
  breakdownRowLast: { borderBottomWidth: 0, paddingBottom: 0 },
  breakdownTitle: { color: "#26352A", fontSize: 11, fontWeight: "800" },
  breakdownAmount: { color: "#14532D", fontSize: 11, fontWeight: "900" },
  listCard: { gap: 12 },
  listHeader: { gap: 6 },
  listHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 5 },
  muted: { color: "#68756B", fontSize: 10, lineHeight: 15 },
  savedStatus: { color: "#68756B", fontSize: 9, fontWeight: "700" },
  teacherList: { gap: 9 },
  teacherCard: { gap: 11, borderWidth: 1, borderColor: "#E1E9E2", borderRadius: 14, backgroundColor: "#FFFFFF", padding: 12 },
  teacherHeading: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  teacherIdentity: { flex: 1, minWidth: 0 },
  teacherName: { color: "#17231B", fontSize: 13, fontWeight: "900" },
  teacherClasses: { color: "#68756B", fontSize: 10, lineHeight: 14, marginTop: 4 },
  totalBadge: { alignItems: "flex-end", borderRadius: 9, backgroundColor: "#E8F5EC", paddingHorizontal: 9, paddingVertical: 6 },
  totalBadgeLabel: { color: "#68756B", fontSize: 8, fontWeight: "900", letterSpacing: 0.6 },
  totalBadgeValue: { color: "#14532D", fontSize: 11, fontWeight: "900", marginTop: 2 },
  rateInputs: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  rateCard: { flexGrow: 1, flexBasis: 175, gap: 8, borderRadius: 11, backgroundColor: "#F7F9F7", padding: 9 },
  rateHeading: { gap: 3 },
  rateLabel: { color: "#26352A", fontSize: 10, fontWeight: "900" },
  rateValue: { color: "#15803D", fontSize: 9, fontWeight: "800" },
  rateEntry: { flexDirection: "row", alignItems: "center", gap: 8 },
  periodInput: { width: 68, height: 40, borderWidth: 1, borderColor: "#C8D9CC", borderRadius: 9, backgroundColor: "#FFFFFF", color: "#17231B", fontSize: 14, fontWeight: "900", paddingHorizontal: 10, textAlign: "center" },
  periodInputDisabled: { opacity: 0.55 },
  rateCalculation: { flex: 1, minWidth: 0 },
  rateCalculationLabel: { color: "#68756B", fontSize: 8, fontWeight: "800", textTransform: "uppercase" },
  rateCalculationValue: { color: "#17231B", fontSize: 11, fontWeight: "900", marginTop: 3 },
  rowTotal: { color: "#68756B", fontSize: 9, textAlign: "right" },
  exportsCard: { gap: 10 },
  exportActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  successMessage: { color: "#14532D", fontSize: 10, lineHeight: 15 },
  errorMessage: { color: "#B42318", fontSize: 10, lineHeight: 15 },
  storageNote: { color: "#68756B", fontSize: 9, lineHeight: 14 },
});
