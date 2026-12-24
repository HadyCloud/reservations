import { ExternalLink } from "lucide-react";
import { requirePlatformAdmin } from "@/core/auth";
import { buttonClass, Card, Notice, PageTitle } from "@/core/components/ui";
import { github } from "@/modules/websites/access";
import { githubWeb, newAppForm } from "@/modules/websites/connect";
import { type Github, GithubError, listRepos } from "@/modules/websites/github";

export const metadata = { title: "GitHub" };

export default async function GithubPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requirePlatformAdmin();
  const [gh, { error }] = await Promise.all([github(), searchParams]);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle>Connexion GitHub</PageTitle>
      {error && (
        <Notice tone="error">La connexion n&apos;a pas abouti : recommencez depuis cette page.</Notice>
      )}
      {gh ? <Connected gh={gh} /> : <NotConnected userId={user.id} />}
    </div>
  );
}

async function NotConnected({ userId }: { userId: number }) {
  const { action, manifest } = await newAppForm(userId);
  return (
    <Card className="space-y-4">
      <p className="text-sm text-ink-2">
        L&apos;appli écrit les cartes dans vos repos avec une app GitHub à vous. Elle ne peut toucher
        qu&apos;aux repos que vous choisissez, et n&apos;y change que la carte et ses photos.
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-2">
        <li>GitHub s&apos;ouvre : confirmez la création de l&apos;app.</li>
        <li>De retour ici, choisissez les repos des sites de vos clients.</li>
      </ol>
      <form action={action} method="post">
        <input type="hidden" name="manifest" value={manifest} />
        <button type="submit" className={buttonClass("primary")}>
          Connecter GitHub
        </button>
      </form>
    </Card>
  );
}

async function Connected({ gh }: { gh: Github }) {
  let repos: string[] = [];
  let problem: string | null = null;
  try {
    repos = await listRepos(gh);
  } catch (e) {
    if (!(e instanceof GithubError)) throw e;
    problem = e.message;
  }
  return (
    <Card className="space-y-4">
      {problem ? (
        <Notice tone="error">{problem}</Notice>
      ) : (
        <>
          <Notice tone={repos.length ? "ok" : "warn"}>
            {repos.length
              ? "GitHub est connecté."
              : "L'app GitHub est créée. Il reste à choisir les repos des sites."}
          </Notice>
          {repos.length > 0 && (
            <div>
              <h2 className="font-semibold text-ink">Repos accessibles</h2>
              <ul className="mt-1 list-disc pl-5 text-sm text-ink-2">
                {repos.map((repo) => (
                  <li key={repo}>{repo}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <a
        href={`${githubWeb()}/apps/${gh.app.slug}/installations/new`}
        className={buttonClass(repos.length ? "secondary" : "primary")}
      >
        Choisir les repos
        <ExternalLink aria-hidden="true" />
      </a>
    </Card>
  );
}
