import { rename } from "node:fs/promises";
import { basename, join } from "node:path";
import { CONFIG } from "../config.js";
import { PipelineError } from "../errors.js";
import { logger } from "../utils/logger.js";

/**
 * Stage 1: Ingestion
 * Moves a file from the inbox directory to the processing directory.
 * This acts as a filesystem-level lock to prevent concurrent processing or
 * accidental double-processing.
 *
 * @param sourceFilePath Absolute path to the file in the inbox
 * @returns The new absolute path of the file in the processing directory
 */
export async function ingest(sourceFilePath: string): Promise<string> {
  const fileName = basename(sourceFilePath);
  const targetPath = join(CONFIG.PROCESSING_DIR, fileName);

  try {
    await rename(sourceFilePath, targetPath);
    logger.debug(
      { stage: "ingest", file: fileName },
      "File locked for processing",
    );
    return targetPath;
  } catch (error) {
    throw new PipelineError(
      `Failed to lock file ${fileName} for processing`,
      "ingest",
      fileName,
      error,
    );
  }
}
