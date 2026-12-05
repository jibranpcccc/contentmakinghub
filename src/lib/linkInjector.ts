import { OutputFormat } from "./types";

export function formatExactLink(keyword: string, url: string, format: OutputFormat): string {
  switch (format) {
    case "html":
      return `<a href="${url}">${keyword}</a>`;
    case "bbcode":
      return `[url=${url}]${keyword}[/url]`;
    case "wiki":
      return `[${url} ${keyword}]`;
    case "plain":
      return `${keyword} (${url})`;
    case "markdown":
    default:
      return `[${keyword}](${url})`;
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isHeadingLine(line: string, format: OutputFormat): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^#{1,6}\s/.test(trimmed)) return true;
  if (format === "html" && /^<h[1-6][\s>]/i.test(trimmed)) return true;
  if (format === "bbcode" && /^\[h[1-6]\]/i.test(trimmed)) return true;
  if (format === "wiki" && /^=+.+=+$/.test(trimmed)) return true;
  if (format === "plain") {
    const withoutUrls = trimmed.replace(/\s*\(https?:\/\/[^\)]+\)/gi, "").trim();
    if (withoutUrls === withoutUrls.toUpperCase() && /[A-Z]/.test(withoutUrls) && withoutUrls.length < 100) return true;
  }
  return false;
}

function buildLinkRegex(url: string, format: OutputFormat): RegExp {
  const escapedUrl = escapeRegExp(url);
  switch (format) {
    case "html":
      return new RegExp(`<a\\s+[^>]*href=["']${escapedUrl}["'][^>]*>(.*?)</a>`, "gi");
    case "bbcode":
      return new RegExp(`\\[url=${escapedUrl}\\](.*?)\\[/url\\]`, "gi");
    case "wiki":
      return new RegExp(`\\[${escapedUrl}\\s+([^\\]]+)\\]`, "gi");
    case "plain":
      return new RegExp(`\\s*\\(${escapedUrl}\\)`, "gi");
    case "markdown":
    default:
      return new RegExp(`\\[([^\\]]+)\\]\\(${escapedUrl}\\)`, "gi");
  }
}

/**
 * Ensures the generated article contains a 100% exact-match hyperlinked keyword
 * pointing to `url` in the selected `format`:
 * - Strips any link to `url` from heading lines.
 * - Deduplicates so the link appears EXACTLY ONCE in the body.
 * - Injects the exact-match link naturally in a body paragraph if missing.
 */
