import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { WebView } from "react-native-webview";
import * as ImagePicker from "expo-image-picker";
import { apiDelete, apiGet, apiPost, apiPut, getApiAuthToken } from "../api";
import { galleryVideoThumbnail, uploadGalleryMedia } from "../galleryMedia";
import type { User } from "../types";
import { COLORS, EmptyState, ErrorBanner, Loading } from "./PortalUi";

const CATEGORIES = [
  "Campus life",
  "Classroom",
  "Events",
  "Achievements",
  "Sports",
  "Community",
] as const;
type GalleryCategory = (typeof CATEGORIES)[number];
type MediaFilter = "all" | "image" | "video";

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
}

interface EditorValues {
  title: string;
  caption: string;
  category: GalleryCategory;
  assets: ImagePicker.ImagePickerAsset[];
}

const initialEditor = (): EditorValues => ({
  title: "",
  caption: "",
  category: "Campus life",
  assets: [],
});

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently shared";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatHtmlAttribute(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function galleryVideoPlayer(url: string) {
  const safeUrl = formatHtmlAttribute(url);
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:#050607}body{display:grid;place-items:center}video{width:100%;height:100%;object-fit:contain;background:#050607}</style></head><body><video src="${safeUrl}" controls autoplay playsinline></video></body></html>`;
}

