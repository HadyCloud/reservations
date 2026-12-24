import { createHash, createVerify, generateKeyPairSync } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A GitHub small enough for the tests: one GitHub App, repositories in memory, the few endpoints
 * src/modules/websites/github.ts calls, and a public website that shows the commit it was "deployed" from.
 * It refuses what the real one refuses: a bad signature, a repository outside the token, an outdated head.
 */

type Commit = { oid: string; message: string; files: Map<string, Buffer>; changed: string[]; author: string };
type Token = { repos: string[] | null; permissions: Record<string, string> };

const sha1 = (data: Buffer | string) => createHash("sha1").update(data).digest("hex");
const blobId = (data: Buffer) => sha1(Buffer.concat([Buffer.from(`blob ${data.length}\0`), data]));

export class FakeRepo {
  commits: Commit[] = [];
  /** Build of the latest commits, as Cloudflare reports it. */
  build: "none" | "running" | "success" | "failure" = "running";
  /** Commit the public website was built from. */
  deployed: Commit | null = null;
  readonly name: string;
  readonly branch: string;

  constructor(name: string, branch: string, files: Record<string, string | Buffer>) {
    this.name = name;
    this.branch = branch;
    this.push(files, "Initial commit");
    this.deploy();
  }

  get head(): Commit {
    return this.commits.at(-1) as Commit;
  }

  /** Somebody (or the App) pushes files. */
  push(files: Record<string, string | Buffer>, message = "Edit", author = "someone"): Commit {
    const next = new Map(this.commits.at(-1)?.files);
    for (const [path, data] of Object.entries(files)) next.set(path, Buffer.from(data));
    const oid = sha1(`${this.name}${this.commits.length}${message}`);
    this.commits.push({ oid, message, files: next, changed: Object.keys(files).sort(), author });
    return this.head;
  }

  /** The website now shows the last commit. */
  deploy() {
    this.deployed = this.head;
    this.build = "success";
  }

  read(path: string): string {
    return this.head.files.get(path)?.toString("utf8") ?? "";
  }

  json<T>(path: string): T {
    return JSON.parse(this.read(path)) as T;
  }
}

export class FakeGithub {
  readonly appId = 4242;
  readonly slug = "locabey-cartes";
  readonly keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  readonly repos = new Map<string, FakeRepo>();
  readonly tokens = new Map<string, Token>();
  /** "METHOD /path" of every request, oldest first. */
  readonly requests: string[] = [];
  /** Answers every request with this status instead, when set. */
  down: number | null = null;
  /** Runs just before the next commit is created (somebody else pushing at the same moment). */
  beforeCommit: (() => void) | null = null;
  /** Manifest received by the "create a GitHub App" page. */
  manifest: Record<string, unknown> | null = null;
  url = "";
  private server: Server | null = null;

  get privateKey(): string {
    return this.keys.privateKey.export({ type: "pkcs1", format: "pem" }).toString();
  }

  add(name: string, files: Record<string, string | Buffer>, branch = "main"): FakeRepo {
    const repo = new FakeRepo(name, branch, files);
    this.repos.set(name, repo);
    return repo;
  }

