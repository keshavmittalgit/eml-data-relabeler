import "dotenv/config";
import { resolve } from "node:path";
import { z } from "zod";

const EnvSchema = z.object({
  // Directories
  INBOX_DIR: z.string().default("./emails/inbox"),
  PROCESSING_DIR: z.string().default("./emails/processing"),
  PROCESSED_DIR: z.string().default("./emails/processed"),
  REVIEW_DIR: z.string().default("./emails/review"),
  FAILED_DIR: z.string().default("./emails/failed"),
  SENSITIVE_DIR: z.string().default("./emails/sensitive"),

  // LLM Provider
  API_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),

  // API Keys (Optional)
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GOOGLE_AI_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().default("openai/gpt-oss-120b:free"),
  OLLAMA_BASE_URL: z.string().optional(),
  OLLAMA_MODEL: z.string().default("qwen3.5:4b"),

  // Resilience
  MAX_RETRIES: z.coerce.number().int().min(1).max(10).default(3),
  BACKOFF_BASE_MS: z.coerce.number().int().positive().default(1000),
  BACKOFF_MULTIPLIER: z.coerce.number().positive().default(2),

  // File Watcher
  WATCHER_STABILITY_THRESHOLD_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(2000),
});

// Throws immediately if config is invalid
const env = EnvSchema.parse(process.env);

export const CONFIG = {
  INBOX_DIR: resolve(env.INBOX_DIR),
  PROCESSING_DIR: resolve(env.PROCESSING_DIR),
  PROCESSED_DIR: resolve(env.PROCESSED_DIR),
  REVIEW_DIR: resolve(env.REVIEW_DIR),
  FAILED_DIR: resolve(env.FAILED_DIR),
  SENSITIVE_DIR: resolve(env.SENSITIVE_DIR),

  API_TIMEOUT_MS: env.API_TIMEOUT_MS,

  OPENAI_API_KEY: env.OPENAI_API_KEY,
  ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
  GOOGLE_AI_API_KEY: env.GOOGLE_AI_API_KEY,
  OPENROUTER_API_KEY: env.OPENROUTER_API_KEY,
  OPENROUTER_MODEL: env.OPENROUTER_MODEL,
  OLLAMA_BASE_URL: env.OLLAMA_BASE_URL,
  OLLAMA_MODEL: env.OLLAMA_MODEL,

  MAX_RETRIES: env.MAX_RETRIES,
  BACKOFF_BASE_MS: env.BACKOFF_BASE_MS,
  BACKOFF_MULTIPLIER: env.BACKOFF_MULTIPLIER,

  WATCHER_STABILITY_THRESHOLD_MS: env.WATCHER_STABILITY_THRESHOLD_MS,
} as const;
