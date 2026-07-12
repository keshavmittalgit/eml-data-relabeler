import * as cheerio from "cheerio";

export interface CleanedEmail {
  senderAddress: string;
  subject: string;
  cleanBody: string; // Visible text only, no HTML/CSS
  rawDecodedBody: string; // Full decoded text for validation
}

/**
 * Strips HTML noise to give the AI cleaner text, while preserving the full
 * decoded body for later validation.
 */
export function stripNoise(
  html: string | undefined,
  text: string | undefined,
): string {
  // If we have HTML, strip noise from it. Otherwise fallback to raw text.
  if (!html) {
    return text ? text.trim() : "";
  }

  const $ = cheerio.load(html);

  // Remove everything that adds no semantic value
  $('style, script, link[rel="stylesheet"]').remove();
  $('img[width="1"], img[height="1"]').remove(); // tracking pixels
  $('*[style*="display:none"], *[style*="display: none"]').remove();
  $("meta, head, title").remove();

  // Return only visible text content, collapse whitespace
  return $.text().replace(/\s+/g, " ").trim();
}
