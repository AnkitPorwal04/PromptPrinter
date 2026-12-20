import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GithubImportError,
  fetchRepoSnapshot,
  parseGithubRepoUrl,
  selectSignalFiles,
  summarizeTree,
  withRequestTimeout,
} from "@/server/brain/github";

// M-11 (Audit 06.09.2026): `signal ?? AbortSignal.timeout(...)` sah aus wie
// ein Rueckfall, war aber ein Ersatz — wenn ein Aufrufer-Signal vorlag (der
// einzige Produktionsaufrufer reicht immer eines durch), gab die alte Zeile
// GENAU DASSELBE Objekt zurueck, der 15s-Timeout existierte dann gar nicht.
describe("withRequestTimeout", () => {
  it("gibt ein NEUES, zusammengefuehrtes Signal zurueck statt des Aufrufer-Signals unveraendert", () => {
    const controller = new AbortController();
    const merged = withRequestTimeout(controller.signal);
    expect(merged).not.toBe(controller.signal);
  });

  it("bricht ab, sobald der Aufrufer selbst abbricht", () => {
    const controller = new AbortController();
    const merged = withRequestTimeout(controller.signal);
    expect(merged.aborted).toBe(false);
    controller.abort();
    expect(merged.aborted).toBe(true);
  });

  it("liefert ein funktionierendes Signal auch ganz ohne Aufrufer-Signal", () => {
    expect(withRequestTimeout(undefined).aborted).toBe(false);
  });
});

describe("parseGithubRepoUrl", () => {
  it("accepts the forms a person actually pastes", () => {
    for (const input of [
      "https://github.com/vercel/next.js",
      "http://github.com/vercel/next.js",
      "https://www.github.com/vercel/next.js",
      "github.com/vercel/next.js",
      "https://github.com/vercel/next.js.git",
      "git@github.com:vercel/next.js.git",
      "vercel/next.js",
      "  https://github.com/vercel/next.js/  ",
    ]) {
      expect(parseGithubRepoUrl(input), input).toEqual({
        owner: "vercel",
        repo: "next.js",
        url: "https://github.com/vercel/next.js",
      });
    }
  });

  it("throws away everything after owner/repo instead of interpreting it", () => {
    expect(parseGithubRepoUrl("https://github.com/vercel/next.js/tree/canary/packages")).toEqual({
      owner: "vercel",
      repo: "next.js",
      url: "https://github.com/vercel/next.js",
    });
  });

  // Das ist der eigentliche Sicherheitstest dieser Funktion: ihr Ergebnis
  // bestimmt, welche URL der Server gleich aufruft. Was hier durchkaeme,
  // waere die naechste SSRF-Luecke (vgl. Kritik-Pass S-1).
  it("refuses anything that is not github.com", () => {
    for (const input of [
      "https://evil.com/vercel/next.js",
      "http://169.254.169.254/latest/meta-data",
      "https://github.com.evil.com/vercel/next.js",
      "evil.com/vercel/next.js",
      "file:///etc/passwd",
      "//evil.com/vercel/next.js",
      "https://localhost/a/b",
      "git@evil.com:vercel/next.js",
      "javascript:alert(1)//a/b",
    ]) {
      expect(parseGithubRepoUrl(input), input).toBeNull();
    }
  });

  it("refuses names outside GitHub's own alphabet", () => {
    for (const input of [
      "vercel",
      "",
      "   ",
      "vercel/",
      "/next.js",
      "ver cel/next.js",
      "../../etc/passwd",
      "-vercel/next.js",
      `${"a".repeat(120)}/repo`,
      `owner/${"b".repeat(120)}`,
      `https://github.com/${"x".repeat(400)}/y`,
    ]) {
      expect(parseGithubRepoUrl(input), input).toBeNull();
    }
  });

  it("never returns a url it did not build itself", () => {
    // Selbst wenn die Eingabe Unsinn hinter dem Repo traegt, ist die
    // kanonische URL neu zusammengesetzt, nicht durchgereicht.
    const ref = parseGithubRepoUrl("https://github.com/owner/repo?x=1#y");
    expect(ref?.url).toBe("https://github.com/owner/repo");
  });
});

