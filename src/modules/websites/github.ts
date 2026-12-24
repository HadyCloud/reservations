import { createSign } from "node:crypto";
import { MENU_PATH } from "./menu";
import { PHOTO_DIR } from "./photos";

/**
 * GitHub, through the platform's own GitHub App. Every request uses a token limited to one repository, valid for
 * an hour at most. The App can only read the build status and change files, and this file only lets it write
 * the menu and its photos.
 */

export type GithubApp = { id: number; slug: string; privateKey: string };
/** `api`: address of the API, replaced by a local one in the end-to-end tests. */
export type Github = { api: string; app: GithubApp };

export const GITHUB_API = "https://api.github.com";
export const GITHUB_WEB = "https://github.com";

/** The message is in French, for the platform admin. */
export class GithubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Call = { method?: string; body?: string; accept?: string; timeout?: number };

async function call(api: string, auth: string | null, path: string, o: Call = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${api}${path}`, {
      method: o.method ?? "GET",
      body: o.body,
      headers: {
        accept: o.accept ?? "application/vnd.github+json",
        "user-agent": "locabey",
        "x-github-api-version": "2022-11-28",
        ...(auth && { authorization: `Bearer ${auth}` }),
        ...(o.body && { "content-type": "application/json" }),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(o.timeout ?? 10_000),
    });
  } catch {
    throw new GithubError(0, "GitHub ne répond pas. Réessayez dans un instant.");
  }
  if (res.ok) return res;
  const { message } = (await res.json().catch(() => ({}))) as { message?: string };
  throw new GithubError(res.status, `GitHub a répondu : ${message ?? "erreur"} (${res.status}).`);
}

const json = async <T>(res: Promise<Response>) => (await (await res).json()) as T;

/* ---- The App ---- */

/** Description of the App, sent to GitHub by the admin's browser: GitHub shows it, then creates the App. */
export function appManifest(baseUrl: string) {
  return {
    name: "Locabey cartes",
    url: baseUrl,
    redirect_url: `${baseUrl}/admin/sites/github/callback`,
    setup_url: `${baseUrl}/admin/sites/github`,
    // Nothing is received from GitHub: the platform asks when it needs to know.
    hook_attributes: { url: `${baseUrl}/admin/sites/github`, active: false },
    public: false,
    default_permissions: { contents: "write", checks: "read" },
    default_events: [],
  };
}

/** Last step of the creation: exchanges the code GitHub gives for the App's key (once, within the hour). */
export async function createdApp(api: string, code: string): Promise<GithubApp> {
  const path = `/app-manifests/${encodeURIComponent(code)}/conversions`;
  const app = await json<{ id: number; slug: string; pem: string }>(
    call(api, null, path, { method: "POST" }),
  );
  return { id: app.id, slug: app.slug, privateKey: app.pem };
}

/** Proves to GitHub that the request comes from the App (RS256 JWT, 10 minutes at most). */
function appToken({ id, privateKey }: GithubApp): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  // A minute in the past, as GitHub recommends, in case the clocks differ.
  const iat = Math.floor(Date.now() / 1000) - 60;
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iat, exp: iat + 600, iss: String(id) })}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url")}`;
}

/* ---- Tokens ---- */

type Access = "read" | "write";
const tokens = new Map<string, { value: string; until: number }>();

async function repoToken({ api, app }: Github, repo: string, access: Access): Promise<string> {
  const key = [api, app.id, repo, access].join(" ");
  const cached = tokens.get(key);
  if (cached && cached.until > Date.now()) return cached.value;
  const jwt = appToken(app);
  const installation = await json<{ id: number }>(call(api, jwt, `/repos/${repo}/installation`)).catch(
    (e) => {
      if (e instanceof GithubError && e.status === 404) {
        throw new GithubError(
          404,
          `L'app GitHub n'a pas accès au repo ${repo} : ajoutez-le dans « GitHub ».`,
        );
      }
      throw e;
    },
  );
  const { token } = await json<{ token: string }>(
    call(api, jwt, `/app/installations/${installation.id}/access_tokens`, {
      method: "POST",
      body: JSON.stringify({
        repositories: [repo.split("/")[1]],
        permissions: { contents: access, checks: "read" },
      }),
    }),
  );
  tokens.set(key, { value: token, until: Date.now() + 50 * 60 * 1000 });
  return token;
}

/** Calls the API for one repository. A cached token can be refused (App reinstalled): one more try, with a new one. */
async function repoCall(gh: Github, repo: string, access: Access, path: string, o?: Call): Promise<Response> {
  try {
    return await call(gh.api, await repoToken(gh, repo, access), path, o);
  } catch (e) {
    if (!(e instanceof GithubError) || e.status !== 401) throw e;
    tokens.delete([gh.api, gh.app.id, repo, access].join(" "));
    return call(gh.api, await repoToken(gh, repo, access), path, o);
  }
}

async function graphql<T>(gh: Github, repo: string, access: Access, query: string, variables: object) {
  const res = await repoCall(gh, repo, access, "/graphql", {
    method: "POST",
    body: JSON.stringify({ query, variables }),
    // A publication carries its photos.
    timeout: 30_000,
  });
  return (await res.json()) as { data?: T | null; errors?: { message: string }[] };
}

/** The repositories the App can access ("owner/name"), by name. */
export async function listRepos({ api, app }: Github): Promise<string[]> {
  const jwt = appToken(app);
  const installations = await json<{ id: number }[]>(call(api, jwt, "/app/installations?per_page=100"));
  const lists = await Promise.all(
    installations.map(async ({ id }) => {
      const { token } = await json<{ token: string }>(
        call(api, jwt, `/app/installations/${id}/access_tokens`, {
          method: "POST",
          body: JSON.stringify({ permissions: { metadata: "read" } }),
        }),
      );
      const page = call(api, token, "/installation/repositories?per_page=100");
      return (await json<{ repositories: { full_name: string }[] }>(page)).repositories;
    }),
  );
  return lists
    .flat()
    .map((r) => r.full_name)
    .sort((a, b) => a.localeCompare(b));
}

