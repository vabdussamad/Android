// src/utils/imageResize.ts
import ImageResizer from "react-native-image-resizer";
import { Platform } from "react-native";

export type RNFile = { uri: string; name: string; type: string };

export async function shrinkAsset(
  uri: string,
  opts?: { longest?: number; quality?: number }
): Promise<RNFile> {
  const longest = opts?.longest ?? 1600; // keep good detail, smaller bytes
  const quality = opts?.quality ?? 80;   // 0-100

  // Output JPEG to strip metadata + high compression efficiency
  const out = await ImageResizer.createResizedImage(
    uri,
    longest,         // max width
    longest,         // max height
    "JPEG",          // convert HEIC/PNG to JPEG
    quality,         // quality %
    0,               // rotation
    undefined,       // outputPath
    false,           // keep metadata? false strips EXIF
    { mode: "contain" } // preserve aspect
  );

  // Some platforms return file:// paths
  const fileUri = out.uri || out.path;

  // Guess a name
  const name = out.name || `photo_${Date.now()}.jpg`;

  return {
    uri: fileUri,
    name,
    type: "image/jpeg",
  };
}

