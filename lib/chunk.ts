export const CHUNK_CHARS = 20_000; // small parts fit Groq's free tier and keep each server call short
export const MAX_CHARS = 250_000;

export function buildChunks(pages: string[]) {
  const chunks: string[] = [];
  let cur = "";
  let used = 0;
  let truncated = false;
  for (let i = 0; i < pages.length; i++) {
    const block = `[[PAGE ${i + 1}]]\n${pages[i].slice(0, CHUNK_CHARS * 1.5)}\n`;
    if (used + block.length > MAX_CHARS) { truncated = true; break; }
    if (cur && cur.length + block.length > CHUNK_CHARS) { chunks.push(cur); cur = ""; }
    cur += block;
    used += block.length;
  }
  if (cur) chunks.push(cur);
  return { chunks, truncated };
}
