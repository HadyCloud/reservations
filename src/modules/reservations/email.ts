import { decryptSecret } from "@/core/crypto";
import { encryptionKey, env } from "@/core/env";
import type { Restaurant } from "./repo";

export type EmailContent = { subject: string; html: string; text: string };
export type SendResult = { ok: true } | { ok: false; skipped?: boolean; error: string };

/** Is this restaurant able to send emails (sender + its own Brevo key)? */
export function canEmail(r: Pick<Restaurant, "email_from" | "brevo_key_enc">): boolean {
  return Boolean(r.email_from && r.brevo_key_enc);
}

/**
 * Sends a transactional email through the restaurant's own Brevo account, from its own address,
 * with replies going to its reservation email. Without email settings the message is only logged.
 */
export async function sendRestaurantEmail(
  r: Restaurant,
  to: { email: string; name?: string },
  content: EmailContent,
  /** Outside a request (scheduled jobs) the caller passes the Worker's secrets. */
  opts?: { encryptionKey?: string; dryRun?: boolean },
): Promise<SendResult> {
  if (!canEmail(r)) {
    console.log(
      `[email not sent: ${r.slug} has no email settings] to=${to.email} subject="${content.subject}"`,
    );
    return { ok: false, skipped: true, error: "Email non configuré pour ce restaurant" };
  }
  // EMAIL_DRY_RUN (local end-to-end tests only): log instead of calling Brevo.
  if (opts?.dryRun ?? dryRunFromEnv()) {
    console.log(`[email dry run] ${r.slug} to=${to.email} subject="${content.subject}"`);
    return { ok: true };
  }
  let apiKey: string;
  try {
    apiKey = await decryptSecret(r.brevo_key_enc ?? "", opts?.encryptionKey ?? encryptionKey());
  } catch {
    return { ok: false, error: "Clé Brevo illisible : saisissez-la à nouveau dans l'admin" };
  }
  let res: Response;
  try {
    res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: r.email_from_name || r.name, email: r.email_from },
        to: [to.name ? { email: to.email, name: to.name } : { email: to.email }],
        replyTo: { email: r.reservation_email, name: r.name },
        subject: content.subject,
        htmlContent: content.html,
        textContent: content.text,
      }),
    });
  } catch (e) {
    console.error(`[brevo unreachable] ${r.slug}:`, e);
    return { ok: false, error: "Brevo est injoignable pour le moment. Réessayez dans quelques minutes." };
  }
  if (res.ok) return { ok: true };
  const detail = await res.text().catch(() => "");
  console.error(`[brevo ${res.status}] ${r.slug}: ${detail.slice(0, 300)}`);
  return { ok: false, error: brevoError(res.status, detail) };
}

function dryRunFromEnv(): boolean {
  try {
    return env().EMAIL_DRY_RUN === "1";
  } catch {
    return false;
  }
}

/** Plain-French explanation of the usual Brevo refusals. */
function brevoError(status: number, detail: string): string {
  if (status === 401 && /ip/i.test(detail)) {
    return "Brevo bloque les envois depuis une adresse IP inconnue. Dans Brevo, désactivez le blocage des IP inconnues (Sécurité → IP autorisées), puis réessayez.";
  }
  if (status === 401)
    return "Clé API Brevo refusée : vérifiez-la ou créez-en une nouvelle, puis enregistrez-la à nouveau.";
  if (status === 400 && /sender/i.test(detail)) {
    return "Brevo refuse l'expéditeur : ajoutez et validez cette adresse dans Brevo (menu Expéditeurs), puis réessayez.";
  }
  return `Brevo a refusé l'envoi (${status}). ${detail.slice(0, 200)}`;
}
