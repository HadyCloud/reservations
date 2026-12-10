import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";
import { APP_VIEWPORT } from "@/components/brand";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Field } from "@/components/ui";
import { forgotAction } from "@/lib/auth-actions";

export const metadata = { title: "Mot de passe oublié" };
export const viewport = APP_VIEWPORT;

export default function ForgotPage() {
  return (
    <AuthShell
      title="Mot de passe oublié"
      footer={
        <Link className="underline underline-offset-4" href="/login">
          Retour à la connexion
        </Link>
      }
    >
      <ActionForm action={forgotAction} className="space-y-4">
        <Field label="Email" name="email" type="email" autoComplete="username" required />
        <SubmitButton className="w-full" pendingLabel="Envoi…">
          Recevoir un lien
        </SubmitButton>
      </ActionForm>
    </AuthShell>
  );
}
