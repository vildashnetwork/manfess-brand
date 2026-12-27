import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type ViewStyle,
  type LayoutChangeEvent,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { WebView } from "react-native-webview";
import * as ImagePicker from "expo-image-picker";
import { apiDelete, apiGet, apiPost, apiPut, getApiAuthToken } from "../api";
import { galleryVideoThumbnail, uploadGalleryMedia } from "../galleryMedia";
import type { User } from "../types";

// Green and white only.
const COLORS = {
  green: "#166534",
  greenSoft: "#E8F6ED",
  ink: "#052E16",
  dark: "#031B0D",
  muted: "#3F6B4F",
  light: "#BBF7D0",
  border: "#D3E8DA",
  paper: "#F5FBF7",
  white: "#FFFFFF",
};

const CATEGORIES = ["Campus life", "Classroom", "Events", "Achievements", "Sports", "Community"] as const;
type GalleryCategory = (typeof CATEGORIES)[number];
type MediaFilter = "all" | "image" | "video";
type Layout = "grid" | "large";
type Asset = ImagePicker.ImagePickerAsset;

const MAX_ITEMS = 20;
const GAP = 10;
const MAX_ZOOM = 5;

interface GalleryPost {
  _id: string;
  title: string;
  caption: string;
  category: GalleryCategory;
  url: string;
  publicId: string;
  resourceType: "image" | "video";
  uploadedBy?: string;
  createdAt: string;
  emailNotificationWarning?: string;
}

interface EditorValues {
  title: string;
  caption: string;
  category: GalleryCategory;
  assets: Asset[];
}

const initialEditor = (): EditorValues => ({ title: "", caption: "", category: "Campus life", assets: [] });

const isVideoAsset = (asset: Asset) => asset.type === "video" || Boolean(asset.mimeType?.startsWith("video/"));

const errorText = (error: unknown, fallback = "Please try again.") =>
  error instanceof Error ? error.message : fallback;

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently shared";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Cloudinary can send a resized photo, often many times smaller than the original.
// Videos and other servers are left alone.
function resizedUrl(url: string, width: number, format = "auto") {
  return url.includes("res.cloudinary.com") && url.includes("/image/upload/")
    ? url.replace("/image/upload/", `/image/upload/c_limit,w_${width},q_auto,f_${format}/`)
    : url;
}

const thumbnailUrl = (url: string) => resizedUrl(url, 500);
const displayUrl = (url: string) => resizedUrl(url, 1600);

function formatHtmlAttribute(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function galleryVideoPlayer(url: string) {
  const safeUrl = formatHtmlAttribute(url);
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=5,user-scalable=yes"><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:${COLORS.dark}}body{display:grid;place-items:center}video{width:100%;height:100%;object-fit:contain}</style></head><body><video src="${safeUrl}" controls autoplay playsinline></video></body></html>`;
}

// A readable file name that keeps the file's extension.
function mediaFileName(post: GalleryPost, url: string) {
  const extension = url.includes(",f_jpg/")
    ? "jpg"
    : /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(url)?.[1]?.toLowerCase() ?? (post.resourceType === "video" ? "mp4" : "jpg");
  const name = post.title.replace(/[^A-Za-z0-9\u00C0-\u00FF]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "manfess";
  return `${name}-${post._id.slice(-6)}.${extension}`;
}

// The copy to save or share: large enough to print, far lighter than a camera original.
const saveSources = (post: GalleryPost) =>
  post.resourceType === "image" ? Array.from(new Set([resizedUrl(post.url, 2048, "jpg"), post.url])) : [post.url];

type Report = (text: string) => void;
type CachedFile = { uri: string; exists: boolean };

// Files fetched since the app opened, so Download then Share only downloads once.
const downloads = new Map<string, Promise<CachedFile>>();

// The Expo packages load only when used, so they never run on web.
async function downloadToCache(post: GalleryPost, report: Report): Promise<CachedFile> {
  const saved = await downloads.get(post.url)?.catch(() => undefined);
  if (saved?.exists) return saved;

  const { File, Paths } = await import("expo-file-system");
  let shown = -1;
  const onProgress = ({ bytesWritten, totalBytes }: { bytesWritten: number; totalBytes: number }) => {
    const percent = totalBytes > 0 ? Math.floor((bytesWritten / totalBytes) * 100) : -1;
    if (percent >= shown + 5) {
      shown = percent;
      report(`Downloading ${percent}%`);
    }
  };
  const fetchFirst = async () => {
    let failure: unknown;
    for (const url of saveSources(post)) {
      try {
        return await File.downloadFileAsync(url, new File(Paths.cache, mediaFileName(post, url)), { idempotent: true, onProgress });
      } catch (downloadError) {
        failure = downloadError;
      }
    }
    throw failure;
  };
  report("Downloading…");
  const job = fetchFirst();
  downloads.set(post.url, job);
  return job;
}

// Each returns the message to show, or "" for none.
async function saveMedia(post: GalleryPost, report: Report): Promise<string> {
  if (Platform.OS === "web") {
    try {
      report("Downloading…");
      const source = saveSources(post)[0];
      let response = await fetch(source);
      if (!response.ok && source !== post.url) response = await fetch(post.url);
      if (!response.ok) throw new Error("Download failed");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = mediaFileName(post, response.url);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      return "✓ Download started";
    } catch {
      // Some servers block direct downloads; open the file so it can be saved by hand.
      await Linking.openURL(post.url);
      return "Opened the file. Save it from your browser.";
    }
  }
  const { Asset, requestPermissionsAsync } = await import("expo-media-library");
  const permission = await requestPermissionsAsync(true);
  if (!permission.granted) throw new Error("Allow photo access in your phone settings, then try again.");
  const file = await downloadToCache(post, report);
  await Asset.create(file.uri);
  return "✓ Saved to your phone";
}

async function shareMedia(post: GalleryPost, report: Report): Promise<string> {
  if (Platform.OS === "web") {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: post.title, url: post.url });
        return "";
      }
      await navigator.clipboard.writeText(post.url);
      return "✓ Link copied. Paste it to share.";
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") return "";
      window.prompt("Copy this link to share:", post.url);
      return "";
    }
  }
  const Sharing = await import("expo-sharing");
  if (await Sharing.isAvailableAsync()) {
    const file = await downloadToCache(post, report);
    report("");
    await Sharing.shareAsync(file.uri, { dialogTitle: post.title });
  } else {
    await Share.share({ message: `${post.title}\n${post.url}` });
  }
  return "";
}