export function ensureExactMatchHyperlink(
  content: string,
  keyword: string,
  url: string,
  format: OutputFormat
): string {
  const cleanKw = keyword.trim();
  const cleanUrl = url.trim();
  if (!cleanKw || !cleanUrl || !content.trim()) return content;

  const exactLink = formatExactLink(cleanKw, cleanUrl, format);
  const linkRegex = buildLinkRegex(cleanUrl, format);
  const lines = content.split("\n");

  let keptBodyLink = false;

  if (format === "plain") {
    const exactPlainRegex = new RegExp(`${escapeRegExp(cleanKw)}\\s*\\(${escapeRegExp(cleanUrl)}\\)`, "gi");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isHeadingLine(line, format)) {
        lines[i] = line.replace(linkRegex, "");
        continue;
      }
      if (exactPlainRegex.test(line)) {
        exactPlainRegex.lastIndex = 0;
        lines[i] = line.replace(exactPlainRegex, () => {
          if (!keptBodyLink) {
            keptBodyLink = true;
            return exactLink;
          }
          return cleanKw;
        });
      } else if (linkRegex.test(line)) {
        linkRegex.lastIndex = 0;
        lines[i] = line.replace(linkRegex, "");
      }
    }
  } else {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isHeadingLine(line, format)) {
        // Never allow hyperlinks inside headings — unwrap to anchor text
        lines[i] = line.replace(linkRegex, (_, inner) => inner || cleanKw);
        continue;
      }

      if (linkRegex.test(line)) {
        linkRegex.lastIndex = 0;
        lines[i] = line.replace(linkRegex, () => {
          if (!keptBodyLink) {
            keptBodyLink = true;
            return exactLink;
          }
          return cleanKw;
        });
      }
    }
  }

  if (keptBodyLink) {
    return lines.join("\n");
  }

  // No valid body link found — link the first plain-text exact keyword occurrence in a middle body paragraph (after first heading if possible)
  const escapedKw = escapeRegExp(cleanKw);
  const isAsciiWord = /^[a-z0-9]/i.test(cleanKw) && /[a-z0-9]$/i.test(cleanKw);
  const kwPattern = isAsciiWord
    ? new RegExp(`(?<![\\w\\[/="'])${escapedKw}(?![\\w\\]"'])`, "i")
    : new RegExp(escapedKw, "i");

  const firstHeadingIdx = lines.findIndex((l) => isHeadingLine(l, format) && l.trim().length > 0);
  const startSearchIdx = firstHeadingIdx !== -1 ? firstHeadingIdx + 1 : 0;

  for (const searchFrom of [startSearchIdx, 0]) {
    for (let i = searchFrom; i < lines.length; i++) {
      const line = lines[i];
      if (isHeadingLine(line, format)) continue;
      if (line.includes(cleanUrl)) continue;

      if (kwPattern.test(line)) {
        lines[i] = line.replace(kwPattern, exactLink);
        return lines.join("\n");
      }
    }
  }

  // Fallback: build a grammatically natural sentence for the anchor type
  const lowerKw = cleanKw.toLowerCase();
  let naturalSentence = `For additional context, see this resource on ${exactLink}.`;
  if (lowerKw.startsWith("read more")) {
    naturalSentence = `You can ${exactLink} to explore these developments in greater detail.`;
  } else if (/^[a-z0-9-]+\.[a-z]{2,}(\.[a-z]{2,})?$/i.test(cleanKw)) {
    naturalSentence = `Coverage on ${exactLink} highlights how these strategies are being applied in practice.`;
  } else if (cleanKw.split(/\s+/).length >= 6) {
    naturalSentence = `As outlined in ${exactLink}, these approaches continue to evolve rapidly.`;
  }

  for (const searchFrom of [startSearchIdx, 0]) {
    for (let i = searchFrom; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (isHeadingLine(trimmed, format)) continue;
      if (trimmed.length >= 60) {
        const separator = /[.!?]$/.test(trimmed) ? " " : ". ";
        lines[i] = `${lines[i]}${separator}${naturalSentence}`;
        return lines.join("\n");
      }
    }
  }

  return `${lines.join("\n").trimEnd()}\n\n${naturalSentence}`;
}

function isPipeSeparatorLine(trimmed: string): boolean {
  return /^\|?[\s:\-]+\|[\s|:\-]*$/.test(trimmed) && /-/.test(trimmed);
}

function isBoxBorderLine(trimmed: string): boolean {
  return /^(?:\+[-+=]+\+|[\u250C\u251C\u2514][-\u2500\u252C\u253C\u2534]+[\u2510\u2524\u2518])$/.test(trimmed);
}

function isDividerRule(trimmed: string): boolean {
  return /^[-=_\u2500\u2501]{8,}$/.test(trimmed);
}

function splitAlignedColumns(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.includes("\t")) {
    const cols = trimmed.split(/\t+/).map((c) => c.replace(/\*\*|__/g, "").trim()).filter(Boolean);
    return cols.length >= 2 ? cols : null;
  }
  if (/\s{3,}/.test(trimmed)) {
    const cols = trimmed.split(/\s{3,}/).map((c) => c.replace(/\*\*|__/g, "").trim()).filter(Boolean);
    return cols.length >= 2 ? cols : null;
  }
  return null;
}

function parsePipeCells(trimmed: string): string[] {
  let s = trimmed;
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.replace(/\*\*|__/g, "").trim());
}

/**
 * Deterministically converts any HTML tables, piped/unpiped Markdown tables,
 * aligned multi-space/tab tables, and ASCII/Unicode box tables into plain dash bullet points.
 */
