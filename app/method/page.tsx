export default function Method() {
  return (
    <section className="card">
      <h1>Method</h1>
      <ol>
        <li><strong>Read.</strong> The PDF text is extracted page by page in your browser, so the file itself is never uploaded and its size does not matter. Scanned PDFs are rejected.</li>
        <li><strong>Extract (Groq, Gemini fallback).</strong> The report is split into parts and Groq lists target, commitment and achievement claims and the numeric metrics the report discloses. Each item must carry an exact quote and page.</li>
        <li><strong>Verify (code, in your browser).</strong> Every quote is searched in the PDF text. Items whose quote is not found are dropped and counted, so the AI cannot invent evidence.</li>
        <li><strong>Check the report (a different Groq model, Gemini fallback).</strong> A different model judges each claim using only the extracted metrics and must cite metric ids. Code downgrades any &ldquo;supported&rdquo; verdict that cites no real metric.</li>
        <li><strong>Check the public web (Gemini Google Search grounding).</strong> Gemini searches for each claim and compares it with publicly indexed sources. The app displays the source links returned by Google's grounding metadata, alongside a short evidence summary and one of four outcomes: corroborated, partially corroborated, contradicted or not independently verified.</li>
        <li><strong>Score (code).</strong> Supported 100, partial 60, unsupported 25, contradicted 0. Targets lose 6 points per missing number, year or baseline. Other claims lose 6 points if they have no number.</li>
        <li><strong>Override (you).</strong> Change any verdict. The overall score updates.</li>
      </ol>
      <h2>Limits</h2>
      <ul>
        <li>The report-only verdict is limited to metrics inside the same report. A claim backed by data elsewhere can look unsupported in that column; use the separate external web verification column for public evidence.</li>
        <li>Public web search can miss documents, paywalled sources, regional disclosures or differently worded claims. No search result is not proof that a claim is false.</li>
        <li>Web verification depends on Gemini API access to Google Search grounding and its available quota. If grounding is unavailable, the app will show that external verification could not be completed.</li>
        <li>Search results and AI summaries are not an audit. Open each source and check its date, publisher, reporting boundary and methodology.</li>
        <li>Quote matching can fail on table-heavy pages, so some valid items may be dropped.</li>
        <li>Both models can be wrong. This is decision support, not an audit opinion.</li>
        <li>Scanned PDFs are not supported. Only the first 250,000 characters of a report are analysed.</li>
      </ul>
    </section>
  );
}
