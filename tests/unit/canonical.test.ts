import { canonicalRedirect } from "@/lib/canonical";

const OLD = "https://reservations.example.workers.dev";
const NEW = "https://locabey.com";

describe("moving to the platform's own address", () => {
  it("sends dashboard pages opened on the old workers.dev address to PUBLIC_URL", () => {
    expect(canonicalRedirect("GET", `${OLD}/`, NEW)).toBe(`${NEW}/`);
    expect(canonicalRedirect("GET", `${OLD}/login`, NEW)).toBe(`${NEW}/login`);
    expect(canonicalRedirect("GET", `${OLD}/admin/maison-l`, NEW)).toBe(`${NEW}/admin/maison-l`);
    expect(canonicalRedirect("GET", `${OLD}/app/maison-l?date=2027-01-07&f=pending`, NEW)).toBe(
      `${NEW}/app/maison-l?date=2027-01-07&f=pending`,
    );
    expect(canonicalRedirect("HEAD", `${OLD}/desinscription/12.abc?lang=fr`, NEW)).toBe(
      `${NEW}/desinscription/12.abc?lang=fr`,
    );
  });

  it("sends every page of www. to the bare domain", () => {
    expect(canonicalRedirect("GET", "https://www.locabey.com/r/maison-l?embed=1", NEW)).toBe(
      `${NEW}/r/maison-l?embed=1`,
    );
    expect(canonicalRedirect("GET", "https://www.locabey.com/", NEW)).toBe(`${NEW}/`);
  });

  it("moves every page from http:// to https://, never the other way round", () => {
    expect(canonicalRedirect("GET", "http://locabey.com/login", NEW)).toBe(`${NEW}/login`);
    expect(canonicalRedirect("GET", "http://locabey.com/r/maison-l?embed=1", NEW)).toBe(
      `${NEW}/r/maison-l?embed=1`,
    );
    expect(canonicalRedirect("GET", "http://www.locabey.com/login", NEW)).toBe(`${NEW}/login`);
    expect(canonicalRedirect("GET", `${NEW}/login`, "http://locabey.com")).toBeNull();
    expect(canonicalRedirect("POST", "http://locabey.com/login", NEW)).toBeNull();
  });

  it("keeps the booking form, its API, embed.js and assets on every address", () => {
    for (const path of ["/r/maison-l", "/r/maison-l?embed=1", "/api/r/maison-l/availability", "/embed.js"])
      expect(canonicalRedirect("GET", `${OLD}${path}`, NEW)).toBeNull();
    expect(canonicalRedirect("GET", `${OLD}/_next/static/chunks/app.js`, NEW)).toBeNull();
    expect(canonicalRedirect("GET", `${OLD}/application`, NEW)).toBeNull();
  });

  it("changes nothing on the right address, locally, for form posts or without PUBLIC_URL", () => {
    expect(canonicalRedirect("GET", `${NEW}/admin`, NEW)).toBeNull();
    expect(canonicalRedirect("GET", "http://127.0.0.1:8788/admin", "http://127.0.0.1:8788")).toBeNull();
    expect(canonicalRedirect("GET", "http://localhost:3000/admin", NEW)).toBeNull();
    expect(canonicalRedirect("POST", `${OLD}/login`, NEW)).toBeNull();
    expect(canonicalRedirect("GET", `${OLD}/admin`, undefined)).toBeNull();
    expect(canonicalRedirect("GET", `${OLD}/admin`, "not a url")).toBeNull();
    // Before the switch, PUBLIC_URL is the workers.dev address itself.
    expect(canonicalRedirect("GET", `${OLD}/admin`, OLD)).toBeNull();
  });
});
