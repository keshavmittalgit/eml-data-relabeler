import { rename as fsRename, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { CONFIG } from "../config.js";
import { PipelineError } from "../errors.js";
import type { Classification } from "../schemas/classification.js";
import { logger } from "../utils/logger.js";

// Construct collision-free filename
function constructTargetFileName(
  result: Classification,
  originalName: string,
): string {
  const service = result.service.replace(/[^a-zA-Z0-9-]/g, "");

  // If unknown, follow negative test case naming rule: service__otp-none.eml
  if (result.type === "unknown") {
    return `${service}__otp-none.eml`;
  }

  // Format: service__type-expectedvalue.eml
  let valueStr = result.extracted_value;

  if (result.type === "link") {
    // Strip protocol
    valueStr = valueStr.replace(/^https?:\/\//, "");
    // Replace slashes with double underscore
    valueStr = valueStr.replace(/\//g, "__");
    // Replace query parameter question marks or other weird chars
    valueStr = valueStr.replace(/[?&]/g, "_");
  }

  // Sanitize for filesystem
  valueStr = valueStr.replace(/[^a-zA-Z0-9-_\.]/g, "");

  let newName = `${service}__${result.type}-${valueStr}.eml`;

  // Truncate if too long (255 is typical max, let's play it safe with 200)
  if (newName.length > 200) {
    const ext = ".eml";
    newName = newName.substring(0, 200 - ext.length) + ext;
  }

  return newName;
}

/**
 * Stage 5: Rename & Route
 * Determines the target directory based on confidence and moves the file.
 */
export async function routeAndRename(
  result: Classification,
  processingPath: string,
  fileName: string,
): Promise<string> {
  try {
    let targetDir = CONFIG.FAILED_DIR;

    if (result.confidence === "high") {
      targetDir = CONFIG.PROCESSED_DIR;
    } else if (result.confidence === "medium") {
      targetDir = CONFIG.REVIEW_DIR;
    }

    const newFileName = constructTargetFileName(result, fileName);
    let finalFileName = newFileName;
    let targetPath = join(targetDir, finalFileName);

    // Collision avoidance: Check if file already exists. If so, append timestamp at the end
    try {
      await stat(targetPath);
      const baseName = newFileName.replace(/\.eml$/, "");
      finalFileName = `${baseName}_${Date.now()}.eml`;
      targetPath = join(targetDir, finalFileName);
    } catch {
      // File does not exist, safe to use the clean newFileName
    }

    await fsRename(processingPath, targetPath);

    logger.info(
      {
        stage: "rename",
        file: fileName,
        target: finalFileName,
        confidence: result.confidence,
      },
      `File routed to ${targetDir === CONFIG.PROCESSED_DIR ? "processed" : targetDir === CONFIG.REVIEW_DIR ? "review" : "failed"}`,
    );

    return targetPath;
  } catch (error) {
    throw new PipelineError(
      `Failed to rename/route file ${fileName}`,
      "rename",
      fileName,
      error,
    );
  }
}

/**
 * Fallback routing for failed files
 */
export async function routeToFailed(
  processingPath: string,
  fileName: string,
): Promise<void> {
  const safeName = basename(fileName);
  try {
    const targetPath = join(
      CONFIG.FAILED_DIR,
      `${Date.now()}_failed_${safeName}`,
    );
    await fsRename(processingPath, targetPath);
    logger.warn(
      { stage: "rename", file: safeName },
      "File routed to failed directory",
    );
  } catch (error) {
    // If it fails to move to failed/, just log it. The next run's recovery sweep will try again.
    logger.error(
      { file: safeName, error },
      "CRITICAL: Failed to route dead letter",
    );
  }
}

/**
 * Routing for sensitive files
 */
export async function routeToSensitive(
  processingPath: string,
  fileName: string,
): Promise<void> {
  const safeName = basename(fileName);
  try {
    const targetPath = join(
      CONFIG.SENSITIVE_DIR,
      `${Date.now()}_sensitive_${safeName}`,
    );
    await fsRename(processingPath, targetPath);
    logger.warn(
      { stage: "rename", file: safeName },
      "File routed to sensitive directory",
    );
  } catch (error) {
    logger.error(
      { file: safeName, error },
      "CRITICAL: Failed to route sensitive file",
    );
  }
}
