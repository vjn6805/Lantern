/**
 * External corpus connectors. Every connector is free to use and needs no paid API.
 * Metadata-only APIs (Crossref, DOAJ) are listed for transparency but never treated
 * as full-text sources. See docs/phase-2/CORPUS_STRATEGY.md.
 */
import { extractDocument } from "../extract/extract.ts";

export interface ConnectorContext {
  fetchImpl: typeof fetch;
  mailto: string;
  coreKey: string;
  timeoutMs: number;
  maxBytes: number;
}

export interface CorpusCandidate {
  externalId: string;
  title: string;
  authors: string | null;
  url: string | null;
  publishedAt: string | null;
  license: string | null;
  attribution: string;
  /** Full text if already available. */
  fullText: string | null;
  /** URL that serves the full text (PDF or HTML/plain text). */
  fullTextUrl: string | null;
  /** Short note shown in sync results (e.g. "metadata only"). */
  note: string | null;
}

export interface CorpusConnector {
  id: string;
  name: string;
  homepage: string;
  description: string;
  /** Does this connector provide full text (directly or by fetching an open file)? */
  providesFullText: boolean;
  /** Name of the environment variable needed, or null. */
  requiresKey: string | null;
  licenseNote: string;
  repository: "PUBLICATION" | "INTERNET";
  isConfigured(ctx: ConnectorContext): boolean;
  search(query: string, limit: number, ctx: ConnectorContext): Promise<CorpusCandidate[]>;
}

export function defaultConnectorContext(overrides: Partial<ConnectorContext> = {}): ConnectorContext {
  return {
    fetchImpl: globalThis.fetch,
    mailto: "",
    coreKey: "",
    timeoutMs: 15000,
    maxBytes: 15 * 1024 * 1024,
    ...overrides,
  };
}

async function fetchWithTimeout(ctx: ConnectorContext, url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ctx.timeoutMs);
  try {
    return await ctx.fetchImpl(url, {
      ...init,
      signal: controller.signal,
      headers: { "user-agent": `Lantern/0.1 (open-source originality platform${ctx.mailto ? `; mailto:${ctx.mailto}` : ""})`, ...(init.headers ?? {}) },
    });
  } finally {
    clearTimeout(timer);
  }
}