export function stripAllTables(content: string): string {
  if (!content) return content;

  // 1. Convert HTML <table>...</table> into clean bullet lines
  let out = content.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, tableBody: string) => {
    const rows = [...tableBody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    const bullets: string[] = [];
    let headers: string[] | null = null;
    for (const row of rows) {
      const thCells = [...row[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((c) =>
        c[1].replace(/<[^>]+>/g, "").trim()
      );
      if (thCells.length > 0 && !headers) {
        headers = thCells;
        continue;
      }
      const tdCells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
        c[1].replace(/<[^>]+>/g, "").trim()
      );
      const nonEmpty = tdCells.filter(Boolean);
      if (nonEmpty.length > 0) {
        if (headers && headers.length === tdCells.length) {
          const pairs = tdCells
            .map((val, idx) => (val && headers![idx] ? `${headers![idx]}: ${val}` : val))
            .filter(Boolean);
          bullets.push(`- ${pairs.join(" — ")}`);
        } else {
          bullets.push(`- ${nonEmpty.join(": ")}`);
        }
      }
    }
    return bullets.join("\n");
  });

  // Strip any leftover stray table tags
  out = out.replace(/<\/?(?:table|thead|tbody|tfoot|tr|th|td)(?:\s[^>]*)?>/gi, "");

  // 2. Convert piped/unpiped Markdown tables, aligned column tables, and ASCII/Unicode box tables
  const rawLines = out.split(/\r?\n/);
  const result: string[] = [];
  let tableHeaders: string[] | null = null;
  let inTable = false;
  let alignedHeaders: string[] | null = null;
  let inAlignedTable = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();
    const nextTrimmed = (rawLines[i + 1] || "").trim();

    if (isBoxBorderLine(trimmed)) {
      inTable = true;
      continue;
    }

    if (trimmed.startsWith("\u2502") && trimmed.endsWith("\u2502")) {
      const cells = trimmed
        .slice(1, -1)
        .split("\u2502")
        .map((c) => c.replace(/\*\*|__/g, "").trim())
        .filter(Boolean);
      if (cells.length > 0) result.push(`- ${cells.join(": ")}`);
      inTable = true;
      continue;
    }

    if (isPipeSeparatorLine(trimmed)) {
      inTable = true;
      continue;
    }

    const isOuterPiped = /^\|.*\|$/.test(trimmed);
    const isUnpipedTableStart =
      (trimmed.includes("|") && isPipeSeparatorLine(nextTrimmed)) ||
      (trimmed.includes(" | ") && nextTrimmed.includes(" | "));
    const isUnpipedContinuation = inTable && (trimmed.includes(" | ") || trimmed.includes("|"));

    if (isOuterPiped || isUnpipedTableStart || isUnpipedContinuation) {
      inAlignedTable = false;
      alignedHeaders = null;
      const cells = parsePipeCells(trimmed);
      if (cells.every((c) => /^[:\-\s]*$/.test(c))) {
        inTable = true;
        continue;
      }
      if (!tableHeaders && isPipeSeparatorLine(nextTrimmed)) {
        tableHeaders = cells;
        inTable = true;
        continue;
      }
      const nonEmpty = cells.filter(Boolean);
      if (nonEmpty.length > 0) {
        if (tableHeaders && tableHeaders.length === cells.length) {
          const pairs = cells
            .map((val, idx) => (val && tableHeaders![idx] ? `${tableHeaders![idx]}: ${val}` : val))
            .filter(Boolean);
          result.push(`- ${pairs.join(" — ")}`);
        } else {
          result.push(`- ${nonEmpty.join(": ")}`);
        }
      }
      inTable = true;
      continue;
    }

    inTable = false;
    tableHeaders = null;

    // Aligned space/tab column table handling
    const alignedCols = splitAlignedColumns(line);
    if (!inAlignedTable && alignedCols && isDividerRule(nextTrimmed)) {
      alignedHeaders = alignedCols;
      inAlignedTable = true;
      i++; // Skip the divider rule
      continue;
    }

    if (inAlignedTable) {
      if (isDividerRule(trimmed)) {
        continue;
      }
      if (alignedCols) {
        if (alignedHeaders && alignedHeaders.length === alignedCols.length) {
          const pairs = alignedCols.map((val, idx) => `${alignedHeaders![idx]}: ${val}`);
          result.push(`- ${pairs.join(" — ")}`);
        } else {
          result.push(`- ${alignedCols.join(": ")}`);
        }
        continue;
      }
      inAlignedTable = false;
      alignedHeaders = null;
    }

    result.push(line);
  }

  return result.join("\n");
}

