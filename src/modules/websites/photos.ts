import { randomCode } from "@/core/crypto";
import type { Photo } from "./menu";

/**
 * Photos added by the restaurateur: resized to two JPEGs in the browser (which also drops the metadata, such as
 * where the photo was taken), checked here, then kept in the database until the menu is published.
 */

/** Where they go in the website's repository. */
export const PHOTO_DIR = "public/carte-photos";

/** Longest side, in pixels. */
export const PHOTO_SIZES = { small: 480, large: 1280 } as const;
export type PhotoSize = keyof typeof PHOTO_SIZES;

/** Largest accepted file, in base64 characters (a third more than the file itself). */
export const MAX_BASE64 = { small: 160_000, large: 800_000 } as const;

export const newPhotoId = () => randomCode(8);

/** Where the photo of a dish goes in the repository. The id changes with the photo: no cache can show the old one. */
export function photoPaths(itemId: string, photoId: string): Photo {
  const path = (size: PhotoSize) => `${PHOTO_DIR}/${itemId}-${photoId}-${PHOTO_SIZES[size]}.jpg`;
  return { small: path("small"), large: path("large") };
}

/** The photo behind a path made by `photoPaths`, or null for a photo that was already on the website. */
export function photoOfPath(path: string): { id: string; size: PhotoSize } | null {
  if (!path.startsWith(`${PHOTO_DIR}/`)) return null;
  const m = /-([a-z0-9]{8})-(480|1280)\.jpg$/.exec(path);
  return m?.[1] ? { id: m[1], size: m[2] === "480" ? "small" : "large" } : null;
}

/** Why this file cannot be a photo of the menu, or null when it is fine. */
export function photoProblem(base64: string, size: PhotoSize): string | null {
  if (base64.length > MAX_BASE64[size]) return "file too large";
  if (base64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return "not base64";
  const image = jpegInfo(Buffer.from(base64, "base64"));
  if (!image) return "not a complete JPEG";
  if (image.metadata) return "metadata left in the photo";
  if (Math.max(image.width, image.height) > PHOTO_SIZES[size]) return "photo larger than expected";
  return null;
}

/**
 * Metadata a browser adds to the images it encodes: Safari always writes the size and the colour space in an Exif
 * block of about 80 bytes. The one of a camera (model, date, GPS position, thumbnail) is much longer.
 */
const BROWSER_METADATA = 200;

/** Size of a JPEG, and whether it still carries the metadata of the camera. Null if it is not a JPEG. */
function jpegInfo(bytes: Uint8Array): { width: number; height: number; metadata: boolean } | null {
  const at = (i: number) => bytes[i] ?? 0;
  const u16 = (i: number) => (at(i) << 8) | at(i + 1);
  if (u16(0) !== 0xffd8 || u16(bytes.length - 2) !== 0xffd9) return null;
  let metadata = false;
  // Segments: FF <marker> <length> <data>. The size is in the "start of frame" one, before the image itself.
  for (let i = 2; i + 9 < bytes.length && at(i) === 0xff; i += 2 + u16(i + 2)) {
    const marker = at(i + 1);
    if ((marker === 0xe1 || marker === 0xed) && u16(i + 2) > BROWSER_METADATA) metadata = true;
    if (marker >= 0xc0 && marker <= 0xc3) return { height: u16(i + 5), width: u16(i + 7), metadata };
    if (u16(i + 2) < 2) return null;
  }
  return null;
}
