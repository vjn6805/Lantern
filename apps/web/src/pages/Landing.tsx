import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import Constellation from "../components/Constellation.tsx";
import { Wordmark } from "../ui.tsx";

const STEPS = [
  {
    title: "Drop in the document",
    body: "DOCX, PDF, TXT, RTF, HTML, ODT or slides. Lantern extracts the text, counts the words and reads the file's own metadata, including hidden text and tracked changes.",
  },
  {
    title: "Compare with open sources",
    body: "A k-gram fingerprint index checks every paragraph against the corpus: open scholarly works, Wikimedia extracts and your institution's own repository. Every source records its URL and licence.",
  },
  {
    title: "Read the evidence",
    body: "Matches are highlighted in the document and grouped by quotation and citation. Turn exclusions on or off and watch the score change. Open any match beside its source.",
  },
];

const FEATURES = [
  {
    title: "Exact and near-exact matching",
    body: "Winnowing fingerprints catch copied passages even after small edits. The minimum match length, window size and hash are published, not hidden.",
  },
  {
    title: "Four honest match groups",
    body: "Every match is classed by quotation marks and citation context: uncited, missing quotation marks, missing citation, or properly cited and quoted. The rules are shown in the report.",
  },
  {
    title: "Exclusions you can see",
    body: "Exclude quotations, references, small matches or single sources. The score recalculates from the stored matches, and the report shows what changed.",
  },
  {
    title: "A corpus you can audit",
    body: "Each source stores its URL, licence, attribution and the date it was added. Reports list which repositories were searched and how many documents they hold.",
  },
  {
    title: "An AI signal with restraint",
    body: "A separate, clearly labelled stylometry estimate. It abstains when evidence is thin, shows its model version and never claims to prove who wrote a text.",
  },
  {
    title: "Built for institutions",
    body: "Multi-tenant accounts, courses, roles, an append-only audit log, API keys, signed webhooks and JSON, CSV and PDF exports. Self-host it with Docker Compose.",
  },
];

const PARAMS = [
  ["k-gram length", "5 tokens"],
  ["Winnowing window", "4 k-grams"],
  ["Guaranteed match", "8 tokens (k + w − 1)"],
  ["Minimum match", "5 tokens, small-match filter 8 words"],
  ["Score", "matched words ÷ total words, rounded"],
  ["Ranking", "length → exactness → publication over web → recency"],
];

