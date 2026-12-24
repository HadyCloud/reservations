"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import type { ActionState } from "@/core/action-state";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import {
  buttonClass,
  Card,
  cx,
  Field,
  iconButtonClass,
  inputClass,
  SelectField,
  TextArea,
} from "@/core/components/ui";
import type { Item, Text } from "../menu";
import { amountInput, priceLines } from "../price";
import { PhotoField } from "./PhotoField";

export type CategoryChoice = { id: string; name: string; photos: boolean; priceLabels?: Text[] };

type AddonRow = { key: number; from: number | ""; name: string; price: string };

/** Everything the restaurateur decides about a dish. Without `dish`: a new one. */
export function DishForm({
  action,
  uploadUrl,
  dish = null,
  photoUrl,
  category,
  categories,
  tags,
  translated,
  limits,
}: {
  action: (prev: ActionState, data: FormData) => Promise<ActionState>;
  uploadUrl: string;
  dish?: Item | null;
  photoUrl?: string;
  category: string;
  categories: CategoryChoice[];
  /** Marks of this website ("Végétarien"…): key → name. */
  tags: Record<string, string>;
  /** The website exists in other languages. */
  translated: boolean;
  limits: { name: number; description: number; addons: number };
}) {
  const [categoryId, setCategoryId] = useState(category);
  const [uploading, setUploading] = useState(false);
  const [addons, setAddons] = useState<AddonRow[]>(() =>
    (dish?.addons ?? []).map((a, i) => ({ key: i, from: i, name: a.name.fr, price: amountInput(a.amount) })),
  );
  const chosen = categories.find((c) => c.id === categoryId);
  const complete = chosen?.photos !== false;
  const lines = priceLines(chosen ?? {}, dish);
  const addAddon = () =>
    setAddons((rows) => [
      ...rows,
      { key: Math.max(-1, ...rows.map((r) => r.key)) + 1, from: "", name: "", price: "" },
    ]);

  return (
    <ActionForm action={action} className="space-y-4">
      <Card className="space-y-5">
        {complete && (
          <PhotoField uploadUrl={uploadUrl} current={photoUrl} busy={uploading} onBusy={setUploading} />
        )}
        <Field label="Nom" name="name" required maxLength={limits.name} defaultValue={dish?.name.fr} />
        <TextArea
          label={complete ? "Description" : "Description (facultatif)"}
          name="description"
          rows={3}
          required={complete && (!dish || Boolean(dish.description))}
          maxLength={limits.description}
          defaultValue={dish?.description?.fr}
          hint={
            translated &&
            "Un texte nouveau ou modifié s'affiche en français dans toutes les langues du site, jusqu'à sa traduction."
          }
        />
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-ink">Prix</legend>
          <div className="space-y-2">
            {lines.map(({ label, amount }) => (
              <PriceInput
                key={label?.fr ?? ""}
                label={label?.fr ?? ""}
                defaultValue={amount === undefined ? "" : amountInput(amount)}
                required={lines.length === 1 && (!dish || dish.prices.length > 0)}
              />
            ))}
          </div>
          {lines.length > 1 && (
            <p className="mt-1.5 text-xs text-muted">Laissez vide ce que vous ne proposez pas.</p>
          )}
          {dish && dish.prices.length === 0 && (
            <p className="mt-1.5 text-xs text-muted">Sans prix ici, votre site n&apos;en affiche pas.</p>
          )}
        </fieldset>
      </Card>

      <Card className="space-y-3">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Suppléments</h2>
          <p className="mt-1 text-sm text-muted">
            Ce que le client peut ajouter à ce plat, en payant plus. Facultatif.
          </p>
        </div>
        {addons.map((row, i) => (
          <div key={row.key} className="flex items-center gap-2">
            <input type="hidden" name="addon_from" value={row.from} />
            <input
              name="addon_name"
              aria-label={`Nom du supplément ${i + 1}`}
              placeholder="Fromage"
              maxLength={limits.name}
              defaultValue={row.name}
              className={cx(inputClass, "min-w-0 flex-1")}
            />
            <AmountInput name="addon_price" label={`Prix du supplément ${i + 1}`} defaultValue={row.price} />
            <button
              type="button"
              className={iconButtonClass()}
              aria-label={`Retirer le supplément ${i + 1}`}
              onClick={() => setAddons((rows) => rows.filter((r) => r.key !== row.key))}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        ))}
        {addons.length < limits.addons && (
          <button type="button" className={buttonClass("secondary", "min-h-10")} onClick={addAddon}>
            <Plus aria-hidden="true" />
            Ajouter un supplément
          </button>
        )}
      </Card>

      <Card className="space-y-5">
        {Object.keys(tags).length > 0 && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-ink">Mentions</legend>
            <div className="flex flex-wrap gap-2">
              {Object.entries(tags).map(([id, name]) => (
                <label
                  key={id}
                  className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-field px-3 text-sm text-ink has-checked:border-brand has-checked:bg-brand-soft"
                >
                  <input
                    type="checkbox"
                    name="tag"
                    value={id}
                    defaultChecked={dish?.tags?.includes(id)}
                    className="size-4 accent-brand"
                  />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <SelectField
          label="Catégorie"
          name="category"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      </Card>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SubmitButton pendingLabel="Enregistrement…" disabled={uploading}>
          {dish ? "Enregistrer" : "Ajouter à la carte"}
        </SubmitButton>
        <p className="text-sm text-muted">Rien ne change sur votre site avant la mise en ligne.</p>
      </div>
    </ActionForm>
  );
}

function PriceInput({
  label,
  defaultValue,
  required,
}: {
  label: string;
  defaultValue: string;
  required: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <input type="hidden" name="price_label" value={label} />
      <AmountInput
        name="price"
        label={label ? `Prix, ${label}` : "Prix"}
        defaultValue={defaultValue}
        required={required}
      />
      {label && <span className="text-sm text-ink-2">{label}</span>}
    </div>
  );
}

function AmountInput({
  name,
  label,
  ...input
}: {
  name: string;
  label: string;
  defaultValue: string;
  required?: boolean;
}) {
  return (
    <div className="relative w-28 shrink-0">
      <input
        name={name}
        aria-label={label}
        inputMode="decimal"
        autoComplete="off"
        maxLength={9}
        className={cx(inputClass, "pr-8 text-right tabular-nums")}
        {...input}
      />
      <span aria-hidden="true" className="absolute inset-y-0 right-3 grid place-items-center text-muted">
        €
      </span>
    </div>
  );
}