function stripHtml(input: string): string {
  return input.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

const wikimedia: CorpusConnector = {
  id: "wikimedia",
  name: "Wikipedia / Wikimedia",
  homepage: "https://www.mediawiki.org/wiki/API:Main_page",
  description: "Searches Wikipedia and stores plain-text article extracts with attribution.",
  providesFullText: true,
  requiresKey: null,
  licenseNote: "CC BY-SA 4.0. Attribution and a link to the article are stored with every source.",
  repository: "INTERNET",
  isConfigured: () => true,
  async search(query, limit, ctx) {
    const n = Math.min(limit, 10);
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${n}&format=json&origin=*`;
    const res = await fetchWithTimeout(ctx, searchUrl);
    if (!res.ok) throw new Error(`Wikipedia search failed: HTTP ${res.status}`);
    const data = (await res.json()) as { query?: { search?: Array<{ title: string }> } };
    const titles = (data.query?.search ?? []).map((s) => s.title).slice(0, n);
    if (titles.length === 0) return [];
    const extractUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts|info&explaintext=1&inprop=url&titles=${encodeURIComponent(titles.join("|"))}&format=json&origin=*`;
    const res2 = await fetchWithTimeout(ctx, extractUrl);
    if (!res2.ok) throw new Error(`Wikipedia extract failed: HTTP ${res2.status}`);
    const data2 = (await res2.json()) as {
      query?: { pages?: Record<string, { pageid: number; title: string; extract?: string; fullurl?: string }> };
    };
    const pages = Object.values(data2.query?.pages ?? {});
    return pages.map((p) => ({
      externalId: `wiki:${p.pageid}`,
      title: p.title,
      authors: "Wikipedia contributors",
      url: p.fullurl ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`,
      publishedAt: null,
      license: "CC BY-SA 4.0",
      attribution: `Wikipedia contributors, "${p.title}", Wikipedia, The Free Encyclopedia`,
      fullText: p.extract ?? null,
      fullTextUrl: null,
      note: null,
    }));
  },
};

const arxiv: CorpusConnector = {
  id: "arxiv",
  name: "arXiv",
  homepage: "https://info.arxiv.org/help/api/index.html",
  description: "Searches arXiv preprints and downloads the open PDF for text extraction.",
  providesFullText: true,
  requiresKey: null,
  licenseNote: "arXiv papers carry per-paper licences (often CC BY). The abstract page link is stored; check the licence before redistribution.",
  repository: "PUBLICATION",
  isConfigured: () => true,
  async search(query, limit, ctx) {
    const n = Math.min(limit, 10);
    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=${n}`;
    const res = await fetchWithTimeout(ctx, url, { headers: { accept: "application/atom+xml" } });
    if (!res.ok) throw new Error(`arXiv search failed: HTTP ${res.status}`);
    const xml = await res.text();
    const entries = xml.split("<entry>").slice(1).map((e) => e.split("</entry>")[0] ?? "");
    const out: CorpusCandidate[] = [];
    for (const entry of entries) {
      const id = /<id>([\s\S]*?)<\/id>/.exec(entry)?.[1]?.trim() ?? "";
      const title = (/<title>([\s\S]*?)<\/title>/.exec(entry)?.[1] ?? "").replace(/\s+/g, " ").trim();
      if (!id || !title) continue;
      const arxivId = id.replace(/^https?:\/\/arxiv\.org\/abs\//, "");
      const published = /<published>([\s\S]*?)<\/published>/.exec(entry)?.[1] ?? null;
      const authors = Array.from(entry.matchAll(/<name>([\s\S]*?)<\/name>/g)).map((m) => m[1]!.trim()).join(", ") || null;
      out.push({
        externalId: `arxiv:${arxivId}`,
        title,
        authors,
        url: `https://arxiv.org/abs/${arxivId}`,
        publishedAt: published,
        license: "See arXiv record",
        attribution: `arXiv:${arxivId} — ${authors ?? "unknown authors"}`,
        fullText: null,
        fullTextUrl: `https://arxiv.org/pdf/${arxivId}`,
        note: null,
      });
    }
    return out;
  },
};

const openalex: CorpusConnector = {
  id: "openalex",
  name: "OpenAlex",
  homepage: "https://docs.openalex.org",
  description: "Searches OpenAlex for open-access works that have a full-text PDF and a Creative Commons licence.",
  providesFullText: true,
  requiresKey: null,
  licenseNote: "Only works with a CC licence and an open PDF link are ingested. Metadata is CC0.",
  repository: "PUBLICATION",
  isConfigured: () => true,
  async search(query, limit, ctx) {
    const n = Math.min(limit, 10);
    const mail = ctx.mailto ? `&mailto=${encodeURIComponent(ctx.mailto)}` : "";
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&filter=open_access.is_oa:true,has_fulltext:true&per-page=${n}${mail}`;
    const res = await fetchWithTimeout(ctx, url, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`OpenAlex search failed: HTTP ${res.status}`);
    const data = (await res.json()) as { results?: Array<any> };
    const out: CorpusCandidate[] = [];
    for (const w of data.results ?? []) {
      const loc = w.best_oa_location ?? w.primary_location ?? {};
      const license: string = loc.license ?? "";
      const pdfUrl: string | null = loc.pdf_url ?? null;
      const authors = Array.isArray(w.authorships)
        ? w.authorships.slice(0, 8).map((a: any) => a.author?.display_name).filter(Boolean).join(", ")
        : null;
      if (!pdfUrl || !/^cc/i.test(license)) {
        out.push({
          externalId: `openalex:${String(w.id ?? "").replace("https://openalex.org/", "")}`,
          title: w.title ?? w.display_name ?? "Untitled",
          authors: authors || null,
          url: w.doi ?? w.id ?? null,
          publishedAt: w.publication_date ?? null,
          license: license || null,
          attribution: `OpenAlex record ${w.id ?? ""}`,
          fullText: null,
          fullTextUrl: null,
          note: "No CC-licensed open PDF available; skipped",
        });
        continue;
      }
      out.push({
        externalId: `openalex:${String(w.id ?? "").replace("https://openalex.org/", "")}`,
        title: w.title ?? w.display_name ?? "Untitled",
        authors: authors || null,
        url: w.doi ?? w.id ?? null,
        publishedAt: w.publication_date ?? null,
        license,
        attribution: `${authors ?? "Unknown authors"} (${w.publication_year ?? "n.d."}) via OpenAlex`,
        fullText: null,
        fullTextUrl: pdfUrl,
        note: null,
      });
    }
    return out;
  },
};

const core: CorpusConnector = {
  id: "core",
  name: "CORE",
  homepage: "https://core.ac.uk/services/api",
  description: "Searches CORE open-access repositories. Needs a free CORE API key (CORE_API_KEY).",
  providesFullText: true,
  requiresKey: "CORE_API_KEY",
  licenseNote: "CORE aggregates repository content with per-item licences. The licence is stored from the record when present.",
  repository: "PUBLICATION",
  isConfigured: (ctx) => Boolean(ctx.coreKey),
  async search(query, limit, ctx) {
    const n = Math.min(limit, 10);
    const res = await fetchWithTimeout(ctx, "https://api.core.ac.uk/v3/search/works", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${ctx.coreKey}` },
      body: JSON.stringify({ q: query, limit: n }),
    });
    if (!res.ok) throw new Error(`CORE search failed: HTTP ${res.status}`);
    const data = (await res.json()) as { results?: Array<any> };
    return (data.results ?? []).map((r) => ({
      externalId: `core:${r.id}`,
      title: r.title ?? "Untitled",
      authors: Array.isArray(r.authors) ? r.authors.map((a: any) => a.name ?? a).join(", ") : null,
      url: r.sourceFulltextUrls?.[0] ?? (r.doi ? `https://doi.org/${r.doi}` : null),
      publishedAt: r.publishedDate ?? null,
      license: r.license ?? null,
      attribution: `CORE record ${r.id}`,
      fullText: null,
      fullTextUrl: r.downloadUrl ?? null,
      note: r.downloadUrl ? null : "No full-text download link; skipped",
    }));
  },
};

const crossref: CorpusConnector = {
  id: "crossref",
  name: "Crossref",
  homepage: "https://api.crossref.org",
  description: "Metadata only. Crossref does not provide full texts, so records cannot be indexed for matching.",
  providesFullText: false,
  requiresKey: null,
  licenseNote: "Metadata is distributed under the Crossref terms. Full text must be obtained from the publisher or an open repository.",
  repository: "PUBLICATION",
  isConfigured: () => true,
  async search(query, limit, ctx) {
    const n = Math.min(limit, 10);
    const mail = ctx.mailto ? `&mailto=${encodeURIComponent(ctx.mailto)}` : "";
    const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=${n}${mail}`;
    const res = await fetchWithTimeout(ctx, url, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`Crossref search failed: HTTP ${res.status}`);
    const data = (await res.json()) as { message?: { items?: Array<any> } };
    return (data.message?.items ?? []).map((it) => ({
      externalId: `crossref:${it.DOI ?? ""}`,
      title: Array.isArray(it.title) ? it.title[0] ?? "Untitled" : "Untitled",
      authors: Array.isArray(it.author) ? it.author.map((a: any) => `${a.given ?? ""} ${a.family ?? ""}`.trim()).join(", ") : null,
      url: it.URL ?? (it.DOI ? `https://doi.org/${it.DOI}` : null),
      publishedAt: it.issued?.["date-parts"]?.[0]?.join("-") ?? null,
      license: Array.isArray(it.license) ? it.license.map((l: any) => l.URL).filter(Boolean).join(", ") || null : null,
      attribution: `Crossref DOI ${it.DOI ?? "unknown"}`,
      fullText: null,
      fullTextUrl: null,
      note: "Metadata only — Crossref provides no full text",
    }));
  },
};

