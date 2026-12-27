import * as FileSystem from "expo-file-system/legacy";
import type * as ImagePicker from "expo-image-picker";

const CLOUDINARY_CLOUD_NAME = process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME || "dbq5gkepx";
const CLOUDINARY_UPLOAD_PRESET = process.env.EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "vildash";
const MAX_IMAGE_SIZE = 20 * 1024 * 1024;
const MAX_VIDEO_SIZE = 100 * 1024 * 1024;

export interface UploadedGalleryMedia {
  url: string;
  publicId: string;
  resourceType: "image" | "video";
}

interface CloudinaryResponse {
  secure_url?: string;
  public_id?: string;
  resource_type?: string;
  error?: { message?: string; http_code?: number };
}

export async function uploadGalleryMedia(
  asset: ImagePicker.ImagePickerAsset,
): Promise<UploadedGalleryMedia> {
  const resourceType =
    asset.type === "video" || asset.mimeType?.startsWith("video/") ? "video" : "image";
  const limit = resourceType === "video" ? MAX_VIDEO_SIZE : MAX_IMAGE_SIZE;
  if (asset.fileSize != null && asset.fileSize > limit) {
    throw new Error(
      resourceType === "video"
        ? "Choose a video smaller than 100 MB."
        : "Choose a photo smaller than 20 MB.",
    );
  }

  let result: Awaited<ReturnType<typeof FileSystem.uploadAsync>>;
  try {
    result = await FileSystem.uploadAsync(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`,
      asset.uri,
      {
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: "file",
        mimeType: asset.mimeType ?? (resourceType === "video" ? "video/mp4" : "image/jpeg"),
        parameters: { upload_preset: CLOUDINARY_UPLOAD_PRESET },
      },
    );
  } catch (error) {
    const detail = error instanceof Error ? ` ${error.message}` : "";
    throw new Error(
      `Could not contact Cloudinary.${detail} Check this device's connection and try again.`,
    );
  }

  let response: CloudinaryResponse;
  try {
    response = JSON.parse(result.body) as CloudinaryResponse;
  } catch {
    throw new Error(`Cloudinary returned an invalid response (HTTP ${result.status}).`);
  }
  if (result.status < 200 || result.status >= 300) {
    const message = response.error?.message ?? "";
    if (/upload preset must be whitelisted for unsigned uploads/i.test(message)) {
      throw new Error(
        `Cloudinary preset "${CLOUDINARY_UPLOAD_PRESET}" is not enabled for unsigned uploads.`,
      );
    }
    if (/^validation error$/i.test(message)) {
      throw new Error(
        `Cloudinary rejected this ${resourceType}. Check the unsigned preset and allowed ${resourceType} formats.`,
      );
    }
    throw new Error(message || `Cloudinary upload failed (HTTP ${result.status}).`);
  }

  if (
    !response.secure_url?.startsWith(`https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/`) ||
    !response.public_id ||
    response.resource_type !== resourceType
  ) {
    throw new Error("Cloudinary did not return a valid MANFESS media link.");
  }

  return {
    url: response.secure_url,
    publicId: response.public_id,
    resourceType,
  };
}

export function galleryVideoThumbnail(url: string): string {
  const urlWithFrame = url.replace("/video/upload/", "/video/upload/so_0,f_jpg/");
  return urlWithFrame.replace(/\.[^/.?]+(?=\?|$)/, ".jpg");
}
