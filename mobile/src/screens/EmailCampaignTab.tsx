import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { apiGet, apiPost } from "../api";
import {
  ActionButton,
  ErrorBanner,
  InfoCard,
  Loading,
  SearchInput,
  errorMessage,
} from "./PortalUi";

type EmailRecipient = {
  id: string;
  name: string;
  username: string;
  role: string;
  email: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_RECIPIENTS = 1000;
const ROLE_OPTIONS = [
  { label: "Teachers", value: "teacher" },
  { label: "Bursars", value: "bursar" },
  { label: "Admins", value: "admin" },
  { label: "Super admins", value: "super_admin" },
];

function readRecipient(value: unknown): EmailRecipient | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || typeof record.name !== "string" || typeof record.role !== "string") return null;
  return {
    id: record.id,
    name: record.name,
    username: String(record.username ?? ""),
    role: record.role,
    email: String(record.email ?? ""),
  };
}

export function EmailCampaignTab() {
  const [recipients, setRecipients] = useState<EmailRecipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [heading, setHeading] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    setError("");
    setLoading(true);
    apiGet<unknown>("/auth/email/recipients")
      .then((data) => {
        if (!Array.isArray(data)) throw new Error("The server returned an invalid staff recipient list.");
        const nextRecipients = data.map(readRecipient).filter((item): item is EmailRecipient => item !== null);
        if (active) setRecipients(nextRecipients);
      })
      .catch((loadError: unknown) => {
        if (active) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const visibleRecipients = useMemo(() => {
    const query = search.trim().toLowerCase();
    return recipients.filter((recipient) =>
      !query || `${recipient.name} ${recipient.username} ${recipient.email} ${recipient.role}`.toLowerCase().includes(query)
    );
  }, [recipients, search]);

  const recipientCount = useMemo(() => {
    const emails = new Set<string>();
    for (const recipient of recipients) {
      if ((roles.includes(recipient.role) || userIds.includes(recipient.id)) &&
        EMAIL_PATTERN.test(recipient.email.trim())) {
        emails.add(recipient.email.trim().toLowerCase());
      }
    }
    return emails.size;
  }, [recipients, roles, userIds]);

  const toggleRole = (role: string) => {
    setRoles((current) => current.includes(role) ? current.filter((item) => item !== role) : [...current, role]);
  };
  const toggleUser = (id: string) => {
    setUserIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  const sendCampaign = async () => {
    setError("");
    setSuccess("");
    if (recipientCount === 0 || !subject.trim() || !heading.trim() || !body.trim()) return;
    setSending(true);
    try {
      const result = await apiPost<{ recipientCount: number }>("/auth/email/send", {
        subject: subject.trim(),
        heading: heading.trim(),
        body: body.trim(),
        roles,
        userIds,
      });
      setSuccess(`Email sent to ${result.recipientCount} staff member${result.recipientCount === 1 ? "" : "s"}.`);
    } catch (sendError) {
      setError(errorMessage(sendError));
    } finally {
      setSending(false);
    }
  };

  const confirmSend = () => {
    if (Platform.OS === "web") {
      if (window.confirm(`Send this email to ${recipientCount} staff member${recipientCount === 1 ? "" : "s"}?`)) {
        void sendCampaign();
      }
      return;
    }
    Alert.alert(
      "Send email",
      `Send this email to ${recipientCount} staff member${recipientCount === 1 ? "" : "s"}?`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Send", onPress: () => void sendCampaign() },
      ],
    );
  };

  return (
    <View style={styles.container}>
      {error ? <ErrorBanner message={error} onRetry={() => setRefreshKey((current) => current + 1)} /> : null}
      {success ? (
        <View style={styles.success}>
          <MaterialCommunityIcons name="check-circle" size={18} color="#166534" />
          <Text style={styles.successText}>{success}</Text>
        </View>
      ) : null}

      <InfoCard style={styles.card}>
        <View style={styles.header}>
          <View style={styles.icon}><MaterialCommunityIcons name="email-newsletter" size={20} color="#15803D" /></View>
          <View style={styles.flex}>
            <Text style={styles.title}>Email Center</Text>
            <Text style={styles.muted}>Send a clear school message to staff by role or by name.</Text>
          </View>
        </View>
        <Text style={styles.disclaimer}>Only staff with an email address can receive messages. Parent email addresses are not stored in MANFESS.</Text>

        <View style={styles.fields}>
          <View style={styles.field}>
            <Text style={styles.label}>Email subject</Text>
            <TextInput
              maxLength={160}
              onChangeText={setSubject}
              placeholder="A clear subject for your staff"
              style={styles.input}
              value={subject}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Large heading</Text>
            <TextInput
              maxLength={120}
              onChangeText={setHeading}
              placeholder="The title at the top of the email"
              style={styles.input}
              value={heading}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Message</Text>
            <TextInput
              maxLength={10000}
              multiline
              onChangeText={setBody}
              placeholder="Write your message. Leave a blank line between paragraphs."
              style={[styles.input, styles.messageInput]}
              textAlignVertical="top"
              value={body}
            />
          </View>
        </View>

        <View style={styles.selectionSection}>
          <Text style={styles.sectionTitle}>Send to roles</Text>
          <View style={styles.chips}>
            {ROLE_OPTIONS.map((role) => {
              const selected = roles.includes(role.value);
              return (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  key={role.value}
                  onPress={() => toggleRole(role.value)}
                  style={[styles.roleChip, selected && styles.roleChipSelected]}
                >
                  <MaterialCommunityIcons
                    name={selected ? "checkbox-marked" : "checkbox-blank-outline"}
                    size={16}
                    color={selected ? "#166534" : "#68756B"}
                  />
                  <Text style={[styles.roleText, selected && styles.roleTextSelected]}>{role.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.selectionSection}>
          <View style={styles.peopleHeader}>
            <View style={styles.flex}>
              <Text style={styles.sectionTitle}>Or choose people</Text>
              <Text style={styles.muted}>You can combine people and roles.</Text>
            </View>
            <Text style={styles.count}>{recipientCount} selected</Text>
          </View>
          {recipientCount > MAX_EMAIL_RECIPIENTS
            ? <Text style={styles.limitNotice}>Choose no more than {MAX_EMAIL_RECIPIENTS.toLocaleString()} people per email.</Text>
            : null}
          <SearchInput value={search} onChangeText={setSearch} placeholder="Search staff" />
          {loading ? <Loading label="Loading staff…" /> : (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              style={styles.peopleList}
            >
              {visibleRecipients.map((recipient) => {
                const manuallySelected = userIds.includes(recipient.id);
                const validEmail = EMAIL_PATTERN.test(recipient.email.trim());
                return (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: manuallySelected || roles.includes(recipient.role), disabled: !validEmail }}
                    disabled={!validEmail}
                    key={recipient.id}
                    onPress={() => toggleUser(recipient.id)}
                    style={[styles.personRow, !validEmail && styles.personDisabled]}
                  >
                    <MaterialCommunityIcons
                      name={manuallySelected ? "checkbox-marked" : "checkbox-blank-outline"}
                      size={19}
                      color={manuallySelected ? "#15803D" : "#68756B"}
                    />
                    <View style={styles.flex}>
                      <Text numberOfLines={1} style={styles.personName}>{recipient.name}</Text>
                      <Text numberOfLines={1} style={styles.personDetail}>{recipient.email || "No email address set"}</Text>
                    </View>
                    <Text style={styles.personRole}>{roles.includes(recipient.role) ? "Role selected" : recipient.role.replace("_", " ")}</Text>
                  </Pressable>
                );
              })}
              {!loading && visibleRecipients.length === 0
                ? <Text style={styles.empty}>{recipients.length ? "No staff match your search." : "No active staff accounts were found."}</Text>
                : null}
            </ScrollView>
          )}
        </View>

        <View style={styles.preview}>
          <Text style={styles.previewBrand}>MANFESS EVENING SCHOOL</Text>
          <Text style={styles.previewEyebrow}>SCHOOL UPDATE</Text>
          <Text style={styles.previewHeading}>{heading || "Your email heading"}</Text>
          <Text style={styles.previewBody}>{body || "Your message preview will appear here."}</Text>
          <View style={styles.previewButton}><Text style={styles.previewButtonText}>Open MANFESS</Text></View>
          <Text style={styles.previewFooter}>Preview only. Recipients receive separate emails.</Text>
        </View>

        <ActionButton
          title={sending ? "Sending email..." : `Send to ${recipientCount} staff`}
          onPress={confirmSend}
          disabled={loading || sending || recipientCount === 0 || recipientCount > MAX_EMAIL_RECIPIENTS || !subject.trim() || !heading.trim() || !body.trim()}
        />
      </InfoCard>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: "100%", gap: 12 },
  card: { gap: 14 },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#E8F5EC" },
  flex: { flex: 1, minWidth: 0 },
  title: { color: "#17231B", fontSize: 17, fontWeight: "900" },
  muted: { marginTop: 3, color: "#68756B", fontSize: 10, lineHeight: 15 },
  disclaimer: { borderRadius: 9, backgroundColor: "#F3F7F3", color: "#536357", padding: 10, fontSize: 10, lineHeight: 15 },
  fields: { gap: 10 },
  field: { gap: 5 },
  label: { color: "#68756B", fontSize: 10, fontWeight: "900" },
  input: { minHeight: 42, borderWidth: 1, borderColor: "#D7E2D9", borderRadius: 9, backgroundColor: "#FFFFFF", color: "#17231B", fontSize: 12, paddingHorizontal: 10, paddingVertical: 9 },
  messageInput: { minHeight: 140, lineHeight: 18 },
  selectionSection: { gap: 8 },
  sectionTitle: { color: "#17231B", fontSize: 12, fontWeight: "900" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  roleChip: { minHeight: 37, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: "#E1E9E2", borderRadius: 10, backgroundColor: "#FFFFFF", paddingHorizontal: 10, paddingVertical: 7 },
  roleChipSelected: { borderColor: "#A9D6B6", backgroundColor: "#E8F5EC" },
  roleText: { color: "#68756B", fontSize: 10, fontWeight: "800" },
  roleTextSelected: { color: "#14532D" },
  peopleHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  count: { color: "#14532D", fontSize: 10, fontWeight: "900" },
  limitNotice: { color: "#B42318", fontSize: 10, lineHeight: 15 },
  peopleList: { maxHeight: 310, borderWidth: 1, borderColor: "#E1E9E2", borderRadius: 10, backgroundColor: "#FFFFFF" },
  personRow: { minHeight: 55, flexDirection: "row", alignItems: "center", gap: 9, borderBottomWidth: 1, borderBottomColor: "#F0F3F0", paddingHorizontal: 10, paddingVertical: 8 },
  personDisabled: { opacity: 0.5 },
  personName: { color: "#17231B", fontSize: 11, fontWeight: "800" },
  personDetail: { color: "#68756B", fontSize: 9, marginTop: 2 },
  personRole: { maxWidth: 88, color: "#68756B", fontSize: 8, fontWeight: "800", textTransform: "capitalize", textAlign: "right" },
  empty: { color: "#68756B", fontSize: 10, padding: 12 },
  preview: { borderWidth: 1, borderColor: "#E1E9E2", borderRadius: 12, backgroundColor: "#FFFFFF", padding: 16 },
  previewBrand: { marginHorizontal: -16, marginTop: -16, marginBottom: 14, borderTopLeftRadius: 12, borderTopRightRadius: 12, backgroundColor: "#0F5130", color: "#FFFFFF", padding: 14, fontSize: 10, fontWeight: "900", letterSpacing: 1.2 },
  previewEyebrow: { color: "#15803D", fontSize: 9, fontWeight: "900", letterSpacing: 1.1 },
  previewHeading: { marginTop: 6, color: "#17231B", fontSize: 19, lineHeight: 25, fontWeight: "900" },
  previewBody: { marginTop: 12, color: "#374151", fontSize: 11, lineHeight: 19 },
  previewButton: { alignSelf: "flex-start", marginTop: 15, borderRadius: 8, backgroundColor: "#0F5130", paddingHorizontal: 14, paddingVertical: 9 },
  previewButtonText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
  previewFooter: { marginTop: 13, color: "#68756B", fontSize: 8, lineHeight: 12 },
  success: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#C6E3CF", borderRadius: 10, backgroundColor: "#E8F5EC", padding: 10 },
  successText: { flex: 1, color: "#14532D", fontSize: 10, lineHeight: 15 },
});