/* ---- Files ---- */

/** Head of the branch, with the menu file (null when the repository has none yet). */
export type Head = { commit: string; menu: { blob: string; text: string } | null };

const HEAD_QUERY = `query ($owner: String!, $name: String!, $ref: String!, $path: String!) {
  repository(owner: $owner, name: $name) {
    ref(qualifiedName: $ref) {
      target { oid ... on Commit { file(path: $path) { oid object { ... on Blob { text isTruncated } } } } }
    }
  }
}`;

type HeadData = {
  repository: {
    ref: {
      target: {
        oid: string;
        file: { oid: string; object: { text: string | null; isTruncated: boolean } | null } | null;
      };
    } | null;
  } | null;
};

export async function readHead(gh: Github, repo: string, branch: string): Promise<Head> {
  const [owner, name] = repo.split("/");
  const variables = { owner, name, ref: `refs/heads/${branch}`, path: MENU_PATH };
  const { data, errors } = await graphql<HeadData>(gh, repo, "read", HEAD_QUERY, variables);
  if (errors?.length) throw new GithubError(422, `GitHub a répondu : ${errors[0]?.message}`);
  const target = data?.repository?.ref?.target;
  if (!target) throw new GithubError(404, `La branche « ${branch} » n'existe pas dans ${repo}.`);
  const file = target.file;
  if (!file) return { commit: target.oid, menu: null };
  if (file.object?.text == null || file.object.isTruncated) {
    throw new GithubError(422, `${MENU_PATH} n'est pas lisible (fichier trop gros ou pas du texte).`);
  }
  return { commit: target.oid, menu: { blob: file.oid, text: file.object.text } };
}

/** A file at a commit, or at the head of a branch. */
export function readFile(gh: Github, repo: string, ref: string, path: string): Promise<Response> {
  const file = path.split("/").map(encodeURIComponent).join("/");
  const url = `/repos/${repo}/contents/${file}?ref=${encodeURIComponent(ref)}`;
  return repoCall(gh, repo, "read", url, { accept: "application/vnd.github.raw+json" });
}

export async function fileExists(gh: Github, repo: string, ref: string, path: string): Promise<boolean> {
  try {
    await (await readFile(gh, repo, ref, path)).body?.cancel();
    return true;
  } catch (e) {
    if (e instanceof GithubError && e.status === 404) return false;
    throw e;
  }
}

export type RepoFile = { path: string; base64: string };

/** The only files the platform may write in a website's repository. */
const isOurs = (path: string) =>
  path === MENU_PATH || new RegExp(`^${PHOTO_DIR}/[a-z0-9-]+\\.(?:jpg|json)$`).test(path);

const COMMIT_MUTATION = `mutation ($input: CreateCommitOnBranchInput!, $path: String!) {
  createCommitOnBranch(input: $input) { commit { oid file(path: $path) { oid } } }
}`;

type CommitData = { createCommitOnBranch: { commit: { oid: string; file: { oid: string } | null } } | null };

/**
 * One commit on the branch, on top of `head`. Returns null when the branch has moved since `head` was read: read it
 * again, then retry. GitHub signs the commit and gives the App as its author.
 */
export async function commitFiles(
  gh: Github,
  repo: string,
  branch: string,
  c: { head: string; headline: string; body?: string; files: RepoFile[] },
): Promise<{ commit: string; menuBlob: string | null } | null> {
  const foreign = c.files.find((f) => !isOurs(f.path));
  if (foreign) throw new Error(`Refused to write ${foreign.path}`);
  const { data, errors } = await graphql<CommitData>(gh, repo, "write", COMMIT_MUTATION, {
    path: MENU_PATH,
    input: {
      branch: { repositoryNameWithOwner: repo, branchName: branch },
      expectedHeadOid: c.head,
      message: { headline: c.headline, body: c.body ?? "" },
      fileChanges: { additions: c.files.map((f) => ({ path: f.path, contents: f.base64 })) },
    },
  });
  const commit = data?.createCommitOnBranch?.commit;
  if (commit) return { commit: commit.oid, menuBlob: commit.file?.oid ?? null };
  if ((await readHead(gh, repo, branch)).commit !== c.head) return null;
  throw new GithubError(422, `GitHub a refusé le changement : ${errors?.[0]?.message ?? "erreur"}`);
}

/* ---- Build ---- */

type CheckRun = {
  status: string;
  conclusion: string | null;
  details_url: string | null;
  app: { slug?: string } | null;
};

export type Build = { state: "none" | "running" | "success" | "failure"; url: string | null };

/** Cloudflare's build for a commit, as Cloudflare reports it on GitHub. */
export async function readBuild(gh: Github, repo: string, commit: string): Promise<Build> {
  const path = `/repos/${repo}/commits/${commit}/check-runs?per_page=100`;
  const { check_runs } = await json<{ check_runs: CheckRun[] }>(repoCall(gh, repo, "read", path));
  const runs = check_runs.filter((r) => r.app?.slug?.startsWith("cloudflare"));
  const running = runs.find((r) => r.status !== "completed");
  if (running) return { state: "running", url: running.details_url };
  const failed = runs.find((r) => !["success", "neutral", "skipped"].includes(r.conclusion ?? ""));
  if (failed) return { state: "failure", url: failed.details_url };
  return { state: runs.length ? "success" : "none", url: runs[0]?.details_url ?? null };
}
