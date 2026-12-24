import { Card, Field } from "@/core/components/ui";

/** Account of the restaurateur, in the pages that create a client. */
export function OwnerFields({ required = false }: { required?: boolean }) {
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Compte du restaurateur</h2>
        <p className="mt-1 text-sm text-muted">
          Il reçoit un lien pour choisir son mot de passe (par email si les emails sont configurés, sinon vous
          lui envoyez le lien).
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={required ? "Email du restaurateur" : "Email du restaurateur (facultatif)"}
          name="owner_email"
          type="email"
          required={required}
          autoComplete="off"
        />
        <Field label="Son nom (facultatif)" name="owner_name" autoComplete="off" />
      </div>
    </Card>
  );
}
