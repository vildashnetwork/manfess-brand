import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  Clock3,
  CloudUpload,
  Film,
  ImagePlus,
  Images,
  LoaderCircle,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { getAuthToken, isAdmin } from "@/lib/auth";

const API_BASE = (
  import.meta.env.VITE_API_URL ?? "https://manfess-back-akyo.onrender.com/api"
).replace(/\/+$/, "");
const CLOUDINARY_CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || "dbq5gkepx";
const CLOUDINARY_UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || "vildash";
const CATEGORIES = [
  "Campus life",
  "Classroom",
  "Events",
  "Achievements",
  "Sports",
  "Community",
] as const;
const MAX_IMAGE_SIZE = 20 * 1024 * 1024;
const MAX_VIDEO_SIZE = 100 * 1024 * 1024;

type GalleryCategory = (typeof CATEGORIES)[number];
type ResourceType = "image" | "video";

interface GalleryPost {
  _id: string;
  title: string;
  caption: string;
  category: GalleryCategory;
  url: string;
  publicId: string;
  resourceType: ResourceType;
  uploadedBy?: string;
  createdAt: string;
  emailNotificationWarning?: string;
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
}

interface UploadedMedia {
  url: string;
  publicId: string;
  resourceType: ResourceType;
}

interface EditorValues {
  title: string;
  caption: string;
  category: GalleryCategory;
  file: File | null;
}

const blankEditor: EditorValues = {
  title: "",
  caption: "",
  category: "Campus life",
  file: null,
};

async function galleryRequest<T>(
  path = "",
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/gallery${path}`, { ...options, headers });
  } catch {
    throw new Error(
      "Could not connect to the MANFESS gallery. Check your connection and try again.",
    );
  }

  const result = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  if (!response.ok || !result?.success) {
    throw new Error(result?.message || `The gallery request failed (${response.status}).`);
  }
  return result.data as T;
}

function uploadToCloudinary(
  file: File,
  onProgress: (progress: number) => void,
): Promise<UploadedMedia> {
  const resourceType: ResourceType = file.type.startsWith("video/") ? "video" : "image";
  const sizeLimit = resourceType === "video" ? MAX_VIDEO_SIZE : MAX_IMAGE_SIZE;
  if (!file.type.startsWith(`${resourceType}/`)) {
    return Promise.reject(new Error("Choose a valid photo or video file."));
  }
  if (file.size > sizeLimit) {
    return Promise.reject(
      new Error(
        resourceType === "video"
          ? "Videos must be 100 MB or smaller."
          : "Photos must be 20 MB or smaller.",
      ),
    );
  }

  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);

    const request = new XMLHttpRequest();
    request.open(
      "POST",
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`,
    );
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onerror = () =>
      reject(new Error("Could not reach Cloudinary. Check your connection and try again."));
    request.onload = () => {
      let result: { secure_url?: string; public_id?: string; error?: { message?: string } };
      try {
        result = JSON.parse(request.responseText);
      } catch {
        reject(new Error("Cloudinary returned an unreadable response. Please try again."));
        return;
      }
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(result.error?.message || `Cloudinary upload failed (${request.status}).`));
        return;
      }
      if (
        !result.secure_url?.startsWith(`https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/`) ||
        !result.public_id
      ) {
        reject(new Error("Cloudinary did not return a valid MANFESS media link."));
        return;
      }
      resolve({ url: result.secure_url, publicId: result.public_id, resourceType });
    };
    request.send(formData);
  });
}

function formatDate(dateString: string) {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "Recently shared";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(
    date,
  );
}

