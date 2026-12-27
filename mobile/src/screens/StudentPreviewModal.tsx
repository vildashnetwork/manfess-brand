import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { entityName, type RecordItem } from "./PortalUi";

const COLORS = {
  green: "#166534",
  greenSoft: "#E8F6ED",
  ink: "#052E16",
  muted: "#57705E",
  border: "#DCE8DE",
  white: "#FFFFFF",
  black: "#101510",
};

const MAX_ZOOM = 5;

type Point = { x: number; y: number };
type TouchPoint = { pageX: number; pageY: number };
type GestureState = {
  mode: "idle" | "pan" | "pinch";
  lastX: number;
  lastY: number;
  startDistance: number;
  startScale: number;
};

export function StudentPreviewModal({
  item,
  className,
  onClose,
}: {
  item: RecordItem | null;
  className: string;
  onClose: () => void;
}) {
  const [zoomOpen, setZoomOpen] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const photoUrl = item ? studentPhotoUrl(item) : "";
  const zoomRef = useRef(1);
  const offsetRef = useRef<Point>({ x: 0, y: 0 });
  const gestureRef = useRef<GestureState>({
    mode: "idle",
    lastX: 0,
    lastY: 0,
    startDistance: 0,
    startScale: 1,
  });

  const setOffsetWithinBounds = useCallback((x: number, y: number) => {
    const maxX = canvasSize.width * (zoomRef.current - 1) / 2;
    const maxY = canvasSize.height * (zoomRef.current - 1) / 2;
    const next = {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
    offsetRef.current = next;
    setOffset(next);
  }, [canvasSize]);

  const setZoomLevel = useCallback((value: number) => {
    const next = Math.max(1, Math.min(MAX_ZOOM, value));
    zoomRef.current = next;
    setZoom(next);
    if (next === 1) setOffsetWithinBounds(0, 0);
    else setOffsetWithinBounds(offsetRef.current.x, offsetRef.current.y);
  }, [setOffsetWithinBounds]);

  const setOffsetRef = useRef(setOffsetWithinBounds);
  const setZoomRef = useRef(setZoomLevel);
  setOffsetRef.current = setOffsetWithinBounds;
  setZoomRef.current = setZoomLevel;

  useEffect(() => {
    setPhotoFailed(false);
    setZoomOpen(false);
    zoomRef.current = 1;
    setZoom(1);
    offsetRef.current = { x: 0, y: 0 };
    setOffset({ x: 0, y: 0 });
    gestureRef.current.mode = "idle";
  }, [item, photoUrl]);

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderMove: (event: GestureResponderEvent) => {
      const touches = event.nativeEvent.touches;
      const gesture = gestureRef.current;
      if (touches.length >= 2) {
        const distance = touchDistance(touches[0], touches[1]);
        if (gesture.mode !== "pinch") {
          gesture.mode = "pinch";
          gesture.startDistance = Math.max(distance, 1);
          gesture.startScale = zoomRef.current;
        } else {
          setZoomRef.current(gesture.startScale * distance / gesture.startDistance);
        }
        return;
      }
      if (touches.length === 1) {
        const touch = touches[0];
        if (gesture.mode !== "pan") {
          gesture.mode = "pan";
          gesture.lastX = touch.pageX;
          gesture.lastY = touch.pageY;
          return;
        }
        if (zoomRef.current > 1) {
          setOffsetRef.current(
            offsetRef.current.x + touch.pageX - gesture.lastX,
            offsetRef.current.y + touch.pageY - gesture.lastY,
          );
        }
        gesture.lastX = touch.pageX;
        gesture.lastY = touch.pageY;
      }
    },
    onPanResponderRelease: () => { gestureRef.current.mode = "idle"; },
    onPanResponderTerminate: () => { gestureRef.current.mode = "idle"; },
  }), []);

  if (!item) return null;

  const admissionNumber = item.admissionNumber ?? item.matricule;
  const gender = formatGender(item.gender);
  const academicDetails = [
    ["Admission number", displayValue(admissionNumber)],
    ["Gender", gender],
    ["Date of birth", displayDate(item.dob)],
    ["Class", className],
    ["Department", displayValue(item.department)],
    ["Section", displayValue(item.schoolSection ?? item.section)],
    ["Academic year", displayValue(item.acedemicYear)],
    ["Status", displayValue(item.status)],
  ] as const;
  const familyDetails = [
    ["Parent / guardian", displayValue(item.parentName)],
    ["Parent phone", displayValue(item.parentPhone)],
    ["Student phone", displayValue(item.phone)],
    ["Email", displayValue(item.email)],
    ["Address", displayValue(item.address)],
  ] as const;
  const feeDetails = [
    ["Tuition fee", displayMoney(item.tuitionFee)],
    ["Tuition paid", displayMoney(item.tuitionFeePaid)],
    ["Installments", displayValue(item.tuitionInstallments)],
    ["Installments paid", displayValue(item.tuitionInstallmentsPaid)],
    ["Registration fee", item.registrationFeeRequired
      ? displayMoney(item.registrationFeeAmount)
      : "Not required"],
    ["Registration paid", displayMoney(item.registrationFeePaid)],
    ["Total paid", displayMoney(item.feesPaid)],
    ["Outstanding balance", displayMoney(item.feesDue)],
    ["Registration date", displayDate(item.registrationDate)],
  ] as const;

  const closeZoom = () => {
    setZoomOpen(false);
    setZoomLevel(1);
    setOffsetWithinBounds(0, 0);
  };

  return (
    <Modal
      animationType="fade"
      onRequestClose={() => zoomOpen ? closeZoom() : onClose()}
      transparent
      visible
    >
      <View style={styles.shade}>
        <Pressable onPress={onClose} style={styles.backdrop} />
        <View style={styles.previewCard}>
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.eyebrow}>STUDENT PROFILE</Text>
              <Text style={styles.title}>{entityName(item)}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close student preview" onPress={onClose} style={styles.closeButton}>
              <MaterialCommunityIcons name="close" size={21} color={COLORS.muted} />
            </Pressable>
          </View>

          {photoUrl && !photoFailed ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open profile picture to zoom"
              onPress={() => setZoomOpen(true)}
              style={styles.photoButton}
            >
              <Image source={{ uri: photoUrl }} onError={() => setPhotoFailed(true)} style={styles.profilePhoto} />
              <View style={styles.zoomHint}>
                <MaterialCommunityIcons name="magnify-plus-outline" size={15} color={COLORS.white} />
                <Text style={styles.zoomHintText}>Tap photo to zoom</Text>
              </View>
            </Pressable>
          ) : (
            <View style={styles.noPhoto}>
              <MaterialCommunityIcons name="account-outline" size={36} color="#A5B3A7" />
              <Text style={styles.noPhotoText}>No profile picture available</Text>
            </View>
          )}

          <ScrollView style={styles.detailsScroll} contentContainerStyle={styles.detailsContent}>
            <DetailGroup title="Academic details" rows={academicDetails} />
            <DetailGroup title="Family and contact" rows={familyDetails} />
            <DetailGroup title="Fees and registration" rows={feeDetails} />
          </ScrollView>
        </View>

        {zoomOpen && photoUrl ? (
          <View style={styles.zoomScreen}>
            <View style={styles.zoomToolbar}>
              <Pressable accessibilityRole="button" accessibilityLabel="Close photo zoom" onPress={closeZoom} style={styles.zoomControl}>
                <MaterialCommunityIcons name="close" size={21} color={COLORS.white} />
              </Pressable>
              <Text style={styles.zoomName} numberOfLines={1}>{entityName(item)}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" disabled={zoom <= 1} onPress={() => setZoomLevel(zoom - 0.5)} style={styles.zoomControl}>
                <MaterialCommunityIcons name="minus" size={21} color={COLORS.white} />
              </Pressable>
              <Text style={styles.zoomPercent}>{Math.round(zoom * 100)}%</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" disabled={zoom >= MAX_ZOOM} onPress={() => setZoomLevel(zoom + 0.5)} style={styles.zoomControl}>
                <MaterialCommunityIcons name="plus" size={21} color={COLORS.white} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Reset photo zoom" onPress={() => { setZoomLevel(1); setOffsetWithinBounds(0, 0); }} style={styles.zoomControl}>
                <MaterialCommunityIcons name="restore" size={20} color={COLORS.white} />
              </Pressable>
            </View>
            <View
              {...panResponder.panHandlers}
              onLayout={(event) => setCanvasSize({
                width: event.nativeEvent.layout.width,
                height: event.nativeEvent.layout.height,
              })}
              style={styles.zoomCanvas}
            >
              <Image
                source={{ uri: photoUrl }}
                resizeMode="contain"
                style={[styles.zoomImage, {
                  transform: [
                    { translateX: offset.x },
                    { translateY: offset.y },
                    { scale: zoom },
                  ],
                }]}
              />
            </View>
            <Text style={styles.zoomInstructions}>Pinch to zoom · Drag to move · Use + / − to adjust</Text>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

function DetailGroup({ title, rows }: { title: string; rows: readonly (readonly [string, string])[] }) {
  return (
    <View style={styles.detailGroup}>
      <Text style={styles.groupTitle}>{title}</Text>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.detailRow}>
          <Text style={styles.detailLabel}>{label}</Text>
          <Text style={styles.detailValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

function studentPhotoUrl(item: RecordItem) {
  return [
    item.photoUrl,
    item.photoCloudinaryUrl,
    item.photoLocalUrl,
    item.photo,
    item.imageUrl,
    item.photo_url,
    item.image,
  ].find((value): value is string => typeof value === "string" && value.trim().length > 0) ?? "";
}

function displayValue(value: unknown): string {
  if (value == null || String(value).trim() === "") return "—";
  return String(value);
}

function displayDate(value: unknown): string {
  const raw = displayValue(value);
  if (raw === "—") return raw;
  const datePart = raw.slice(0, 10);
  const parsed = new Date(`${datePart}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? raw
    : parsed.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

function displayMoney(value: unknown): string {
  if (value == null || value === "") return "—";
  const amount = Number(value);
  return Number.isFinite(amount) ? `${amount.toLocaleString()} XAF` : "—";
}

function formatGender(value: unknown): string {
  const gender = String(value ?? "").toLowerCase();
  if (gender === "m" || gender === "male") return "Male";
  if (gender === "f" || gender === "female") return "Female";
  return displayValue(value);
}

function touchDistance(first: TouchPoint, second: TouchPoint): number {
  const x = first.pageX - second.pageX;
  const y = first.pageY - second.pageY;
  return Math.sqrt(x * x + y * y);
}

const styles = StyleSheet.create({
  shade: { flex: 1, alignItems: "center", justifyContent: "center", padding: 14, backgroundColor: "#00000088" },
  backdrop: { ...StyleSheet.absoluteFill },
  previewCard: { width: "100%", maxWidth: 560, maxHeight: "94%", overflow: "hidden", borderRadius: 22, backgroundColor: COLORS.white, padding: 17 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 13 },
  headerCopy: { flex: 1, minWidth: 0, gap: 3 },
  eyebrow: { color: COLORS.green, fontSize: 8, fontWeight: "900", letterSpacing: 1.2 },
  title: { color: COLORS.ink, fontSize: 18, fontWeight: "900" },
  closeButton: { width: 37, height: 37, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#F1F4F1" },
  photoButton: { alignSelf: "center", width: 118, height: 118, borderRadius: 18, overflow: "hidden", backgroundColor: COLORS.greenSoft, marginBottom: 13 },
  profilePhoto: { width: "100%", height: "100%" },
  zoomHint: { position: "absolute", left: 0, right: 0, bottom: 0, minHeight: 29, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: "#00000088" },
  zoomHintText: { color: COLORS.white, fontSize: 8, fontWeight: "800" },
  noPhoto: { alignSelf: "center", width: 118, height: 94, alignItems: "center", justifyContent: "center", gap: 5, marginBottom: 13, borderRadius: 16, backgroundColor: "#F5F7F5" },
  noPhotoText: { color: COLORS.muted, fontSize: 8, fontWeight: "700" },
  detailsScroll: { flexShrink: 1 },
  detailsContent: { gap: 11, paddingBottom: 4 },
  detailGroup: { padding: 12, borderRadius: 13, backgroundColor: "#F8FAF8", borderWidth: 1, borderColor: "#E8EEE8" },
  groupTitle: { color: COLORS.green, fontSize: 10, fontWeight: "900", marginBottom: 7 },
  detailRow: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#EBF0EB" },
  detailLabel: { flex: 1, color: COLORS.muted, fontSize: 10 },
  detailValue: { flex: 1.25, color: COLORS.ink, fontSize: 10, fontWeight: "800", textAlign: "right" },
  zoomScreen: { ...StyleSheet.absoluteFill, backgroundColor: COLORS.black, paddingTop: 38, paddingBottom: 20, zIndex: 5 },
  zoomToolbar: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-around", gap: 5, paddingHorizontal: 8 },
  zoomControl: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#FFFFFF22" },
  zoomName: { flex: 1, color: COLORS.white, fontSize: 11, fontWeight: "800", textAlign: "center" },
  zoomPercent: { minWidth: 38, color: COLORS.white, fontSize: 9, fontWeight: "800", textAlign: "center" },
  zoomCanvas: { flex: 1, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  zoomImage: { width: "100%", height: "100%" },
  zoomInstructions: { color: "#FFFFFFBB", fontSize: 9, textAlign: "center", paddingVertical: 7 },
});
