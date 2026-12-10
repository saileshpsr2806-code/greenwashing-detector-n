# Greenwashing Detector

Tests whether a company's ESG claims are backed by the numbers in its own report. Built for the Intelligent ESG Performance Management course (IIM Mumbai).

## How it works
1. The PDF is read in the browser (any size, text-based PDFs only). Nothing but text is sent to the server.
2. The text is split into small parts. Groq (free) extracts claims and metrics from each part. If Groq fails, Gemini is the fallback.
3. Code checks that every quote exists in the PDF text. Items with a missing quote are dropped and counted.
4. A different Groq model (`openai/gpt-oss-120b` by default) judges each claim against the metrics in the same report. Gemini is the fallback. Code downgrades any "supported" verdict that cites no real metric.
5. Tavily Search retrieves public-web evidence for each extracted ESG claim. The existing Groq-first, Gemini-fallback model helper assesses the retrieved evidence. The app displays a separate external verdict, evidence summary, source links and publication dates when available.
6. Code scores each claim and the report. The user can override any report-only verdict.

## Setup
```
npm install
# Create .env.local in the project root and add the three server-side API keys shown below
npm run dev
```
Deploy: push to GitHub, import in Vercel, add `GROQ_API_KEY`, `GEMINI_API_KEY` and `TAVILY_API_KEY` under Settings, Environment Variables, then redeploy (variables only apply to new builds).

Optional variables: `GROQ_MODEL`, `GROQ_JUDGE_MODEL` (default `openai/gpt-oss-120b`) and `GEMINI_MODEL`. Change them if a provider retires a model.

## Class demo script (5 minutes)
1. Ask the question: do a company's ESG claims match its own numbers?
2. Upload a real BRSR PDF (for example the LIC BRSR from the company site or the NSE/BSE filings). While it runs, explain the roles: AI extracts, code verifies quotes, a second AI checks.
3. Show the claims table when it appears, then the verdicts when the check finishes.
4. Open one "unsupported" row: show the exact quote, page, and the missing number, year or baseline chips.
5. Override one verdict and show the score change. Close with the Limits on the Method page.

## Limits and honest status
- Only a mock-free compile and build check were run. Real Groq and Gemini behaviour was tested only by the author on the live site, so expect to tune model names.
- Groq's free tier has small token limits. Only the first 250,000 characters of a report are analysed, in parts of about 20,000 characters.
- If Groq fails on both steps, Gemini does both and the check is less independent. The page shows which model handled each step.
- The report-only verdict is limited to metrics inside the same report. The external web check is separate and may find supporting or conflicting public evidence.
- Google Search grounding depends on Gemini model/API availability and quota. No search result is not proof that a claim is false; source links should be opened and reviewed.
- Source results may be incomplete, outdated, paywalled or unrelated. Review publisher, date, entity, reporting boundary and methodology before relying on a result.
- Table-heavy pages can lose valid quotes during verification.
- Scanned PDFs are not supported.
- No benchmark against existing tools (Sustainalytics, MSCI, CSRHub, Yahoo Finance ESG) has been done yet.
- Decision support only, not an audit opinion.


## External web verification (Tavily)

Add `TAVILY_API_KEY` to your local `.env.local` file and your hosting provider's server-side environment variables. Create the key in the [Tavily dashboard](https://app.tavily.com/). Keep this key private; do not prefix it with `NEXT_PUBLIC_` and do not commit it to GitHub.

The judge API uses Tavily's Search endpoint (`https://api.tavily.com/search`) with Basic Search and up to five results per claim. Each claim search uses one Tavily basic-search credit. Retrieved source excerpts are assessed by the existing Groq-first, Gemini-fallback JSON model helper. Search results are evidence leads, not proof: the application uses `not_independently_verified` when evidence is missing or cannot be tied to a traceable source.

Required environment variables:

```env
GROQ_API_KEY=your_groq_api_key
GEMINI_API_KEY=your_gemini_api_key
TAVILY_API_KEY=your_tavily_api_key
```

Optional model overrides: `GROQ_MODEL`, `GROQ_JUDGE_MODEL`, and `GEMINI_MODEL`. `GEMINI_WEB_MODEL` is no longer used because Tavily now performs web search.
