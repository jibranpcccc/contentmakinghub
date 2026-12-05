import { NextResponse } from "next/server";
import { getGroqKeys, GROQ_API_URL, GROQ_ARTICLE_MODELS } from "@/lib/groq";
import { formatExactLink } from "@/lib/linkInjector";
import { OutputFormat } from "@/lib/types";

const BASE_QUALITY_RULES = `

CRITICAL OVERRIDE: You MUST adapt your writing to perfectly match the exact tone and audience implied by the Article Title. For example, if the title says "For Beginners", you MUST simplify the content and avoid advanced jargon, even if your role instructions suggest otherwise. The Title's intent always overrides any conflicting role instructions.

WRITING STANDARDS:
- NO TITLE IN OUTPUT: Do NOT output any title or heading on the first line. Do NOT repeat the article title anywhere in the text. Your very first word MUST be the opening sentence of the article hook.
- HOOK IMMEDIATELY: Open with a compelling stat, real-world pain point, or counter-intuitive reality. Zero fluff or introductory throat-clearing (never say "In this article...", "Welcome to...").
- VALUE & CONCRETE EXAMPLES: Hyper-specific to this niche. Include actionable techniques, realistic numbers/metrics, and concrete recommendations.
- SCANNABILITY: Use clear subheadings for main sections and plain dash bullet points for lists. Keep paragraphs short (2-3 sentences max). Follow the exact FORMAT rule below strictly.
- STRICTLY NO TABLES EVER: NEVER output any table of any kind — NO Markdown pipe tables (| col |), NO unpiped tables (col | col / ---|---), NO HTML <table>/<tr>/<td> tags, NO ASCII box/grid tables (+---+ or ┌───┐), and NO side-by-side comparison grids. Write everything as simple flowing paragraphs or plain dash bullet points.
- FORBIDDEN AI CLICHÉS: Never use: "Delving", "Unveiling", "Navigating", "Demystifying", "In today's fast-paced world", "It's important to note", "In conclusion", "Tapestry", "Beacon", "Let's dive into", "we're here to help".
- ACTIONABLE CLOSE: End with an actionable "Key Takeaways" or "Next Steps" section. Do not mention rules or word counts.`;

export const runtime = "edge";

