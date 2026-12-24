/**
 * Server for `pnpm e2e` (run `pnpm cf:build` first): a fresh local D1, separate from the one `wrangler dev`
 * uses, with Maison L seeded, then the Workers build on :8788 with test-only secrets.
 */
import { execFileSync, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { FakeGithub } from "../tests/fake-github.ts";
import { jpeg, MENU } from "../tests/menu-fixture.ts";

const PERSIST = ".wrangler/e2e";
const PORT = "8788";

// GitHub, Cloudflare's build and the public website of the first repository, all fake: tests/fake-github.ts.
const github = new FakeGithub();
for (const repo of ["locabey/site-seul", "locabey/maison-l"]) {
  github.add(repo, {
    "content/carte.json": `${JSON.stringify(MENU, null, 2)}\n`,
    "public/images/houmous-480.jpg": Buffer.from(jpeg(480, 480), "base64"),
    "src/index.ts": "// the website",
  });
}
await github.start(4100);

// Test-only values, never used outside this local server.
const VARS = {
  SETUP_TOKEN: "e2e-setup",
  SESSION_SECRET: "e2e-only-session-secret-0123456789",
  ENCRYPTION_KEY: "ZTJlLW9ubHktZW5jcnlwdGlvbi1rZXktMzJieXRlcyE=", // "e2e-only-encryption-key-32bytes!"
  PUBLIC_URL: `http://127.0.0.1:${PORT}`,
  // Emails are logged instead of sent (no Brevo call from the tests).
  EMAIL_DRY_RUN: "1",
  GITHUB_API_URL: github.url,
  GITHUB_WEB_URL: github.url,
};

rmSync(PERSIST, { recursive: true, force: true });
execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", `--persist-to=${PERSIST}`], {
  stdio: "inherit",
});
// The fake restaurant site of the tests lives on http://localhost:4000.
execFileSync(
  "node",
  ["scripts/seed-maison-l.ts", "--allow=http://localhost:4000", `--persist-to=${PERSIST}`],
  {
    stdio: "inherit",
  },
);

const server = spawn(
  "npx",
  [
    "wrangler",
    "dev",
    "--port",
    PORT,
    "--ip",
    "127.0.0.1",
    `--persist-to=${PERSIST}`,
    ...Object.entries(VARS).flatMap(([k, v]) => ["--var", `${k}:${v}`]),
  ],
  { stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 0));
