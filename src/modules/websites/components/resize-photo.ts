import { MAX_BASE64, PHOTO_SIZES, type PhotoSize } from "../photos";

/**
 * Turns the photo chosen on the device into two JPEGs. Drawing it again leaves out everything the file says about
 * the device and the place. Browser only.
 */
export async function resizePhoto(file: File): Promise<Record<PhotoSize, string>> {
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
  } catch {
    throw new Error("Cette image n'est pas lisible : choisissez une photo JPEG, PNG ou WebP.");
  } finally {
    URL.revokeObjectURL(url);
  }
  if (Math.max(image.naturalWidth, image.naturalHeight) < PHOTO_SIZES.small) {
    throw new Error("Cette photo est trop petite : choisissez-en une d'au moins 500 pixels de large.");
  }
  // The small one is drawn from the large one: sharper than from a photo ten times larger.
  const large = draw(image, image.naturalWidth, image.naturalHeight, PHOTO_SIZES.large);
  const small = draw(large, large.width, large.height, PHOTO_SIZES.small);
  return { large: await toJpeg(large, MAX_BASE64.large), small: await toJpeg(small, MAX_BASE64.small) };
}

function draw(source: CanvasImageSource, width: number, height: number, max: number): HTMLCanvasElement {
  const scale = Math.min(1, max / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Votre navigateur ne permet pas de préparer la photo.");
  // A JPEG has no transparency: white behind a PNG.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Base64, compressed a little more each time until it fits. */
async function toJpeg(canvas: HTMLCanvasElement, max: number): Promise<string> {
  for (const quality of [0.85, 0.75, 0.6, 0.45, 0.3]) {
    const base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    if (base64 && base64.length <= max) return base64;
  }
  throw new Error("Cette photo n'a pas pu être préparée : essayez-en une autre.");
}
