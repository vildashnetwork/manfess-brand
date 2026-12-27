import type { Mark, User } from "./types";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

const API_BASE =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "") ??
  "https://manfess-back-akyo.onrender.com/api";

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  errors?: unknown;
  validationErrors?: unknown;
  data: T;
  accessToken?: string;
}

const GALLERY_TOKEN_KEY = "manfess-gallery-token";

export async function getApiAuthToken(): Promise<string | null> {
  return Platform.OS === "web"
    ? AsyncStorage.getItem(GALLERY_TOKEN_KEY)
    : SecureStore.getItemAsync(GALLERY_TOKEN_KEY);
}

export async function clearApiAuthToken(): Promise<void> {
  if (Platform.OS === "web") {
    await AsyncStorage.removeItem(GALLERY_TOKEN_KEY);
  } else {
    await SecureStore.deleteItemAsync(GALLERY_TOKEN_KEY);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getApiAuthToken();
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new Error("Cannot connect to the MANFESS server. Check your connection and try again.");
  }

  const responseText = await response.text();
  if (response.status === 429) {
    const retryAfter = response.headers.get("Retry-After");
    const waitMessage =
      retryAfter && /^\d+$/.test(retryAfter)
        ? `Please wait ${retryAfter} seconds and try again.`
        : "Please wait a moment and try again.";
    throw new Error(
      `The MANFESS server is receiving too many requests (HTTP 429). ${waitMessage} If this continues, check EXPO_PUBLIC_API_URL and the backend request limits.`,
    );
  }

  let payload: ApiResponse<T>;
  try {
    payload = JSON.parse(responseText) as ApiResponse<T>;
  } catch {
    if (/service has been suspended/i.test(responseText)) {
      throw new Error(
        `The MANFESS server is suspended (HTTP ${response.status}). Restore the hosted service or configure EXPO_PUBLIC_API_URL to use an active backend.`,
      );
    }
    if (!response.ok) {
      throw new Error(
        `The MANFESS server returned HTTP ${response.status} instead of JSON. Check the backend service and API URL.`,
      );
    }
    throw new Error(
      `The MANFESS server returned a non-JSON response (HTTP ${response.status}). Check the API URL.`,
    );
  }

  if (!payload || typeof payload !== "object" || typeof payload.success !== "boolean") {
    throw new Error(`The MANFESS server returned an invalid response (HTTP ${response.status}).`);
  }
  if (!response.ok || !payload.success) {
    const details = payload.errors ?? payload.validationErrors;
    const detailMessage =
      typeof details === "string" ? details : details == null ? "" : JSON.stringify(details);
    const message = payload.message || `Request failed (${response.status}).`;
    throw new Error(detailMessage ? `${message}: ${detailMessage}` : message);
  }
  if (typeof payload.accessToken === "string") {
    if (Platform.OS === "web") {
      await AsyncStorage.setItem(GALLERY_TOKEN_KEY, payload.accessToken);
    } else {
      await SecureStore.setItemAsync(GALLERY_TOKEN_KEY, payload.accessToken);
    }
  }
  return payload.data;
}

export function apiGet<T>(path: string) {
  return request<T>(path);
}

export function apiPost<T>(path: string, body: unknown) {
  return request<T>(path, { method: "POST", body: JSON.stringify(body) });
}

export function apiPut<T>(path: string, body: unknown) {
  return request<T>(path, { method: "PUT", body: JSON.stringify(body) });
}

export function apiPatch<T>(path: string, body: unknown) {
  return request<T>(path, { method: "PATCH", body: JSON.stringify(body) });
}

export function apiDelete<T>(path: string) {
  return request<T>(path, { method: "DELETE" });
}

export function signIn(username: string): Promise<User> {
  return clearApiAuthToken().then(() =>
    request<User>("/login", {
      method: "POST",
      body: JSON.stringify({ username: username.trim() }),
    }),
  );
}

export function fetchClasses() {
  return request<Record<string, unknown>[]>("/classes");
}

export function fetchSubjects() {
  return request<Record<string, unknown>[]>("/subjects");
}

export function fetchTeachers() {
  return request<Record<string, unknown>[]>("/users?role=teacher");
}

export function fetchStudents(classId: string) {
  return request<Record<string, unknown>[]>(`/students/class/${encodeURIComponent(classId)}`);
}

export function fetchClassMarks(classId: string) {
  return request<Record<string, unknown>[]>(`/marks?classId=${encodeURIComponent(classId)}`);
}

export interface BatchSavePayload {
  updates: { id: string; score: number; recordedBy: string }[];
  creates: Omit<Mark, "id">[];
  deletes: string[];
}

export function saveMarks(payload: BatchSavePayload) {
  return request<{ created?: Mark[] }>("/marks/batch-save", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
