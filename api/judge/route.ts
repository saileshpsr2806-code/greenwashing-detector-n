import { NextResponse } from "next/server";
import { callJson } from "@/lib/llm";
import type { Claim, Judged, Metric, Verdict, WebCheck, WebVerdict, WebSource } from "@/lib/score";

export const runtime = "nodejs";
export const maxDuration = 60;

const SYSTEM = "You are an independent, skeptical ESG auditor. Use ONLY the metrics provided. Do not use outside knowledge. Return JSON only.";
const OK: Verdict[] = ["supported", "partial", "unsupported", "contradicted"];

function prompt(claims: Claim[], metrics: Metric[]) {
  return `Metrics reported in the same document:
${JSON.stringify(metrics.map((m) => ({ id: m.id, label: m.label, value: m.value, unit: m.unit, year: m.year })))}

Claims to check:
${JSON.stringify(claims.map((c) => ({ id: c.id, kind: c.kind, claim: c.text, quote: c.quote })))}

For each claim give a verdict:
- supported: the metrics directly show results consistent with the claim.
- partial: some relevant metrics exist but they are incomplete or only partly consistent.
- unsupported: no relevant metric, or the claim is too vague to test.
- contradicted: the metrics show the opposite of the claim.
Cite the metric ids you relied on. Reason must be under 30 words.
Return {"verdicts":[{"claimId":"c1","verdict":"partial","metricIds":["m3"],"reason":"..."}]}`;
}

type WebRaw = {
  checks?: Array<{
    claimId: string;
    verdict: WebVerdict;
    reason: string;
    evidence: string;
    sourceUrls?: string[];
  }>;
};

const WEB_SYSTEM = `You are an evidence-led ESG claim researcher. You MUST use Google Search results supplied by the search tool, not memory.
Assess each supplied company ESG claim against publicly available sources.
Use the exact company name and search for the claim, including relevant years, figures and topic terms.
Prefer primary sources (company annual/sustainability reports, regulatory filings, government databases) and credible independent sources.
Do not treat a lack of search results as evidence that a claim is false.
Use these verdicts:
- corroborated: reliable source(s) directly support the material claim.
- partially_corroborated: evidence supports only part of the claim, a different period/measure, or an incomplete figure.
- contradicted: reliable source(s) materially conflict with the claim.
- not_independently_verified: evidence is absent, weak, inaccessible or inconclusive.
Return JSON only. Do not invent sources or URLs.`;

function parseModelJson<T>(raw: string): T {
  const cleaned = raw.replace(/```json|```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end < 0) throw new Error("Web research model did not return JSON");
  return JSON.parse(cleaned.slice(start, end + 1)) as T;
}

function safeVerdict(v: unknown): WebVerdict {
  const allowed: WebVerdict[] = [
    "corroborated",
    "partially_corroborated",
    "contradicted",
    "not_independently_verified"
  ];
  return allowed.includes(v as WebVerdict)
    ? (v as WebVerdict)
    : "not_independently_verified";
}