export default function Landing() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let cancelled = false;
    let ctx: { revert: () => void } | null = null;
    let tickerFn: ((time: number) => void) | null = null;
    let lenis: { raf: (ms: number) => void; destroy: () => void } | null = null;
    let gsapRef: any = null;

    void (async () => {
      const gsapModule = await import("gsap");
      const { ScrollTrigger } = await import("gsap/ScrollTrigger");
      const { SplitText } = await import("gsap/SplitText");
      const LenisModule = await import("lenis");
      if (cancelled) return;
      const gsap = gsapModule.default;
      gsapRef = gsap;
      gsap.registerPlugin(ScrollTrigger, SplitText);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (!reduce) {
        const Lenis = LenisModule.default;
        const l = new Lenis({ duration: 1.05, smoothWheel: true });
        lenis = l;
        l.on("scroll", ScrollTrigger.update);
        tickerFn = (time: number) => l.raf(time * 1000);
        gsap.ticker.add(tickerFn);
        gsap.ticker.lagSmoothing(0);
      }

      ctx = gsap.context(() => {
        if (reduce) {
          gsap.set(".reveal, .hero-title, .hero-lede, .hero-cta, .hero-facts, .hero-card", { clearProps: "all", autoAlpha: 1 });
          return;
        }
        const run = () => {
          if (cancelled) return;
          const split = SplitText.create(".hero-title", { type: "lines", linesClass: "split-line" });
          split.lines.forEach((lineEl: Element) => {
            const line = lineEl as HTMLElement;
            const mask = document.createElement("span");
            mask.className = "split-mask";
            line.parentNode?.insertBefore(mask, line);
            mask.appendChild(line);
          });
          const tl = gsap.timeline({ defaults: { ease: "power3.out", duration: 0.75 } });
          tl.from(".hero-title", { autoAlpha: 1, duration: 0.01 })
            .from(split.lines, { yPercent: 115, duration: 0.85, stagger: 0.075 }, 0)
            .from(".hero-lede", { y: 16, autoAlpha: 0, duration: 0.55 }, 0.28)
            .from(".hero-cta", { y: 12, autoAlpha: 0, duration: 0.5 }, 0.42)
            .from(".hero-facts", { y: 10, autoAlpha: 0, duration: 0.5 }, 0.5)
            .from(".hero-paper", { y: 34, autoAlpha: 0, scale: 0.965, duration: 0.85, ease: "power3.out" }, 0.35)
            .from(".hero-orbit", { scale: 0.9, autoAlpha: 0, duration: 1.1, ease: "power2.out" }, 0.1);
          ScrollTrigger.batch(".reveal", {
            start: "top 88%",
            once: true,
            onEnter: (els: Element[]) => gsap.from(els, { y: 26, autoAlpha: 0, duration: 0.65, stagger: 0.07, ease: "power3.out" }),
          });
        };
        if (document.fonts?.ready) document.fonts.ready.then(run).catch(run);
        else run();
      }, root);
    })();

    return () => {
      cancelled = true;
      ctx?.revert();
      if (gsapRef && tickerFn) gsapRef.ticker.remove(tickerFn);
      lenis?.destroy();
    };
  }, []);

  const onAnchor = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="landing" ref={rootRef}>
      <header className="land-nav">
        <Link to="/" className="land-brand" aria-label="Lantern home">
          <Wordmark />
        </Link>
        <nav className="land-links" aria-label="Page sections">
          <a href="#method" onClick={onAnchor("method")}>Method</a>
          <a href="#inside" onClick={onAnchor("inside")}>Inside</a>
          <a href="#open" onClick={onAnchor("open")}>Openness</a>
        </nav>
        <div className="land-actions">
          <Link to="/login" className="btn btn-quiet btn-small">Sign in</Link>
          <Link to="/register" className="btn btn-primary btn-small">Start a check</Link>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <h1 className="hero-title">See where the words come from.</h1>
            <p className="hero-lede">
              Lantern compares a piece of writing with openly sourced scholarly material and shows every match beside
              the original text. Built for students, teachers and institutions who want evidence, not verdicts.
            </p>
            <div className="hero-cta">
              <Link to="/register" className="btn btn-primary btn-large">Check a document</Link>
              <Link to="/login" className="btn btn-quiet btn-large">Open the demo</Link>
            </div>
            <dl className="hero-facts">
              <div>
                <dt>Open source</dt>
                <dd>Apache-2.0, self-hosted</dd>
              </div>
              <div>
                <dt>Sources</dt>
                <dd>Wikimedia, arXiv, OpenAlex, CORE, repositories</dd>
              </div>
              <div>
                <dt>No locked features</dt>
                <dd>No paid API, no hidden quota</dd>
              </div>
            </dl>
          </div>

          <div className="hero-visual" aria-label="Preview of a Lantern similarity report">
            <div className="hero-orbit">
              <Constellation />
            </div>
            <article className="hero-paper">
              <header className="paper-head">
                <div>
                  <p className="paper-kicker">Similarity report</p>
                  <p className="paper-title">Essay 1: Learning Online</p>
                </div>
                <div className="paper-score">
                  <span className="paper-score-num">24%</span>
                  <span className="paper-score-cap">matched words</span>
                </div>
              </header>
              <div className="paper-doc">
                <p>
                  Learning online has changed the rhythm of my degree. I write in the evening, after work, and I rely on
                  recorded lectures far more than I did in my first year.
                </p>
                <p>
                  The rapid expansion of online learning platforms has transformed how universities design and deliver
                  courses. Instructors now combine{" "}
                  <mark className="hl hl-a" data-src="1">
                    recorded lectures, interactive exercises and continuous assessment
                  </mark>{" "}
                  to support students who study at a distance.
                </p>
                <p>
                  As Brandt (2021) writes,{" "}
                  <mark className="hl hl-c" data-src="2">
                    misconduct cases begin as careless note-taking
                  </mark>
                  , which matches my own experience of moving notes between apps.
                </p>
              </div>
              <footer className="paper-sources">
                <div className="paper-source">
                  <span className="dot dot-a">1</span>
                  <div>
                    <strong>Online Learning and the Verification of Student Work</strong>
                    <span>Publication · Okafor, 2023 · CC BY 4.0</span>
                  </div>
                  <span className="paper-pct">18%</span>
                </div>
                <div className="paper-source">
                  <span className="dot dot-c">2</span>
                  <div>
                    <strong>Citation Practice and Academic Integrity</strong>
                    <span>Publication · Brandt, 2021 · cited and quoted</span>
                  </div>
                  <span className="paper-pct">6%</span>
                </div>
              </footer>
            </article>
          </div>
        </section>

        <section className="statement reveal" id="method">
          <p className="statement-text">
            A percentage cannot tell you whether a student cheated. <em>It can tell you where to look.</em>
          </p>
          <p className="statement-note">
            Lantern reports the share of words that match indexed sources, then hands the judgement back to a person.
            Every report states the engine version, the exclusions and the size of the corpus behind it.
          </p>
        </section>

        <section className="method">
          <h2 className="section-title reveal">How a check runs</h2>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li className="step reveal" key={s.title}>
                <span className="step-num" aria-hidden="true">{i + 1}</span>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="inside" id="inside">
          <h2 className="section-title reveal">What is inside the report</h2>
          <div className="feature-list">
            {FEATURES.map((f) => (
              <article className="feature reveal" key={f.title}>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="openness" id="open">
          <div className="open-copy reveal">
            <h2 className="section-title light">Open by design</h2>
            <p className="open-lede">
              Most similarity engines are black boxes. Lantern publishes its parameters, keeps the corpus auditable and
              says plainly what it cannot do.
            </p>
            <ul className="open-list">
              <li>Every source keeps its URL, licence, attribution and the date it was added.</li>
              <li>Reports list the repositories searched and the documents each one holds.</li>
              <li>The AI signal is an open stylometry baseline, labelled experimental, with abstention built in.</li>
              <li>No student text is used to train models. A submission is indexed for comparison only when the assignment allows it.</li>
            </ul>
          </div>
          <div className="open-panel reveal">
            <p className="panel-title">Engine parameters, published</p>
            <dl className="param-list">
              {PARAMS.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="panel-note">
              The corpus is smaller than commercial archives. Reports say so, and connectors let an institution grow it
              from legal, open sources.
            </p>
          </div>
        </section>

        <section className="closing reveal">
          <h2>Start with a document.</h2>
          <p>Create an institution, join one with a code, or open the seeded demo course.</p>
          <div className="hero-cta">
            <Link to="/register" className="btn btn-primary btn-large">Create an account</Link>
            <Link to="/login" className="btn btn-quiet btn-large">Demo sign-in</Link>
          </div>
        </section>
      </main>

      <footer className="land-footer">
        <Wordmark />
        <p>Lantern — an open-source academic originality platform. Similarity is evidence for review, not a finding of misconduct.</p>
        <Link to="/login">Sign in</Link>
      </footer>
    </div>
  );
}
