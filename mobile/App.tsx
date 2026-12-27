import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { PortalScreen } from "./src/screens/PortalScreen";
import { SchoolLogo } from "./src/components/SchoolLogo";
import { clearApiAuthToken, signIn } from "./src/api";
import type { User } from "./src/types";

const USER_KEY = "manfess-mobile-user";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [restoring, setRestoring] = useState(true);

  useEffect(() => {
    SecureStore.getItemAsync(USER_KEY)
      .then((stored) => {
        if (stored) setUser(JSON.parse(stored) as User);
      })
      .catch((error: unknown) => {
        console.error("Unable to restore MANFESS sign-in:", error);
      })
      .finally(() => setRestoring(false));
  }, []);

  const handleSignOut = useCallback(async () => {
    await Promise.all([
      SecureStore.deleteItemAsync(USER_KEY),
      clearApiAuthToken(),
    ]);
    setUser(null);
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
        <StatusBar style="dark" />
        {restoring ? (
          <View style={styles.restore}>
            <ActivityIndicator color={COLORS.green} size="large" />
            <Text style={styles.restoreText}>Opening MANFESS…</Text>
          </View>
        ) : user ? (
          <PortalScreen user={user} onSignOut={handleSignOut} />
        ) : (
          <SignInScreen
            onSignedIn={async (signedInUser) => {
              await SecureStore.setItemAsync(USER_KEY, JSON.stringify(signedInUser));
              setUser(signedInUser);
            }}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function SignInScreen({ onSignedIn }: { onSignedIn: (user: User) => Promise<void> }) {
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!username.trim()) {
      setError("Enter your registered username to continue.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      await onSignedIn(await signIn(username));
    } catch (signInError) {
      setError(signInError instanceof Error ? signInError.message : "Sign-in failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.signInPage}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.signInHero}>
          <BrandMark large />
          <Text style={styles.heroEyebrow}>SCHOOL PORTAL</Text>
          <Text style={styles.heroTitle}>MANFESS{"\n"}EVENING SCHOOL</Text>
          <Text style={styles.heroSubtitle}>Your school, in your hands.</Text>
          <View style={styles.heroAccent} />
        </View>
        <View style={styles.signInCard}>
          <Text style={styles.signInTitle}>Welcome back</Text>
          <Text style={styles.signInHint}>Sign in to manage your school portal.</Text>
          <Text style={styles.label}>USERNAME</Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            editable={!loading}
            onChangeText={(value) => {
              setUsername(value);
              if (error) setError("");
            }}
            onSubmitEditing={() => void handleSubmit()}
            placeholder="Enter your username"
            placeholderTextColor={COLORS.muted}
            returnKeyType="go"
            style={styles.usernameInput}
            value={username}
          />
          <Text style={styles.helper}>Use the username registered with your school.</Text>
          {!!error && <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>}
          <Pressable
            accessibilityRole="button"
            disabled={loading}
            onPress={() => void handleSubmit()}
            style={({ pressed }) => [
              styles.primaryButton,
              (pressed || loading) && styles.buttonPressed,
            ]}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Sign in</Text>
            )}
          </Pressable>
          <Text style={styles.sequenceNote}>SCHOOL MANAGEMENT · ALL IN ONE PLACE</Text>
        </View>
        <Text style={styles.copyright}>© 2026 MANFESS EVENING SCHOOL</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function BrandMark({ large = false }: { large?: boolean }) {
  return <SchoolLogo size={large ? 72 : 40} style={large ? styles.brandMarkLarge : undefined} />;
}

const COLORS = {
  green: "#0F7A35",
  greenSoft: "#E7F4EC",
  ink: "#121212",
  muted: "#777872",
  paper: "#F7F7F4",
  border: "#E8E8E3",
  white: "#FFFFFF",
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.paper },
  fill: { flex: 1 },
  restore: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  restoreText: { color: COLORS.muted, fontSize: 14 },
  signInPage: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
    paddingHorizontal: 22,
    paddingVertical: 20,
    justifyContent: "center",
  },
  signInHero: {
    backgroundColor: COLORS.ink,
    borderRadius: 26,
    padding: 26,
    minHeight: 245,
    overflow: "hidden",
    justifyContent: "center",
  },
  brandMarkLarge: { marginBottom: 20 },
  heroEyebrow: { color: "#FFFFFF80", fontSize: 10, fontWeight: "800", letterSpacing: 2 },
  heroTitle: {
    color: COLORS.white,
    fontSize: 30,
    fontWeight: "900",
    letterSpacing: -0.8,
    lineHeight: 35,
    marginTop: 8,
  },
  heroSubtitle: { color: "#FFFFFF9C", fontSize: 14, marginTop: 10 },
  heroAccent: {
    position: "absolute",
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 26,
    borderColor: "#0F7A3533",
    right: -70,
    top: -65,
  },
  signInCard: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 22,
    padding: 22,
    marginTop: 16,
  },
  signInTitle: { color: COLORS.ink, fontSize: 23, fontWeight: "800", letterSpacing: -0.5 },
  signInHint: { color: COLORS.muted, fontSize: 13, marginTop: 6, marginBottom: 24 },
  label: { color: "#555650", fontSize: 10, fontWeight: "800", letterSpacing: 1.4, marginBottom: 8 },
  usernameInput: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    color: COLORS.ink,
    fontSize: 16,
  },
  helper: { color: COLORS.muted, fontSize: 11, marginTop: 8 },
  errorText: { color: "#B42318", fontSize: 12, marginTop: 12, lineHeight: 18 },
  primaryButton: {
    minHeight: 52,
    backgroundColor: COLORS.ink,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 18,
  },
  buttonPressed: { opacity: 0.82 },
  primaryButtonText: { color: COLORS.white, fontSize: 15, fontWeight: "800" },
  sequenceNote: {
    color: COLORS.green,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.1,
    marginTop: 22,
    textAlign: "center",
  },
  copyright: { color: "#96978F", fontSize: 10, fontWeight: "600", textAlign: "center", marginTop: 20 },
});