/**
 * Format-aware deterministic post-processor:
 * - Strips `<think>...</think>`, accidental leading `<h1>`, and ALL table formats.
 * - For `"plain"`: strips ALL HTML tags and Markdown formatting, converting links to `text (url)`.
 * - For `"html"`: preserves only `<h2>`, `<h3>`, and `<a href="...">`, converting `##`/`###` and stripping Markdown/extra tags.
 */
export function normalizeOutput(content: string, format: OutputFormat = "html"): string {
  if (!content) return content;

  // Remove any accidental reasoning blocks
  let cleaned = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // Strip all tables of every kind first
  cleaned = stripAllTables(cleaned);

  // Remove accidental leading <h1>...</h1> or # Title if emitted on line 1
  cleaned = cleaned.replace(/^<h1[^>]*>[\s\S]*?<\/h1>\s*/i, "");
  cleaned = cleaned.replace(/^#\s+[^\n]+\r?\n+/, "");

  // Convert <li>...</li> to "- ..." and remove <ul>/<ol> wrappers
  cleaned = cleaned
    .replace(/<\/?(?:ul|ol)(?:\s[^>]*)?>/gi, "")
    .replace(/<\/li>\s*<li[^>]*>/gi, "\n- ")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner: string) => `- ${inner.trim()}`)
    .replace(/<\/?li[^>]*>/gi, "");

  if (format === "plain") {
    // Convert HTML & Markdown links to plain "anchor (url)"
    cleaned = cleaned
      .replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, url: string, text: string) => `${text.trim()} (${url.trim()})`)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\)]+)\)/gi, (_, text: string, url: string) => `${text.trim()} (${url.trim()})`);

    const plainLines = cleaned
      .split(/\r?\n/)
      .filter((line) => !/^[-_\u2500\u2501=]{10,}$/.test(line.trim()))
      .map((line) => {
      let out = line.trim().match(/^#{1,6}\s+(.+)$/)
        ? line.trim().replace(/^#{1,6}\s+/, "").replace(/#+\s*$/, "")
        : line;
      // Strip all HTML tags (matching real tag names so math like "< 5" is kept)
      out = out.replace(/<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>/gi, "");
      // Strip Markdown emphasis & inline code (including stray unclosed **)
      out = out
        .replace(/\*\*([^*\n]+)\*\*/g, "$1")
        .replace(/__([^_\n]+)__/g, "$1")
        .replace(/\*\*|__/g, "")
        .replace(/(?<![\w*])\*([^*\n]+)\*(?![\w*])/g, "$1")
        .replace(/`([^`\n]+)`/g, "$1");
      return out;
    });

    return plainLines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+/, "");
  }

  // HTML format: preserve only <h2>, <h3>, and <a href="...">
  const cleanedLines = cleaned.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    const h3Match = trimmed.match(/^#{3,6}\s+(.+)$/);
    if (h3Match) {
      const inner = h3Match[1].replace(/\*\*|__/g, "").replace(/#+\s*$/, "").trim();
      return `<h3>${inner}</h3>`;
    }
    const h12Match = trimmed.match(/^#{1,2}\s+(.+)$/);
    if (h12Match) {
      const inner = h12Match[1].replace(/\*\*|__/g, "").replace(/#+\s*$/, "").trim();
      return `<h2>${inner}</h2>`;
    }

    let out = line
      .replace(/\*\*([^*\n]+)\*\*/g, "$1")
      .replace(/__([^_\n]+)__/g, "$1")
      .replace(/\*\*|__/g, "")
      .replace(/`([^`\n]+)`/g, "$1");
    out = out.replace(/<(h[1-6])([^>]*)>\s*\*\*([^*<]+)\*\*\s*<\/\1>/gi, "<$1$2>$3</$1>");
    out = out.replace(/<\/?(?:p|b|strong)(?:\s[^>]*)?>/gi, "");
    return out;
  });

  return cleanedLines.join("\n").replace(/^\s+/, "");
}

export function normalizeHtmlOutput(content: string): string {
  return normalizeOutput(content, "html");
}
