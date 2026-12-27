import * as Print from "expo-print";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import type { ReportCardDownloadResult } from "./ReportCardDownloadTypes";

export async function downloadReportPdf({
  html,
  title,
}: {
  html: string;
  title: string;
}): Promise<ReportCardDownloadResult> {
  const file = await Print.printToFileAsync({ html, base64: Platform.OS === "android" });

  if (Platform.OS === "android") {
    if (!file.base64) {
      throw new Error("The generated PDF could not be prepared for saving on this Android device.");
    }
    const directory = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!directory.granted) return "cancelled";

    const fileName = title
      .trim()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "report-card";
    const destination = await FileSystem.StorageAccessFramework.createFileAsync(
      directory.directoryUri,
      fileName,
      "application/pdf",
    );
    await FileSystem.StorageAccessFramework.writeAsStringAsync(destination, file.base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return "saved";
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: "application/pdf",
      dialogTitle: title,
      UTI: "com.adobe.pdf",
    });
    return "shared";
  }

  await Print.printAsync({ uri: file.uri });
  return "printed";
}
