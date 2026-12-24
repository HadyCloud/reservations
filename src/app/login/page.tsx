import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/core/auth";
import { loginAction } from "@/core/auth-actions";
import { AuthShell } from "@/core/components/AuthShell";
import { APP_VIEWPORT } from "@/core/components/brand";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Field } from "@/core/components/ui";

export const metadata = { title: "Connexion" };
export const viewport = APP_VIEWPORT;

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <AuthShell
      title="Connexion"
      footer={
        <Link className="underline underline-offset-4" href="/forgot">
          Mot de passe oublié ?
        </Link>
      }
    >
      <ActionForm action={loginAction} className="space-y-4">
        <Field label="Email" name="email" type="email" autoComplete="username" required autoFocus />
        <Field
          label="Mot de passe"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <SubmitButton className="w-full" pendingLabel="Connexion…">
          Se connecter
        </SubmitButton>
      </ActionForm>
    </AuthShell>
  );
}
