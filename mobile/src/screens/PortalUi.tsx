import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { apiGet } from "../api";
import { SchoolLogo } from "../components/SchoolLogo";

export type RecordItem = Record<string, unknown>;

export type InputField = {
  key: string;
  label: string;
  keyboard?: "default" | "numeric" | "phone-pad" | "email-address";
  multiline?: boolean;
  required?: boolean;
  image?: boolean;
  date?: boolean;
  options?: { label: string; value: string }[];
  onSelect?: (value: string) => Record<string, string>;
};

export type FormStep = {
  title: string;
  fields: string[];
  optional?: boolean;
  review?: boolean;
};

export type FormReviewItem = { label: string; value: string };

export type EditForm = {
  title: string;
  description?: string;
  fields: InputField[];
  initial?: Record<string, unknown>;
  steps?: FormStep[];
  validateStep?: (stepIndex: number, values: Record<string, string>) => string | undefined;
  stepSummary?: (stepIndex: number, values: Record<string, string>) => { title: string; rows: FormReviewItem[] } | null;
  review?: (values: Record<string, string>) => FormReviewItem[];
  uploadImage?: (uri: string, mimeType?: string, fileName?: string, fileSize?: number) => Promise<string>;
  onSave: (data: Record<string, unknown>) => Promise<void>;
};

const localDateString = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

function parseLocalDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return localDateString(date) === value ? date : null;
}

function isLocalDate(value: string): boolean {
  return Boolean(parseLocalDate(value));
}

export const COLORS = {
  green: "#0F7A35",
  greenSoft: "#E7F4EC",
  ink: "#121212",
  muted: "#777872",
  paper: "#F7F7F4",
  border: "#E8E8E3",
  white: "#FFFFFF",
  red: "#B42318",
};

export function recordId(item: RecordItem): string {
  const id = item._id ?? item.id;
  return id == null ? "" : String(id);
}

export function asRecords(value: unknown): RecordItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is RecordItem => Boolean(item) && typeof item === "object");
}

export function entityName(item: RecordItem): string {
  const teacher = item.teacherId;
  const nestedTeacher = teacher && typeof teacher === "object" ? teacher as RecordItem : null;
  const schoolClass = item.classId;
  const nestedClass = schoolClass && typeof schoolClass === "object" ? schoolClass as RecordItem : null;
  const subject = item.subjectId;
  const nestedSubject = subject && typeof subject === "object" ? subject as RecordItem : null;
  return String(
    item.fullName ??
    item.name ??
    item.className ??
    nestedTeacher?.name ??
    nestedClass?.className ??
    nestedSubject?.name ??
    item.title ??
    item.username ??
    "Record",
  );
}

export function itemId(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const item = value as RecordItem;
    return String(item._id ?? item.id ?? "");
  }
  return "";
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

