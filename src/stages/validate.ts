import { ValidationError } from "../errors.js";
import {
  type Classification,
  ClassificationSchema,
} from "../schemas/classification.js";
import type { CleanedEmail } from "../utils/html-sanitizer.js";
import { logger } from "../utils/logger.js";

/**
 * Validates that the extracted value actually exists in the decoded email body.
 * This is our defense against LLM hallucination.
 */
function validateValueExists(
  result: Classification,
  cleanedEmail: CleanedEmail,
): boolean {
  // Use raw decoded body for max coverage, but include subject as sometimes the code is in the subject
  const fullText = `${cleanedEmail.subject}\n${cleanedEmail.rawDecodedBody}`;

  if (result.type === "unknown") {
    return true; // Nothing to verify
  }

  if (result.type === "otp") {
    // OTP code must appear verbatim
    return fullText.includes(result.extracted_value);
  }

  if (result.type === "link") {
    // For URLs, strip protocol and trailing slash and check if domain+path appears
    const urlCore = result.extracted_value
      .replace(/^https?:\/\//, "")
      .replace(/\/$/, "");
    return (
      fullText.includes(urlCore) || fullText.includes(result.extracted_value)
    );
  }

  return false;
}

/**
 * Stage 4: Validate
 * 1. Zod runtime validation
 * 2. Post-validation hallucination check
 */
export function validate(
  rawResult: unknown,
  cleanedEmail: CleanedEmail,
  fileName: string,
): Classification {
  // Layer 1: Zod safeParse
  const parsed = ClassificationSchema.safeParse(rawResult);

  if (!parsed.success) {
    throw new ValidationError(
      "Zod validation failed",
      fileName,
      parsed.error.format(),
    );
  }

  const result = parsed.data;

  // Layer 2: Hallucination check
  const exists = validateValueExists(result, cleanedEmail);

  if (!exists) {
    throw new ValidationError(
      `Hallucination detected: Extracted value "${result.extracted_value}" not found in email.`,
      fileName,
    );
  }

  logger.debug(
    { stage: "validate", file: fileName, result },
    "Validation passed",
  );

  return result;
}