export function GalleryScreen({ user }: { user: User }) {
  const [posts, setPosts] = useState<GalleryPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("all");
  const [category, setCategory] = useState<GalleryCategory | "All">("All");
  const [newestFirst, setNewestFirst] = useState(true);
  const [layout, setLayout] = useState<Layout>("grid");
  const [width, setWidth] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingPost, setEditingPost] = useState<GalleryPost | null>(null);
  const [editor, setEditor] = useState<EditorValues>(initialEditor);
  const [editorError, setEditorError] = useState("");
  const [saving, setSaving] = useState(false);
  // Numbering for a batch, so a retry after a failure carries on where it stopped.
  const [batch, setBatch] = useState({ done: 0, total: 0 });
  const [hasToken, setHasToken] = useState(true);

  const isAdmin = user.role === "admin" || user.role === "super_admin";

  const contentWidth = Math.max(0, Math.min(width, 1200) - 32);
  const columns = layout === "large"
    ? (contentWidth >= 700 ? 2 : 1)
    : contentWidth >= 1100 ? 5 : contentWidth >= 820 ? 4 : contentWidth >= 520 ? 3 : 2;
  const cardWidth = Math.floor((contentWidth - (columns - 1) * GAP) / columns);

  const loadGallery = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const response = await apiGet<GalleryPost[]>("/gallery");
      setPosts(Array.isArray(response) ? response : []);
    } catch (loadError) {
      setError(errorText(loadError, "Could not load the MANFESS gallery."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void loadGallery(); }, [loadGallery]);

  useEffect(() => {
    getApiAuthToken()
      .then((token) => setHasToken(Boolean(token)))
      .catch((tokenError: unknown) => console.error("Unable to read the gallery administrator session:", tokenError));
  }, []);

  const visiblePosts = useMemo(() => {
    const query = search.trim().toLowerCase();
    const time = (post: GalleryPost) => new Date(post.createdAt).getTime() || 0;
    return posts
      .filter((post) =>
        (mediaFilter === "all" || post.resourceType === mediaFilter) &&
        (category === "All" || post.category === category) &&
        (!query || `${post.title} ${post.caption ?? ""} ${post.category}`.toLowerCase().includes(query)))
      .sort((a, b) => (newestFirst ? time(b) - time(a) : time(a) - time(b)));
  }, [posts, mediaFilter, category, search, newestFirst]);

  const selectedIndex = visiblePosts.findIndex((post) => post._id === selectedId);
  const hasFilters = Boolean(search) || mediaFilter !== "all" || category !== "All";

  const openEditor = (post: GalleryPost | null) => {
    setEditingPost(post);
    setEditor(post
      ? { title: post.title, caption: post.caption ?? "", category: post.category, assets: [] }
      : initialEditor());
    setEditorError("");
    setNotice("");
    setBatch({ done: 0, total: 0 });
    setEditorVisible(true);
  };

  const editFromViewer = (post: GalleryPost) => {
    setSelectedId("");
    // iOS cannot open a second modal while the first is still closing.
    setTimeout(() => openEditor(post), Platform.OS === "ios" ? 350 : 0);
  };

  const chooseMedia = async () => {
    setEditorError("");
    try {
      const room = MAX_ITEMS - editor.assets.length;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsMultipleSelection: !editingPost,
        selectionLimit: editingPost ? 1 : room,
        allowsEditing: false,
        quality: 0.85,
      });
      if (result.canceled) return;
      for (const asset of result.assets) {
        const video = isVideoAsset(asset);
        if (asset.fileSize != null && asset.fileSize > (video ? 100 : 20) * 1024 * 1024) {
          throw new Error(video ? "Each video must be smaller than 100 MB." : "Each photo must be smaller than 20 MB.");
        }
      }
      setEditor((current) => ({
        ...current,
        assets: editingPost ? result.assets.slice(0, 1) : [...current.assets, ...result.assets].slice(0, MAX_ITEMS),
      }));
    } catch (pickerError) {
      setEditorError(errorText(pickerError, "Choose another file and try again."));
    }
  };

  const savePost = async () => {
    const title = editor.title.trim();
    if (!title) return setEditorError("Add a short title.");
    if (!editingPost && !editor.assets.length) return setEditorError("Choose a photo or video first.");

    setSaving(true);
    setEditorError("");
    let created: GalleryPost[] = [];
    const total = batch.done + editor.assets.length;
    try {
      const token = await getApiAuthToken().catch(() => null);
      if (!token) {
        setHasToken(false);
        throw new Error("Your administrator session has expired. Sign out, sign back in and try again.");
      }
      setHasToken(true);

      const details = { title, caption: editor.caption.trim(), category: editor.category };
      if (editingPost) {
        const uploaded = editor.assets[0] ? await uploadGalleryMedia(editor.assets[0]) : {};
        const updated = await apiPut<GalleryPost>(`/gallery/${editingPost._id}`, { ...details, ...uploaded });
        setPosts((current) => current.map((post) => (post._id === updated._id ? updated : post)));
        setNotice("✓ Post updated");
      } else {
        for (const [index, asset] of editor.assets.entries()) {
          const number = batch.done + index + 1;
          setBatch({ done: number - 1, total });
          const uploaded = await uploadGalleryMedia(asset);
          const suffix = total > 1 ? ` · ${number}` : "";
          const post = await apiPost<GalleryPost>("/gallery", {
            ...details,
            title: `${title.slice(0, 100 - suffix.length)}${suffix}`,
            ...uploaded,
          });
          created = [...created, post];
        }
        setPosts((current) => [...created, ...current]);
        const notificationWarning = created.find((post) => post.emailNotificationWarning)?.emailNotificationWarning;
        setNotice(notificationWarning
          ? `${total > 1 ? `✓ ${total} moments shared.` : "✓ Moment shared."} ${notificationWarning}`
          : total > 1 ? `✓ ${total} moments shared and update emails sent` : "✓ Moment shared and update emails sent");
      }
      setEditorVisible(false);
      setEditingPost(null);
      setEditor(initialEditor());
      setBatch({ done: 0, total: 0 });
    } catch (saveError) {
      if (created.length) {
        setPosts((current) => [...created, ...current]);
        setEditor((current) => ({ ...current, assets: current.assets.slice(created.length) }));
        setBatch({ done: batch.done + created.length, total });
        setEditorError(`${batch.done + created.length} of ${total} were shared. ${errorText(saveError)} Tap Publish to retry the rest.`);
      } else {
        setEditorError(errorText(saveError));
      }
    } finally {
      setSaving(false);
    }
  };

  const removePost = async (post: GalleryPost) => {
    // Move the viewer to a neighbouring item once this one is gone.
    const index = visiblePosts.findIndex((item) => item._id === post._id);
    const neighbour = visiblePosts[index + 1] ?? visiblePosts[index - 1];
    try {
      await apiDelete(`/gallery/${post._id}`);
      setPosts((current) => current.filter((item) => item._id !== post._id));
      setSelectedId((current) => current === post._id ? neighbour?._id ?? "" : current);
      setNotice("✓ Post removed");
    } catch (deleteError) {
      const message = `Could not remove post. ${errorText(deleteError)}`;
      if (Platform.OS === "web") window.alert(message);
      else Alert.alert("Could not remove post", errorText(deleteError));
    }
  };

  // Alert buttons do nothing on web, so use the browser dialog there.
  const confirmRemove = (post: GalleryPost) => {
    const message = `"${post.title}" will no longer appear in the gallery.`;
    if (Platform.OS === "web") {
      if (window.confirm(message)) void removePost(post);
      return;
    }
    Alert.alert("Remove gallery post?", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void removePost(post) },
    ]);
  };

  const clearFilters = () => {
    setSearch("");
    setMediaFilter("all");
    setCategory("All");
  };

  const header = (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <View style={styles.flex}>
          <Text style={styles.title}>Gallery</Text>
          <Text style={styles.hint}>{visiblePosts.length} of {posts.length} moments at MANFESS</Text>
        </View>
        {isAdmin && (
          <Pressable accessibilityRole="button" onPress={() => openEditor(null)} style={styles.primaryButton}>
            <MaterialCommunityIcons name="plus" size={18} color={COLORS.white} />
            <Text style={styles.primaryText}>Add media</Text>
          </Pressable>
        )}
      </View>

      {isAdmin && !hasToken && <Text style={styles.message}>⚠ Sign out and back in before posting.</Text>}
      {!!notice && (
        <Pressable onPress={() => setNotice("")}><Text style={styles.message}>{notice}</Text></Pressable>
      )}
      {!!error && (
        <View style={[styles.message, styles.messageRow]}>
          <Text style={[styles.messageText, styles.flex]}>⚠ {error}</Text>
          <Pressable onPress={() => void loadGallery()}><Text style={styles.link}>Retry</Text></Pressable>
        </View>
      )}

      <View style={styles.searchBox}>
        <MaterialCommunityIcons name="magnify" size={20} color={COLORS.muted} />
        <TextInput
          accessibilityLabel="Search gallery"
          onChangeText={setSearch}
          placeholder="Search photos and videos"
          placeholderTextColor={COLORS.muted}
          returnKeyType="search"
          style={styles.searchInput}
          value={search}
        />
        {!!search && (
          <Pressable onPress={() => setSearch("")} accessibilityLabel="Clear search" hitSlop={10}>
            <MaterialCommunityIcons name="close-circle" size={18} color={COLORS.muted} />
          </Pressable>
        )}
      </View>

      <View style={styles.wrapRow}>
        <Chip label="All" selected={mediaFilter === "all"} onPress={() => setMediaFilter("all")} />
        <Chip label="Photos" selected={mediaFilter === "image"} onPress={() => setMediaFilter("image")} />
        <Chip label="Videos" selected={mediaFilter === "video"} onPress={() => setMediaFilter("video")} />
        <View style={styles.spacer} />
        <Chip label={newestFirst ? "Newest ↓" : "Oldest ↑"} selected={false} onPress={() => setNewestFirst((value) => !value)} />
        <IconButton icon="view-grid-outline" label="Grid layout" selected={layout === "grid"} onPress={() => setLayout("grid")} />
        <IconButton icon="view-agenda-outline" label="Large layout" selected={layout === "large"} onPress={() => setLayout("large")} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipScroll}>
        {(["All", ...CATEGORIES] as const).map((item) => (
          <Chip key={item} label={item === "All" ? "All collections" : item} selected={category === item} onPress={() => setCategory(item)} />
        ))}
      </ScrollView>
    </View>
  );

  return (
    <View style={styles.screen} onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.green} />
          <Text style={styles.hint}>Loading gallery…</Text>
        </View>
      ) : width > 0 ? (
        <FlatList
          key={`${layout}-${columns}`}
          data={visiblePosts}
          keyExtractor={(item) => item._id}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? styles.columnWrapper : undefined}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={header}
          renderItem={({ item }) => (
            <MediaCard
              post={item}
              width={cardWidth}
              large={layout === "large"}
              canManage={isAdmin}
              onOpen={() => setSelectedId(item._id)}
              onEdit={() => openEditor(item)}
              onDelete={() => confirmRemove(item)}
            />
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <MaterialCommunityIcons name="image-multiple-outline" size={44} color={COLORS.green} />
              <Text style={styles.emptyText}>
                {posts.length ? "No moments match your filters." : "No photos or videos yet."}
              </Text>
              {hasFilters && <Pressable onPress={clearFilters}><Text style={styles.link}>Clear filters</Text></Pressable>}
            </View>
          }
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void loadGallery(true)} tintColor={COLORS.green} colors={[COLORS.green]} />
          }
          showsVerticalScrollIndicator={false}
        />
      ) : null}

      {selectedIndex >= 0 && (
        <Viewer
          posts={visiblePosts}
          index={selectedIndex}
          canManage={isAdmin}
          onChange={(index) => setSelectedId(visiblePosts[index]._id)}
          onClose={() => setSelectedId("")}
          onEdit={editFromViewer}
          onDelete={confirmRemove}
        />
      )}

      <Modal
        animationType="slide"
        onRequestClose={() => { if (!saving) setEditorVisible(false); }}
        statusBarTranslucent
        transparent
        visible={editorVisible}
      >
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.editorRoot}>
          <Pressable
            accessibilityLabel="Close editor"
            onPress={() => { if (!saving) setEditorVisible(false); }}
            style={styles.scrim}
          />
          <View style={styles.sheet}>
            <View style={styles.titleRow}>
              <Text style={[styles.sheetTitle, styles.flex]}>{editingPost ? "Edit post" : "Add photos and videos"}</Text>
              <IconButton icon="close" label="Close editor" disabled={saving} onPress={() => setEditorVisible(false)} />
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
              <View style={styles.wrapRow}>
                {editor.assets.map((asset, index) => (
                  <View key={`${asset.uri}-${index}`} style={styles.preview}>
                    {isVideoAsset(asset)
                      ? <MaterialCommunityIcons name="movie-open-outline" size={28} color={COLORS.green} />
                      : <Image source={{ uri: asset.uri }} style={styles.fill} />}
                    <Pressable
                      accessibilityLabel={`Remove item ${index + 1}`}
                      disabled={saving}
                      hitSlop={8}
                      onPress={() => setEditor((current) => ({ ...current, assets: current.assets.filter((_, i) => i !== index) }))}
                      style={styles.previewRemove}
                    >
                      <MaterialCommunityIcons name="close" size={13} color={COLORS.white} />
                    </Pressable>
                  </View>
                ))}
                {editor.assets.length < (editingPost ? 1 : MAX_ITEMS) && (
                  <Pressable accessibilityRole="button" disabled={saving} onPress={() => void chooseMedia()} style={[styles.preview, styles.addTile]}>
                    <MaterialCommunityIcons name="plus" size={26} color={COLORS.green} />
                    <Text style={styles.addTileText}>{editingPost ? "Replace" : editor.assets.length ? "Add more" : "Choose"}</Text>
                  </Pressable>
                )}
              </View>
              <Text style={styles.hint}>
                {editingPost
                  ? "Leave empty to keep the current photo or video."
                  : `Up to ${MAX_ITEMS} items. Photos 20 MB, videos 100 MB each.`}
              </Text>

              <Text style={styles.label}>Title</Text>
              <TextInput
                editable={!saving}
                maxLength={100}
                onChangeText={(title) => setEditor((current) => ({ ...current, title }))}
                placeholder="e.g. Sports day"
                placeholderTextColor={COLORS.muted}
                style={styles.field}
                value={editor.title}
              />
              <Text style={styles.label}>Description (optional)</Text>
              <TextInput
                editable={!saving}
                maxLength={600}
                multiline
                onChangeText={(caption) => setEditor((current) => ({ ...current, caption }))}
                placeholder="What happened?"
                placeholderTextColor={COLORS.muted}
                style={[styles.field, styles.captionField]}
                textAlignVertical="top"
                value={editor.caption}
              />
              <Text style={styles.label}>Collection</Text>
              <View style={styles.wrapRow}>
                {CATEGORIES.map((item) => (
                  <Chip key={item} label={item} selected={editor.category === item} onPress={() => setEditor((current) => ({ ...current, category: item }))} />
                ))}
              </View>
            </ScrollView>

            {!!editorError && <Text style={styles.message}>⚠ {editorError}</Text>}
            {saving && batch.total > 1 && (
              <View style={styles.progressBlock}>
                <Text style={styles.hint}>Uploading {batch.done + 1} of {batch.total}…</Text>
                <View style={styles.track}>
                  <View style={[styles.progress, { width: `${(batch.done / batch.total) * 100}%` }]} />
                </View>
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void savePost()}
              style={[styles.primaryButton, styles.publish, saving && styles.dimmed]}
            >
              {saving && <ActivityIndicator color={COLORS.white} size="small" />}
              <Text style={styles.primaryText}>{saving ? "Uploading…" : editingPost ? "Save changes" : "Publish"}</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function MediaCard({ post, width, large, canManage, onOpen, onEdit, onDelete }: {
  post: GalleryPost;
  width: number;
  large: boolean;
  canManage: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const video = post.resourceType === "video";
  const original = video ? galleryVideoThumbnail(post.url) : post.url;
  const [attempt, setAttempt] = useState(0);
  // First the small copy, then the original, then a placeholder.
  const sources = Array.from(new Set([video ? original : thumbnailUrl(original), original])).filter(Boolean);
  const uri = sources[attempt];

  useEffect(() => setAttempt(0), [post.url]);

  return (
    <View style={[styles.card, { width }]}>
      <Pressable
        accessibilityLabel={`View ${video ? "video" : "photo"}: ${post.title}`}
        accessibilityRole="button"
        onPress={onOpen}
        style={({ pressed }) => pressed && styles.dimmed}
      >
        <View style={[styles.media, { height: large ? width * 0.66 : width }]}>
          {uri
            ? <Image source={{ uri }} onError={() => setAttempt((value) => value + 1)} resizeMode="cover" style={styles.fill} />
            : <MaterialCommunityIcons name={video ? "movie-open-outline" : "image-off-outline"} size={34} color={COLORS.green} />}
          {video && (
            <View style={styles.play}>
              <MaterialCommunityIcons name="play" size={26} color={COLORS.white} />
            </View>
          )}
        </View>
        <View style={styles.cardCopy}>
          <Text numberOfLines={large ? 2 : 1} style={styles.cardTitle}>{post.title}</Text>
          <Text numberOfLines={1} style={styles.hint}>
            {large ? `${post.category} · ${formatDate(post.createdAt)}` : formatDate(post.createdAt)}
          </Text>
          {large && !!post.caption && <Text numberOfLines={3} style={styles.caption}>{post.caption}</Text>}
        </View>
      </Pressable>
      {canManage && (
        <View pointerEvents="box-none" style={styles.cardAdminActions}>
          <Pressable
            accessibilityLabel={`Edit ${video ? "video" : "photo"} ${post.title}`}
            accessibilityRole="button"
            onPress={onEdit}
            style={styles.cardAdminButton}
          >
            <MaterialCommunityIcons name="pencil-outline" size={17} color={COLORS.white} />
          </Pressable>
          <Pressable
            accessibilityLabel={`Delete ${video ? "video" : "photo"} ${post.title}`}
            accessibilityRole="button"
            onPress={onDelete}
            style={[styles.cardAdminButton, styles.cardDeleteButton]}
          >
            <MaterialCommunityIcons name="trash-can-outline" size={17} color={COLORS.white} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

function Viewer({ posts, index, canManage, onChange, onClose, onEdit, onDelete }: {
  posts: GalleryPost[];
  index: number;
  canManage: boolean;
  onChange: (index: number) => void;
  onClose: () => void;
  onEdit: (post: GalleryPost) => void;
  onDelete: (post: GalleryPost) => void;
}) {
  const screen = useWindowDimensions();
  const post = posts[index];
  const video = post.resourceType === "video";
  const [zoomed, setZoomed] = useState(false);
  const [controls, setControls] = useState(true);
  const [busy, setBusy] = useState<"" | "download" | "share">("");
  const [status, setStatus] = useState({ id: "", text: "" });
  const hasPrevious = index > 0;
  const hasNext = index < posts.length - 1;
  const showControls = video || (controls && !zoomed);

  useEffect(() => setZoomed(false), [post._id]);

  // Fetch the next photo early so it opens at once.
  const next = posts[index + 1];
  useEffect(() => {
    if (next?.resourceType === "image") void Image.prefetch(displayUrl(next.url))?.catch(() => false);
  }, [next?.url, next?.resourceType]);

  const runAction = async (kind: "download" | "share") => {
    if (busy) return;
    setBusy(kind);
    setStatus({ id: post._id, text: "" });
    try {
      const report = (text: string) => setStatus({ id: post._id, text });
      const text = await (kind === "download" ? saveMedia(post, report) : shareMedia(post, report));
      setStatus({ id: post._id, text });
    } catch (actionError) {
      setStatus({ id: post._id, text: `⚠ Could not ${kind}. ${errorText(actionError)}` });
    } finally {
      setBusy("");
    }
  };

  const step = (direction: number) => {
    if (direction > 0 && hasNext) onChange(index + 1);
    if (direction < 0 && hasPrevious) onChange(index - 1);
  };

  // Arrow keys and Escape on web.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight" && hasNext) onChange(index + 1);
      if (event.key === "ArrowLeft" && hasPrevious) onChange(index - 1);
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, hasNext, hasPrevious, onChange, onClose]);

  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible>
      <View style={styles.viewer}>
        {/* Photos get the whole screen to zoom in. Videos sit in the middle, clear of the controls. */}
        <View style={styles.stage}>
          <ViewerMedia
            key={`${post._id}-${post.url}`}
            post={post}
            width={screen.width}
            height={video ? Math.round(screen.height * 0.46) : screen.height}
            onZoomChange={setZoomed}
            onSwipe={step}
            onTap={() => setControls((value) => !value)}
          />
        </View>

        {showControls && (
          <View style={styles.viewerBar}>
            <Text style={styles.viewerCount}>{index + 1} / {posts.length}</Text>
            <Pressable accessibilityLabel="Close viewer" onPress={onClose} style={styles.viewerButton}>
              <MaterialCommunityIcons name="close" size={22} color={COLORS.white} />
            </Pressable>
          </View>
        )}

        {showControls && (
          <View style={styles.viewerPanel}>
            <View style={styles.viewerNav}>
              <Pressable accessibilityLabel="Previous" disabled={!hasPrevious} onPress={() => step(-1)} style={[styles.viewerButton, !hasPrevious && styles.dimmed]}>
                <MaterialCommunityIcons name="chevron-left" size={28} color={COLORS.white} />
              </Pressable>
              <View style={styles.flex}>
                <Text numberOfLines={2} style={styles.viewerTitle}>{post.title}</Text>
                <Text style={styles.viewerMeta}>{post.category} · {formatDate(post.createdAt)}</Text>
              </View>
              <Pressable accessibilityLabel="Next" disabled={!hasNext} onPress={() => step(1)} style={[styles.viewerButton, !hasNext && styles.dimmed]}>
                <MaterialCommunityIcons name="chevron-right" size={28} color={COLORS.white} />
              </Pressable>
            </View>

            {!!post.caption && (
              <ScrollView style={styles.viewerCaptionBox}>
                <Text style={styles.viewerCaption}>{post.caption}</Text>
              </ScrollView>
            )}

            {status.id === post._id && !!status.text && <Text style={styles.viewerMeta}>{status.text}</Text>}

            <View style={styles.viewerActions}>
              <ViewerButton icon="download" label={busy === "download" ? "Saving…" : "Download"} disabled={Boolean(busy)} onPress={() => void runAction("download")} />
              <ViewerButton icon="share-variant" label={busy === "share" ? "Preparing…" : "Share"} disabled={Boolean(busy)} onPress={() => void runAction("share")} />
              {canManage && <ViewerButton icon="pencil-outline" label="Edit" onPress={() => onEdit(post)} />}
              {canManage && <ViewerButton icon="trash-can-outline" label="Remove" onPress={() => onDelete(post)} />}
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

interface ZoomHandlers {
  onZoomChange: (zoomed: boolean) => void;
  onSwipe: (direction: number) => void;
  onTap: () => void;
}

// Pinch to zoom, drag to move, double-tap to zoom in or out, swipe to change photo.
function ZoomableImage({ uri, previewUri, width, height, onLoad, onError, ...handlers }: ZoomHandlers & {
  uri: string;
  previewUri: string;
  width: number;
  height: number;
  onLoad: () => void;
  onError: () => void;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const offsetX = useRef(new Animated.Value(0)).current;
  const offsetY = useRef(new Animated.Value(0)).current;
  const frame = useRef<ComponentRef<typeof View>>(null);
  const centre = useRef({ x: width / 2, y: height / 2 });
  const view = useRef({ scale: 1, x: 0, y: 0 });
  const start = useRef({ fingers: 0, distance: 1, x: 0, y: 0, view: { scale: 1, x: 0, y: 0 } });
  const moved = useRef(false);
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The responder is created once, so it reads the latest props from here.
  const latest = useRef({ width, height, ...handlers });
  latest.current = { width, height, ...handlers };

  useEffect(() => () => clearTimeout(tapTimer.current), []);

  const apply = (nextScale: number, x: number, y: number) => {
    const s = Math.min(MAX_ZOOM, Math.max(1, nextScale));
    const maxX = (latest.current.width * (s - 1)) / 2;
    const maxY = (latest.current.height * (s - 1)) / 2;
    view.current = { scale: s, x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
    scale.setValue(view.current.scale);
    offsetX.setValue(view.current.x);
    offsetY.setValue(view.current.y);
    latest.current.onZoomChange(s > 1.02);
  };

  const touchPoints = (event: GestureResponderEvent) => {
    const touches = event.nativeEvent.touches;
    const list = touches?.length ? Array.from(touches) : [event.nativeEvent];
    const [a, b = a] = list;
    return {
      fingers: Math.min(list.length, 2),
      distance: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) || 1,
      x: (a.pageX + b.pageX) / 2,
      y: (a.pageY + b.pageY) / 2,
    };
  };

  // Point relative to the middle of the frame stays under the fingers while zooming.
  const zoomAt = (nextScale: number, from: { x: number; y: number }, to: { x: number; y: number }, base: { scale: number; x: number; y: number }) => {
    const s = Math.min(MAX_ZOOM, Math.max(1, nextScale));
    const ratio = s / base.scale;
    apply(
      s,
      to.x - centre.current.x - (from.x - centre.current.x - base.x) * ratio,
      to.y - centre.current.y - (from.y - centre.current.y - base.y) * ratio,
    );
  };

  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      moved.current = false;
      start.current.fingers = 0;
      frame.current?.measureInWindow((x, y, w, h) => { centre.current = { x: x + w / 2, y: y + h / 2 }; });
    },
    onPanResponderMove: (event) => {
      const now = touchPoints(event);
      // A finger was added or lifted: start measuring again from here.
      if (now.fingers !== start.current.fingers) {
        start.current = { ...now, view: { ...view.current } };
        if (now.fingers === 2) moved.current = true;
        return;
      }
      const from = start.current;
      const dx = now.x - from.x;
      const dy = now.y - from.y;
      if (Math.hypot(dx, dy) > 8) moved.current = true;
      if (now.fingers === 2) {
        zoomAt((from.view.scale * now.distance) / from.distance, from, now, from.view);
      } else if (view.current.scale > 1.02) {
        apply(from.view.scale, from.view.x + dx, from.view.y + dy);
      }
    },
    onPanResponderRelease: (event, gesture) => {
      if (view.current.scale <= 1.05) {
        const wasZoomGesture = start.current.fingers === 2 || start.current.view.scale > 1.02;
        apply(1, 0, 0);
        if (!wasZoomGesture && Math.abs(gesture.dx) > 60 && Math.abs(gesture.dx) > Math.abs(gesture.dy)) {
          latest.current.onSwipe(gesture.dx < 0 ? 1 : -1);
          return;
        }
      }
      if (moved.current) return;
      const tapped = Date.now();
      clearTimeout(tapTimer.current);
      if (tapped - lastTap.current < 300) {
        lastTap.current = 0;
        const point = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
        if (view.current.scale > 1.02) apply(1, 0, 0);
        else zoomAt(2.5, point, point, view.current);
      } else {
        lastTap.current = tapped;
        tapTimer.current = setTimeout(() => latest.current.onTap(), 300);
      }
    },
  })).current;

  return (
    <View
      ref={frame}
      testID="zoom-frame"
      {...responder.panHandlers}
      style={[{ width, height, overflow: "hidden" }, Platform.OS === "web" && ({ touchAction: "none" } as unknown as ViewStyle)]}
    >
      <Animated.View
        pointerEvents="none"
        style={{ transform: [{ translateX: offsetX }, { translateY: offsetY }, { scale }] }}
      >
        {!!previewUri && previewUri !== uri && (
          <Image source={{ uri: previewUri }} resizeMode="contain" style={{ position: "absolute", width, height }} />
        )}
        <Image source={{ uri }} resizeMode="contain" onLoad={onLoad} onError={onError} style={{ width, height }} />
      </Animated.View>
    </View>
  );
}

function ViewerMedia({ post, width, height, ...handlers }: ZoomHandlers & { post: GalleryPost; width: number; height: number }) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [useOriginal, setUseOriginal] = useState(false);
  const video = post.resourceType === "video";
  const fail = () => { setLoading(false); setFailed(true); };
  const openFile = () => void Linking.openURL(post.url);
  const videoHeight = height - 32; // leaves room for the link underneath

  if (failed) {
    return (
      <View style={[styles.mediaMessage, { width, height }]}>
        <Text style={styles.viewerTitle}>⚠ This {video ? "video" : "photo"} could not load here.</Text>
        <Pressable accessibilityRole="button" onPress={openFile} style={styles.viewerAction}>
          <Text style={styles.primaryText}>Open in browser</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ width, height }}>
      {!video ? (
        <ZoomableImage
          uri={useOriginal ? post.url : displayUrl(post.url)}
          previewUri={loading ? thumbnailUrl(post.url) : ""}
          width={width}
          height={height}
          onLoad={() => setLoading(false)}
          onError={() => (!useOriginal && displayUrl(post.url) !== post.url ? setUseOriginal(true) : fail())}
          {...handlers}
        />
      ) : Platform.OS === "web" ? (
        createElement("video", {
          src: post.url,
          controls: true,
          autoPlay: true,
          playsInline: true,
          onLoadedData: () => setLoading(false),
          onError: fail,
          style: { width, height: videoHeight, objectFit: "contain" },
        })
      ) : (
        <WebView
          allowsFullscreenVideo
          allowsInlineMediaPlayback
          javaScriptEnabled
          mediaPlaybackRequiresUserAction={false}
          originWhitelist={["*"]}
          source={{ html: galleryVideoPlayer(post.url) }}
          onLoadEnd={() => setLoading(false)}
          onError={fail}
          containerStyle={{ flex: 0, width, height: videoHeight }}
          style={[styles.video, { width, height: videoHeight }]}
        />
      )}
      {loading && <ActivityIndicator size="large" color={COLORS.white} style={styles.mediaSpinner} />}
      {video && (
        <Pressable accessibilityRole="link" onPress={openFile} style={styles.openLink}>
          <Text style={styles.viewerMeta}>Not playing? Open video</Text>
        </Pressable>
      )}
    </View>
  );
}

function ViewerButton({ icon, label, disabled = false, onPress }: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.actionButton, disabled && styles.dimmed]}>
      <MaterialCommunityIcons name={icon} size={20} color={COLORS.white} />
      <Text numberOfLines={1} style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.chip, selected && styles.selected]}>
      <Text style={[styles.chipText, selected && styles.onDark]}>{label}</Text>
    </Pressable>
  );
}