const doaj: CorpusConnector = {
  id: "doaj",
  name: "DOAJ",
  homepage: "https://doaj.org/api/docs",
  description: "Directory of Open Access Journals. Metadata only: DOAJ does not host article full texts.",
  providesFullText: false,
  requiresKey: null,
  licenseNote: "Article metadata is available; full text lives on the journal site and is not fetched automatically.",
  repository: "PUBLICATION",
  isConfigured: () => true,
  async search(query, limit, ctx) {
    const n = Math.min(limit, 10);
    const url = `https://doaj.org/api/search/articles/${encodeURIComponent(query)}?pageSize=${n}`;
    const res = await fetchWithTimeout(ctx, url, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`DOAJ search failed: HTTP ${res.status}`);
    const data = (await res.json()) as { results?: Array<any> };
    return (data.results ?? []).map((r) => ({
      externalId: `doaj:${r.id ?? ""}`,
      title: r.bibjson?.title ?? "Untitled",
      authors: Array.isArray(r.bibjson?.author) ? r.bibjson.author.map((a: any) => a.name).filter(Boolean).join(", ") : null,
      url: r.bibjson?.link?.[0]?.url ?? null,
      publishedAt: r.bibjson?.year ? `${r.bibjson.year}-01-01` : null,
      license: Array.isArray(r.bibjson?.license) ? r.bibjson.license.map((l: any) => l.type).join(", ") || null : null,
      attribution: `DOAJ record ${r.id ?? ""}`,
      fullText: null,
      fullTextUrl: null,
      note: "Metadata only — DOAJ does not host full texts",
    }));
  },
};

export const CONNECTORS: CorpusConnector[] = [wikimedia, arxiv, openalex, core, crossref, doaj];

export function getConnector(id: string): CorpusConnector | undefined {
  return CONNECTORS.find((c) => c.id === id);
}

/** Download a full-text file (PDF or HTML/text) and extract plain text. */
export async function fetchFullText(url: string, ctx: ConnectorContext): Promise<{ text: string; format: string } | null> {
  const res = await fetchWithTimeout(ctx, url, { headers: { accept: "application/pdf,text/html,text/plain,*/*" } });
  if (!res.ok) throw new Error(`Full text download failed: HTTP ${res.status}`);
  const contentType = res.headers.get("content-type") ?? "";
  const buffer = new Uint8Array(await res.arrayBuffer());
  if (buffer.byteLength === 0 || buffer.byteLength > ctx.maxBytes) return null;
  const isPdf = contentType.includes("pdf") || /\.pdf($|\?)/i.test(url) || (buffer[0] === 0x25 && buffer[1] === 0x50);
  if (isPdf) {
    const extracted = await extractDocument("download.pdf", buffer);
    return { text: extracted.text, format: "pdf" };
  }
  if (contentType.includes("html") || /<html/i.test(new TextDecoder().decode(buffer.slice(0, 500)))) {
    const extracted = await extractDocument("download.html", buffer);
    return { text: extracted.text, format: "html" };
  }
  if (contentType.includes("text/plain") || contentType.includes("xml")) {
    const text = new TextDecoder().decode(buffer).trim();
    return text ? { text, format: "txt" } : null;
  }
  return null;
}

export { stripHtml };
