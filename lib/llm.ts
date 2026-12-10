export type Result<T> = { data: T; via: "groq" | "gemini" };

function parseJson<T>(raw: string): T {
  const cleaned = raw.replace(/```json|```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end < 0) throw new Error("Model did not return JSON");
  return JSON.parse(cleaned.slice(start, end + 1)) as T;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function groq(system: string, user: string, model?: string): Promise<string> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error("GROQ_API_KEY is not set");
  const useModel =   model ||   process.env.GROQ_MODEL ||   "openai/gpt-oss-120b";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: useModel,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      }),
    });
    if (res.status === 429 && attempt === 0) {
      const retry = Number(res.headers.get("retry-after")) || 6;
      await wait(Math.min(retry, 10) * 1000); // free-tier rate limit, retry once
      continue;
    }
    if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return data?.choices?.[0]?.message?.content ?? "";
  }
  throw new Error("Groq rate limit");
}

async function gemini(system: string, user: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const model = process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
      }),
    });
    if ((res.status === 503 || res.status === 429) && attempt === 0) { await wait(4000); continue; }
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    return (data?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
  }
  throw new Error("Gemini busy");
}

/** Groq (free) is tried first. Gemini is the fallback if Groq fails for any reason. */
export async function callJson<T>(system: string, user: string, groqModel?: string): Promise<Result<T>> {
  try {
    return { data: parseJson<T>(await groq(system, user, groqModel)), via: "groq" };
  } catch (e1) {
    try {
      return { data: parseJson<T>(await gemini(system, user)), via: "gemini" };
    } catch (e2) {
      throw new Error(`Groq failed (${msg(e1)}). Gemini fallback also failed (${msg(e2)})`);
    }
  }
}
