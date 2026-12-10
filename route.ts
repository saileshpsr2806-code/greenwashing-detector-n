import { NextResponse } from "next/server";
import { callJson } from "@/lib/llm";
import type { Claim, Metric } from "@/lib/score";

export const runtime = "nodejs";
export const maxDuration = 60;

const SYSTEM = "You are a careful ESG analyst. You only report what is written in the text. Return JSON only.";

const INSTRUCTIONS = `Read this part of a sustainability or BRSR report. Page markers look like [[PAGE n]].
Extract two lists. If the text has none, return empty lists.
1. "claims": statements where the company makes a target, a commitment or an achievement claim about an environmental, social or governance topic. Include vague claims too, they matter. Maximum 8, most prominent first.
   Fields: id, text (one sentence paraphrase), quote (EXACT contiguous text copied from the report, 8 to 40 words, never edited), page (number), topic (Climate, Energy, Water, Waste, Biodiversity, Workforce, Safety, Community, Governance, Supply chain or Other), kind ("target", "commitment" or "achievement").
2. "metrics": reported quantitative figures such as emissions, energy, water, waste, headcount, injury rates, spend. Maximum 15.
   Fields: id, label, value, unit, year, quote (EXACT text from the report), page.
Copy quotes exactly, including odd spelling. Return {"company": string (empty if not visible), "claims": [...], "metrics": [...]}.`;

type Part = { company?: string; claims?: Claim[]; metrics?: Metric[] };

// One request handles one small part of the report, so each call stays short.
export async function POST(req: Request) {
  try {
    const { text } = (await req.json()) as { text?: string };
    if (!text || text.length < 50) return NextResponse.json({ error: "No text received." }, { status: 400 });
    const r = await callJson<Part>(SYSTEM, `${INSTRUCTIONS}\n\n${text.slice(0, 60_000)}`);
    return NextResponse.json({ ...r.data, via: r.via });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Extraction failed" }, { status: 502 });
  }
}
