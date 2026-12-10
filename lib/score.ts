export type Claim = { id: string; text: string; quote: string; page: number; topic: string; kind: "target" | "commitment" | "achievement" };
export type Metric = { id: string; label: string; value: string; unit: string; year: string; quote: string; page: number };
export type Verdict = "supported" | "partial" | "unsupported" | "contradicted";
export type Judged = { claimId: string; verdict: Verdict; metricIds: string[]; reason: string };

export function specificity(c: Pick<Claim, "text" | "quote" | "kind">) {
  const t = `${c.text} ${c.quote}`;
  return {
    number: /\d/.test(t),
    year: /\b(19|20)\d{2}\b/.test(t),
    baseline: /baseline|base year|compared (to|with)|versus|\bvs\b|\bfrom (fy|fiscal|19|20)\w*/i.test(t),
  };
}

const BASE: Record<Verdict, number> = { supported: 100, partial: 60, unsupported: 25, contradicted: 0 };

export function claimScore(c: Claim, v: Verdict): number {
  const s = specificity(c);
  const missing = c.kind === "target" ? [s.number, s.year, s.baseline].filter((x) => !x).length : [s.number].filter((x) => !x).length;
  return Math.max(0, BASE[v] - missing * 6);
}

export function overall(scores: number[]) {
  if (!scores.length) return null;
  const score = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  const band = score >= 75 ? "Credible" : score >= 50 ? "Mixed" : "High greenwashing risk";
  return { score, band };
}


export type WebVerdict =
  | "corroborated"
  | "partially_corroborated"
  | "contradicted"
  | "not_independently_verified";

export type WebSource = {
  url: string;
  title: string;
  publisher: string;
  publishedDate?: string;
};

export type WebCheck = {
  claimId: string;
  verdict: WebVerdict;
  reason: string;
  evidence: string;
  sources: WebSource[];
};