async function researchClaims(company: string, claims: Claim[]): Promise<{ checks: WebCheck[]; via: string }> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return {
      via: "unavailable",
      checks: claims.map((c) => ({
        claimId: c.id,
        verdict: "not_independently_verified",
        reason: "External web verification is unavailable because GEMINI_API_KEY is not configured.",
        evidence: "",
        sources: []
      }))
    };
  }

  const model = process.env.GEMINI_WEB_MODEL || "gemini-2.5-flash";
  const claimPayload = claims.map((c) => ({
    claimId: c.id,
    claim: c.text,
    exactReportQuote: c.quote,
    reportPage: c.page,
    topic: c.topic,
    claimType: c.kind
  }));

  const userPrompt = `Company: ${company || "Company named in the supplied report"}
Research these ESG claims on the public web. Search for each claim separately where useful.
${JSON.stringify(claimPayload)}

Return this JSON shape:
{"checks":[
 {"claimId":"c1","verdict":"corroborated|partially_corroborated|contradicted|not_independently_verified",
  "reason":"Brief comparison of claim and external evidence.",
  "evidence":"A short factual excerpt or paraphrase with date/context.",
  "sourceUrls":["https://..."]}
]}
Only include sourceUrls that appear in the Google Search grounding sources available to you. If no relevant reliable source is found, use not_independently_verified and an empty sourceUrls array.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: WEB_SYSTEM }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: {
          temperature: 0.1
        }
      }),
      signal: AbortSignal.timeout(45000)
    }
  );

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`Gemini web search ${res.status}: ${detail}`);
  }

  const payload = await res.json();
  const candidate = payload?.candidates?.[0];
  const rawText = (candidate?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? "")
    .join("");

  const parsed = parseModelJson<WebRaw>(rawText);
  const groundingChunks = candidate?.groundingMetadata?.groundingChunks ?? [];

  const groundedSources: WebSource[] = groundingChunks
    .map((chunk: { web?: { uri?: string; title?: string } }) => chunk.web)
    .filter((web: { uri?: string } | undefined): web is { uri: string; title?: string } =>
      Boolean(web?.uri && /^https?:\/\//i.test(web.uri))
    )
    .map((web: { uri: string; title?: string }) => ({
      url: web.uri,
      title: web.title || web.uri,
      publisher: (() => {
        try { return new URL(web.uri).hostname.replace(/^www\./, ""); }
        catch { return "Web source"; }
      })()
    }));

  const sourceByUrl = new Map(groundedSources.map((s) => [s.url, s]));
  const rawById = new Map((parsed.checks ?? []).map((c) => [c.claimId, c]));

  const checks: WebCheck[] = claims.map((claim) => {
    const item = rawById.get(claim.id);
    if (!item) {
      return {
        claimId: claim.id,
        verdict: "not_independently_verified",
        reason: "The web research response did not include a valid result for this claim.",
        evidence: "",
        sources: groundedSources.slice(0, 3)
      };
    }

    const selectedSources = (item.sourceUrls ?? [])
      .filter((url) => sourceByUrl.has(url))
      .map((url) => sourceByUrl.get(url)!)
      .slice(0, 5);

    return {
      claimId: claim.id,
      verdict: safeVerdict(item.verdict),
      reason: String(item.reason ?? "").slice(0, 500),
      evidence: String(item.evidence ?? "").slice(0, 1200),
      sources: selectedSources
    };
  });

  return { checks, via: "gemini_google_search" };
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      claims: Claim[];
      metrics: Metric[];
      company?: string;
    };
    const { claims, metrics, company = "" } = body;

    if (!Array.isArray(claims) || !Array.isArray(metrics)) {
      return NextResponse.json({ error: "Claims and metrics must be arrays." }, { status: 400 });
    }
    if (!claims.length) return NextResponse.json({ verdicts: [], webChecks: [] });

    const ids = new Set(metrics.map((m) => m.id));

    // Internal report-only assessment.
    const chunks: Claim[][] = [];
    for (let i = 0; i < claims.length; i += 14) {
      chunks.push(claims.slice(i, i + 14));
    }

    const model = process.env.GROQ_JUDGE_MODEL || "openai/gpt-oss-120b";
    const results = await Promise.all(
      chunks.map((c) =>
        callJson<{ verdicts?: Judged[] }>(SYSTEM, prompt(c, metrics), model)
      )
    );

    const via: Record<string, number> = {};
    for (const r of results) via[r.via] = (via[r.via] ?? 0) + 1;

    const byId = new Map<string, Judged>();
    for (const r of results) {
      for (const v of r.data.verdicts ?? []) byId.set(v.claimId, v);
    }

    const verdicts: Judged[] = claims.map((c) => {
      const v = byId.get(c.id);
      if (!v || !OK.includes(v.verdict)) {
        return {
          claimId: c.id,
          verdict: "unsupported",
          metricIds: [],
          reason: "The checker returned no valid verdict. Please review manually."
        };
      }

      const metricIds = (v.metricIds ?? []).filter((id) => ids.has(id));

      if (v.verdict === "supported" && !metricIds.length) {
        return {
          claimId: c.id,
          verdict: "partial",
          metricIds,
          reason: `Downgraded by code: no valid metric was cited. ${v.reason ?? ""}`.trim()
        };
      }

      return {
        claimId: c.id,
        verdict: v.verdict,
        metricIds,
        reason: String(v.reason ?? "")
      };
    });

    // External web verification. Six claims per grounded search request,
    // with bounded concurrency to reduce latency and free-tier usage.
    const webGroups: Claim[][] = [];
    for (let i = 0; i < claims.length; i += 6) {
      webGroups.push(claims.slice(i, i + 6));
    }

    const webChecks: WebCheck[] = [];
    let webVia = "gemini_google_search";
    let next = 0;
    const workers = Array.from({ length: Math.min(3, webGroups.length) }, async () => {
      while (next < webGroups.length) {
        const index = next++;
        const group = webGroups[index];
        try {
          const result = await researchClaims(company, group);
          webChecks.push(...result.checks);
          webVia = result.via;
        } catch (error) {
          const message = error instanceof Error ? error.message : "External search failed.";
          webChecks.push(
            ...group.map((c) => ({
              claimId: c.id,
              verdict: "not_independently_verified" as const,
              reason: `External search could not be completed: ${message}`,
              evidence: "",
              sources: []
            }))
          );
        }
      }
    });

    await Promise.all(workers);

    const orderedWebChecks = claims.map((c) =>
      webChecks.find((w) => w.claimId === c.id) ?? {
        claimId: c.id,
        verdict: "not_independently_verified" as const,
        reason: "No external web result was returned for this claim.",
        evidence: "",
        sources: []
      }
    );

    return NextResponse.json({
      verdicts,
      via,
      webChecks: orderedWebChecks,
      webVia
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Checking failed" },
      { status: 500 }
    );
  }
}