export function useRecords(path: string) {
  const [items, setItems] = useState<RecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);
  useEffect(() => {
    let cancelled = false;
    if (!path) {
      setItems([]);
      setLoading(false);
      setError("");
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    setError("");
    apiGet<unknown>(path)
      .then((data) => {
        if (!cancelled) setItems(asRecords(data));
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, refreshKey]);

  return { items, setItems, loading, error, refresh };
}

export function PageShell({
  title,
  subtitle,
  children,
  action,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <ScrollView
      contentContainerStyle={styles.page}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.pageHeading}>
        <View style={styles.pageHeadingCopy}>
          <Text style={styles.pageEyebrow}>MANFESS EVENING SCHOOL</Text>
          <Text style={styles.pageTitle}>{title}</Text>
          <Text style={styles.pageSubtitle}>{subtitle}</Text>
        </View>
        {action}
      </View>
      {children}
    </ScrollView>
  );
}

export function InfoCard({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function ActionButton({
  title,
  onPress,
  quiet = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  quiet?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        quiet && styles.quietButton,
        disabled && styles.disabledButton,
        pressed && styles.pressedButton,
      ]}
    >
      <Text style={[styles.actionText, quiet && styles.quietText]}>{title}</Text>
    </Pressable>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <View style={styles.errorCard}>
      <MaterialCommunityIcons name="alert-circle-outline" size={19} color={COLORS.red} />
      <Text style={styles.errorText}>{message}</Text>
      {onRetry && <Pressable onPress={onRetry}><Text style={styles.retryText}>Retry</Text></Pressable>}
    </View>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={COLORS.green} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

export function RecordRow({
  item,
  subtitle,
  details,
  imageUrl,
  actions,
}: {
  item: RecordItem;
  subtitle?: string;
  details?: string;
  imageUrl?: string;
  actions?: React.ReactNode;
}) {
  return (
    <View style={styles.recordRow}>
      <RecordAvatar name={entityName(item)} imageUrl={imageUrl} />
      <View style={styles.recordCopy}>
        <Text numberOfLines={2} style={styles.recordName}>{entityName(item)}</Text>
        {!!subtitle && <Text numberOfLines={1} style={styles.recordSubtitle}>{subtitle}</Text>}
        {!!details && <Text numberOfLines={2} style={styles.recordDetails}>{details}</Text>}
      </View>
      {actions}
    </View>
  );
}

export function SearchInput({ value, onChangeText, placeholder = "Search" }: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <TextInput
      accessibilityLabel={placeholder}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor="#96978F"
      returnKeyType="search"
      style={styles.searchInput}
      value={value}
    />
  );
}

export function FormSheet({
  form,
  onClose,
}: {
  form: EditForm | null;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [photoPreviewFailed, setPhotoPreviewFailed] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [stepIndex, setStepIndex] = useState(0);
  const [dateFieldKey, setDateFieldKey] = useState("");
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const [error, setError] = useState("");

  useEffect(() => {
    if (!form) return;
    setValues(Object.fromEntries(form.fields.map((field) => [
      field.key,
      String(form.initial?.[field.key] ?? ""),
    ])));
    setError("");
    setPhotoPreviewFailed(false);
    setPhotoError("");
    setUploadingImage(false);
    setStepIndex(0);
    setDateFieldKey("");
  }, [form]);

  if (!form) return null;
  const steps = form.steps ?? [];
  const currentStep = steps[stepIndex];
  const visibleFields = currentStep
    ? form.fields.filter((field) => currentStep.fields.includes(field.key))
    : form.fields;
  const reviewItems = currentStep?.review ? form.review?.(values) ?? [] : [];
  const stepSummary = currentStep ? form.stepSummary?.(stepIndex, values) : null;
  const today = localDateString(new Date());
  const monthYear = calendarMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const firstWeekday = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1, 12).getDay();
  const daysInMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0, 12).getDate();
  const calendarCells = Array.from(
    { length: Math.ceil((firstWeekday + daysInMonth) / 7) * 7 },
    (_, index) => {
      const day = index - firstWeekday + 1;
      return day < 1 || day > daysInMonth
        ? null
        : {
            day,
            value: localDateString(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), day, 12)),
          };
    },
  );
  const calendarMonthKey = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}`;
  const canMoveCalendarForward = calendarMonthKey < today.slice(0, 7);

  const submit = async () => {
    const missing = form.fields.find(
      (field) => field.required && !String(values[field.key] ?? "").trim(),
    );
    if (missing) {
      setError(`${missing.label} is required.`);
      return;
    }
    const invalidNumber = form.fields.find((field) =>
      field.keyboard === "numeric" &&
      String(values[field.key] ?? "").trim() !== "" &&
      !Number.isFinite(Number(values[field.key])),
    );
    if (invalidNumber) {
      setError(`${invalidNumber.label} must be a valid number.`);
      return;
    }
    const invalidDate = form.fields.find((field) =>
      field.date &&
      String(values[field.key] ?? "").trim() !== "" &&
      !isLocalDate(String(values[field.key])),
    );
    if (invalidDate) {
      setError(`${invalidDate.label} must be a valid date.`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const nextData = Object.fromEntries(form.fields.map((field) => {
        const raw = values[field.key] ?? "";
        const trimmed = raw.trim();
        return [field.key, field.keyboard === "numeric" ? (trimmed ? Number(trimmed) : undefined) : trimmed];
      }));
      await form.onSave(nextData);
      onClose();
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const validateCurrentStep = () => {
    const missing = visibleFields.find(
      (field) => field.required && !String(values[field.key] ?? "").trim(),
    );
    if (missing) {
      setError(`${missing.label} is required.`);
      return false;
    }
    const invalidDate = visibleFields.find(
      (field) => field.date && String(values[field.key] ?? "").trim() !== "" && !isLocalDate(String(values[field.key])),
    );
    if (invalidDate) {
      setError(`${invalidDate.label} must be a valid date.`);
      return false;
    }
    const customError = form.validateStep?.(stepIndex, values);
    if (customError) {
      setError(customError);
      return false;
    }
    setError("");
    return true;
  };

  const continueStep = () => {
    if (!validateCurrentStep()) return;
    setStepIndex((current) => Math.min(current + 1, steps.length - 1));
  };

  const openDatePicker = (fieldKey: string) => {
    setCalendarMonth(parseLocalDate(values[fieldKey] ?? "") ?? new Date());
    setDateFieldKey(fieldKey);
  };

  const selectDate = (value: string) => {
    if (value > today) return;
    setValues((current) => ({ ...current, [dateFieldKey]: value }));
    setDateFieldKey("");
  };

  const moveCalendarMonth = (amount: number) => {
    setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1, 12));
  };

  const chooseImage = async (fieldKey: string) => {
    setUploadingImage(true);
    setError("");
    setPhotoError("");
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.82,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) throw new Error("No image was selected.");
      if (!form.uploadImage) throw new Error("Photo upload is unavailable for this form.");
      await savePhoto(fieldKey, asset.uri, asset.mimeType, asset.fileName, asset.fileSize);
    } catch (imageError) {
      setPhotoError(errorMessage(imageError));
    } finally {
      setUploadingImage(false);
    }
  };

  const savePhoto = async (
    fieldKey: string,
    uri: string,
    mimeType?: string | null,
    fileName?: string | null,
    fileSize?: number | null,
  ) => {
    if (!form.uploadImage) throw new Error("Photo upload is unavailable for this form.");
    const photoUrl = await form.uploadImage(uri, mimeType ?? undefined, fileName ?? undefined, fileSize ?? undefined);
    setPhotoPreviewFailed(false);
    setPhotoError("");
    setValues((current) => ({ ...current, [fieldKey]: photoUrl }));
  };

  const takePhoto = async (fieldKey: string) => {
    setUploadingImage(true);
    setError("");
    setPhotoError("");
    try {
      const openCamera = () => ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.82,
      });
      let result: Awaited<ReturnType<typeof ImagePicker.launchCameraAsync>>;
      if (Platform.OS === "web") {
        result = await openCamera();
      } else {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          const message = permission.canAskAgain
            ? "Allow camera access to take a student photo."
            : "Camera access is disabled. Enable it for MANFESS in your device settings.";
          setPhotoError(message);
          if (!permission.canAskAgain) {
            Alert.alert("Camera access needed", message, [
              { text: "Cancel", style: "cancel" },
              {
                text: "Open Settings",
                onPress: () => {
                  void Linking.openSettings().catch((settingsError: unknown) => {
                    setPhotoError(errorMessage(settingsError));
                  });
                },
              },
            ]);
          }
          return;
        }
        result = await openCamera();
      }
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) throw new Error("The camera did not return a photo.");
      await savePhoto(fieldKey, asset.uri, asset.mimeType, asset.fileName, asset.fileSize);
    } catch (cameraError) {
      setPhotoError(errorMessage(cameraError));
    } finally {
      setUploadingImage(false);
    }
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={() => dateFieldKey ? setDateFieldKey("") : onClose()}
      transparent
      visible
    >
      <View style={styles.modalShade}>
        <View style={styles.formSheet}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeading}>
            <View style={styles.sheetHeadingCopy}>
              <Text style={styles.sheetEyebrow}>MANFESS STUDENT RECORD</Text>
              <Text style={styles.sheetTitle}>{form.title}</Text>
              {form.description ? <Text style={styles.fieldHelp}>{form.description}</Text> : null}
            </View>
            <Pressable onPress={onClose} style={styles.closeButton}>
              <MaterialCommunityIcons name="close" size={21} color={COLORS.muted} />
            </Pressable>
          </View>
          {steps.length > 0 && currentStep ? (
            <View style={styles.wizard}>
              <View style={styles.wizardProgressTrack}>
                <View style={[styles.wizardProgress, { width: `${((stepIndex + 1) / steps.length) * 100}%` }]} />
              </View>
              <View style={styles.wizardSteps}>
                {steps.map((step, index) => {
                  const complete = index < stepIndex;
                  const active = index === stepIndex;
                  return (
                    <Pressable
                      key={step.title}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active, disabled: index >= stepIndex || saving || uploadingImage }}
                      disabled={index >= stepIndex || saving || uploadingImage}
                      onPress={() => {
                        setError("");
                        setStepIndex(index);
                      }}
                      style={styles.wizardStep}
                    >
                      <View style={[
                        styles.wizardStepNumber,
                        (active || complete) && styles.wizardStepNumberActive,
                      ]}>
                        <Text style={[styles.wizardStepNumberText, (active || complete) && styles.wizardStepNumberTextActive]}>
                          {complete ? "✓" : index + 1}
                        </Text>
                      </View>
                      <Text numberOfLines={1} style={[styles.wizardStepLabel, active && styles.wizardStepLabelActive]}>
                        {step.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.stepHeading}>
                <Text style={styles.stepHeadingTitle}>{currentStep.title}</Text>
                <Text style={styles.stepHeadingCount}>STEP {stepIndex + 1} OF {steps.length}</Text>
              </View>
            </View>
          ) : null}
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.formScroll}>
            {stepSummary ? (
              <View style={styles.stepSummary}>
                <Text style={styles.stepSummaryTitle}>{stepSummary.title}</Text>
                {stepSummary.rows.map((row) => (
                  <View key={row.label} style={styles.stepSummaryRow}>
                    <Text style={styles.stepSummaryLabel}>{row.label}</Text>
                    <Text style={styles.stepSummaryValue}>{row.value}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {currentStep?.review ? (
              <View style={styles.reviewGrid}>
                {reviewItems.map((item) => (
                  <View key={item.label} style={styles.reviewItem}>
                    <Text style={styles.reviewLabel}>{item.label}</Text>
                    <Text style={styles.reviewValue}>{item.value || "—"}</Text>
                  </View>
                ))}
              </View>
            ) : visibleFields.map((field) => (
              <View key={field.key} style={styles.field}>
                <Text style={styles.fieldLabel}>
                  {field.label}{field.required ? " *" : ""}
                </Text>
                {field.options ? (
                  field.options.length ? (
                    <View style={styles.formChoices}>
                      {field.options.map((option) => {
                        const selected = (values[field.key] ?? "") === option.value;
                        return (
                          <Pressable
                            key={option.value}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            onPress={() => setValues((current) => ({
                              ...current,
                              ...field.onSelect?.(option.value),
                              [field.key]: option.value,
                            }))}
                            style={[styles.formChoice, selected && styles.formChoiceActive]}
                          >
                            <Text style={[styles.formChoiceText, selected && styles.formChoiceTextActive]}>{option.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : <Text style={styles.fieldHelp}>No options are available. Close this form and try again later.</Text>
                ) : field.date ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Choose ${field.label}`}
                    onPress={() => openDatePicker(field.key)}
                    style={styles.dateFieldInput}
                  >
                    <MaterialCommunityIcons name="calendar-month-outline" size={18} color={COLORS.green} />
                    <Text style={[styles.dateFieldText, !values[field.key] && styles.dateFieldPlaceholder]}>
                      {parseLocalDate(values[field.key] ?? "")?.toLocaleDateString(undefined, {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      }) ?? "Select date"}
                    </Text>
                    <MaterialCommunityIcons name="chevron-down" size={18} color={COLORS.muted} />
                  </Pressable>
                ) : field.image ? (
                  <View style={styles.photoField}>
                    {values[field.key] && !photoPreviewFailed ? (
                      <Image
                        source={{ uri: values[field.key] }}
                        onError={() => setPhotoPreviewFailed(true)}
                        style={styles.photoPreview}
                      />
                    ) : (
                      <View style={styles.photoPlaceholder}>
                        <MaterialCommunityIcons name="account-plus-outline" size={26} color="#A8AAA2" />
                        <Text style={styles.photoPlaceholderText}>No student photo</Text>
                      </View>
                    )}
                    <View style={styles.photoActions}>
                      <Text style={styles.photoTitle}>Student portrait</Text>
                      <Text style={styles.photoHelp}>Take a new photo or choose one from your library. Photos upload securely to Cloudinary.</Text>
                      <View style={styles.photoButtons}>
                      <Pressable
                        accessibilityRole="button"
                        disabled={uploadingImage || saving}
                        onPress={() => void chooseImage(field.key)}
                        style={[styles.photoAction, (uploadingImage || saving) && styles.disabledButton]}
                      >
                        {uploadingImage
                          ? <ActivityIndicator color={COLORS.green} size="small" />
                          : <MaterialCommunityIcons name="image-plus-outline" size={17} color={COLORS.green} />}
                        <Text style={styles.photoActionText}>
                          {uploadingImage ? "Uploading photo…" : values[field.key] ? "Change photo" : "Choose photo"}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        disabled={uploadingImage || saving}
                        onPress={() => void takePhoto(field.key)}
                        style={[styles.photoAction, (uploadingImage || saving) && styles.disabledButton]}
                      >
                        {uploadingImage
                          ? <ActivityIndicator color={COLORS.green} size="small" />
                          : <MaterialCommunityIcons name="camera-outline" size={17} color={COLORS.green} />}
                        <Text style={styles.photoActionText}>
                          {uploadingImage ? "Processing photo…" : "Take photo"}
                        </Text>
                      </Pressable>
                      </View>
                      {!!values[field.key] && (
                        <Pressable
                          accessibilityRole="button"
                          disabled={uploadingImage || saving}
                          onPress={() => {
                            setPhotoPreviewFailed(false);
                            setValues((current) => ({ ...current, [field.key]: "" }));
                          }}
                          style={[styles.photoRemove, (uploadingImage || saving) && styles.disabledButton]}
                        >
                          <MaterialCommunityIcons name="trash-can-outline" size={16} color={COLORS.red} />
                          <Text style={styles.photoRemoveText}>Remove photo</Text>
                        </Pressable>
                      )}
                      {photoError ? <Text accessibilityRole="alert" style={styles.photoErrorText}>{photoError}</Text> : null}
                    </View>
                  </View>
                ) : (
                  <TextInput
                    keyboardType={field.keyboard ?? "default"}
                    multiline={field.multiline}
                    onChangeText={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
                    placeholder={field.label}
                    placeholderTextColor="#9B9C95"
                    style={[styles.fieldInput, field.multiline && styles.multilineInput]}
                    value={values[field.key] ?? ""}
                  />
                )}
              </View>
            ))}
            <ErrorBanner message={error} />
          </ScrollView>
          <View style={styles.sheetFooter}>
            {steps.length > 0 ? (
              <Text style={styles.footerHint}>Your changes are saved to MANFESS when you finish.</Text>
            ) : null}
            <View style={styles.footerActions}>
              <Pressable
                disabled={saving || uploadingImage}
                onPress={onClose}
                style={[styles.footerButton, (saving || uploadingImage) && styles.disabledButton]}
              >
                <Text style={styles.footerButtonText}>Cancel</Text>
              </Pressable>
              {stepIndex > 0 && steps.length > 0 ? (
                <Pressable
                  disabled={saving || uploadingImage}
                  onPress={() => {
                    setError("");
                    setStepIndex((current) => Math.max(0, current - 1));
                  }}
                  style={[styles.footerButton, (saving || uploadingImage) && styles.disabledButton]}
                >
                  <MaterialCommunityIcons name="arrow-left" size={15} color={COLORS.green} />
                  <Text style={styles.footerButtonText}>Back</Text>
                </Pressable>
              ) : null}
              {currentStep?.optional ? (
                <Pressable
                  disabled={saving || uploadingImage}
                  onPress={() => {
                    setError("");
                    setStepIndex((current) => Math.min(current + 1, steps.length - 1));
                  }}
                  style={[styles.skipButton, (saving || uploadingImage) && styles.disabledButton]}
                >
                  <Text style={styles.skipButtonText}>Skip photo</Text>
                </Pressable>
              ) : null}
              {steps.length > 0 && !currentStep?.review ? (
                <Pressable
                  disabled={saving || uploadingImage}
                  onPress={continueStep}
                  style={[styles.footerButton, styles.footerPrimary, (saving || uploadingImage) && styles.disabledButton]}
                >
                  <Text style={styles.footerPrimaryText}>Continue</Text>
                  <MaterialCommunityIcons name="arrow-right" size={16} color={COLORS.white} />
                </Pressable>
              ) : (
                <Pressable
                  disabled={saving || uploadingImage}
                  onPress={() => void submit()}
                  style={[styles.footerButton, styles.footerPrimary, (saving || uploadingImage) && styles.disabledButton]}
                >
                  {saving || uploadingImage ? <ActivityIndicator color={COLORS.white} size="small" /> : null}
                  <Text style={styles.footerPrimaryText}>
                    {saving ? "Saving…" : uploadingImage ? "Uploading…" : steps.length > 0 ? form.title : "Save changes"}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>
        {dateFieldKey ? (
          <View style={styles.datePickerOverlay}>
            <Pressable onPress={() => setDateFieldKey("")} style={styles.datePickerBackdrop} />
            <View style={styles.datePickerCard}>
              <View style={styles.datePickerHeading}>
                <View>
                  <Text style={styles.datePickerEyebrow}>SELECT DATE</Text>
                  <Text style={styles.datePickerTitle}>
                    {form.fields.find((field) => field.key === dateFieldKey)?.label ?? "Choose a date"}
                  </Text>
                </View>
                <Pressable onPress={() => setDateFieldKey("")} style={styles.calendarClose}>
                  <MaterialCommunityIcons name="close" size={19} color={COLORS.muted} />
                </Pressable>
              </View>
              <View style={styles.monthNavigation}>
                <Pressable onPress={() => moveCalendarMonth(-1)} style={styles.monthArrow}>
                  <MaterialCommunityIcons name="chevron-left" size={22} color={COLORS.green} />
                </Pressable>
                <Text style={styles.monthTitle}>{monthYear}</Text>
                <Pressable
                  disabled={!canMoveCalendarForward}
                  onPress={() => moveCalendarMonth(1)}
                  style={[styles.monthArrow, !canMoveCalendarForward && styles.disabledButton]}
                >
                  <MaterialCommunityIcons name="chevron-right" size={22} color={COLORS.green} />
                </Pressable>
              </View>
              <View style={styles.weekdays}>
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((weekday) => (
                  <Text key={weekday} style={styles.weekday}>{weekday}</Text>
                ))}
              </View>
              <View style={styles.calendarGrid}>
                {calendarCells.map((cell, index) => {
                  if (!cell) return <View key={`blank-${index}`} style={styles.calendarDay} />;
                  const selected = values[dateFieldKey] === cell.value;
                  const isToday = today === cell.value;
                  const disabled = cell.value > today;
                  return (
                    <Pressable
                      key={cell.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected, disabled }}
                      disabled={disabled}
                      onPress={() => selectDate(cell.value)}
                      style={[
                        styles.calendarDay,
                        isToday && styles.calendarToday,
                        selected && styles.calendarSelected,
                        disabled && styles.calendarDayDisabled,
                      ]}
                    >
                      <Text style={[styles.calendarDayText, selected && styles.calendarSelectedText]}>{cell.day}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={styles.calendarHint}>Future dates are unavailable.</Text>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

export function MetricCard({ label, value, hint, accent = false, valueSize }: {
  label: string;
  value: string;
  hint: string;
  accent?: boolean;
  valueSize?: number;
}) {
  return (
    <View style={[styles.metric, accent && styles.metricAccent]}>
      <Text style={[styles.metricLabel, accent && styles.metricLight]}>{label}</Text>
      <Text style={[styles.metricValue, accent && styles.metricLight, valueSize != null && { fontSize: valueSize }]}>{value}</Text>
      <Text style={[styles.metricHint, accent && styles.metricLight]}>{hint}</Text>
    </View>
  );
}

export function StudentIdModal({ item, onClose }: { item: RecordItem | null; onClose: () => void }) {
  if (!item) return null;
  const photo = studentPhotoUrl(item);
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <View style={styles.modalShade}>
        <View style={styles.idCard}>
          <View style={styles.idHeader}>
            <SchoolLogo size={42} />
            <View style={{ flex: 1 }}>
              <Text style={styles.idSchool}>MANFESS EVENING SCHOOL</Text>
              <Text style={styles.idSub}>STUDENT IDENTIFICATION</Text>
            </View>
          </View>
          <RecordAvatar name={entityName(item)} imageUrl={photo} large />
          <Text style={styles.idName}>{entityName(item)}</Text>
          <Text style={styles.idNumber}>{String(item.admissionNumber || item.matricule || "STUDENT")}</Text>
          <View style={styles.idRule} />
          <Text style={styles.idDetail}>CLASS  ·  {String(item.className || item.classId || "—")}</Text>
          <Text style={styles.idDetail}>DEPARTMENT  ·  {String(item.department || "—")}</Text>
          <Text style={styles.idDetail}>ACADEMIC YEAR  ·  {String(item.acedemicYear || "2026-2027")}</Text>
          <ActionButton title="Close" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function studentPhotoUrl(item: RecordItem): string {
  return [
    item.photoUrl,
    item.photoCloudinaryUrl,
    item.photoLocalUrl,
    item.photo,
    item.imageUrl,
    item.photo_url,
    item.image,
  ].find((photo): photo is string => typeof photo === "string" && photo.trim().length > 0) ?? "";
}

function RecordAvatar({ name, imageUrl, large = false }: { name: string; imageUrl?: string; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [imageUrl]);
  return (
    <View style={[styles.recordAvatar, large && styles.idAvatar]}>
      {imageUrl && !failed
        ? <Image source={{ uri: imageUrl }} onError={() => setFailed(true)} style={large ? styles.idAvatarImage : styles.recordAvatarImage} />
        : <Text style={[styles.recordInitial, large && styles.idAvatarText]}>{name.trim().slice(0, 1).toUpperCase()}</Text>}
    </View>
  );
}

export function EmptyState({ label }: { label: string }) {
  return (
    <InfoCard style={styles.emptyCard}>
      <MaterialCommunityIcons name="database-search-outline" size={28} color="#A8AAA2" />
      <Text style={styles.emptyText}>{label}</Text>
    </InfoCard>
  );
}

export function ChoiceChips({
  label,
  items,
  selected,
  onSelect,
}: {
  label: string;
  items: RecordItem[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <View style={styles.choiceGroup}>
      <Text style={styles.choiceLabel}>{label}</Text>
      <ScrollView horizontal contentContainerStyle={styles.choiceList} showsHorizontalScrollIndicator={false}>
        {items.map((item, index) => {
          const id = recordId(item);
          const active = id === selected;
          return (
            <Pressable key={id || index} onPress={() => onSelect(id)} style={[styles.choice, active && styles.choiceActive]}>
              <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{entityName(item)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 32, gap: 13, width: "100%", maxWidth: 900, alignSelf: "center" },
  pageHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 3 },
  pageHeadingCopy: { flex: 1 },
  pageEyebrow: { color: COLORS.green, fontSize: 8, fontWeight: "900", letterSpacing: 1.25 },
  pageTitle: { color: COLORS.ink, fontSize: 23, fontWeight: "900", letterSpacing: -0.6, marginTop: 5 },
  pageSubtitle: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginTop: 4 },
  card: { backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, borderRadius: 15, padding: 14 },
  listCard: { paddingVertical: 2, paddingHorizontal: 10 },
  actionButton: { minHeight: 39, paddingHorizontal: 15, backgroundColor: COLORS.green, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  actionText: { color: COLORS.white, fontSize: 11, fontWeight: "800" },
  quietButton: { minHeight: 32, backgroundColor: COLORS.greenSoft, paddingHorizontal: 11 },
  quietText: { color: COLORS.green, fontSize: 10 },
  pressedButton: { opacity: 0.8 },
  disabledButton: { opacity: 0.5 },
  errorCard: { padding: 11, borderRadius: 10, backgroundColor: "#FEF3F2", borderWidth: 1, borderColor: "#F4C7C4", flexDirection: "row", alignItems: "center", gap: 8 },
  errorText: { color: COLORS.red, fontSize: 11, flex: 1, lineHeight: 16 },
  retryText: { color: COLORS.red, fontSize: 10, fontWeight: "900" },
  loading: { flexDirection: "row", gap: 9, justifyContent: "center", alignItems: "center", paddingVertical: 24 },
  loadingText: { color: COLORS.muted, fontSize: 11 },
  recordRow: { minHeight: 69, flexDirection: "row", alignItems: "center", gap: 9, borderBottomWidth: 1, borderBottomColor: "#F0F0EC" },
  recordAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.greenSoft, alignItems: "center", justifyContent: "center" },
  recordAvatarImage: { width: 34, height: 34, borderRadius: 17 },
  recordInitial: { color: COLORS.green, fontSize: 13, fontWeight: "900" },
  recordCopy: { flex: 1, minWidth: 0, paddingVertical: 9 },
  recordName: { color: COLORS.ink, fontSize: 11, fontWeight: "800" },
  recordSubtitle: { color: COLORS.green, fontSize: 9, marginTop: 3 },
  recordDetails: { color: COLORS.muted, fontSize: 9, marginTop: 3 },
  searchInput: { height: 43, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, borderRadius: 11, paddingHorizontal: 12, fontSize: 12, color: COLORS.ink },
  modalShade: { flex: 1, backgroundColor: "#00000070", justifyContent: "flex-end", alignItems: "center" },
  formSheet: { width: "100%", maxWidth: 640, maxHeight: "94%", backgroundColor: COLORS.white, borderTopLeftRadius: 23, borderTopRightRadius: 23, padding: 18, paddingBottom: 22, borderWidth: 1, borderColor: "#FFFFFF" },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, backgroundColor: "#D7D8D2", alignSelf: "center", marginBottom: 14 },
  sheetHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  sheetHeadingCopy: { flex: 1, gap: 3 },
  sheetEyebrow: { color: COLORS.green, fontWeight: "900", fontSize: 8, letterSpacing: 1.25 },
  sheetTitle: { color: COLORS.ink, fontWeight: "900", fontSize: 20 },
  closeButton: { width: 37, height: 37, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: COLORS.paper },
  wizard: { padding: 13, marginBottom: 14, borderRadius: 14, backgroundColor: "#F7F9F5", borderWidth: 1, borderColor: "#E6ECE3" },
  wizardProgressTrack: { height: 4, overflow: "hidden", borderRadius: 3, backgroundColor: "#E5E9E1" },
  wizardProgress: { height: 4, borderRadius: 3, backgroundColor: COLORS.green },
  wizardSteps: { flexDirection: "row", justifyContent: "space-between", marginTop: 12, gap: 3 },
  wizardStep: { flex: 1, alignItems: "center", gap: 5, minWidth: 0 },
  wizardStepNumber: { width: 25, height: 25, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: "#E8EAE5", borderWidth: 1, borderColor: "#E0E3DC" },
  wizardStepNumberActive: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  wizardStepNumberText: { color: COLORS.muted, fontSize: 9, fontWeight: "900" },
  wizardStepNumberTextActive: { color: COLORS.white },
  wizardStepLabel: { maxWidth: "100%", color: COLORS.muted, fontSize: 7, fontWeight: "700", textAlign: "center" },
  wizardStepLabelActive: { color: COLORS.green, fontWeight: "900" },
  stepHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14, gap: 8 },
  stepHeadingTitle: { flex: 1, color: COLORS.ink, fontSize: 14, fontWeight: "900" },
  stepHeadingCount: { color: COLORS.muted, fontSize: 8, fontWeight: "900", letterSpacing: 0.6 },
  formScroll: { flexGrow: 0, flexShrink: 1 },
  field: { marginBottom: 15 },
  fieldLabel: { color: "#555650", fontWeight: "800", fontSize: 10, letterSpacing: 0.45, marginBottom: 7 },
  fieldInput: { minHeight: 46, borderRadius: 11, borderColor: COLORS.border, borderWidth: 1, paddingHorizontal: 12, color: COLORS.ink, fontSize: 13, backgroundColor: "#FCFCFA" },
  multilineInput: { minHeight: 76, paddingTop: 11, textAlignVertical: "top" },
  fieldHelp: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  formChoices: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  formChoice: { minHeight: 38, justifyContent: "center", paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  formChoiceActive: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  formChoiceText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  formChoiceTextActive: { color: COLORS.white, fontWeight: "900" },
  dateFieldInput: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 11, borderColor: COLORS.border, borderWidth: 1, paddingHorizontal: 12, backgroundColor: "#FCFCFA" },
  dateFieldText: { flex: 1, color: COLORS.ink, fontSize: 12, fontWeight: "700" },
  dateFieldPlaceholder: { color: "#999B94", fontWeight: "500" },
  stepSummary: { marginBottom: 14, padding: 13, borderRadius: 12, backgroundColor: COLORS.greenSoft, borderWidth: 1, borderColor: "#D6E8D9" },
  stepSummaryTitle: { color: COLORS.green, fontSize: 10, fontWeight: "900", marginBottom: 9 },
  stepSummaryRow: { flexDirection: "row", justifyContent: "space-between", gap: 10, paddingVertical: 4 },
  stepSummaryLabel: { flex: 1, color: COLORS.muted, fontSize: 10 },
  stepSummaryValue: { color: COLORS.ink, fontSize: 10, fontWeight: "800", textAlign: "right" },
  reviewGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9, paddingBottom: 12 },
  reviewItem: { width: "48%", flexGrow: 1, flexBasis: 130, padding: 11, borderRadius: 11, backgroundColor: "#F7F8F5", borderWidth: 1, borderColor: "#E9EBE5" },
  reviewLabel: { color: COLORS.muted, fontSize: 8, fontWeight: "800", letterSpacing: 0.5 },
  reviewValue: { color: COLORS.ink, fontSize: 11, fontWeight: "800", marginTop: 5 },
  photoField: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 12, borderRadius: 14, backgroundColor: "#FAFCF9", borderWidth: 1, borderColor: "#E1EAE0" },
  photoPreview: { width: 76, height: 76, borderRadius: 13, backgroundColor: COLORS.greenSoft },
  photoPlaceholder: { width: 76, height: 76, borderRadius: 13, backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center", gap: 3, borderWidth: 1, borderColor: COLORS.border },
  photoPlaceholderText: { color: COLORS.muted, fontSize: 7, fontWeight: "700" },
  photoActions: { flex: 1, gap: 7 },
  photoTitle: { color: COLORS.ink, fontSize: 11, fontWeight: "900" },
  photoButtons: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  photoAction: { flex: 1, minWidth: 110, minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 9, borderRadius: 9, backgroundColor: COLORS.greenSoft, borderWidth: 1, borderColor: "#ABD2B6" },
  photoActionText: { color: COLORS.green, fontSize: 9, fontWeight: "800", textAlign: "center" },
  photoRemove: { minHeight: 30, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  photoRemoveText: { color: COLORS.red, fontSize: 9, fontWeight: "700" },
  photoHelp: { color: COLORS.muted, fontSize: 8, lineHeight: 13 },
  photoErrorText: { color: COLORS.red, fontSize: 9, lineHeight: 14, fontWeight: "700", padding: 8, borderRadius: 8, backgroundColor: "#FEF3F2" },
  sheetFooter: { borderTopWidth: 1, borderTopColor: "#EFF0EC", paddingTop: 11, marginTop: 2 },
  footerHint: { color: COLORS.muted, fontSize: 8, textAlign: "center", marginBottom: 9 },
  footerActions: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 7, flexWrap: "wrap" },
  footerButton: { minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 13, borderRadius: 10, backgroundColor: "#F3F4F1", borderWidth: 1, borderColor: "#E8EAE4" },
  footerButtonText: { color: COLORS.ink, fontSize: 10, fontWeight: "800" },
  footerPrimary: { minWidth: 112, backgroundColor: COLORS.green, borderColor: COLORS.green },
  footerPrimaryText: { color: COLORS.white, fontSize: 10, fontWeight: "900" },
  skipButton: { minHeight: 40, justifyContent: "center", paddingHorizontal: 9 },
  skipButtonText: { color: COLORS.muted, fontSize: 9, fontWeight: "800" },
  datePickerOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", zIndex: 10 },
  datePickerBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: "#111A1280" },
  datePickerCard: { width: "90%", maxWidth: 380, padding: 18, borderRadius: 20, backgroundColor: COLORS.white, shadowColor: "#000000", shadowOpacity: 0.18, shadowRadius: 20, shadowOffset: { width: 0, height: 9 }, elevation: 12 },
  datePickerHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  datePickerEyebrow: { color: COLORS.green, fontSize: 8, fontWeight: "900", letterSpacing: 1 },
  datePickerTitle: { color: COLORS.ink, fontSize: 16, fontWeight: "900", marginTop: 4 },
  calendarClose: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: COLORS.paper },
  monthNavigation: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 17 },
  monthArrow: { width: 35, height: 35, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: COLORS.greenSoft },
  monthTitle: { color: COLORS.ink, fontSize: 13, fontWeight: "900" },
  weekdays: { flexDirection: "row", marginTop: 12 },
  weekday: { width: `${100 / 7}%`, color: COLORS.muted, fontSize: 8, fontWeight: "800", textAlign: "center" },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 7 },
  calendarDay: { width: `${100 / 7}%`, height: 39, alignItems: "center", justifyContent: "center", marginVertical: 2, borderRadius: 11 },
  calendarToday: { borderWidth: 1, borderColor: COLORS.green },
  calendarSelected: { backgroundColor: COLORS.green },
  calendarDayDisabled: { opacity: 0.32 },
  calendarDayText: { color: COLORS.ink, fontSize: 11, fontWeight: "700" },
  calendarSelectedText: { color: COLORS.white, fontWeight: "900" },
  calendarHint: { color: COLORS.muted, fontSize: 9, textAlign: "center", marginTop: 8 },
  emptyCard: { alignItems: "center", justifyContent: "center", paddingVertical: 28, gap: 9 },
  emptyText: { color: COLORS.muted, fontSize: 11, textAlign: "center" },
  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  metric: { width: "48%", minHeight: 100, flexGrow: 1, flexBasis: 130, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 12 },
  metricAccent: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  metricLabel: { color: COLORS.muted, fontSize: 8, letterSpacing: 0.5, fontWeight: "800" },
  metricValue: { color: COLORS.ink, fontSize: 20, fontWeight: "900", marginTop: 8 },
  metricHint: { color: COLORS.muted, fontSize: 9, marginTop: 4 },
  metricLight: { color: COLORS.white },
  sectionTitle: { color: COLORS.ink, fontSize: 13, fontWeight: "900", marginBottom: 11 },
  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  quickLink: { minHeight: 42, width: "48%", flexGrow: 1, flexBasis: 130, borderRadius: 9, backgroundColor: COLORS.paper, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  quickLinkText: { color: COLORS.ink, fontWeight: "700", fontSize: 10 },
  trendRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 11 },
  trendName: { width: 55, color: COLORS.muted, fontSize: 9 },
  trendTrack: { flex: 1, height: 7, borderRadius: 4, backgroundColor: "#ECEDE8", overflow: "hidden" },
  trendFill: { height: 7, borderRadius: 4, backgroundColor: COLORS.green },
  trendValue: { width: 46, color: COLORS.ink, fontSize: 9, textAlign: "right", fontWeight: "700" },
  mutedCopy: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  insightCard: { backgroundColor: COLORS.ink, borderColor: COLORS.ink },
  insightTitle: { color: COLORS.white, fontSize: 12, fontWeight: "900" },
  insightBody: { color: "#FFFFFFA8", fontSize: 10, lineHeight: 16, marginTop: 8 },
  rowActions: { flexDirection: "row" },
  iconAction: { width: 34, height: 38, alignItems: "center", justifyContent: "center" },
  idCard: { width: "90%", maxWidth: 390, backgroundColor: COLORS.white, borderRadius: 20, padding: 18, alignItems: "center", gap: 10 },
  idHeader: { width: "100%", backgroundColor: COLORS.ink, borderRadius: 12, padding: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  idSchool: { color: COLORS.white, fontSize: 10, fontWeight: "900", letterSpacing: 0.5 },
  idSub: { color: "#FFFFFF94", fontSize: 8, marginTop: 3, letterSpacing: 0.8 },
  idAvatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: COLORS.greenSoft, alignItems: "center", justifyContent: "center", marginTop: 6, overflow: "hidden" },
  idAvatarImage: { width: 58, height: 58, borderRadius: 29 },
  idAvatarText: { color: COLORS.green, fontWeight: "900", fontSize: 22 },
  idName: { color: COLORS.ink, fontSize: 15, fontWeight: "900" },
  idNumber: { color: COLORS.green, fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  idRule: { height: 1, width: "100%", backgroundColor: COLORS.border, marginVertical: 4 },
  idDetail: { alignSelf: "stretch", color: COLORS.muted, fontSize: 9, fontWeight: "700" },
  choiceGroup: { gap: 7 },
  choiceLabel: { color: COLORS.muted, fontSize: 8, fontWeight: "900", letterSpacing: 0.9 },
  choiceList: { gap: 7, paddingVertical: 2 },
  choice: { minHeight: 34, justifyContent: "center", paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  choiceActive: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  choiceText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  choiceTextActive: { color: COLORS.white },
  tabs: { flexDirection: "row", backgroundColor: "#EBECE7", padding: 4, borderRadius: 11 },
  tab: { minHeight: 35, flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  tabActive: { backgroundColor: COLORS.white },
  tabText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  tabTextActive: { color: COLORS.green, fontWeight: "900" },
  inlineInput: { minHeight: 40, borderWidth: 1, borderColor: COLORS.border, borderRadius: 9, paddingHorizontal: 10, color: COLORS.ink, fontSize: 12, marginTop: 7 },
  attendanceRow: { minHeight: 59, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: "#F0F0EC" },
  attendanceStudent: { flex: 1 },
  statusChoices: { flexDirection: "row", gap: 4 },
  statusChip: { width: 27, height: 27, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "#F1F1ED" },
  statusChipActive: { backgroundColor: COLORS.green },
  statusText: { color: COLORS.muted, fontSize: 9, fontWeight: "800" },
  statusTextActive: { color: COLORS.white },
  settingRow: { minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderBottomWidth: 1, borderBottomColor: "#F0F0EC" },
  settingLabel: { color: COLORS.muted, fontSize: 10 },
  settingValue: { color: COLORS.ink, fontSize: 10, fontWeight: "800", textAlign: "right" },
  termFilter: { gap: 7 },
  termOptions: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  termOption: { minHeight: 37, justifyContent: "center", paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  termOptionSelected: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  termOptionText: { color: COLORS.muted, fontSize: 10, fontWeight: "700" },
  termOptionTextSelected: { color: COLORS.white },
  reportSummary: { padding: 13, borderRadius: 12, backgroundColor: COLORS.greenSoft, borderWidth: 1, borderColor: "#C6E3CF" },
  reportSummaryLabel: { color: COLORS.green, fontSize: 9, fontWeight: "900", letterSpacing: 0.6 },
  reportSummaryValue: { color: COLORS.ink, fontSize: 11, fontWeight: "700", marginTop: 4 },
  reportList: { backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, paddingHorizontal: 10 },
});