function IconButton({ icon, label, selected = false, disabled = false, onPress }: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.iconButton, selected && styles.selected, disabled && styles.dimmed]}
    >
      <MaterialCommunityIcons name={icon} size={20} color={selected ? COLORS.white : COLORS.green} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.paper },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  fill: { width: "100%", height: "100%" },
  spacer: { flexGrow: 1 },
  dimmed: { opacity: 0.45 },
  onDark: { color: COLORS.white },
  selected: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  listContent: { flexGrow: 1, width: "100%", maxWidth: 1200, alignSelf: "center", padding: 16, paddingBottom: 30 },
  columnWrapper: { gap: GAP },
  header: { gap: 12, paddingBottom: 16 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  title: { color: COLORS.ink, fontSize: 28, fontWeight: "900" },
  hint: { color: COLORS.muted, fontSize: 12 },
  link: { color: COLORS.green, fontSize: 14, fontWeight: "800" },
  primaryButton: { minHeight: 44, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, borderRadius: 12, backgroundColor: COLORS.green },
  primaryText: { color: COLORS.white, fontSize: 14, fontWeight: "800" },
  message: { color: COLORS.ink, fontSize: 13, fontWeight: "700", backgroundColor: COLORS.greenSoft, borderWidth: 1, borderColor: COLORS.green, borderRadius: 12, padding: 12 },
  messageRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  messageText: { color: COLORS.ink, fontSize: 13, fontWeight: "700" },
  searchBox: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  searchInput: { flex: 1, minWidth: 0, color: COLORS.ink, fontSize: 15, paddingVertical: 8 },
  chipScroll: { gap: 8, paddingRight: 8 },
  chip: { minHeight: 38, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  chipText: { color: COLORS.ink, fontSize: 13, fontWeight: "700" },
  iconButton: { width: 38, height: 38, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center" },
  card: { marginBottom: GAP, borderRadius: 16, overflow: "hidden", backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border },
  cardAdminActions: { position: "absolute", top: 8, right: 8, flexDirection: "row", gap: 6 },
  cardAdminButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: "#FFFFFF88", backgroundColor: "#031B0DCC" },
  cardDeleteButton: { backgroundColor: "#8B1E1EED" },
  media: { width: "100%", backgroundColor: COLORS.greenSoft, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  play: { position: "absolute", width: 48, height: 48, borderRadius: 24, backgroundColor: "#166534D9", borderWidth: 2, borderColor: COLORS.white, alignItems: "center", justifyContent: "center" },
  cardCopy: { padding: 10, gap: 2 },
  cardTitle: { color: COLORS.ink, fontSize: 14, fontWeight: "800" },
  caption: { color: COLORS.ink, fontSize: 13, lineHeight: 19, marginTop: 4 },
  empty: { alignItems: "center", gap: 10, paddingVertical: 50 },
  emptyText: { color: COLORS.muted, fontSize: 14, textAlign: "center" },
  viewer: { flex: 1, backgroundColor: COLORS.dark },
  viewerBar: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingTop: Platform.OS === "web" ? 12 : 44, paddingBottom: 8, backgroundColor: "#031B0DB3" },
  viewerCount: { color: COLORS.light, fontSize: 13, fontWeight: "800" },
  viewerButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF1F" },
  stage: { flex: 1, alignItems: "center", justifyContent: "center" },
  viewerPanel: { position: "absolute", left: 0, right: 0, bottom: 0, gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 24, backgroundColor: "#031B0DB3" },
  video: { backgroundColor: COLORS.dark },
  mediaMessage: { alignItems: "center", justifyContent: "center", gap: 14, paddingHorizontal: 20 },
  mediaSpinner: { position: "absolute", alignSelf: "center", top: "45%" },
  openLink: { alignSelf: "center", height: 32, justifyContent: "center" },
  viewerNav: { flexDirection: "row", alignItems: "center", gap: 10, width: "100%", maxWidth: 850, alignSelf: "center" },
  viewerTitle: { color: COLORS.white, fontSize: 18, fontWeight: "900", textAlign: "center" },
  viewerMeta: { color: COLORS.light, fontSize: 12, textAlign: "center", marginTop: 3 },
  viewerCaptionBox: { flexGrow: 0, maxHeight: 60 },
  viewerCaption: { color: COLORS.white, fontSize: 14, lineHeight: 20, textAlign: "center" },
  viewerActions: { flexDirection: "row", justifyContent: "center", gap: 8 },
  actionButton: { flex: 1, maxWidth: 130, minHeight: 52, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: 10, borderWidth: 1, borderColor: COLORS.light },
  actionText: { color: COLORS.white, fontSize: 12, fontWeight: "800" },
  viewerAction: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 18, borderRadius: 10, borderWidth: 1, borderColor: COLORS.light },
  editorRoot: { flex: 1, justifyContent: "flex-end" },
  scrim: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "#031B0DAA" },
  sheet: { maxHeight: "92%", width: "100%", maxWidth: 640, alignSelf: "center", padding: 16, paddingBottom: Platform.OS === "ios" ? 30 : 16, gap: 12, backgroundColor: COLORS.white, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  sheetTitle: { color: COLORS.ink, fontSize: 19, fontWeight: "900" },
  fields: { gap: 8, paddingBottom: 6 },
  preview: { width: 84, height: 84, borderRadius: 12, overflow: "hidden", backgroundColor: COLORS.greenSoft, alignItems: "center", justifyContent: "center" },
  previewRemove: { position: "absolute", top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: COLORS.ink, alignItems: "center", justifyContent: "center" },
  addTile: { borderWidth: 2, borderStyle: "dashed", borderColor: COLORS.green },
  addTileText: { color: COLORS.green, fontSize: 11, fontWeight: "800" },
  label: { color: COLORS.ink, fontSize: 13, fontWeight: "800", marginTop: 6 },
  field: { minHeight: 46, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: COLORS.ink },
  captionField: { minHeight: 80, maxHeight: 130 },
  progressBlock: { gap: 6 },
  track: { height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: COLORS.greenSoft },
  progress: { height: "100%", backgroundColor: COLORS.green },
  publish: { minHeight: 50 },
});