import { Image, Platform, type ImageStyle, type StyleProp } from "react-native";
import { Asset } from "expo-asset";
import * as FileSystem from "expo-file-system/legacy";

const crest = require("../../assets/manfess-school-crest.png");
let cachedDataUri: string | undefined;

export function SchoolLogo({ size, style }: { size: number; style?: StyleProp<ImageStyle> }) {
  return (
    <Image
      accessibilityLabel="MANFESS school crest"
      source={crest}
      resizeMode="contain"
      style={[{ width: size, height: size }, style]}
    />
  );
}

export async function getSchoolLogoDataUri(): Promise<string> {
  if (cachedDataUri) return cachedDataUri;

  const asset = Asset.fromModule(crest);
  await asset.downloadAsync();
  if (!asset.localUri) {
    throw new Error("The MANFESS crest could not be loaded for the report card.");
  }

  if (Platform.OS === "web") {
    const response = await fetch(asset.localUri);
    if (!response.ok) {
      throw new Error(`Could not load the MANFESS crest (HTTP ${response.status}).`);
    }
    const blob = await response.blob();
    cachedDataUri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error ?? new Error("Could not encode the MANFESS crest."));
      reader.onload = () => {
        if (typeof reader.result !== "string") {
          reject(new Error("Could not encode the MANFESS crest."));
          return;
        }
        resolve(reader.result);
      };
      reader.readAsDataURL(blob);
    });
    return cachedDataUri;
  }

  const base64 = await FileSystem.readAsStringAsync(asset.localUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  cachedDataUri = `data:image/png;base64,${base64}`;
  return cachedDataUri;
}
