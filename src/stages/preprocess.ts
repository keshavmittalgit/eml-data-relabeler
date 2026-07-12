import { basename } from "node:path";
import { PipelineError } from "../errors.js";
import { decodeEml } from "../utils/eml-decoder.js";
import { type CleanedEmail, stripNoise } from "../utils/html-sanitizer.js";
import { logger } from "../utils/logger.js";

/**
 * Stage 2: Preprocess
 * Decodes the EML file and strips HTML noise.
 * Does NOT extract URLs or OTPs (left to the AI).
 *
 * @param processingFilePath Absolute path to the locked file
 * @returns Cleaned text ready for the LLM
 */
export async function preprocess(
  processingFilePath: string,
): Promise<CleanedEmail> {
  const fileName = basename(processingFilePath);

  try {
    const email = await decodeEml(processingFilePath);

    // Fallback subject/sender if missing
    const subject = email.subject || "No Subject";
    const senderAddress = email.from?.address || "unknown-sender";

    // We send the full body without truncation, as we run a local model
    const cleanBody = stripNoise(email.html, email.text);

    // We need the raw body for the validation stage (includes check)
    // HTML is preferred as it often contains the actual links, but fallback to text
    const rawDecodedBody = email.html || email.text || "";



    logger.debug(
      { stage: "preprocess", file: fileName },
      "Email decoded and sanitized",
    );

    return {
      senderAddress,
      subject,
      cleanBody,
      rawDecodedBody,
    };
  } catch (error) {
    throw new PipelineError(
      `Failed to preprocess file ${fileName}`,
      "preprocess",
      fileName,
      error,
    );
  }
}
