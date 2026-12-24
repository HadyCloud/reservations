import { type Client, listMembers } from "@/core/clients";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Badge, Card, Field, SelectField } from "@/core/components/ui";
import { db } from "@/core/env";
import { addMemberAction, inviteLinkAction, removeMemberAction } from "./account-actions";

const loginFormat = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * The accounts of a client: activation links, access, new account. One account opens all its services.
 * Without `bookings`, there is no role to choose: "Équipe" only gives access to them.
 */
export async function AccountsCard({ client, bookings }: { client: Client; bookings: boolean }) {
  const members = await listMembers(db(), client.id);
  return (
    <Card className="space-y-4">
      <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Comptes</h2>
      {members.length === 0 && (
        <p className="text-sm text-muted">Aucun compte : ajoutez celui du restaurateur ci-dessous.</p>
      )}
      <ul className="divide-y divide-line">
        {members.map((m) => (
          <li key={m.id} className="space-y-2 py-3 first:pt-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-ink">{m.name || m.email}</span>
              {m.name && <span className="text-sm text-muted">{m.email}</span>}
              <Badge>{m.role === "owner" ? "Responsable" : "Équipe"}</Badge>
              {m.activated ? (
                <Badge tone="confirmed">Activé</Badge>
              ) : (
                <Badge tone="pending">Invitation en attente</Badge>
              )}
            </div>
            {m.last_login && (
              <p className="text-xs text-muted">
                Dernière connexion : {loginFormat.format(new Date(m.last_login))}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <ActionForm action={inviteLinkAction.bind(null, client.slug, m.id)} className="min-w-0 flex-1">
                <SubmitButton variant="secondary" className="min-h-10" pendingLabel="…">
                  {m.activated ? "Lien nouveau mot de passe" : "Lien d'activation"}
                </SubmitButton>
              </ActionForm>
              <ActionForm action={removeMemberAction.bind(null, client.slug, m.id)}>
                <SubmitButton
                  variant="danger"
                  className="min-h-10"
                  confirm={`Retirer l'accès de ${m.email} à ${client.name} ?`}
                >
                  Retirer
                </SubmitButton>
              </ActionForm>
            </div>
          </li>
        ))}
      </ul>
      <ActionForm
        action={addMemberAction.bind(null, client.slug)}
        className="space-y-3 border-t border-line pt-4"
      >
        <h3 className="font-semibold text-ink">Ajouter un compte</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Email" name="email" type="email" required autoComplete="off" />
          <Field label="Nom (facultatif)" name="name" autoComplete="off" />
          {bookings && (
            <SelectField label="Rôle" name="role" defaultValue="owner" className="sm:col-span-2">
              <option value="owner">Responsable (carte et réglages compris)</option>
              <option value="staff">Équipe (réservations seulement)</option>
            </SelectField>
          )}
        </div>
        <SubmitButton variant="secondary" pendingLabel="Ajout…">
          Ajouter et inviter
        </SubmitButton>
      </ActionForm>
    </Card>
  );
}
