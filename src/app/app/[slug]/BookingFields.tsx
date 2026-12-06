import { Field, Label, SelectField, TextArea } from "@/components/ui";
import { formatPhone } from "@/lib/phone";

export type BookingDefaults = {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string | null;
  date?: string;
  time?: string;
  partySize?: number;
  note?: string | null;
  lang?: string;
};

/** Fields shared by "add a booking" and "edit a booking" (dashboard, French). */
export function BookingFields({
  d,
  notifyLabel,
  notifyDefault,
}: {
  d: BookingDefaults;
  notifyLabel: string;
  notifyDefault: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Date" name="date" type="date" required defaultValue={d.date} />
        <Field label="Heure" name="time" type="time" step={900} required defaultValue={d.time} />
        <Field
          label="Personnes"
          name="partySize"
          type="number"
          min={1}
          max={500}
          required
          defaultValue={d.partySize ?? 2}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Prénom"
          name="firstName"
          required
          maxLength={60}
          defaultValue={d.firstName}
          autoComplete="off"
        />
        <Field
          label="Nom"
          name="lastName"
          required
          maxLength={60}
          defaultValue={d.lastName}
          autoComplete="off"
        />
        <Field
          label="Téléphone"
          name="phone"
          type="tel"
          required
          defaultValue={d.phone ? formatPhone(d.phone) : undefined}
          autoComplete="off"
        />
        <Field
          label="Email (facultatif)"
          name="email"
          type="email"
          defaultValue={d.email ?? ""}
          autoComplete="off"
        />
      </div>
      <TextArea
        label="Note du client"
        name="note"
        maxLength={500}
        defaultValue={d.note ?? ""}
        placeholder="Demandes spéciales, anniversaire, allergies…"
      />
      <SelectField
        label="Langue des messages au client"
        name="lang"
        defaultValue={d.lang ?? "fr"}
        className="sm:w-64"
      >
        <option value="fr">Français</option>
        <option value="en">English</option>
        <option value="ar">العربية</option>
      </SelectField>
      <div className="space-y-2">
        <Label className="flex items-center gap-2 font-normal">
          <input
            type="checkbox"
            name="notify"
            value="1"
            defaultChecked={notifyDefault}
            className="size-4 accent-stone-900"
          />
          {notifyLabel}
        </Label>
        <Label className="flex items-center gap-2 font-normal">
          <input type="checkbox" name="force" value="1" className="size-4 accent-stone-900" />
          Forcer même si la capacité est dépassée
        </Label>
      </div>
    </div>
  );
}