describe("selectSignalFiles", () => {
  it("prefers manifests over prose, in that order", () => {
    const chosen = selectSignalFiles(["README.md", "tsconfig.json", "package.json"]);
    expect(chosen[0]).toBe("package.json");
    expect(chosen.indexOf("tsconfig.json")).toBeLessThan(chosen.indexOf("README.md"));
  });

  it("prefers the root copy over a nested one of the same name", () => {
    const chosen = selectSignalFiles(["apps/web/package.json", "package.json"]);
    expect(chosen[0]).toBe("package.json");
  });

  // Beim ersten echten Lauf gegen dieses Repo gingen 5 von 14 Plaetzen an
  // README.md-Dateien aus .claude/skills/*/ui_kits/* — fuenf Beschreibungen
  // desselben UI-Kits, die ueber den Stack nichts sagten und Dateien
  // verdraengten, die etwas gesagt haetten.
  it("does not let one filename eat the whole budget", () => {
    const chosen = selectSignalFiles([
      "README.md",
      "a/README.md",
      "b/README.md",
      "c/README.md",
      "d/README.md",
      "package.json",
      "tsconfig.json",
    ]);
    expect(chosen.filter((p) => p.toLowerCase().endsWith("readme.md"))).toHaveLength(2);
    expect(chosen).toContain("package.json");
    expect(chosen).toContain("tsconfig.json");
  });

  // Ein Monorepo hat je Workspace ein Manifest; genau ein zweites soll noch
  // mitkommen.
  it("still keeps a second manifest for the monorepo case", () => {
    const chosen = selectSignalFiles(["package.json", "apps/web/package.json", "apps/api/package.json"]);
    expect(chosen).toEqual(["package.json", "apps/api/package.json"]);
  });

  it("respects the overall cap", () => {
    const paths = Array.from({ length: 40 }, (_, i) => `pkg${i}/tsconfig.json`);
    expect(selectSignalFiles(paths, 14).length).toBeLessThanOrEqual(14);
  });

  it("returns nothing when a repo carries no signal files at all", () => {
    expect(selectSignalFiles(["src/index.rb", "lib/thing.rb"])).toEqual([]);
  });
});

describe("summarizeTree", () => {
  it("condenses paths into directory shape and file types", () => {
    const summary = summarizeTree([
      "src/app/page.tsx",
      "src/app/layout.tsx",
      "src/features/chat/chat.tsx",
      "package.json",
    ]);
    expect(summary).toContain("src/app (2)");
    expect(summary).toContain("src/features (1)");
    expect(summary).toContain("(root) (1)");
    expect(summary).toContain(".tsx 3");
  });

  it("stays within its budget for a large repo", () => {
    const paths = Array.from({ length: 5000 }, (_, i) => `dir${i % 300}/sub/file${i}.ts`);
    expect(summarizeTree(paths).length).toBeLessThanOrEqual(2000);
  });

  it("handles files without an extension", () => {
    expect(() => summarizeTree(["Dockerfile", "LICENSE"])).not.toThrow();
  });
});

