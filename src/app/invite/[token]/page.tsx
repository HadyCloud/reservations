import { AuthShell } from "@/components/AuthShell";
import { APP_VIEWPORT } from "@/components/brand";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Field, Notice } from "@/components/ui";
import { findUserToken } from "@/lib/auth";
import { setPasswordAction } from "@/lib/auth-actions";

export const metadata = { title: "Choisir un mot de passe" };
export const viewport = APP_VIEWPORT;

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findUserToken(token);
  if (!found) {
    return (
      <AuthShell title="Lien expiré">
        <Notice tone="warn">
          Ce lien n&apos;est plus valable. Demandez un nouveau lien à votre administrateur.
        </Notice>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={found.purpose === "invite" ? "Activer votre compte" : "Nouveau mot de passe"}>
      <ActionForm action={setPasswordAction.bind(null, token)} className="space-y-4">
        <p className="text-sm text-muted">
          Compte : <strong className="text-ink">{found.email}</strong>
        </p>
        <input type="email" name="username" value={found.email} autoComplete="username" readOnly hidden />
        <Field
          label="Mot de passe"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          hint="10 caractères minimum."
        />
        <Field
          label="Confirmer le mot de passe"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
        />
        <SubmitButton className="w-full" pendingLabel="Enregistrement…">
          Enregistrer et me connecter
        </SubmitButton>
      </ActionForm>
    </AuthShell>
  );
}