export function GalleryScreen({ user }: { user: User }) {
  const { width } = useWindowDimensions();
  const [posts, setPosts] = useState<GalleryPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("all");
  const [activeCategory, setActiveCategory] = useState<GalleryCategory | "All">("All");
  const [selectedPost, setSelectedPost] = useState<GalleryPost | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingPost, setEditingPost] = useState<GalleryPost | null>(null);
  const [editor, setEditor] = useState<EditorValues>(initialEditor);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPosition, setUploadPosition] = useState(0);
  const [hasGalleryToken, setHasGalleryToken] = useState(false);

  const isAdmin = user.role === "admin" || user.role === "super_admin";
  const columns = width >= 1100 ? 4 : width >= 750 ? 3 : 2;
  const cardWidth = (width - 32 - (columns - 1) * 12) / columns;

  const loadGallery = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const response = await apiGet<GalleryPost[]>("/gallery");
      setPosts(Array.isArray(response) ? response : []);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : "Could not load the MANFESS gallery.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  useEffect(() => {
    getApiAuthToken()
      .then((token) => setHasGalleryToken(Boolean(token)))
      .catch((tokenError: unknown) => {
        console.error("Unable to read the gallery administrator session:", tokenError);
      });
  }, []);

  const visiblePosts = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return posts.filter((post) => {
      const matchesMedia = mediaFilter === "all" || post.resourceType === mediaFilter;
      const matchesCategory = activeCategory === "All" || post.category === activeCategory;
      const matchesSearch =
        !normalizedSearch ||
        `${post.title} ${post.caption} ${post.category}`.toLowerCase().includes(normalizedSearch);
      return matchesMedia && matchesCategory && matchesSearch;
    });
  }, [posts, mediaFilter, activeCategory, search]);

  const featuredPhoto = posts.find((post) => post.resourceType === "image");
  const photoCount = posts.filter((post) => post.resourceType === "image").length;
  const videoCount = posts.length - photoCount;

  const openNewPost = () => {
    setEditingPost(null);
    setEditor(initialEditor());
    setEditorVisible(true);
  };

  const openEditPost = (post: GalleryPost) => {
    setEditingPost(post);
    setEditor({
      title: post.title,
      caption: post.caption,
      category: post.category,
      assets: [],
    });
    setEditorVisible(true);
  };

  const chooseMedia = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsMultipleSelection: !editingPost,
        selectionLimit: 20,
        allowsEditing: false,
        quality: 0.85,
      });
      if (result.canceled) return;
      if (!result.assets.length) throw new Error("No photo or video was selected.");
      for (const asset of result.assets) {
        const isVideo = asset.type === "video" || asset.mimeType?.startsWith("video/");
        const sizeLimit = isVideo ? 100 * 1024 * 1024 : 20 * 1024 * 1024;
        if (asset.fileSize != null && asset.fileSize > sizeLimit) {
          throw new Error(
            isVideo
              ? "Each video must be smaller than 100 MB."
              : "Each photo must be smaller than 20 MB.",
          );
        }
      }
      setEditor((current) => ({ ...current, assets: result.assets }));
    } catch (pickerError) {
      Alert.alert(
        "Could not choose media",
        pickerError instanceof Error ? pickerError.message : "Choose another file and try again.",
      );
    }
  };

  const savePost = async () => {
    if (!editor.title.trim()) {
      Alert.alert("Add a title", "Give this school moment a short title.");
      return;
    }
    if (!editingPost && !editor.assets.length) {
      Alert.alert("Choose a photo or video", "Add media before publishing your gallery post.");
      return;
    }
    const currentToken = await getApiAuthToken().catch((tokenError: unknown) => {
      console.error("Unable to read the gallery administrator session:", tokenError);
      return null;
    });
    if (!currentToken) {
      Alert.alert(
        "Administrator session needed",
        "Sign out and back in to refresh your administrator session. If posting is still unavailable, ask the server administrator to deploy the latest gallery update.",
      );
      return;
    }
    setHasGalleryToken(true);

    setSaving(true);
    let createdPosts: GalleryPost[] = [];
    try {
      if (editingPost) {
        const asset = editor.assets[0];
        let uploadedMedia;
        if (asset) {
          setUploading(true);
          uploadedMedia = await uploadGalleryMedia(asset);
        }
        const postData = {
          title: editor.title.trim(),
          caption: editor.caption.trim(),
          category: editor.category,
          ...(uploadedMedia ?? {}),
        };
        const updated = await apiPut<GalleryPost>(`/gallery/${editingPost._id}`, postData);
        setPosts((current) => current.map((post) => (post._id === updated._id ? updated : post)));
        Alert.alert("Updated", "The MANFESS gallery post has been updated.");
      } else {
        const total = editor.assets.length;
        for (let index = 0; index < total; index += 1) {
          const asset = editor.assets[index];
          setUploadPosition(index + 1);
          setUploading(true);
          const uploadedMedia = await uploadGalleryMedia(asset);
          const suffix = ` · ${index + 1}`;
          const title =
            total > 1
              ? `${editor.title.trim().slice(0, 100 - suffix.length)}${suffix}`
              : editor.title.trim();
          const created = await apiPost<GalleryPost>("/gallery", {
            title,
            caption: editor.caption.trim(),
            category: editor.category,
            ...uploadedMedia,
          });
          createdPosts = [...createdPosts, created];
        }
        setPosts((current) => [...createdPosts, ...current]);
        Alert.alert(
          "Shared",
          createdPosts.length > 1
            ? `${createdPosts.length} moments are now in the MANFESS gallery.`
            : "Your moment is now in the MANFESS gallery.",
        );
      }
      setEditorVisible(false);
      setEditingPost(null);
      setEditor(initialEditor());
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : "Please try again.";
      if (createdPosts.length) {
        setPosts((current) => [...createdPosts, ...current]);
        setEditor((current) => ({ ...current, assets: current.assets.slice(createdPosts.length) }));
        Alert.alert(
          "Some moments were shared",
          `${createdPosts.length} of ${editor.assets.length} posts were saved before this error: ${message}`,
        );
      } else {
        Alert.alert("Could not save gallery post", message);
      }
    } finally {
      setSaving(false);
      setUploading(false);
      setUploadPosition(0);
    }
  };

  const deletePost = (post: GalleryPost) => {
    Alert.alert(
      "Remove gallery post?",
      `"${post.title}" will no longer appear in the MANFESS gallery.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                await apiDelete(`/gallery/${post._id}`);
                setPosts((current) => current.filter((item) => item._id !== post._id));
                if (selectedPost?._id === post._id) setSelectedPost(null);
              } catch (deleteError) {
                Alert.alert(
                  "Could not remove post",
                  deleteError instanceof Error ? deleteError.message : "Please try again.",
                );
              }
            })();
          },
        },
      ],
    );
  };

  const header = (
    <View style={styles.contentHeader}>
      <View style={styles.hero}>
        {featuredPhoto && (
          <ImageBackground
            source={{ uri: featuredPhoto.url }}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
            imageStyle={styles.heroImage}
          />
        )}
        <View style={styles.heroShade} />
        <View style={styles.heroGlow} />
        <View style={styles.heroCopy}>
          <View style={styles.heroEyebrow}>
            <MaterialCommunityIcons name="creation" size={14} color="#F7D98B" />
            <Text style={styles.heroEyebrowText}>LIFE AT MANFESS</Text>
          </View>
          <Text style={styles.heroTitle}>Our moments.{"\n"}Our MANFESS story.</Text>
          <Text style={styles.heroSubtitle}>
            Learning, laughter, new friendships, and the little moments that make our school a
            community.
          </Text>
          <View style={styles.heroStats}>
            <HeroStat icon="image-multiple-outline" value={posts.length} label="Moments" />
            <HeroStat icon="camera-outline" value={photoCount} label="Photos" />
            <HeroStat icon="movie-open-outline" value={videoCount} label="Videos" />
          </View>
        </View>
      </View>

      <View style={styles.sectionHeading}>
        <View style={styles.sectionCopy}>
          <Text style={styles.eyebrow}>THE SCHOOL, IN LIVING COLOUR</Text>
          <Text style={styles.sectionTitle}>A gallery worth lingering in</Text>
          <Text style={styles.sectionSubtitle}>Explore moments from across our school.</Text>
        </View>
        {isAdmin && (
          <Pressable
            accessibilityRole="button"
            onPress={openNewPost}
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
          >
            <MaterialCommunityIcons name="plus" size={19} color={COLORS.white} />
            <Text style={styles.addButtonText}>Share a moment</Text>
          </Pressable>
        )}
      </View>

      {isAdmin && !hasGalleryToken && (
        <View style={styles.authNotice}>
          <MaterialCommunityIcons name="shield-alert-outline" size={19} color="#956314" />
          <Text style={styles.authNoticeText}>
            Sign out and back in to refresh your administrator session before posting.
          </Text>
        </View>
      )}

      <View style={styles.filtersCard}>
        <View style={styles.filterRow}>
          <FilterChip
            label="Everything"
            icon="creation"
            selected={mediaFilter === "all"}
            onPress={() => setMediaFilter("all")}
          />
          <FilterChip
            label="Photos"
            icon="camera-outline"
            selected={mediaFilter === "image"}
            onPress={() => setMediaFilter("image")}
          />
          <FilterChip
            label="Videos"
            icon="movie-open-outline"
            selected={mediaFilter === "video"}
            onPress={() => setMediaFilter("video")}
          />
        </View>
        <View style={styles.searchBox}>
          <MaterialCommunityIcons name="magnify" size={19} color="#898B84" />
          <TextInput
            accessibilityLabel="Search gallery"
            onChangeText={setSearch}
            placeholder="Find a moment..."
            placeholderTextColor="#989991"
            returnKeyType="search"
            style={styles.searchInput}
            value={search}
          />
          {!!search && (
            <Pressable onPress={() => setSearch("")} accessibilityLabel="Clear search">
              <MaterialCommunityIcons name="close-circle" size={18} color="#898B84" />
            </Pressable>
          )}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRow}
        >
          {(["All", ...CATEGORIES] as const).map((category) => (
            <Pressable
              key={category}
              onPress={() => setActiveCategory(category)}
              style={[
                styles.categoryChip,
                activeCategory === category && styles.categoryChipSelected,
              ]}
            >
              <Text
                style={[
                  styles.categoryText,
                  activeCategory === category && styles.categoryTextSelected,
                ]}
              >
                {category}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      {loading ? (
        <View style={styles.loadingState}>
          <Loading label="Bringing the MANFESS moments to life…" />
        </View>
      ) : error ? (
        <View style={styles.errorState}>
          <ErrorBanner message={error} onRetry={() => void loadGallery()} />
        </View>
      ) : (
        <FlatList
          key={`gallery-${columns}`}
          data={visiblePosts}
          keyExtractor={(item) => item._id}
          numColumns={columns}
          columnWrapperStyle={styles.columnWrapper}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <EmptyState
                label={
                  posts.length
                    ? "No moments match those filters. Try another search or category."
                    : isAdmin
                      ? "The next great memory starts here. Share a school moment to start the MANFESS gallery."
                      : "Photos and videos from our school community will appear here."
                }
              />
              {!posts.length && isAdmin && (
                <Pressable onPress={openNewPost} style={styles.emptyAdd}>
                  <MaterialCommunityIcons name="plus" size={17} color={COLORS.white} />
                  <Text style={styles.addButtonText}>Share the first moment</Text>
                </Pressable>
              )}
            </View>
          }
          renderItem={({ item }) => (
            <GalleryCard
              post={item}
              width={cardWidth}
              canManage={isAdmin}
              onOpen={() => setSelectedPost(item)}
              onEdit={() => openEditPost(item)}
              onDelete={() => deletePost(item)}
            />
          )}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadGallery(true)}
              tintColor={COLORS.green}
              colors={[COLORS.green]}
            />
          }
          showsVerticalScrollIndicator={false}
        />
      )}

      <Modal
        animationType="fade"
        onRequestClose={() => setSelectedPost(null)}
        statusBarTranslucent
        transparent
        visible={Boolean(selectedPost)}
      >
        <View style={styles.viewerRoot}>
          <Pressable
            accessibilityLabel="Close media viewer"
            onPress={() => setSelectedPost(null)}
            style={styles.viewerClose}
          >
            <MaterialCommunityIcons name="close" size={23} color={COLORS.white} />
          </Pressable>
          {selectedPost && (
            <View style={styles.viewerContent}>
              {selectedPost.resourceType === "video" ? (
                Platform.OS === "web" ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void Linking.openURL(selectedPost.url)}
                    style={styles.webVideoNotice}
                  >
                    <MaterialCommunityIcons
                      name="play-circle-outline"
                      size={56}
                      color={COLORS.white}
                    />
                    <Text style={styles.webVideoText}>Open video</Text>
                  </Pressable>
                ) : (
                  <WebView
                    allowsInlineMediaPlayback
                    javaScriptEnabled
                    mediaPlaybackRequiresUserAction={false}
                    originWhitelist={["*"]}
                    source={{ html: galleryVideoPlayer(selectedPost.url) }}
                    style={styles.videoPlayer}
                  />
                )
              ) : (
                <Image
                  source={{ uri: selectedPost.url }}
                  resizeMode="contain"
                  style={styles.viewerImage}
                />
              )}
              <Text style={styles.viewerCategory}>
                {selectedPost.category.toUpperCase()} · {formatDate(selectedPost.createdAt)}
              </Text>
              <Text style={styles.viewerTitle}>{selectedPost.title}</Text>
              {!!selectedPost.caption && (
                <Text style={styles.viewerCaption}>{selectedPost.caption}</Text>
              )}
              {isAdmin && (
                <View style={styles.viewerActions}>
                  <Pressable
                    onPress={() => {
                      setSelectedPost(null);
                      openEditPost(selectedPost);
                    }}
                    style={styles.viewerAction}
                  >
                    <MaterialCommunityIcons name="pencil-outline" size={17} color={COLORS.white} />
                    <Text style={styles.viewerActionText}>Edit post</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => deletePost(selectedPost)}
                    style={[styles.viewerAction, styles.viewerDelete]}
                  >
                    <MaterialCommunityIcons name="trash-can-outline" size={17} color="#FFD5D1" />
                    <Text style={[styles.viewerActionText, { color: "#FFD5D1" }]}>Remove</Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}
        </View>
      </Modal>

      <Modal
        animationType="slide"
        onRequestClose={() => {
          if (!saving) setEditorVisible(false);
        }}
        statusBarTranslucent
        transparent
        visible={editorVisible}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.editorRoot}
        >
          <Pressable
            accessibilityLabel="Close editor"
            onPress={() => {
              if (!saving) setEditorVisible(false);
            }}
            style={styles.editorScrim}
          />
          <View style={styles.editorSheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.editorHeading}>
              <View style={styles.editorHeadingCopy}>
                <Text style={styles.editorEyebrow}>CURATE A MOMENT</Text>
                <Text style={styles.editorTitle}>
                  {editingPost ? "Edit gallery post" : "Share a school moment"}
                </Text>
                <Text style={styles.editorSubtitle}>
                  Make the memory feel as special as it was.
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Close editor"
                disabled={saving}
                onPress={() => setEditorVisible(false)}
                style={styles.closeEditorButton}
              >
                <MaterialCommunityIcons name="close" size={20} color="#555650" />
              </Pressable>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.editorFields}
            >
              <Text style={styles.fieldLabel}>A short, memorable title</Text>
              <TextInput
                maxLength={100}
                onChangeText={(title) => setEditor((current) => ({ ...current, title }))}
                placeholder="e.g. A brilliant day on campus"
                placeholderTextColor="#999A93"
                style={styles.textField}
                value={editor.title}
              />

              <View style={styles.captionLabelRow}>
                <Text style={styles.fieldLabel}>Tell us a little more</Text>
                <Text style={styles.optionalText}>OPTIONAL</Text>
              </View>
              <TextInput
                maxLength={600}
                multiline
                onChangeText={(caption) => setEditor((current) => ({ ...current, caption }))}
                placeholder="Add the story behind this photo or video..."
                placeholderTextColor="#999A93"
                style={[styles.textField, styles.captionField]}
                textAlignVertical="top"
                value={editor.caption}
              />
              <Text style={styles.characterCount}>{editor.caption.length}/600</Text>

              <Text style={styles.fieldLabel}>Choose a collection</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.editorCategories}
              >
                {CATEGORIES.map((category) => {
                  const selected = category === editor.category;
                  return (
                    <Pressable
                      key={category}
                      onPress={() => setEditor((current) => ({ ...current, category }))}
                      style={[styles.editorCategory, selected && styles.editorCategorySelected]}
                    >
                      <Text
                        style={[
                          styles.editorCategoryText,
                          selected && styles.editorCategoryTextSelected,
                        ]}
                      >
                        {category}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Pressable onPress={() => void chooseMedia()} style={styles.mediaPicker}>
                {editor.assets[0]?.type === "image" ? (
                  <Image
                    source={{ uri: editor.assets[0].uri }}
                    style={styles.selectedMediaPreview}
                  />
                ) : null}
                <View style={styles.mediaPickerIcon}>
                  <MaterialCommunityIcons
                    name={
                      editor.assets[0]?.type === "video"
                        ? "movie-edit-outline"
                        : "cloud-upload-outline"
                    }
                    size={23}
                    color={COLORS.green}
                  />
                </View>
                <View style={styles.mediaPickerCopy}>
                  <Text numberOfLines={1} style={styles.mediaPickerTitle}>
                    {editor.assets.length > 1
                      ? `${editor.assets.length} photos and videos selected`
                      : editor.assets[0]?.fileName ||
                        (editingPost
                          ? "Replace photo or video (optional)"
                          : "Choose a photo or video")}
                  </Text>
                  <Text style={styles.mediaPickerHint}>
                    {editor.assets.length
                      ? editor.assets.length > 1
                        ? "Each item will appear as its own gallery moment."
                        : `${editor.assets[0].type === "video" ? "VIDEO" : "PHOTO"}${editor.assets[0].fileSize ? ` · ${(editor.assets[0].fileSize / (1024 * 1024)).toFixed(1)} MB` : ""}`
                      : editingPost
                        ? "Leave empty to keep the current media."
                        : "Photos up to 20 MB · videos up to 100 MB"}
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={21} color="#9A9B95" />
              </Pressable>
              {uploading && (
                <View style={styles.uploadingNotice}>
                  <ActivityIndicator color={COLORS.green} size="small" />
                  <Text style={styles.uploadingText}>
                    {editor.assets.length > 1 && !editingPost
                      ? `Uploading item ${uploadPosition} of ${editor.assets.length}…`
                      : "Uploading securely to the MANFESS gallery…"}
                  </Text>
                </View>
              )}
            </ScrollView>
            <View style={styles.editorButtons}>
              <Pressable
                disabled={saving}
                onPress={() => setEditorVisible(false)}
                style={[styles.cancelButton, saving && styles.disabledButton]}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={saving}
                onPress={() => void savePost()}
                style={[styles.publishButton, saving && styles.disabledButton]}
              >
                {saving ? (
                  <ActivityIndicator color={COLORS.white} size="small" />
                ) : (
                  <MaterialCommunityIcons
                    name={editingPost ? "check" : "plus"}
                    size={18}
                    color={COLORS.white}
                  />
                )}
                <Text style={styles.publishText}>
                  {saving
                    ? uploading
                      ? "Uploading…"
                      : "Saving…"
                    : editingPost
                      ? "Save changes"
                      : "Publish to gallery"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function HeroStat({
  icon,
  value,
  label,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  value: number;
  label: string;
}) {
  return (
    <View style={styles.heroStat}>
      <MaterialCommunityIcons name={icon} size={16} color="#F7D98B" />
      <View>
        <Text style={styles.heroStatValue}>{value}</Text>
        <Text style={styles.heroStatLabel}>{label}</Text>
      </View>
    </View>
  );
}

function FilterChip({
  label,
  icon,
  selected,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.filterChip, selected && styles.filterChipSelected]}
    >
      <MaterialCommunityIcons name={icon} size={14} color={selected ? COLORS.white : "#666861"} />
      <Text style={[styles.filterChipText, selected && styles.filterChipTextSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

function GalleryCard({
  post,
  width,
  canManage,
  onOpen,
  onEdit,
  onDelete,
}: {
  post: GalleryPost;
  width: number;
  canManage: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const mediaUri = post.resourceType === "video" ? galleryVideoThumbnail(post.url) : post.url;
  return (
    <View style={[styles.card, { width }]}>
      <Pressable
        accessibilityLabel={`View ${post.resourceType === "video" ? "video" : "photo"}: ${post.title}`}
        accessibilityRole="button"
        onPress={onOpen}
        style={styles.cardMedia}
      >
        <Image source={{ uri: mediaUri }} resizeMode="cover" style={styles.cardImage} />
        <View style={styles.cardImageShade} />
        {post.resourceType === "video" && (
          <View style={styles.playButton}>
            <MaterialCommunityIcons name="play" size={24} color={COLORS.white} />
          </View>
        )}
        <View style={styles.categoryBadge}>
          <Text numberOfLines={1} style={styles.categoryBadgeText}>
            {post.category.toUpperCase()}
          </Text>
        </View>
      </Pressable>
      <View style={styles.cardCopy}>
        <View style={styles.cardDate}>
          <MaterialCommunityIcons name="clock-outline" size={13} color="#979990" />
          <Text style={styles.cardDateText}>{formatDate(post.createdAt)}</Text>
        </View>
        <Text numberOfLines={2} style={styles.cardTitle}>
          {post.title}
        </Text>
        {!!post.caption && (
          <Text numberOfLines={3} style={styles.cardCaption}>
            {post.caption}
          </Text>
        )}
        <View style={styles.cardBottom}>
          <Pressable onPress={onOpen} style={styles.viewMoment}>
            <Text style={styles.viewMomentText}>Take a closer look</Text>
            <MaterialCommunityIcons name="arrow-right" size={14} color={COLORS.green} />
          </Pressable>
          {canManage && (
            <View style={styles.cardAdminActions}>
              <Pressable
                accessibilityLabel={`Edit ${post.title}`}
                onPress={onEdit}
                style={styles.cardAction}
              >
                <MaterialCommunityIcons name="pencil-outline" size={16} color="#5F625A" />
              </Pressable>
              <Pressable
                accessibilityLabel={`Remove ${post.title}`}
                onPress={onDelete}
                style={styles.cardAction}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={16} color="#AE3730" />
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.paper },
  listContent: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 26 },
  contentHeader: { paddingTop: 14, paddingBottom: 18 },
  hero: {
    minHeight: 300,
    borderRadius: 24,
    overflow: "hidden",
    backgroundColor: "#111A22",
    justifyContent: "flex-end",
    padding: 22,
  },
  heroImage: { opacity: 0.32 },
  heroShade: { ...StyleSheet.absoluteFill, backgroundColor: "#071019A8" },
  heroGlow: {
    position: "absolute",
    width: 210,
    height: 210,
    borderRadius: 105,
    borderWidth: 32,
    borderColor: "#0F7A3530",
    right: -94,
    top: -88,
  },
  heroCopy: { gap: 12 },
  heroEyebrow: { flexDirection: "row", alignItems: "center", gap: 7 },
  heroEyebrowText: { color: "#FFFFFFB5", fontSize: 9, fontWeight: "900", letterSpacing: 1.7 },
  heroTitle: {
    color: COLORS.white,
    fontSize: 32,
    fontWeight: "900",
    letterSpacing: -0.7,
    lineHeight: 37,
  },
  heroSubtitle: { maxWidth: 450, color: "#FFFFFFB8", fontSize: 12, lineHeight: 19 },
  heroStats: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 3 },
  heroStat: {
    minWidth: 86,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "#FFFFFF22",
    backgroundColor: "#FFFFFF16",
  },
  heroStatValue: { color: COLORS.white, fontSize: 14, fontWeight: "900" },
  heroStatLabel: { color: "#FFFFFF9B", fontSize: 8, fontWeight: "600" },
  sectionHeading: {
    marginTop: 24,
    marginBottom: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  sectionCopy: { flex: 1, minWidth: 0 },
  eyebrow: { color: COLORS.green, fontSize: 8, fontWeight: "900", letterSpacing: 1.15 },
  sectionTitle: {
    marginTop: 4,
    color: COLORS.ink,
    fontSize: 21,
    lineHeight: 27,
    fontWeight: "900",
    letterSpacing: -0.4,
  },
  sectionSubtitle: { marginTop: 4, color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  addButton: {
    minHeight: 43,
    paddingHorizontal: 11,
    borderRadius: 12,
    backgroundColor: COLORS.ink,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  addButtonText: { color: COLORS.white, fontSize: 10, fontWeight: "800" },
  authNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    marginBottom: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#F0D99E",
    backgroundColor: "#FFF8E8",
    borderRadius: 13,
  },
  authNoticeText: { flex: 1, color: "#765817", fontSize: 11, lineHeight: 16 },
  filtersCard: {
    padding: 12,
    borderRadius: 17,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  filterRow: { flexDirection: "row", gap: 7 },
  filterChip: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: "#F3F3F0",
  },
  filterChipSelected: { backgroundColor: COLORS.ink },
  filterChipText: { color: "#666861", fontSize: 10, fontWeight: "800" },
  filterChipTextSelected: { color: COLORS.white },
  searchBox: {
    minHeight: 41,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderWidth: 1,
    borderColor: "#E6E7E1",
    borderRadius: 11,
    backgroundColor: "#FAFAF8",
  },
  searchInput: { flex: 1, minWidth: 0, color: COLORS.ink, fontSize: 12, paddingVertical: 8 },
  categoryRow: { gap: 7, paddingRight: 5 },
  categoryChip: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: "#F5F5F2",
    borderWidth: 1,
    borderColor: "#ECEDE8",
  },
  categoryChipSelected: { backgroundColor: COLORS.greenSoft, borderColor: "#C6E3CF" },
  categoryText: { color: "#6A6C65", fontSize: 9, fontWeight: "700" },
  categoryTextSelected: { color: COLORS.green },
  columnWrapper: { justifyContent: "flex-start", gap: 12, marginBottom: 12 },
  card: {
    overflow: "hidden",
    borderRadius: 17,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: "#161810",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  cardMedia: {
    height: 184,
    overflow: "hidden",
    backgroundColor: "#EDEEEA",
    justifyContent: "center",
    alignItems: "center",
  },
  cardImage: { ...StyleSheet.absoluteFill, width: undefined, height: undefined },
  cardImageShade: { ...StyleSheet.absoluteFill, backgroundColor: "#00000012" },
  playButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#FFFFFF80",
    backgroundColor: "#00000050",
    alignItems: "center",
    justifyContent: "center",
  },
  categoryBadge: {
    position: "absolute",
    left: 9,
    bottom: 9,
    maxWidth: "85%",
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#10141BB8",
  },
  categoryBadgeText: { color: COLORS.white, fontSize: 7, fontWeight: "900", letterSpacing: 0.7 },
  cardCopy: { padding: 11 },
  cardDate: { flexDirection: "row", alignItems: "center", gap: 4 },
  cardDateText: { color: "#92948D", fontSize: 8, fontWeight: "700" },
  cardTitle: { marginTop: 6, color: "#181916", fontSize: 13, lineHeight: 18, fontWeight: "900" },
  cardCaption: { marginTop: 5, color: "#696B64", fontSize: 10, lineHeight: 15 },
  cardBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 9,
  },
  viewMoment: { flexDirection: "row", alignItems: "center", gap: 3 },
  viewMomentText: { color: COLORS.green, fontSize: 9, fontWeight: "800" },
  cardAdminActions: { flexDirection: "row", gap: 3 },
  cardAction: {
    width: 29,
    height: 29,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F5F5F1",
  },
  loadingState: { flex: 1, justifyContent: "center" },
  errorState: { padding: 16, paddingTop: 30 },
  emptyWrap: { flex: 1, minHeight: 200, alignItems: "center", justifyContent: "center" },
  emptyAdd: {
    marginTop: 12,
    minHeight: 42,
    paddingHorizontal: 13,
    borderRadius: 11,
    backgroundColor: COLORS.ink,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  viewerRoot: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 18,
    backgroundColor: "#05070CF2",
  },
  viewerClose: {
    position: "absolute",
    zIndex: 2,
    top: 22,
    right: 18,
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF1C",
  },
  viewerContent: {
    flex: 1,
    width: "100%",
    maxWidth: 850,
    alignItems: "center",
    justifyContent: "center",
  },
  viewerImage: { width: "100%", height: "65%", minHeight: 250, maxHeight: 650 },
  videoPlayer: { width: "100%", height: 300, maxHeight: "65%", backgroundColor: "#050607" },
  webVideoNotice: {
    width: "100%",
    minHeight: 260,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    backgroundColor: "#161A20",
  },
  webVideoText: { marginTop: 9, color: COLORS.white, fontWeight: "800", fontSize: 13 },
  viewerCategory: {
    marginTop: 14,
    color: "#FFFFFF86",
    fontSize: 8,
    letterSpacing: 1.3,
    fontWeight: "900",
    textAlign: "center",
  },
  viewerTitle: {
    marginTop: 6,
    color: COLORS.white,
    fontSize: 21,
    fontWeight: "900",
    textAlign: "center",
  },
  viewerCaption: {
    marginTop: 6,
    maxWidth: 560,
    color: "#FFFFFFB3",
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
  },
  viewerActions: { flexDirection: "row", gap: 8, marginTop: 13 },
  viewerAction: {
    minHeight: 37,
    paddingHorizontal: 12,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#FFFFFF22",
  },
  viewerDelete: { backgroundColor: "#7E252A66" },
  viewerActionText: { color: COLORS.white, fontSize: 10, fontWeight: "800" },
  editorRoot: { flex: 1, justifyContent: "flex-end" },
  editorScrim: { ...StyleSheet.absoluteFill, backgroundColor: "#00000099" },
  editorSheet: {
    maxHeight: "94%",
    paddingHorizontal: 17,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 28 : 17,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: COLORS.white,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#D9DAD4",
    marginBottom: 14,
  },
  editorHeading: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  editorHeadingCopy: { flex: 1 },
  editorEyebrow: { color: COLORS.green, fontSize: 8, fontWeight: "900", letterSpacing: 1.3 },
  editorTitle: { marginTop: 4, color: COLORS.ink, fontSize: 20, fontWeight: "900" },
  editorSubtitle: { marginTop: 3, color: COLORS.muted, fontSize: 10, lineHeight: 16 },
  closeEditorButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F1F1ED",
  },
  editorFields: { paddingTop: 17, paddingBottom: 8 },
  fieldLabel: { marginBottom: 7, color: "#44463F", fontSize: 10, fontWeight: "800" },
  textField: {
    minHeight: 45,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    color: COLORS.ink,
    backgroundColor: COLORS.white,
    fontSize: 12,
    marginBottom: 13,
  },
  captionLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  optionalText: {
    marginBottom: 7,
    color: "#A0A199",
    fontSize: 7,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  captionField: { minHeight: 74, maxHeight: 130 },
  characterCount: {
    marginTop: -9,
    marginBottom: 13,
    textAlign: "right",
    color: "#9A9C94",
    fontSize: 8,
  },
  editorCategories: { gap: 7, paddingBottom: 15 },
  editorCategory: {
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#FAFAF8",
  },
  editorCategorySelected: { borderColor: "#B6D9C1", backgroundColor: COLORS.greenSoft },
  editorCategoryText: { color: "#686A63", fontSize: 9, fontWeight: "700" },
  editorCategoryTextSelected: { color: COLORS.green },
  mediaPicker: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#CFD2C9",
    borderRadius: 13,
    backgroundColor: "#FAFAF8",
  },
  selectedMediaPreview: { width: 46, height: 46, borderRadius: 9, backgroundColor: "#E8E9E3" },
  mediaPickerIcon: {
    width: 39,
    height: 39,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.greenSoft,
  },
  mediaPickerCopy: { flex: 1, minWidth: 0 },
  mediaPickerTitle: { color: COLORS.ink, fontSize: 10, fontWeight: "800" },
  mediaPickerHint: { marginTop: 3, color: "#7C7E76", fontSize: 8, lineHeight: 12 },
  uploadingNotice: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
  uploadingText: { color: COLORS.green, fontSize: 9, fontWeight: "700" },
  editorButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F0F0EC",
  },
  cancelButton: {
    minHeight: 43,
    paddingHorizontal: 13,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: { color: "#62645D", fontSize: 11, fontWeight: "800" },
  publishButton: {
    minHeight: 43,
    paddingHorizontal: 14,
    borderRadius: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: COLORS.ink,
  },
  publishText: { color: COLORS.white, fontSize: 10, fontWeight: "800" },
  disabledButton: { opacity: 0.55 },
  pressed: { opacity: 0.8 },
});