  async start(port = 0): Promise<this> {
    this.server = createServer(async (req, res) => {
      const { status, body, type, location } = await this.answer(req, await read(req));
      res.statusCode = status;
      if (location) res.setHeader("location", location);
      res.setHeader("content-type", type ?? "application/json");
      res.end(Buffer.isBuffer(body) ? body : typeof body === "string" ? body : JSON.stringify(body));
    });
    await new Promise<void>((resolve) => this.server?.listen(port, "127.0.0.1", resolve));
    this.url = `http://localhost:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise((resolve) => this.server?.close(resolve));
  }

  /** Address of the public website of a repository. */
  site(repo: FakeRepo): string {
    return `${this.url}/site/${repo.name}`;
  }

  private async answer(req: IncomingMessage, raw: string): Promise<Answer> {
    const url = new URL(req.url ?? "/", this.url);
    const path = decodeURIComponent(url.pathname);
    // Public websites: at /site/<owner>/<name>, and the first one at the root (the admin only takes an origin).
    let m = /^(?:\/site\/([\w-]+\/[\w-]+))?(\/carte-photos\/.*)$/.exec(path);
    if (m) {
      const repo = this.repos.get(m[1] ?? "") ?? [...this.repos.values()][0];
      const file = repo?.deployed?.files.get(`public${m[2]}`);
      // Like many websites, a page rather than an error for an unknown address.
      return file ? { status: 200, body: file, type: mime(path) } : { status: 200, body: "<h1>Accueil</h1>" };
    }
    m = /^\/control\/([\w-]+\/[\w-]+)$/.exec(path);
    if (m) return this.control(this.repos.get(m[1] ?? "") as FakeRepo, JSON.parse(raw || "{}"));
    this.requests.push(`${req.method} ${path}`);
    if (this.down) return { status: this.down, body: { message: "Service unavailable" } };
    if (path === "/settings/apps/new" && req.method === "POST") {
      this.manifest = JSON.parse(new URLSearchParams(raw).get("manifest") ?? "null");
      const back = `${this.manifest?.redirect_url}?code=e2e-code&state=${url.searchParams.get("state")}`;
      return { status: 302, body: "", location: back };
    }
    if (path === "/app-manifests/e2e-code/conversions" && req.method === "POST") {
      return { status: 201, body: { id: this.appId, slug: this.slug, pem: this.privateKey } };
    }

    const auth = req.headers.authorization?.replace("Bearer ", "") ?? "";
    m = /^\/repos\/([\w-]+\/[\w-]+)\/installation$/.exec(path);
    if (m || path.startsWith("/app/")) {
      if (!this.isApp(auth))
        return { status: 401, body: { message: "A JSON web token could not be decoded" } };
      if (m) return this.repos.has(m[1] ?? "") ? { status: 200, body: { id: 77 } } : NOT_FOUND;
      if (path === "/app/installations") return { status: 200, body: [{ id: 77 }] };
      if (path === "/app/installations/77/access_tokens") {
        const { repositories = null, permissions } = JSON.parse(raw || "{}");
        const token = `ghs_${this.tokens.size}_${sha1(raw).slice(0, 8)}`;
        this.tokens.set(token, { repos: repositories, permissions });
        return { status: 201, body: { token, expires_at: new Date(Date.now() + 3_600_000).toISOString() } };
      }
      return NOT_FOUND;
    }

    const token = this.tokens.get(auth);
    if (!token) return { status: 401, body: { message: "Bad credentials" } };
    if (path === "/installation/repositories") {
      return { status: 200, body: { repositories: [...this.repos.keys()].map((n) => ({ full_name: n })) } };
    }
    if (path === "/graphql") return this.graphql(token, JSON.parse(raw));
    m = /^\/repos\/([\w-]+\/[\w-]+)\/(contents|commits)\/(.+)$/.exec(path);
    const repo = m && this.repoOf(token, m[1] ?? "");
    if (!m || !repo) return NOT_FOUND;
    if (m[2] === "contents") {
      const ref = url.searchParams.get("ref");
      const commit = ref === repo.branch ? repo.head : repo.commits.find((c) => c.oid === ref);
      const file = commit?.files.get(m[3] ?? "");
      return file ? { status: 200, body: file, type: "application/vnd.github.raw+json" } : NOT_FOUND;
    }
    if (token.permissions.checks !== "read") return { status: 403, body: { message: "Not accessible" } };
    const done = repo.build === "success" || repo.build === "failure";
    const run = {
      status: done ? "completed" : "in_progress",
      conclusion: done ? repo.build : null,
      details_url: "https://dash.cloudflare.com/build/1",
      app: { slug: "cloudflare-workers-and-pages" },
    };
    return { status: 200, body: { check_runs: repo.build === "none" ? [] : [run] } };
  }

  /** For the end-to-end tests, which run in another process: plays the part of Cloudflare, shows the commits. */
  private control(
    repo: FakeRepo,
    order: { deploy?: boolean; build?: FakeRepo["build"]; menu?: unknown },
  ): Answer {
    if (order.menu) repo.push({ "content/carte.json": JSON.stringify(order.menu) }, "Edit the menu");
    if (order.deploy) repo.deploy();
    if (order.build) repo.build = order.build;
    const commits = repo.commits.map(({ message, changed, author }) => ({ message, changed, author }));
    return { status: 200, body: { commits, menu: repo.json("content/carte.json") } };
  }

  private graphql(token: Token, { query, variables: v }: { query: string; variables: Variables }): Answer {
    if (!query.includes("createCommitOnBranch")) {
      const repo = this.repoOf(token, `${v.owner}/${v.name}`);
      const file = repo?.head.files.get(v.path);
      const target = repo && {
        oid: repo.head.oid,
        file: file
          ? { oid: blobId(file), object: { text: file.toString("utf8"), isTruncated: false } }
          : null,
      };
      const ref = repo && v.ref === `refs/heads/${repo.branch}` ? { target } : null;
      return { status: 200, body: { data: { repository: repo ? { ref } : null } } };
    }
    const { branch, expectedHeadOid, message, fileChanges } = v.input;
    const repo = this.repoOf(token, branch.repositoryNameWithOwner);
    if (!repo || token.permissions.contents !== "write") {
      const errors = [{ type: "FORBIDDEN", message: "Resource not accessible by integration" }];
      return { status: 200, body: { data: { createCommitOnBranch: null }, errors } };
    }
    this.beforeCommit?.();
    this.beforeCommit = null;
    if (expectedHeadOid !== repo.head.oid) {
      const errors = [{ type: "STALE_DATA", message: `Expected branch to point to "${repo.head.oid}"` }];
      return { status: 200, body: { data: { createCommitOnBranch: null }, errors } };
    }
    const files = Object.fromEntries(
      fileChanges.additions.map((f) => [f.path, Buffer.from(f.contents, "base64")]),
    );
    repo.build = "running";
    const text = [message.headline, message.body].filter(Boolean).join("\n\n");
    const commit = repo.push(files, text, `${this.slug}[bot]`);
    const menu = commit.files.get(v.path);
    const done = { oid: commit.oid, file: menu ? { oid: blobId(menu) } : null };
    return { status: 200, body: { data: { createCommitOnBranch: { commit: done } } } };
  }

  private repoOf(token: Token, name: string): FakeRepo | undefined {
    const allowed = token.repos === null || token.repos.includes(name.split("/")[1] ?? "");
    return allowed ? this.repos.get(name) : undefined;
  }

  private isApp(jwt: string): boolean {
    const [header = "", payload = "", signature = ""] = jwt.split(".");
    if (!payload) return false;
    const { iss, iat, exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
    const now = Date.now() / 1000;
    const signed = createVerify("RSA-SHA256")
      .update(`${header}.${payload}`)
      .verify(this.keys.publicKey, signature, "base64url");
    return signed && iss === String(this.appId) && iat <= now && exp > now && exp - now <= 600;
  }
}

type Variables = {
  owner: string;
  name: string;
  ref: string;
  path: string;
  input: {
    branch: { repositoryNameWithOwner: string };
    expectedHeadOid: string;
    message: { headline: string; body?: string };
    fileChanges: { additions: { path: string; contents: string }[] };
  };
};
type Answer = { status: number; body: unknown; type?: string; location?: string };
const NOT_FOUND: Answer = { status: 404, body: { message: "Not Found" } };
const mime = (path: string) => (path.endsWith(".json") ? "application/json" : "image/jpeg");

async function read(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}
