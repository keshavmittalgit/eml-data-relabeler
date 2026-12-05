import { CONFIG } from "./config.js";
import { PipelineError, ValidationError } from "./errors.js";
import { classify } from "./stages/classify.js";
import { ingest } from "./stages/ingest.js";
import { preprocess } from "./stages/preprocess.js";
import {
  routeAndRename,
  routeToFailed,
  routeToSensitive,
} from "./stages/rename.js";
import { validate } from "./stages/validate.js";
import { logger } from "./utils/logger.js";

// Simple sleep helper
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Orchestrates the full 5-stage pipeline for a single file.
 */
export async function processFile(
  fileName: string,
  sourcePath: string,
): Promise<void> {
  const startTime = Date.now();
  let processingPath = sourcePath; // Will update after ingestion

  logger.info({ file: fileName }, "Pipeline started");

  try {
    // Stage 1: Ingest (lock file)
    processingPath = await ingest(sourcePath);

    // Stage 2: Preprocess
    const cleanedEmail = await preprocess(processingPath);

    // Stage 3 & 4: Classify + Validate with Retry
    let attempt = 1;
    let validatedResult = null;

    while (attempt <= CONFIG.MAX_RETRIES) {
      try {
        const rawResult = await classify(cleanedEmail, fileName, attempt);
        validatedResult = validate(rawResult, cleanedEmail, fileName);
        break; // Success!
      } catch (error) {
        logger.warn(
          {
            file: fileName,
            attempt,
            error: error instanceof Error ? error.message : String(error),
          },
          "Classification/Validation failed",
        );

        if (error instanceof ValidationError || attempt >= CONFIG.MAX_RETRIES) {
          throw new PipelineError(
            error instanceof ValidationError
              ? "Validation failed (skipping deterministic retries)"
              : `Max retries (${CONFIG.MAX_RETRIES}) exceeded`,
            "classify",
            fileName,
            error,
          );
        }

        const backoffMs =
          CONFIG.BACKOFF_BASE_MS *
          Math.pow(CONFIG.BACKOFF_MULTIPLIER, attempt - 1);
        logger.info(
          { file: fileName, waitMs: backoffMs },
          "Waiting before retry...",
        );
        await delay(backoffMs);
        attempt++;
      }
    }

    if (!validatedResult) {
      throw new PipelineError(
        "Unexpected state: loop exited without result",
        "classify",
        fileName,
      );
    }

    // Check if the AI determined this email contains sensitive data
    if (validatedResult.is_sensitive) {
      logger.warn(
        { file: fileName },
        "Pipeline detected sensitive data using AI classification",
      );
      if (processingPath !== sourcePath) {
        await routeToSensitive(processingPath, fileName);
      }
      return;
    }

    // Stage 5: Route & Rename
    await routeAndRename(validatedResult, processingPath, fileName);

    logger.info(
      { file: fileName, totalDurationMs: Date.now() - startTime },
      "Pipeline completed successfully",
    );
  } catch (error) {
    logger.error(
      { file: fileName, error, totalDurationMs: Date.now() - startTime },
      "Pipeline failed permanently",
    );

    // If it failed *after* ingestion, we need to move it to the failed directory
    if (processingPath !== sourcePath) {
      await routeToFailed(processingPath, fileName);
    }
  }
}
