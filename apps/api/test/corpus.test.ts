import { describe, expect, it } from "vitest";
import { createMemoryDb } from "../src/db.ts";
import { migrate } from "../src/migrate.ts";
import { syncConnector, connectorSummaries } from "../src/corpus/sync.ts";
import { CONNECTORS } from "../src/corpus/connectors.ts";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

const WIKI_TEXT = `A library is a collection of books, periodicals and other media that people can use for study and research. Modern libraries also provide digital catalogues, online databases and quiet reading rooms. Librarians organise collections so that readers can find material quickly and reliably.`;

describe("corpus connectors", () => {
  it("lists connectors with honest full-text and key requirements", () => {
    const list = connectorSummaries();
    const byId = Object.fromEntries(list.map((c) => [c.id, c]));
    expect(byId.wikimedia?.providesFullText).toBe(true);
    expect(byId.openalex?.providesFullText).toBe(true);
    expect(byId.crossref?.providesFullText).toBe(false);
    expect(byId.doaj?.providesFullText).toBe(false);
    expect(byId.core?.requiresKey).toBe("CORE_API_KEY");
    expect(byId.core?.configured).toBe(false);
  });

  it("indexes Wikimedia extracts and skips metadata-only APIs", async () => {
    const db = await createMemoryDb();
    await migrate(db);
    const fakeFetch = (async (url: string | URL) => {
      const u = String(url);
      if (u.includes("list=search")) {
        return jsonResponse({ query: { search: [{ title: "Library" }] } });
      }
      if (u.includes("prop=extracts")) {
        return jsonResponse({
          query: { pages: { "123": { pageid: 123, title: "Library", extract: WIKI_TEXT, fullurl: "https://en.wikipedia.org/wiki/Library" } } },
        });
      }
      throw new Error(`unexpected url ${u}`);
    }) as unknown as typeof fetch;

    const result = await syncConnector(db, "wikimedia", "library", 2, { fetchImpl: fakeFetch });
    expect(result.status).toBe("complete");
    expect(result.added).toBe(1);
    const sources = await db.query<any>("select repository, title, license, attribution, url, words_total from sources");
    expect(sources.length).toBe(1);
    expect(sources[0].repository).toBe("INTERNET");
    expect(sources[0].license).toContain("CC BY-SA");
    expect(sources[0].attribution).toContain("Wikipedia contributors");
    expect(sources[0].url).toContain("en.wikipedia.org");
    const fps = await db.query<any>("select count(*)::int as n from fingerprints");
    expect(fps[0].n).toBeGreaterThan(5);

    // Re-running is idempotent (duplicate content is skipped).
    const again = await syncConnector(db, "wikimedia", "library", 2, { fetchImpl: fakeFetch });
    expect(again.added).toBe(0);
    expect(again.skipped).toBe(1);

    // Crossref is metadata only: fetch called but nothing indexed.
    const crossrefFetch = (async () =>
      jsonResponse({ message: { items: [{ DOI: "10.1/x", title: ["A paper"], URL: "https://doi.org/10.1/x", author: [{ given: "A", family: "B" }], issued: { "date-parts": [[2020]] } }] } })) as unknown as typeof fetch;
    const cr = await syncConnector(db, "crossref", "library", 2, { fetchImpl: crossrefFetch });
    expect(cr.status).toBe("complete");
    expect(cr.added).toBe(0);
    expect(cr.skipped).toBe(1);
    expect(cr.items[0]?.note).toContain("no full text");
    await db.close();
  });

  it("skips OpenAlex works without a CC licence and reports missing CORE keys", async () => {
    const db = await createMemoryDb();
    await migrate(db);
    const oaFetch = (async () =>
      jsonResponse({
        results: [
          { id: "https://openalex.org/W1", title: "Closed paper", publication_year: 2020, best_oa_location: { license: "publisher-specific", pdf_url: "https://example.org/a.pdf" } },
        ],
      })) as unknown as typeof fetch;
    const res = await syncConnector(db, "openalex", "education", 2, { fetchImpl: oaFetch });
    expect(res.added).toBe(0);
    expect(res.skipped).toBe(1);
    expect(res.items[0]?.status).toBe("skipped");

    const coreRes = await syncConnector(db, "core", "education", 1, { fetchImpl: oaFetch, coreKey: "" });
    expect(coreRes.status).toBe("failed");
    expect(coreRes.message).toContain("CORE_API_KEY");
    await db.close();
  });

  it("every connector has licence notes and a homepage", () => {
    for (const c of CONNECTORS) {
      expect(c.homepage).toMatch(/^https:\/\//);
      expect(c.licenseNote.length).toBeGreaterThan(10);
      expect(c.providesFullText || c.description.toLowerCase().includes("metadata")).toBe(true);
    }
  });
});
