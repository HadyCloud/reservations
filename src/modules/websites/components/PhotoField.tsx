"use client";

import { Camera, ImageIcon, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { buttonClass, Notice } from "@/core/components/ui";
import { resizePhoto } from "./resize-photo";

/** Photo of a dish: resized and sent as soon as it is chosen, attached to the dish when the form is saved. */
export function PhotoField({
  uploadUrl,
  current,
  busy,
  onBusy,
}: {
  uploadUrl: string;
  /** Address of the photo the dish already has. */
  current?: string;
  busy: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const [photo, setPhoto] = useState<{ id: string; preview: string } | null>(null);
  const [error, setError] = useState("");
  const shown = photo?.preview ?? current;

  const choose = async (file: File) => {
    setError("");
    onBusy(true);
    try {
      const resized = await resizePhoto(file);
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(resized),
      });
      const { id, message } = (await res.json()) as { id?: string; message?: string };
      if (!id) throw new Error(message);
      setPhoto({ id, preview: `data:image/jpeg;base64,${resized.small}` });
    } catch (e) {
      // Network and parsing errors have no message for the user.
      const known = e instanceof Error && e.name === "Error" && e.message;
      setError(known || "La photo n'a pas pu être envoyée. Vérifiez votre connexion, puis réessayez.");
    } finally {
      onBusy(false);
    }
  };

  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-ink">Photo</p>
      <div className="flex flex-wrap items-center gap-4">
        <div className="grid size-32 shrink-0 place-items-center overflow-hidden rounded-2xl border border-line bg-surface-3 text-muted">
          {busy ? (
            <LoaderCircle aria-hidden="true" className="size-6 animate-spin motion-reduce:animate-none" />
          ) : shown ? (
            // biome-ignore lint/performance/noImgElement: already resized, nothing for next/image to do
            <img src={shown} alt="Aperçu du plat" className="size-full object-cover" />
          ) : (
            <ImageIcon aria-hidden="true" className="size-7" />
          )}
        </div>
        <div className="min-w-0 flex-1 basis-44 space-y-2">
          <label
            className={buttonClass(
              "secondary",
              "cursor-pointer has-focus-visible:ring-4 has-focus-visible:ring-brand/15",
            )}
          >
            <Camera aria-hidden="true" />
            {busy ? "Envoi de la photo…" : shown ? "Changer la photo" : "Ajouter une photo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                // The same file can be chosen again after an error.
                e.target.value = "";
                if (file) void choose(file);
              }}
            />
          </label>
          <p className="text-xs text-muted">Un seul plat, bien éclairé, cadré de près.</p>
        </div>
      </div>
      {photo && <input type="hidden" name="photo" value={photo.id} />}
      {error && (
        <div className="mt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </div>
  );
}