export function GalleryPage() {
  const [posts, setPosts] = useState<GalleryPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | ResourceType>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<GalleryPost | null>(null);
  const [editor, setEditor] = useState<EditorValues>(blankEditor);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const admin = isAdmin();
  const token = getAuthToken();

  const loadPosts = useCallback(async (showRefresh = false) => {
    if (showRefresh) setRefreshing(true);
    else setLoading(true);
    setLoadError("");
    try {
      setPosts(await galleryRequest<GalleryPost[]>());
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not load the MANFESS gallery.";
      setLoadError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const visiblePosts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return posts.filter((post) => {
      const matchesType = filter === "all" || post.resourceType === filter;
      const matchesSearch =
        !normalizedQuery ||
        `${post.title} ${post.caption} ${post.category}`.toLowerCase().includes(normalizedQuery);
      return matchesType && matchesSearch;
    });
  }, [posts, filter, query]);

  const selectedPost = visiblePosts.find((post) => post._id === selectedId) ?? null;
  const selectedIndex = selectedPost
    ? visiblePosts.findIndex((post) => post._id === selectedPost._id)
    : -1;
  const photoCount = posts.filter((post) => post.resourceType === "image").length;
  const videoCount = posts.length - photoCount;
  const featuredPhoto = posts.find((post) => post.resourceType === "image");

  useEffect(() => {
    if (!selectedPost) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedId(null);
      if (event.key === "ArrowRight" && selectedIndex < visiblePosts.length - 1) {
        setSelectedId(visiblePosts[selectedIndex + 1]._id);
      }
      if (event.key === "ArrowLeft" && selectedIndex > 0) {
        setSelectedId(visiblePosts[selectedIndex - 1]._id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedPost, selectedIndex, visiblePosts]);

  const openNewPost = () => {
    setEditingPost(null);
    setEditor(blankEditor);
    setEditorOpen(true);
  };

  const openEditPost = (post: GalleryPost) => {
    setEditingPost(post);
    setEditor({ title: post.title, caption: post.caption, category: post.category, file: null });
    setEditorOpen(true);
  };

  const savePost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      toast.error("Sign out and back in to refresh your administrator session before posting.");
      return;
    }
    if (!editingPost && !editor.file) {
      toast.error("Choose a photo or video to share.");
      return;
    }

    setSaving(true);
    try {
      let media: UploadedMedia | undefined;
      if (editor.file) {
        setUploadProgress(0);
        media = await uploadToCloudinary(editor.file, setUploadProgress);
      }
      const body = {
        title: editor.title.trim(),
        caption: editor.caption.trim(),
        category: editor.category,
        ...(media ?? {}),
      };
      if (editingPost) {
        const updatedPost = await galleryRequest<GalleryPost>(
          `/${editingPost._id}`,
          { method: "PUT", body: JSON.stringify(body) },
          token,
        );
        setPosts((current) =>
          current.map((post) => (post._id === updatedPost._id ? updatedPost : post)),
        );
        toast.success("Gallery post updated.");
      } else {
        const newPost = await galleryRequest<GalleryPost>(
          "",
          { method: "POST", body: JSON.stringify(body) },
          token,
        );
        setPosts((current) => [newPost, ...current]);
        if (newPost.emailNotificationWarning) {
          toast.warning(newPost.emailNotificationWarning);
        } else {
          toast.success("Your moment is now in the MANFESS gallery and update emails were sent.");
        }
      }
      setEditorOpen(false);
      setEditingPost(null);
      setEditor(blankEditor);
      setUploadProgress(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the gallery post.");
    } finally {
      setSaving(false);
      setUploadProgress(null);
    }
  };

  const removePost = async (post: GalleryPost) => {
    if (!token || !window.confirm(`Remove "${post.title}" from the MANFESS gallery?`)) return;
    try {
      await galleryRequest(`/${post._id}`, { method: "DELETE" }, token);
      setPosts((current) => current.filter((item) => item._id !== post._id));
      if (selectedId === post._id) setSelectedId(null);
      toast.success("Post removed from the gallery.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the gallery post.");
    }
  };

  const moveViewer = (offset: number) => {
    const target = visiblePosts[selectedIndex + offset];
    if (target) setSelectedId(target._id);
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-7 pb-12">
      <section className="relative isolate min-h-[300px] overflow-hidden rounded-[2rem] bg-[#10141b] text-white shadow-xl sm:min-h-[360px]">
        {featuredPhoto && (
          <img
            src={featuredPhoto.url}
            alt=""
            className="absolute inset-0 -z-20 size-full object-cover opacity-35"
          />
        )}
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(100deg,rgba(8,12,18,0.96)_0%,rgba(8,12,18,0.78)_48%,rgba(8,12,18,0.2)_100%)]" />
        <div className="absolute -right-20 -top-32 -z-10 size-96 rounded-full bg-brand/40 blur-[100px]" />
        <div className="absolute bottom-[-9rem] right-[18%] -z-10 size-80 rounded-full bg-cyan-400/20 blur-[90px]" />
        <div className="relative flex min-h-[300px] flex-col justify-between gap-9 p-6 sm:min-h-[360px] sm:p-10 lg:flex-row lg:items-end lg:p-12">
          <div className="max-w-2xl">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold uppercase tracking-[0.18em] text-white/85 backdrop-blur">
              <Sparkles className="size-4 text-amber-300" /> Life at MANFESS
            </div>
            <h1 className="font-display text-4xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl">
              Our moments.
              <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-white to-cyan-200">
                Our MANFESS story.
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-6 text-white/70 sm:text-base sm:leading-7">
              A little look at the learning, friendships, celebrations, and everyday magic that make
              our school a community.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <StatPill icon={<Images className="size-4" />} value={posts.length} label="moments" />
            <StatPill icon={<Camera className="size-4" />} value={photoCount} label="photos" />
            <StatPill icon={<Film className="size-4" />} value={videoCount} label="videos" />
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand">
            The school, in living colour
          </p>
          <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#141414] sm:text-3xl">
            A gallery worth lingering in
          </h2>
          <p className="mt-1 text-sm text-stone-500">
            Explore the latest moments from across our school.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadPosts(true)}
            disabled={refreshing}
            className="grid size-11 place-items-center rounded-xl border border-stone-200 bg-white text-stone-600 transition hover:border-stone-300 hover:text-black disabled:opacity-60"
            aria-label="Refresh gallery"
          >
            <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          {admin && (
            <button
              type="button"
              onClick={openNewPost}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#121212] px-4 text-sm font-bold text-white shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:bg-brand"
            >
              <Plus className="size-4" /> Share a moment
            </button>
          )}
        </div>
      </div>

      {admin && !token && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Gallery editing needs a refreshed administrator session. Sign out and back in; if this
          continues, ask the server administrator to configure gallery authorization.
        </div>
      )}

      <section className="space-y-5">
        <div className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="flex flex-wrap gap-2">
            <FilterButton
              active={filter === "all"}
              onClick={() => setFilter("all")}
              icon={<Sparkles className="size-3.5" />}
            >
              Everything
            </FilterButton>
            <FilterButton
              active={filter === "image"}
              onClick={() => setFilter("image")}
              icon={<Camera className="size-3.5" />}
            >
              Photos
            </FilterButton>
            <FilterButton
              active={filter === "video"}
              onClick={() => setFilter("video")}
              icon={<Film className="size-3.5" />}
            >
              Videos
            </FilterButton>
          </div>
          <label className="relative block w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a moment..."
              className="h-10 w-full rounded-xl border border-stone-200 bg-stone-50 pl-10 pr-3 text-sm outline-none transition placeholder:text-stone-400 focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/10"
              aria-label="Search gallery"
            />
          </label>
        </div>

        {loading ? (
          <div className="grid min-h-72 place-items-center rounded-3xl border border-stone-200 bg-white">
            <div className="flex items-center gap-3 text-sm font-medium text-stone-500">
              <LoaderCircle className="size-5 animate-spin text-brand" /> Bringing the MANFESS
              moments to life...
            </div>
          </div>
        ) : loadError ? (
          <div className="rounded-3xl border border-red-200 bg-red-50 p-7 text-center">
            <p className="font-bold text-red-900">We couldn’t open the gallery just now.</p>
            <p className="mt-1 text-sm text-red-800">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadPosts()}
              className="mt-4 rounded-xl bg-red-900 px-4 py-2 text-sm font-bold text-white hover:bg-red-800"
            >
              Try again
            </button>
          </div>
        ) : visiblePosts.length ? (
          <div className="columns-1 gap-4 sm:columns-2 xl:columns-3 2xl:columns-4">
            {visiblePosts.map((post, index) => (
              <article
                key={post._id}
                className="group mb-4 break-inside-avoid overflow-hidden rounded-[1.4rem] border border-stone-200/80 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-stone-900/10"
              >
                <div className="relative isolate overflow-hidden bg-stone-100">
                  <button
                    type="button"
                    onClick={() => setSelectedId(post._id)}
                    className="relative block w-full cursor-zoom-in text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand"
                    aria-label={`View ${post.resourceType === "video" ? "video" : "photo"}: ${post.title}`}
                  >
                    {post.resourceType === "video" ? (
                      <video
                        src={post.url}
                        muted
                        playsInline
                        preload="metadata"
                        className="max-h-[520px] min-h-52 w-full object-cover transition duration-700 group-hover:scale-[1.025]"
                      />
                    ) : (
                      <img
                        src={post.url}
                        alt={post.title}
                        loading={index > 5 ? "lazy" : "eager"}
                        className="max-h-[560px] min-h-40 w-full object-cover transition duration-700 group-hover:scale-[1.035]"
                      />
                    )}
                    <span className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/5 opacity-60 transition group-hover:opacity-100" />
                    {post.resourceType === "video" && (
                      <span className="absolute left-4 top-4 grid size-11 place-items-center rounded-full border border-white/40 bg-black/35 text-white backdrop-blur-md">
                        <Play className="ml-0.5 size-4 fill-current" />
                      </span>
                    )}
                    <span className="absolute bottom-4 left-4 flex items-center gap-1.5 rounded-full border border-white/20 bg-black/25 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-md">
                      {post.resourceType === "video" ? (
                        <Film className="size-3" />
                      ) : (
                        <Camera className="size-3" />
                      )}
                      {post.category}
                    </span>
                  </button>
                  {admin && (
                    <div className="absolute right-3 top-3 flex gap-2 md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={() => openEditPost(post)}
                        className="grid size-9 place-items-center rounded-full bg-white/95 text-stone-800 shadow-md transition hover:bg-white hover:text-brand"
                        aria-label={`Edit ${post.title}`}
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void removePost(post)}
                        className="grid size-9 place-items-center rounded-full bg-white/95 text-stone-800 shadow-md transition hover:bg-red-50 hover:text-red-600"
                        aria-label={`Remove ${post.title} from gallery`}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="p-4 sm:p-5">
                  <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.15em] text-stone-400">
                    <Clock3 className="size-3.5" /> {formatDate(post.createdAt)}
                    {post.resourceType === "video" && (
                      <span className="ml-auto rounded-full bg-brand/10 px-2.5 py-1 text-brand">
                        Video
                      </span>
                    )}
                  </div>
                  <h3 className="font-display text-lg font-extrabold leading-snug text-[#151515]">
                    {post.title}
                  </h3>
                  {post.caption && (
                    <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-stone-600">
                      {post.caption}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedId(post._id)}
                    className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-brand transition hover:gap-2.5"
                  >
                    Take a closer look <ArrowRight className="size-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-3xl border border-dashed border-stone-300 bg-white px-5 py-14 text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand/10 text-brand">
              <ImagePlus className="size-6" />
            </div>
            <h3 className="mt-4 font-display text-xl font-extrabold text-stone-900">
              {posts.length ? "No moments match that search" : "The next great memory starts here"}
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-stone-500">
              {posts.length
                ? "Try another word or choose a different filter."
                : admin
                  ? "Share a school moment to start building the MANFESS gallery."
                  : "Our school community’s photos and videos will appear here."}
            </p>
            {!posts.length && admin && (
              <button
                type="button"
                onClick={openNewPost}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#121212] px-4 py-2.5 text-sm font-bold text-white hover:bg-brand"
              >
                <Plus className="size-4" /> Share the first moment
              </button>
            )}
          </div>
        )}
      </section>

      <footer className="flex flex-col items-center justify-between gap-2 border-t border-stone-200 pt-5 text-xs text-stone-400 sm:flex-row">
        <span className="font-semibold tracking-wide">
          MANFESS EVENING SCHOOL · MADE OF MOMENTS
        </span>
        <span>Celebrating our people, our progress, and our community.</span>
      </footer>

      {selectedPost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedPost.title}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedId(null);
          }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#06080c]/95 p-3 backdrop-blur-xl sm:p-6"
        >
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="absolute right-4 top-4 z-10 grid size-11 place-items-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20"
            aria-label="Close media viewer"
          >
            <X className="size-5" />
          </button>
          <div className="relative flex max-h-full w-full max-w-6xl flex-col items-center">
            {selectedPost.resourceType === "video" ? (
              <video
                key={selectedPost._id}
                src={selectedPost.url}
                controls
                autoPlay
                playsInline
                className="max-h-[75vh] max-w-full rounded-xl bg-black shadow-2xl"
              />
            ) : (
              <img
                key={selectedPost._id}
                src={selectedPost.url}
                alt={selectedPost.title}
                className="max-h-[75vh] max-w-full rounded-xl object-contain shadow-2xl"
              />
            )}
            <div className="mt-4 w-full max-w-3xl px-3 text-center text-white">
              <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/50">
                {selectedPost.category} · {formatDate(selectedPost.createdAt)}
              </div>
              <h3 className="mt-1 font-display text-xl font-extrabold sm:text-2xl">
                {selectedPost.title}
              </h3>
              {selectedPost.caption && (
                <p className="mx-auto mt-2 max-w-2xl whitespace-pre-wrap text-sm leading-6 text-white/65">
                  {selectedPost.caption}
                </p>
              )}
            </div>
            {selectedIndex > 0 && (
              <button
                type="button"
                onClick={() => moveViewer(-1)}
                className="absolute left-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/35 text-white hover:bg-white/20 sm:-left-14"
                aria-label="Previous moment"
              >
                <ArrowLeft className="size-5" />
              </button>
            )}
            {selectedIndex < visiblePosts.length - 1 && (
              <button
                type="button"
                onClick={() => moveViewer(1)}
                className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/35 text-white hover:bg-white/20 sm:-right-14"
                aria-label="Next moment"
              >
                <ArrowRight className="size-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gallery-editor-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) setEditorOpen(false);
          }}
          className="fixed inset-0 z-[110] flex items-end justify-center overflow-y-auto bg-black/65 p-0 backdrop-blur-sm sm:items-center sm:p-5"
        >
          <form
            onSubmit={savePost}
            className="my-auto w-full max-w-xl rounded-t-[1.75rem] bg-white p-5 shadow-2xl sm:rounded-[1.75rem] sm:p-7"
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-brand">
                  <Sparkles className="size-3.5" /> Curate a moment
                </span>
                <h2 id="gallery-editor-title" className="mt-1 font-display text-2xl font-extrabold">
                  {editingPost ? "Edit gallery post" : "Share a school moment"}
                </h2>
                <p className="mt-1 text-sm text-stone-500">
                  Make the memory feel as special as it was.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                disabled={saving}
                className="grid size-10 shrink-0 place-items-center rounded-full bg-stone-100 text-stone-600 transition hover:bg-stone-200 disabled:opacity-50"
                aria-label="Close editor"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-stone-700">
                  A short, memorable title
                </span>
                <input
                  autoFocus
                  required
                  maxLength={100}
                  value={editor.title}
                  onChange={(event) =>
                    setEditor((current) => ({ ...current, title: event.target.value }))
                  }
                  placeholder="e.g. A brilliant day on campus"
                  className="h-12 w-full rounded-xl border border-stone-200 px-3.5 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-stone-700">
                  Tell us a little more{" "}
                  <span className="font-normal text-stone-400">(optional)</span>
                </span>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={editor.caption}
                  onChange={(event) =>
                    setEditor((current) => ({ ...current, caption: event.target.value }))
                  }
                  placeholder="Add the story behind the picture or video..."
                  className="w-full resize-y rounded-xl border border-stone-200 px-3.5 py-3 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                />
                <span className="mt-1 block text-right text-[10px] text-stone-400">
                  {editor.caption.length}/600
                </span>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-stone-700">
                  Choose a collection
                </span>
                <span className="relative block">
                  <select
                    value={editor.category}
                    onChange={(event) =>
                      setEditor((current) => ({
                        ...current,
                        category: event.target.value as GalleryCategory,
                      }))
                    }
                    className="h-12 w-full appearance-none rounded-xl border border-stone-200 bg-white px-3.5 pr-10 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10"
                  >
                    {CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
                </span>
              </label>

              <label className="group block cursor-pointer rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4 transition hover:border-brand hover:bg-brand/[0.03]">
                <input
                  type="file"
                  accept="image/*,video/*"
                  className="sr-only"
                  onChange={(event) =>
                    setEditor((current) => ({ ...current, file: event.target.files?.[0] ?? null }))
                  }
                />
                <span className="flex items-center gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-brand shadow-sm">
                    <CloudUpload className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-stone-800">
                      {editor.file?.name ||
                        (editingPost
                          ? "Replace photo or video (optional)"
                          : "Choose a photo or video")}
                    </span>
                    <span className="mt-0.5 block text-xs text-stone-500">
                      {editor.file
                        ? `${(editor.file.size / (1024 * 1024)).toFixed(1)} MB`
                        : editingPost
                          ? "Leave empty to keep the current media."
                          : "Photos up to 20 MB · videos up to 100 MB"}
                    </span>
                  </span>
                  {editor.file && <Check className="size-5 shrink-0 text-emerald-600" />}
                  {!editor.file && (
                    <ArrowDownToLine className="size-4 shrink-0 rotate-180 text-stone-400" />
                  )}
                </span>
              </label>

              {uploadProgress !== null && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold text-stone-600">
                    <span>Uploading securely to the MANFESS gallery...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-stone-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand to-cyan-500 transition-[width]"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 border-t border-stone-100 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  disabled={saving}
                  className="h-11 rounded-xl px-4 text-sm font-bold text-stone-600 transition hover:bg-stone-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !token}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#121212] px-5 text-sm font-bold text-white shadow-lg shadow-black/10 transition hover:bg-brand disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? (
                    <>
                      <LoaderCircle className="size-4 animate-spin" />{" "}
                      {uploadProgress !== null ? "Uploading..." : "Saving..."}
                    </>
                  ) : (
                    <>
                      <Plus className="size-4" />{" "}
                      {editingPost ? "Save changes" : "Publish to gallery"}
                    </>
                  )}
                </button>
              </div>
              {!token && (
                <p className="text-center text-xs text-amber-700">
                  Sign out and back in to refresh your admin session.
                </p>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function StatPill({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <div className="flex min-w-[94px] items-center gap-2.5 rounded-2xl border border-white/15 bg-white/10 px-3.5 py-3 backdrop-blur-md">
      <span className="text-amber-200">{icon}</span>
      <span>
        <strong className="block text-lg font-extrabold leading-5">{value}</strong>
        <small className="text-[10px] font-medium text-white/60">{label}</small>
      </span>
    </div>
  );
}

function FilterButton({
  active,
  children,
  icon,
  onClick,
}: {
  active: boolean;
  children: React.ReactNode;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-xs font-bold transition ${active ? "bg-[#121212] text-white shadow-md" : "bg-stone-100 text-stone-600 hover:bg-stone-200"}`}
    >
      {icon}
      {children}
    </button>
  );
}
