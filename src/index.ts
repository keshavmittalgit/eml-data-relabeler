import { mkdir, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import chokidar from "chokidar";
import PQueue from "p-queue";
import { CONFIG } from "./config.js";
import { processFile } from "./pipeline.js";
import { logger } from "./utils/logger.js";

// Concurrency = 1 to ensure sequential processing
const queue = new PQueue({ concurrency: 1 });

async function ensureDirectories() {
  const dirs = [
    CONFIG.INBOX_DIR,
    CONFIG.PROCESSING_DIR,
    CONFIG.PROCESSED_DIR,
    CONFIG.REVIEW_DIR,
    CONFIG.FAILED_DIR,
    CONFIG.SENSITIVE_DIR,
  ];

  for (const dir of dirs) {
    await mkdir(dir, { recursive: true });
  }
}

async function sweepRecovery() {
  logger.info("Starting recovery sweep...");

  // Move files from processing back to inbox
  const processingFiles = await readdir(CONFIG.PROCESSING_DIR);
  let recovered = 0;

  for (const file of processingFiles) {
    if (file.endsWith(".eml")) {
      const oldPath = join(CONFIG.PROCESSING_DIR, file);
      const newPath = join(CONFIG.INBOX_DIR, file);
      await rename(oldPath, newPath);
      recovered++;
      logger.info({ file }, "Recovered orphaned file from processing");
    }
  }

  // Move files from failed back to inbox to automatically retry them
  const failedFiles = await readdir(CONFIG.FAILED_DIR);
  for (const file of failedFiles) {
    if (file.endsWith(".eml")) {
      const oldPath = join(CONFIG.FAILED_DIR, file);
      const newPath = join(CONFIG.INBOX_DIR, file);
      await rename(oldPath, newPath);
      recovered++;
      logger.info({ file }, "Recovered failed file for reprocessing");
    }
  }

  logger.info({ recovered }, "Recovery sweep complete");
}

async function sweepExisting() {
  logger.info("Sweeping existing files in inbox...");

  const inboxFiles = await readdir(CONFIG.INBOX_DIR);
  let queued = 0;

  for (const file of inboxFiles) {
    if (file.endsWith(".eml")) {
      const filePath = join(CONFIG.INBOX_DIR, file);
      enqueueFile(file, filePath);
      queued++;
    }
  }

  logger.info({ queued }, "Existing files swept to queue");
}

function enqueueFile(fileName: string, filePath: string) {
  queue
    .add(async () => {
      logger.info({ file: fileName }, "Starting to process file from queue");
      await processFile(fileName, filePath);
    })
    .catch((error) => {
      logger.error({ file: fileName, error }, "Fatal error processing file");
    });
}

function startWatcher() {
  logger.info("Starting directory watcher...");

  const watcher = chokidar.watch(CONFIG.INBOX_DIR, {
    ignored: /(^|[\/\\])\../, // ignore dotfiles
    persistent: true,
    awaitWriteFinish: {
      stabilityThreshold: CONFIG.WATCHER_STABILITY_THRESHOLD_MS,
      pollInterval: 500,
    },
  });

  watcher
    .on("add", (filePath) => {
      // Avoid double-queuing if we just swept it
      const fileName = filePath.split("/").pop() || filePath;
      logger.debug({ file: fileName }, "File added to inbox, enqueuing");
      enqueueFile(fileName, filePath);
    })
    .on("error", (error) => {
      logger.error({ error }, "Watcher error");
    });

  process.on("SIGINT", async () => {
    logger.info("Shutting down...");
    await watcher.close();
    queue.pause();
    queue.clear();
    process.exit(0);
  });
}

async function main() {
  try {
    await ensureDirectories();
    await sweepRecovery();
    startWatcher(); // This will trigger on 'add' for existing files too if we aren't careful,
    // but since chokidar emits 'add' on startup for existing files,
    // we don't need a separate sweepExisting() if we just rely on chokidar.
    // Wait, let's just let chokidar do the initial scan.

    logger.info("System initialized successfully. Waiting for files...");
  } catch (error) {
    logger.error({ error }, "Failed to start system");
    process.exit(1);
  }
}

main();