describe("fetchRepoSnapshot", () => {
  const ref = { owner: "acme", repo: "app", url: "https://github.com/acme/app" };
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
    return {
      ok: (init.status ?? 200) < 400,
      status: init.status ?? 200,
      headers: new Headers(init.headers ?? {}),
      json: async () => body,
      text: async () => JSON.stringify(body),
    } as unknown as Response;
  }

  function textResponse(text: string, status = 200) {
    return {
      ok: status < 400,
      status,
      headers: new Headers(),
      text: async () => text,
    } as unknown as Response;
  }

  it("reads metadata, tree and the signal files", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          default_branch: "main",
          description: "An app",
          language: "TypeScript",
          topics: ["nextjs"],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          tree: [
            { path: "package.json", type: "blob" },
            { path: "README.md", type: "blob" },
            { path: "src/app/page.tsx", type: "blob" },
            { path: "node_modules/left-pad/index.js", type: "blob" },
            { path: "src", type: "tree" },
          ],
        })
      )
      .mockResolvedValue(textResponse('{"name":"app"}'));

    const snapshot = await fetchRepoSnapshot(ref);

    expect(snapshot.primaryLanguage).toBe("TypeScript");
    expect(snapshot.defaultBranch).toBe("main");
    expect(snapshot.topics).toEqual(["nextjs"]);
    // node_modules und Verzeichniseintraege zaehlen nicht mit.
    expect(snapshot.fileCount).toBe(3);
    expect(snapshot.files.map((f) => f.path).sort()).toEqual(["README.md", "package.json"]);
  });

  // M-13 (Audit 06.09.2026): stand vorher auf defaultBranch (z.B. "main"),
  // fuer jedes Repo bei jedem Lauf unveraenderlich — ein Gedaechtnis konnte
  // sich damit nie als veraltet erkennen, obwohl Migration 0037 genau das
  // von der Spalte verlangt.
  it("nimmt die echte Baum-SHA aus der Tree-Antwort, nicht den Branch-Namen", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }))
      .mockResolvedValueOnce(
        jsonResponse({
          sha: "a1b2c3d4e5f6",
          tree: [{ path: "package.json", type: "blob" }],
        })
      )
      .mockResolvedValue(textResponse("{}"));

    const snapshot = await fetchRepoSnapshot(ref);

    expect(snapshot.sha).toBe("a1b2c3d4e5f6");
    expect(snapshot.sha).not.toBe(snapshot.defaultBranch);
  });

  it("faellt auf den Branch-Namen zurueck, wenn die Tree-Antwort ausnahmsweise keine SHA traegt", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }))
      .mockResolvedValueOnce(jsonResponse({ tree: [{ path: "package.json", type: "blob" }] }))
      .mockResolvedValue(textResponse("{}"));

    const snapshot = await fetchRepoSnapshot(ref);

    expect(snapshot.sha).toBe("main");
  });

  // Nur die ersten beiden Requests duerfen gegen api.github.com laufen (60/h
  // unauthentifiziert), die Dateien kommen vom CDN. Geht das kaputt, sinkt
  // das Kontingent von ~30 Analysen/Stunde auf ~4.
  it("spends only two calls on the rate-limited API host", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }))
      .mockResolvedValueOnce(
        jsonResponse({
          tree: [
            { path: "package.json", type: "blob" },
            { path: "tsconfig.json", type: "blob" },
            { path: "README.md", type: "blob" },
          ],
        })
      )
      .mockResolvedValue(textResponse("{}"));

    await fetchRepoSnapshot(ref);

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls.filter((u) => u.startsWith("https://api.github.com/"))).toHaveLength(2);
    expect(urls.filter((u) => u.startsWith("https://raw.githubusercontent.com/"))).toHaveLength(3);
    expect(urls.every((u) => /^https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//.test(u))).toBe(
      true
    );
  });

  // Folgesitzung 2026-10-07: GITHUB_TOKEN wird in Vercel von Hand eingetragen. Ein
  // Zeilenumbruch hinter dem Token macht den Header ungueltig (fetch wirft, jeder
  // Import endet als "repo_unavailable"), ein Wert aus nur Leerzeichen ergibt
  // "Bearer " und von GitHub ein 401.
  describe("GITHUB_TOKEN", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    async function authorizationOfFirstRequest(token: string): Promise<string | undefined> {
      vi.stubEnv("GITHUB_TOKEN", token);
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }))
        .mockResolvedValueOnce(jsonResponse({ tree: [] }));
      await fetchRepoSnapshot(ref).catch(() => undefined); // repo_empty, uns geht es um den Header
      const init = fetchMock.mock.calls[0][1] as RequestInit;
      return (init.headers as Record<string, string>).authorization;
    }

    it("schickt ein gesetztes Token als Bearer, ohne Leerraum drumherum", async () => {
      expect(await authorizationOfFirstRequest("ghp_abc123\n")).toBe("Bearer ghp_abc123");
    });

    it("schickt keinen Authorization-Header, wenn das Token leer ist", async () => {
      expect(await authorizationOfFirstRequest("")).toBeUndefined();
    });

    it("schickt keinen Authorization-Header, wenn das Token nur aus Leerzeichen besteht", async () => {
      expect(await authorizationOfFirstRequest("   ")).toBeUndefined();
    });

    it("meldet ein aufgebrauchtes Kontingent mit einem Token aus nur Leerzeichen als nicht authentifiziert", async () => {
      vi.stubEnv("GITHUB_TOKEN", "   ");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(console, "log").mockImplementation(() => {});
      fetchMock.mockResolvedValueOnce(
        jsonResponse({}, { status: 403, headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "0" } })
      );
      await expect(fetchRepoSnapshot(ref)).rejects.toMatchObject({ code: "repo_rate_limited" });
      const lines = warn.mock.calls
        .map((call) => JSON.parse(String(call[0])) as Record<string, unknown>)
        .filter((line) => line.event === "brain.github_rate_limited");
      expect(lines).toEqual([expect.objectContaining({ authenticated: false })]);
    });

    it("meldet ein Token aus nur Leerzeichen im Log als nicht authentifiziert", async () => {
      vi.stubEnv("GITHUB_TOKEN", "   ");
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      fetchMock
        .mockResolvedValueOnce(
          jsonResponse({ default_branch: "main" }, { headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "59" } })
        )
        .mockResolvedValueOnce(jsonResponse({ tree: [] }));
      await fetchRepoSnapshot(ref).catch(() => undefined);
      const quota = log.mock.calls
        .map((call) => JSON.parse(String(call[0])) as Record<string, unknown>)
        .filter((line) => line.event === "brain.github_quota");
      expect(quota[0]).toMatchObject({ authenticated: false });
    });
  });

  // Betriebs-Audit M4 (05.10.2026): ohne diese Zeile liess sich in Produktion
  // nicht sehen, ob GITHUB_TOKEN greift.
  describe("Kontingent im Log", () => {
    const quotaHeaders = { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "57" };

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    function loggedEvents(spy: { mock: { calls: unknown[][] } }, event: string) {
      return spy.mock.calls
        .map((call) => JSON.parse(String(call[0])) as Record<string, unknown>)
        .filter((line) => line.event === event);
    }

    it("meldet Limit und Rest beider API-Anfragen, ohne Token als unauthentifiziert", async () => {
      vi.stubEnv("GITHUB_TOKEN", "");
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }, { headers: quotaHeaders }))
        .mockResolvedValueOnce(jsonResponse({ tree: [] }, { headers: { ...quotaHeaders, "x-ratelimit-remaining": "56" } }));

      await fetchRepoSnapshot(ref).catch(() => undefined); // repo_empty, uns geht es um das Log

      const lines = loggedEvents(log, "brain.github_quota");
      expect(lines).toHaveLength(2);
      expect(lines[0]).toMatchObject({ authenticated: false, limit: 60, remaining: 57 });
      expect(lines[1]).toMatchObject({ authenticated: false, limit: 60, remaining: 56 });
    });

    it("sagt mit gesetztem Token 'authenticated', loggt aber nie den Token selbst", async () => {
      vi.stubEnv("GITHUB_TOKEN", "ghp_geheimer_testwert_123");
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      fetchMock
        .mockResolvedValueOnce(
          jsonResponse(
            { default_branch: "main" },
            { headers: { "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "4999" } }
          )
        )
        .mockResolvedValueOnce(jsonResponse({ tree: [] }));

      await fetchRepoSnapshot(ref).catch(() => undefined);

      const lines = loggedEvents(log, "brain.github_quota");
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ authenticated: true, limit: 5000, remaining: 4999 });
      expect(JSON.stringify(log.mock.calls)).not.toContain("ghp_geheimer_testwert_123");
    });

    it("loggt nichts, wenn die Antwort keine Kontingent-Header traegt (Raw-Dateien vom CDN)", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }))
        .mockResolvedValueOnce(jsonResponse({ tree: [] }));

      await fetchRepoSnapshot(ref).catch(() => undefined);

      expect(loggedEvents(log, "brain.github_quota")).toHaveLength(0);
    });

    it("warnt (und damit alarmiert) nur, wenn das Kontingent wirklich aufgebraucht ist", async () => {
      vi.stubEnv("GITHUB_TOKEN", "");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(console, "log").mockImplementation(() => {});

      fetchMock.mockResolvedValueOnce(
        jsonResponse({}, { status: 403, headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "0" } })
      );
      await expect(fetchRepoSnapshot(ref)).rejects.toMatchObject({ code: "repo_rate_limited" });
      expect(loggedEvents(warn, "brain.github_rate_limited")).toEqual([
        expect.objectContaining({ authenticated: false }),
      ]);

      // Ein 403 mit Rest ist ein privates Repo, kein Betriebszustand.
      warn.mockClear();
      fetchMock.mockResolvedValueOnce(
        jsonResponse({}, { status: 403, headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "58" } })
      );
      await expect(fetchRepoSnapshot(ref)).rejects.toMatchObject({ code: "repo_not_found" });
      expect(loggedEvents(warn, "brain.github_rate_limited")).toHaveLength(0);
    });
  });

  it("maps a missing repo to a stable code", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "Not Found" }, { status: 404 }));
    await expect(fetchRepoSnapshot(ref)).rejects.toMatchObject({ code: "repo_not_found" });
  });

  it("refuses a private repo after the metadata, before reading anything from it", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ default_branch: "main", private: true }));
    await expect(fetchRepoSnapshot(ref)).rejects.toMatchObject({ code: "repo_not_found" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("tells an exhausted rate limit apart from a private repo", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({}, { status: 403, headers: { "x-ratelimit-remaining": "0" } })
    );
    await expect(fetchRepoSnapshot(ref)).rejects.toMatchObject({ code: "repo_rate_limited" });

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({}, { status: 403, headers: { "x-ratelimit-remaining": "58" } })
    );
    await expect(fetchRepoSnapshot(ref)).rejects.toMatchObject({ code: "repo_not_found" });
  });

  it("reports an empty repo instead of analysing nothing", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }))
      .mockResolvedValueOnce(jsonResponse({ tree: [] }));
    await expect(fetchRepoSnapshot(ref)).rejects.toMatchObject({ code: "repo_empty" });
  });

  it("turns a transport failure into a stable code, never a raw message", async () => {
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED 10.0.0.1:443"));
    const error = await fetchRepoSnapshot(ref).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GithubImportError);
    expect((error as GithubImportError).code).toBe("repo_unavailable");
    expect((error as GithubImportError).message).not.toContain("10.0.0.1");
  });

  // Eine fehlende Einzeldatei ist kein Grund, die ganze Analyse zu killen.
  it("skips a file that cannot be read and keeps the rest", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }))
      .mockResolvedValueOnce(
        jsonResponse({
          tree: [
            { path: "package.json", type: "blob" },
            { path: "README.md", type: "blob" },
          ],
        })
      )
      .mockResolvedValueOnce(textResponse("{}"))
      .mockResolvedValueOnce(textResponse("nope", 404));

    const snapshot = await fetchRepoSnapshot(ref);
    expect(snapshot.files).toHaveLength(1);
  });

  // Ein fremdes Repo bestimmt, wie groß seine Dateien sind. Bis zu 14 laufen parallel, ungebremst gelesen reichten
  // ein paar Signaldateien von je 100 MB für einen Speicherüberlauf.
  describe("Größengrenze je Datei", () => {
    /** Ein Body, der seine Bytes erst beim Lesen erzeugt und mitzählt, wie viel gelesen und ob abgebrochen wurde. */
    function lazyBody(totalBytes: number, chunkBytes = 64 * 1024) {
      let pulled = 0;
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (pulled >= totalBytes) return controller.close();
          const size = Math.min(chunkBytes, totalBytes - pulled);
          pulled += size;
          controller.enqueue(new Uint8Array(size).fill(0x61));
        },
        cancel() {
          cancelled = true;
        },
      });
      return { stream, pulledBytes: () => pulled, cancelled: () => cancelled };
    }

    function rawUrls(): string[] {
      return fetchMock.mock.calls
        .map((call) => String(call[0]))
        .filter((url) => url.startsWith("https://raw.githubusercontent.com/"));
    }

    it("holt eine Datei, die laut Baum zu groß ist, gar nicht erst und gibt ihren Platz weiter", async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }))
        .mockResolvedValueOnce(
          jsonResponse({
            tree: [
              { path: "README.md", type: "blob", size: 50_000_000 },
              { path: "docs/README.md", type: "blob", size: 1_200 },
              { path: "web/README.md", type: "blob", size: 900 },
            ],
          })
        )
        .mockResolvedValue(textResponse("# Doku"));

      const snapshot = await fetchRepoSnapshot(ref);

      expect(rawUrls()).not.toContain("https://raw.githubusercontent.com/acme/app/main/README.md");
      // Zwei Plätze je Dateiname: die große Datei belegt keinen davon.
      expect(snapshot.files.map((f) => f.path).sort()).toEqual(["docs/README.md", "web/README.md"]);
      // Im Baum zählt sie weiter mit, sie wird nur nicht gelesen.
      expect(snapshot.fileCount).toBe(3);
    });

    it("bricht das Lesen ab, sobald eine Datei größer ankommt als angekündigt", async () => {
      const body = lazyBody(10_000_000);
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ default_branch: "main" }))
        .mockResolvedValueOnce(
          jsonResponse({
            tree: [
              { path: "package.json", type: "blob", size: 2_000 },
              { path: "README.md", type: "blob", size: 1_000 },
            ],
          })
        )
        .mockImplementation(async (url: string) =>
          String(url).endsWith("/package.json") ? new Response(body.stream) : textResponse("# App")
        );

      const snapshot = await fetchRepoSnapshot(ref);

      expect(snapshot.files.map((f) => f.path)).toEqual(["README.md"]);
      expect(body.pulledBytes()).toBeLessThan(1_000_000);
      // Abgebrochen, nicht nur liegen gelassen: sonst lädt die Verbindung bis zum Zeitlimit weiter.
      expect(body.cancelled()).toBe(true);
    });
  });
});
