"use client";
import { useMemo, useState } from "react";
import { findQuote, norm } from "@/lib/verify";
import { buildChunks } from "@/lib/chunk";
import { Claim, Judged, Metric, Verdict, WebCheck, claimScore, overall, specificity } from "@/lib/score";

type Extract = { company: string; claims: Claim[]; metrics: Metric[]; dropped: { claims: number; metrics: number }; pages: number; truncated: boolean; chunks: number; failedChunks: number; via: Record<string, number> };
type Part = { company?: string; claims?: Claim[]; metrics?: Metric[]; via: string };

async function post(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text();
  let j;
  try { j = JSON.parse(t); } catch { throw new Error(`Server error ${r.status}: ${t.slice(0, 120)}. This usually means a timeout. Run it again, or try a shorter report.`); }
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}

const fmt = (v: Record<string, number>) => Object.entries(v).map(([k, n]) => `${k} ${n}`).join(", ");
const VERDICTS: Verdict[] = ["supported", "partial", "unsupported", "contradicted"];

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<"idle" | "read" | "extract" | "judge" | "done">("idle");
  const [error, setError] = useState("");
  const [data, setData] = useState<Extract | null>(null);
  const [judged, setJudged] = useState<Record<string, Judged>>({});
  const [over, setOver] = useState<Record<string, Verdict>>({});
  const [progress, setProgress] = useState("");
  const [judgeVia, setJudgeVia] = useState<Record<string, number>>({});
  const [webChecks, setWebChecks] = useState<Record<string, WebCheck>>({});

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(""); setData(null); setJudged({}); setOver({}); setJudgeVia({}); setWebChecks({}); setProgress(""); setStep("read");
    try {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
      const { text } = await extractText(pdf, { mergePages: false });
      const pages = text as string[];
      if (pages.reduce((n, p) => n + p.length, 0) < 500) throw new Error("No readable text found. The PDF may be scanned images. Use a text-based PDF.");
      const { chunks, truncated } = buildChunks(pages);

      setStep("extract");
      const parts: Part[] = [];
      let done = 0, failed = 0, firstErr = "", next = 0;
      await Promise.all(Array.from({ length: Math.min(3, chunks.length) }, async () => {
        while (next < chunks.length) {
          const k = next++;
          try { parts[k] = await post("/api/extract", { text: chunks[k] }); }
          catch (err) { failed++; firstErr ||= err instanceof Error ? err.message : "failed"; }
          done++; setProgress(`Part ${done} of ${chunks.length} read.`);
        }
      }));
      const ok = parts.filter(Boolean);
      if (!ok.length) throw new Error(firstErr || "Extraction failed");

      // Code check: every quote must exist in the PDF text.
      const normPages = pages.map(norm);
      const claims: Claim[] = [], metrics: Metric[] = [], via: Record<string, number> = {};
      const seenC = new Set<string>(), seenM = new Set<string>();
      let dropC = 0, dropM = 0, company = "";
      for (const p of ok) {
        via[p.via] = (via[p.via] ?? 0) + 1;
        company ||= p.company ?? "";
        for (const c of Array.isArray(p.claims) ? p.claims : []) {
          const page = findQuote(c.quote, normPages, Number(c.page));
          if (!page) { dropC++; continue; }
          const key = norm(c.quote);
          if (seenC.has(key)) continue;
          seenC.add(key);
          claims.push({ id: `c${claims.length + 1}`, text: String(c.text ?? ""), quote: String(c.quote), page, topic: String(c.topic ?? "Other"), kind: (["target", "commitment", "achievement"].includes(c.kind) ? c.kind : "commitment") as Claim["kind"] });
        }
        for (const m of Array.isArray(p.metrics) ? p.metrics : []) {
          const page = findQuote(m.quote, normPages, Number(m.page));
          if (!page) { dropM++; continue; }
          const key = norm(m.quote);
          if (seenM.has(key)) continue;
          seenM.add(key);
          metrics.push({ id: `m${metrics.length + 1}`, label: String(m.label ?? ""), value: String(m.value ?? ""), unit: String(m.unit ?? ""), year: String(m.year ?? ""), quote: String(m.quote), page });
        }
      }
      const result: Extract = { company: company || "Unknown company", claims: claims.slice(0, 45), metrics: metrics.slice(0, 80), dropped: { claims: dropC, metrics: dropM }, pages: pages.length, truncated, chunks: chunks.length, failedChunks: failed, via };
      setData(result); setStep("judge");

      const j2 = await post("/api/judge", {
        company: result.company,
        claims: result.claims,
        metrics: result.metrics
      });
      const m: Record<string, Judged> = {};
      for (const v of j2.verdicts as Judged[]) m[v.claimId] = v;
      setJudged(m);
      setJudgeVia(j2.via ?? {});
      const external: Record<string, WebCheck> = {};
      for (const check of (j2.webChecks ?? []) as WebCheck[]) {
        external[check.claimId] = check;
      }
      setWebChecks(external);
      setStep("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong"); setStep("idle");
    }
  }

  const verdictOf = (c: Claim): Verdict | undefined => over[c.id] ?? judged[c.id]?.verdict;
  const summary = useMemo(() => {
    if (!data || step !== "done") return null;
    return overall(data.claims.map((c) => claimScore(c, verdictOf(c) ?? "unsupported")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, judged, over, step]);

  const metricById = (id: string) => data?.metrics.find((m) => m.id === id);
  const busy = step === "read" || step === "extract" || step === "judge";

  return (
    <>
      <section className="card">
        <h1>Do the claims match the numbers?</h1>
        <p>Upload a real BRSR or sustainability report PDF (text-based PDF of any size, read in your browser). Greenwashing Detector extracts the company's claims, verifies the quoted text, checks each claim against the report's own metrics, and searches the public web for supporting or conflicting evidence with traceable source links.</p>
        <form onSubmit={run}>
          <label htmlFor="pdf">Report PDF</label>
          <input id="pdf" type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button type="submit" disabled={!file || busy}>{busy ? "Working..." : "Analyse report"}</button>
        </form>
        <p className="note">Decision support only. Results come from AI models and can be wrong. Review every row and override where you disagree.</p>
      </section>

      <div role="status" aria-live="polite" className="status">
        {step === "read" && "Reading the PDF in your browser. Large files take a little longer."}
        {step === "extract" && `Step 1 of 2: extracting claims with AI. ${progress}`}
        {step === "judge" && "Step 2 of 2: checking claims against report metrics and public web evidence."}
      </div>
      {error && <div role="alert" className="error">{error}</div>}

      {data && (
        <section className="card">
          <h2>{data.company}</h2>
          <p className="note">
            {data.pages} pages read. {data.claims.length} claims and {data.metrics.length} metrics kept after quote verification.
            {" "}{data.dropped.claims + data.dropped.metrics} items were dropped because their quote was not found in the PDF.
            {data.truncated && " The report was too long and was cut off; later pages were not analysed."}
          </p>
          <p className="note">Extraction ran in {data.chunks} parts ({fmt(data.via)}){data.failedChunks > 0 && `, ${data.failedChunks} failed and were skipped`}. {Object.keys(judgeVia).length > 0 && `Independent check: ${fmt(judgeVia)}.`} Groq is tried first and Gemini is the fallback for the report-only check. External verification uses Tavily web search, with Gemini/Groq assessing the retrieved evidence and returning traceable source links when available.</p>
          {data.claims.length < 5 && <p className="warn">Few claims were found. The report may be short or poorly extractable. Treat the score with care.</p>}
          {summary && (
            <div className="score" aria-label="Overall result">
              <strong>{summary.score}/100</strong> <span>{summary.band}</span>
              <p className="note">Evidence score: average of per-claim scores. Supported 100, partial 60, unsupported 25, contradicted 0, minus 6 points for each missing detail (number, year, baseline for targets).</p>
            </div>
          )}
          <div className="scroll">
            <table>
              <caption>Claims, report evidence, public-web evidence and your override</caption>
              <thead><tr><th>Claim and exact quote</th><th>Specificity</th><th>Report-only check</th><th>External web verification</th><th>Your call</th></tr></thead>
              <tbody>
                {data.claims.map((c) => {
                  const s = specificity(c); const j = judged[c.id];
                  return (
                    <tr key={c.id}>
                      <td><strong>{c.text}</strong><blockquote>&ldquo;{c.quote}&rdquo; <span className="note">(page {c.page}, {c.topic}, {c.kind})</span></blockquote></td>
                      <td><span className={s.number ? "chip ok" : "chip no"}>number</span> <span className={s.year ? "chip ok" : "chip no"}>year</span> {c.kind === "target" && <span className={s.baseline ? "chip ok" : "chip no"}>baseline</span>}</td>
                      <td>{j ? (<><span className={`chip v-${j.verdict}`}>{j.verdict}</span><p>{j.reason}</p>{j.metricIds.map((id) => { const m = metricById(id); return m ? <p key={id} className="note">Report evidence: {m.label} {m.value} {m.unit} {m.year} (page {m.page})</p> : null; })}</>) : step === "judge" ? "Checking..." : "No result"}</td>
                      <td>
                        {webChecks[c.id] ? (
                          <>
                            <span className={`chip web-${webChecks[c.id].verdict}`}>{webChecks[c.id].verdict.replaceAll("_", " ")}</span>
                            <p>{webChecks[c.id].reason}</p>
                            {webChecks[c.id].evidence && <p className="note"><strong>External evidence:</strong> {webChecks[c.id].evidence}</p>}
                            {webChecks[c.id].sources.length > 0 ? (
                              <ul className="source-list">
                                {webChecks[c.id].sources.map((source) => (
                                  <li key={source.url}>
                                    <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title || source.publisher}</a>
                                    <span className="note"> · {source.publisher}{source.publishedDate ? ` · ${source.publishedDate}` : ""}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="note">No traceable search source was returned. This is not proof that the claim is false.</p>
                            )}
                          </>
                        ) : step === "judge" ? "Searching public sources..." : "No external result"}
                      </td>
                      <td>{j && (<select aria-label={`Override verdict for claim ${c.id}`} value={over[c.id] ?? j.verdict} onChange={(e) => setOver({ ...over, [c.id]: e.target.value as Verdict })}>{VERDICTS.map((v) => <option key={v}>{v}</option>)}</select>)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <details><summary>All {data.metrics.length} extracted metrics</summary>
            <ul>{data.metrics.map((m) => <li key={m.id}>{m.label}: {m.value} {m.unit} {m.year} <span className="note">(page {m.page})</span></li>)}</ul>
          </details>
        </section>
      )}
    </>
  );
}