// Streams raw text back to the browser to ensure Netlify NEVER times out
export async function POST(req: Request) {
  try {
    const { title, keyword, url, exactMatchLink, prompt, language, outputFormat, workerIndex, targetWordCount } = await req.json();
    const lang = language || "English";
    const fmt: OutputFormat = outputFormat === "plain" ? "plain" : "html";

    const cleanKeyword = String(keyword || "").trim() || "General Topic";
    const cleanUrl = typeof url === "string" ? url.trim() : "";
    const isDomainOnly = /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanKeyword);
    let topicContext = cleanKeyword;
    if (isDomainOnly && cleanUrl) {
      try {
        const segs = new URL(cleanUrl).pathname.split("/").filter((s) => s && !/^\d+$/.test(s) && !/^article_[a-f0-9-]+/i.test(s));
        const longest = segs.sort((a, b) => b.length - a.length)[0] || "";
        const hint = longest.replace(/\.html?$/i, "").replace(/^[0-9]{6,}-/, "").replace(/[-_]+/g, " ").trim();
        if (hint.length > 5) topicContext = `${hint} (referenced via ${cleanKeyword})`;
      } catch {}
    }
    const shouldLinkExact = Boolean(cleanUrl && exactMatchLink);
    const cleanTitle = String(title || "").trim() || `${cleanKeyword} Guide`;
    const cleanPrompt = String(prompt || "").trim() || "Act as an expert author. Write an insightful, comprehensive article about [topic].";

    const keys = getGroqKeys();

    if (keys.length === 0) return NextResponse.json({ error: "Missing API Key for Groq" }, { status: 500 });

    const formatRule =
      fmt === "plain"
        ? "\nFORMAT: Write in simple, clean PLAIN TEXT only. Do NOT use ANY HTML tags (no <h1>, <h2>, <h3>, <p>, <a>, <b>, <ul>, <li>, <table>), NO Markdown (#, ##, **, __, |, backticks), and NO tables of any kind. Write section headings as simple plain text on their own line. Keep everything clean, natural plain text."
        : "\nFORMAT: Use HTML tags ONLY for headings (<h2> and <h3>) and hyperlinks (<a href=\"...\">...</a> when requested). Everything else must be plain text with no <p>, no <b>, no markdown (never use ## or **), and NO tables of any kind. Just headings in HTML, rest is plain text.";

    const parsedTarget = targetWordCount && targetWordCount !== "default" ? parseInt(targetWordCount, 10) : 700;
    const targetInt = Number.isFinite(parsedTarget) && parsedTarget >= 700 ? parsedTarget : 700;
    const wordRule = `CRITICAL LENGTH INSTRUCTION: Write at least ${targetInt} words (aim for ${targetInt}-${targetInt + 250} words, and do not exceed ${targetInt + 450} words). Ensure your article is sufficiently detailed to reach this length, and conclude naturally with a complete final sentence. Never cut off mid-sentence.`;
    const userWordRule = `Target: ${targetInt}-${targetInt + 250} words. Ensure the full article is finished with a complete closing sentence and not truncated.`;
    const calcMaxTokens = Math.min(4096, Math.max(2800, Math.round(targetInt * 2.6) + 600));

    let linkRule = "";
    if (shouldLinkExact) {
      const exactFormattedLink = formatExactLink(cleanKeyword, cleanUrl, fmt);
      linkRule =
        fmt === "plain"
          ? `\nHYPERLINK REQUIREMENT:
- Include the exact-match keyword "${cleanKeyword}" with its URL (${cleanUrl}) EXACTLY ONCE using this EXACT plain-text format: ${exactFormattedLink}.
- PLACEMENT: Place it naturally inside a MIDDLE body paragraph (after the first section heading). NEVER place it in the opening/intro paragraph and NEVER inside any heading.
- NATURAL GRAMMAR: Build a smooth, grammatically complete sentence around ${exactFormattedLink}. Never use HTML <a> tags or Markdown links.
- Do NOT alter "${cleanKeyword}" or the URL, and do NOT repeat the URL more than once.`
          : `\nHYPERLINK REQUIREMENT:
- Include the exact-match anchor "${cleanKeyword}" hyperlinked to ${cleanUrl} EXACTLY ONCE using this EXACT syntax: ${exactFormattedLink}.
- PLACEMENT: Place it naturally inside a MIDDLE body paragraph (after the first H2 section). NEVER place it in the opening/intro paragraph and NEVER inside any heading.
- NATURAL GRAMMAR: Build a smooth, grammatically complete sentence around the exact anchor text (e.g., for "read more about X": "You can ${exactFormattedLink} for additional clinical context."; for a title/headline: "As highlighted in ${exactFormattedLink}, ..."; for a domain: "Reports on ${exactFormattedLink} note that ..."). Never drop the anchor in as a broken fragment or use generic "check out this article:" filler.
- Do NOT alter the anchor text "${cleanKeyword}" or the URL, and do NOT repeat the link more than once.`;
    }

    const systemPrompt = cleanPrompt
      .replace(/\[topic\]/gi, topicContext)
      .replace(/\[keyword\]/gi, cleanKeyword) + BASE_QUALITY_RULES + `\n\n${wordRule}` + formatRule + linkRule + `\nLANGUAGE: Write the ENTIRE article in ${lang}. Every word must be in ${lang}.`;

    const totalBuckets = keys.length * GROQ_ARTICLE_MODELS.length;
    const startBucket = typeof workerIndex === "number" ? workerIndex % totalBuckets : Math.floor(Math.random() * totalBuckets);
    const maxRetries = Math.min(18, totalBuckets);

    let dsResponse: Response | undefined;
    let lastErrorMsg = "";
    let lastStatus = 502;
    let lastRetryAfterMs = 0;

    for (let i = 0; i < maxRetries; i++) {
      const bucket = (startBucket + (i === 0 ? 0 : i * 5)) % totalBuckets;
      const usedKey = keys[bucket % keys.length];
      const modelSpec = GROQ_ARTICLE_MODELS[Math.floor(bucket / keys.length) % GROQ_ARTICLE_MODELS.length];

      const payload = {
        model: modelSpec.id,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `You are writing a blog article for a reader who searched for "${topicContext}" and clicked on this title: "${cleanTitle}". Write the full article in ${lang}. ${userWordRule}${shouldLinkExact ? ` Include the exact-match ${fmt === "plain" ? `reference ${formatExactLink(cleanKeyword, cleanUrl, fmt)}` : `hyperlink ${formatExactLink(cleanKeyword, cleanUrl, fmt)}`} naturally once in a middle body paragraph (after the first heading, never in the intro or headings) inside a grammatically smooth sentence.` : ""} Strictly NO tables of any kind.` },
        ],
        temperature: 0.75,
        top_p: 0.9,
        max_tokens: calcMaxTokens,
        stream: true,
        ...modelSpec.extra,
      };

      dsResponse = await fetch(GROQ_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${usedKey}` },
        body: JSON.stringify(payload),
      });

      if (dsResponse.ok) {
        break;
      } else {
        lastStatus = dsResponse.status;
        const retryHeader = dsResponse.headers.get("retry-after");
        if (retryHeader) {
          const sec = parseFloat(retryHeader);
          if (Number.isFinite(sec) && sec > 0) lastRetryAfterMs = Math.min(30000, Math.round(sec * 1000));
        }
        lastErrorMsg = await dsResponse.text();
        console.error(`[Groq API Error] Status: ${dsResponse.status} | Model: ${modelSpec.id} | Key: ...${usedKey?.slice(-4)} | WorkerIndex: ${workerIndex}`);
        if (dsResponse.status === 429 || dsResponse.status >= 500) {
          await new Promise((r) => setTimeout(r, Math.min(800, 150 * (i + 1))));
        }
      }
    }

    if (!dsResponse || !dsResponse.ok) {
      if (lastStatus === 429) {
        return NextResponse.json(
          { error: `Groq Rate Limit: 429 - ${lastErrorMsg}`, retryAfterMs: lastRetryAfterMs || 4000 },
          { status: 429 }
        );
      }
      return NextResponse.json({ error: `Groq Error: ${dsResponse?.status} - ${lastErrorMsg}` }, { status: 502 });
    }

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    const stream = new ReadableStream({
      async start(controller) {
        try {
          const reader = dsResponse.body?.getReader();
          if (!reader) throw new Error("No reader");

          let buffer = "";
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || ""; // Keep the last potentially incomplete line in the buffer

            for (const line of lines) {
              const trimmed = line.trim();
              if (trimmed.startsWith("data: ") && trimmed !== "data: [DONE]") {
                try {
                  const data = JSON.parse(trimmed.slice(6));
                  if (data.choices?.[0]?.delta?.content) {
                    controller.enqueue(encoder.encode(data.choices[0].delta.content));
                  }
                } catch (e) {}
              }
            }
          }
        } catch (err: any) {
             controller.enqueue(encoder.encode(`\n\n__STREAM_ERROR__: ${err.message}`));
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || "Failed" }, { status: 500 });
  }
}
