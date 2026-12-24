import { setupAction } from "@/core/auth-actions";
import { AuthShell } from "@/core/components/AuthShell";
import { APP_VIEWPORT } from "@/core/components/brand";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Field, Notice } from "@/core/components/ui";
import { db } from "@/core/env";

export const metadata = { title: "Installation" };
export const viewport = APP_VIEWPORT;

export default async function SetupPage() {
  const admin = await db().prepare("SELECT 1 AS x FROM users WHERE is_platform_admin = 1").first();
  return (
    <AuthShell title="Créer le compte administrateur">
      {admin ? (
        <Notice>
          Le compte administrateur existe déjà.{" "}
          <a className="underline" href="/login">
            Se connecter
          </a>
        </Notice>
      ) : (
        <ActionForm action={setupAction} className="space-y-4">
          <p className="text-sm text-muted">
            À faire une seule fois après le premier déploiement. Le code d&apos;installation est la valeur du
            secret <code className="rounded bg-surface-3 px-1">SETUP_TOKEN</code> dans Cloudflare.
          </p>
          <Field label="Code d'installation" name="token" type="password" required autoComplete="off" />
          <Field label="Votre nom" name="name" autoComplete="name" />
          <Field label="Votre email" name="email" type="email" autoComplete="username" required />
          <Field
            label="Mot de passe"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            hint="10 caractères minimum."
          />
          <SubmitButton className="w-full" pendingLabel="Création…">
            Créer mon compte
          </SubmitButton>
        </ActionForm>
      )}
    </AuthShell>
  );
}
