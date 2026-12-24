import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";
import { requirePlatformAdmin } from "@/core/auth";
import { Monogram } from "@/core/components/brand";
import { Badge, buttonClass, Card, PageTitle } from "@/core/components/ui";
import { db } from "@/core/env";
import { zonedNow } from "@/core/time";

export const metadata = { title: "Réservations" };

type Row = {
  slug: string;
  name: string;
  website: string;
  capacity: number;
  active: number;
  email_ok: number;
  pending: number;
  upcoming: number;
  members: number;
  activated: number;
};

export default async function AdminReservationsPage() {
  await requirePlatformAdmin();
  const today = zonedNow(new Date(), "Europe/Paris").date;
  const { results: rows } = await db()
    .prepare(
      `SELECT c.slug, r.name, r.website, r.capacity, r.active,
         (r.email_from IS NOT NULL AND r.brevo_key_enc IS NOT NULL) AS email_ok,
         (SELECT COUNT(*) FROM reservations x WHERE x.restaurant_id = r.id AND x.status = 'pending' AND x.date >= ?1) AS pending,
         (SELECT COUNT(*) FROM reservations x WHERE x.restaurant_id = r.id AND x.status = 'confirmed' AND x.date >= ?1) AS upcoming,
         (SELECT COUNT(*) FROM client_members m WHERE m.client_id = c.id) AS members,
         (SELECT COUNT(*) FROM client_members m JOIN users u ON u.id = m.user_id
           WHERE m.client_id = c.id AND u.password_hash IS NOT NULL) AS activated
       FROM restaurants r JOIN clients c ON c.id = r.client_id ORDER BY r.active DESC, r.name`,
    )
    .bind(today)
    .all<Row>();

  return (
    <div>
      <PageTitle
        aside={
          <Link href="/admin/reservations/new" className={buttonClass("primary")}>
            <Plus aria-hidden="true" />
            Nouveau restaurant
          </Link>
        }
      >
        Restaurants
      </PageTitle>
      {rows.length === 0 ? (
        <Card className="text-center">
          <p className="text-ink-2">Aucun restaurant pour l&apos;instant.</p>
          <p className="mt-1 text-sm text-muted">
            Ajoutez votre premier client : vous obtiendrez le code de la section « Réserver » à coller dans
            son site.
          </p>
          <Link href="/admin/reservations/new" className={buttonClass("primary", "mt-4")}>
            Ajouter un restaurant
          </Link>
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((r) => (
            <li key={r.slug}>
              <Card className="flex h-full flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Monogram name={r.name} tone="card" />
                    <div className="min-w-0">
                      <Link
                        href={`/admin/reservations/${r.slug}`}
                        className="font-display text-xl font-semibold tracking-tight text-ink hover:underline"
                      >
                        {r.name}
                      </Link>
                      <p className="truncate text-sm text-muted">{r.website.replace(/^https?:\/\//, "")}</p>
                    </div>
                  </div>
                  {r.active ? null : <Badge tone="cancelled">Désactivé</Badge>}
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge tone={r.pending ? "pending" : "neutral"}>{r.pending} en attente</Badge>
                  <Badge>{r.upcoming} à venir</Badge>
                  <Badge>{r.capacity} couverts</Badge>
                  <Badge tone={r.email_ok ? "confirmed" : "pending"}>
                    {r.email_ok ? "Emails configurés" : "Emails non configurés"}
                  </Badge>
                  <Badge tone={r.members && r.activated === r.members ? "neutral" : "pending"}>
                    {r.members === 0
                      ? "Aucun compte"
                      : `${r.activated}/${r.members} compte${r.members > 1 ? "s" : ""} activé${r.activated > 1 ? "s" : ""}`}
                  </Badge>
                </div>
                <div className="mt-auto flex flex-wrap gap-2">
                  <Link
                    href={`/admin/reservations/${r.slug}`}
                    className={buttonClass("secondary", "min-h-10")}
                  >
                    Fiche et code
                  </Link>
                  <Link href={`/app/${r.slug}`} className={buttonClass("ghost", "min-h-10")}>
                    Ouvrir l&apos;espace
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
