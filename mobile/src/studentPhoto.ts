import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";

const CLOUDINARY_CLOUD_NAME =
  process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME || "dbq5gkepx";
const CLOUDINARY_UPLOAD_PRESET =
  process.env.EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "vildash";

const MAX_PHOTO_SIZE = 10 * 1024 * 1024;
const CLOUDINARY_UPLOAD_URL =
  `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

interface CloudinaryUploadResponse {
  secure_url?: string;
  error?: { message?: string; http_code?: number };
}

function getUploadedPhotoUrl(status: number, body: string): string {
  let result: CloudinaryUploadResponse;
  try {
    result = JSON.parse(body) as CloudinaryUploadResponse;
  } catch {
    throw new Error(`Cloudinary returned an invalid response (HTTP ${status}).`);
  }

  if (status < 200 || status >= 300) {
    const message = result.error?.message ?? "";
    if (/upload preset must be whitelisted for unsigned uploads/i.test(message)) {
      throw new Error(
        `Cloudinary preset "${CLOUDINARY_UPLOAD_PRESET}" is not enabled for unsigned uploads. In Cloudinary, enable unsigned uploads for this preset or set EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET to an unsigned preset.`,
      );
    }
    if (/^validation error$/i.test(message)) {
      throw new Error(
        `Cloudinary rejected the photo (HTTP ${result.error?.http_code ?? status}). Check that preset "${CLOUDINARY_UPLOAD_PRESET}" is unsigned and allows this image format and size (maximum 10 MB).`,
      );
    }
    throw new Error(message || `Photo upload failed (${status}).`);
  }
  if (!result.secure_url?.startsWith("https://")) {
    throw new Error("Cloudinary did not return a secure photo URL.");
  }
  return result.secure_url;
}

export async function uploadStudentPhoto(
  uri: string,
  mimeType?: string,
  fileName?: string,
  fileSize?: number,
): Promise<string> {
  if (Platform.OS !== "web") {
    try {
      if (fileSize != null && fileSize > MAX_PHOTO_SIZE) {
        throw new Error("Choose an image smaller than 10 MB.");
      }
      const result = await FileSystem.uploadAsync(CLOUDINARY_UPLOAD_URL, uri, {
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: "file",
        mimeType: mimeType?.startsWith("image/") ? mimeType : "image/jpeg",
        parameters: { upload_preset: CLOUDINARY_UPLOAD_PRESET },
      });
      return getUploadedPhotoUrl(result.status, result.body);
    } catch (uploadError) {
      if (uploadError instanceof Error && !/network|request failed|fetch/i.test(uploadError.message)) {
        throw uploadError;
      }
      const detail = uploadError instanceof Error ? ` ${uploadError.message}` : "";
      throw new Error(
        `Could not contact Cloudinary at api.cloudinary.com.${detail} Check this device's internet connection, VPN, or firewall.`,
      );
    }
  }

  let imageBlob: Blob | undefined;
  let contentType = mimeType?.startsWith("image/") ? mimeType : "image/jpeg";

  try {
    imageBlob = await (await fetch(uri)).blob();
  } catch {
    throw new Error("Could not read the selected photo. Please choose another image.");
  }
  if (!imageBlob.size) {
    throw new Error("The selected photo is empty. Please choose another image.");
  }
  if (imageBlob.type.startsWith("image/")) contentType = imageBlob.type;
  fileSize = imageBlob.size;

  if (fileSize != null && fileSize > MAX_PHOTO_SIZE) {
    throw new Error("Choose an image smaller than 10 MB.");
  }

  const body = new FormData();
  const uploadBlob = imageBlob.type === contentType
    ? imageBlob
    : imageBlob.slice(0, imageBlob.size, contentType);
  body.append("file", uploadBlob, fileName || "student.jpg");
  body.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);

  let response: Response;
  try {
    response = await fetch(CLOUDINARY_UPLOAD_URL, { method: "POST", body });
  } catch {
    throw new Error(
      "Could not contact Cloudinary at api.cloudinary.com. Check this device's internet connection, VPN, or firewall.",
    );
  }

  return getUploadedPhotoUrl(response.status, await response.text());
}
