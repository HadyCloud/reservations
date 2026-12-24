"use client";

import { useId, useState } from "react";
import { inputClass, Label } from "@/core/components/ui";
import type { TranslationTask } from "../translations";

/** One text in one language, with what can fill it in one click: its former translation, or the French itself. */
export function TranslationField({
  task,
  lang,
  language,
  suggestion,
}: {
  task: Pick<TranslationTask, "kind" | "fr">;
  lang: string;
  /** "anglais" */
  language: string;
  suggestion?: TranslationTask["languages"][number]["suggestion"];
}) {
  const id = useId();
  // The same French text is already translated elsewhere in the menu: filled in from the start.
  const [value, setValue] = useState(suggestion?.from === "known" ? suggestion.value : "");
  const former = suggestion?.from === "former" ? suggestion.value : null;
  const quick = former ?? task.fr;
  const common = {
    id,
    name: "value",
    lang,
    dir: "auto" as const,
    value,
    className: inputClass,
    onChange: (e: { target: { value: string } }) => setValue(e.target.value),
  };
  return (
    <div>
      <input type="hidden" name="kind" value={task.kind} />
      <input type="hidden" name="fr" value={task.fr} />
      <input type="hidden" name="lang" value={lang} />
      <Label htmlFor={id} className="first-letter:uppercase">
        {language}
      </Label>
      {task.kind === "description" ? <textarea rows={2} {...common} /> : <input {...common} />}
      {value !== quick && (
        <p className="mt-1.5 text-sm text-muted">
          {former ? (
            <>
              Avant : <span lang={lang} dir="auto">{`« ${former} »`}</span>
            </>
          ) : (
            "Se dit pareil ?"
          )}{" "}
          <button
            type="button"
            className="font-semibold text-brand-ink underline underline-offset-4"
            onClick={() => setValue(quick)}
          >
            {former ? "Garder" : "Reprendre le français"}
          </button>
        </p>
      )}
    </div>
  );
}
