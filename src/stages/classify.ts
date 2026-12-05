import { basename } from "node:path";
import { CONFIG } from "../config.js";
import { ClassificationError } from "../errors.js";
import { SYSTEM_PROMPT } from "../prompt/system-prompt.js";
import { ClassificationSchema } from "../schemas/classification.js";
import { zodToJsonSchema } from "zod-to-json-schema";
import { OpenRouter } from "@openrouter/sdk";
import type { CleanedEmail } from "../utils/html-sanitizer.js";
import { logger } from "../utils/logger.js";

const ollamaResponseSchema = zodToJsonSchema(ClassificationSchema as any);

let openrouter: OpenRouter | null = null;

// Gemini-compliant response schema
const geminiResponseSchema = {
  type: "OBJECT",
  properties: {
    service: {
      type: "STRING",
      description: "Lowercase name of the service, derived from sender and content.",
    },
    type: {
      type: "STRING",
      enum: ["otp", "link", "unknown"],
      description: "Type of authentication email.",
    },
    extracted_value: {
      type: "STRING",
      description: "The exact numeric code for OTP, or full URL for link.",
    },
    confidence: {
      type: "STRING",
      enum: ["high", "medium", "low"],
      description: "AI confidence in the classification.",
    },
    is_sensitive: {
      type: "BOOLEAN",
      description: "Whether the email contains sensitive personal document details (e.g., SSN, Aadhaar, Passport, PAN Card, Driver's License, Tax returns).",
    },
  },
  required: ["service", "type", "extracted_value", "confidence", "is_sensitive"],
};

// Helper to format the email for the prompt
function formatEmailContext(cleaned: CleanedEmail): string {
  return `
SENDER: ${cleaned.senderAddress}
SUBJECT: ${cleaned.subject}

BODY:
${cleaned.cleanBody}
`.trim();
}

/**
 * Stage 3: Classify
 * Calls Google AI Studio (Gemini) if API key is present, otherwise falls back to OpenRouter.
 */
const AUTH_KEYWORD_REGEX =
  /\b(otp|code|passcode|pin|verify|verification|confirm|reset|magic\s*link|sign[\s-]?in|log[\s-]?in|2fa|mfa|token)\b/i;
const OTP_DIGITS_REGEX = /\b\d{4,8}\b/;

function deriveServiceFromSender(senderAddress: string): string {
  const domain = senderAddress.split("@")[1]?.toLowerCase() ?? "unknown";
  const parts = domain.split(".").filter(Boolean);
  // Pick main domain label (e.g. "mail.coursera.org" -> "coursera")
  const name = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  return (name || "unknown").replace(/[^a-z0-9-]/g, "");
}

export async function classify(
  cleanedEmail: CleanedEmail,
  fileName: string,
  attempt: number,
): Promise<unknown> {
  const startTime = Date.now();

  // Fast-path: skip LLM for obvious non-auth emails
  const combinedText = `${cleanedEmail.subject}\n${cleanedEmail.cleanBody}`;
  if (!OTP_DIGITS_REGEX.test(combinedText) && !AUTH_KEYWORD_REGEX.test(combinedText)) {
    const service = deriveServiceFromSender(cleanedEmail.senderAddress);
    logger.info(
      { stage: "classify", provider: "fast-path", file: fileName, durationMs: Date.now() - startTime },
      "Skipped LLM (non-auth email)",
    );
    return {
      service,
      type: "unknown",
      extracted_value: "none",
      confidence: "high",
      is_sensitive: false,
    };
  }

  const errors: string[] = [];

  // Build the unified list of models to try in sequence
  const pipelineModels: Array<{ provider: "ollama" | "gemini" | "openrouter"; modelName: string }> = [];

  if (CONFIG.OLLAMA_BASE_URL) {
    pipelineModels.push({ provider: "ollama", modelName: CONFIG.OLLAMA_MODEL });
  }

  if (CONFIG.GOOGLE_AI_API_KEY) {
    pipelineModels.push({ provider: "gemini", modelName: "gemini-3.1-flash-lite" });
  }

  if (CONFIG.OPENROUTER_API_KEY && CONFIG.OPENROUTER_MODEL) {
    const orModels = CONFIG.OPENROUTER_MODEL.split(",").map(m => m.trim()).filter(Boolean);
    for (const model of orModels) {
      pipelineModels.push({ provider: "openrouter", modelName: model });
    }
  }

  if (pipelineModels.length === 0) {
    throw new ClassificationError(
      "No classification providers configured. Please set OLLAMA_BASE_URL, GOOGLE_AI_API_KEY, or OPENROUTER_API_KEY.",
      fileName,
      attempt,
    );
  }

  // Iterate over each model in the fallback loop
  for (const modelConfig of pipelineModels) {
    try {
      if (modelConfig.provider === "ollama") {
        return await callOllama(cleanedEmail, fileName, attempt, startTime, modelConfig.modelName);
      } else if (modelConfig.provider === "gemini") {
        return await callGemini(cleanedEmail, fileName, attempt, startTime);
      } else {
        return await callOpenRouter(cleanedEmail, fileName, attempt, startTime, modelConfig.modelName);
      }
    } catch (err) {
      const errStr = err instanceof Error ? err.message : String(err);
      errors.push(`${modelConfig.provider} (${modelConfig.modelName}): ${errStr}`);
      
      logger.warn(
        {
          file: fileName,
          provider: modelConfig.provider,
          model: modelConfig.modelName,
          error: errStr,
        },
        "Model call failed, trying next fallback model in the chain...",
      );
    }
  }

  // If all models in the loop failed
  throw new ClassificationError(
    `All classification models failed. Details:\n${errors.join("\n")}`,
    fileName,
    attempt,
    new Error(errors.join("; ")),
  );
}

async function callGemini(
  cleanedEmail: CleanedEmail,
  fileName: string,
  attempt: number,
  startTime: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    CONFIG.API_TIMEOUT_MS,
  );

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${CONFIG.GOOGLE_AI_API_KEY}`;
  
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: controller.signal,
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [{ text: formatEmailContext(cleanedEmail) }]
        }
      ],
      systemInstruction: {
        parts: [{ text: SYSTEM_PROMPT }]
      },
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: geminiResponseSchema
      }
    })
  });

  clearTimeout(timeout);

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(
      `Gemini API error: ${response.status} ${response.statusText} - ${errText}`,
    );
  }

  const data = await response.json();
  const content = data.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!content) {
    throw new Error("Gemini returned empty content");
  }

  const result = JSON.parse(content);

  logger.info(
    {
      stage: "classify",
      provider: "gemini",
      model: "gemini-3.1-flash-lite",
      file: fileName,
      durationMs: Date.now() - startTime,
      attempt,
    },
    "Classified using Gemini (gemini-3.1-flash-lite)",
  );

  return result;
}

async function callOpenRouter(
  cleanedEmail: CleanedEmail,
  fileName: string,
  attempt: number,
  startTime: number,
  modelName: string,
): Promise<unknown> {
  if (!openrouter) {
    openrouter = new OpenRouter({ apiKey: CONFIG.OPENROUTER_API_KEY });
  }

  let timeoutId: NodeJS.Timeout | null = null;
  
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`Timeout: OpenRouter call to ${modelName} exceeded ${CONFIG.API_TIMEOUT_MS}ms`));
    }, CONFIG.API_TIMEOUT_MS);
  });

  const apiCallPromise = (async () => {
    const chatResult = await openrouter.chat.send({
      chatRequest: {
        model: modelName,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: formatEmailContext(cleanedEmail) }
        ],
        responseFormat: { type: "json_object" }
      }
    });

    if (timeoutId) {
      clearTimeout(timeoutId);
    }

    const content = chatResult.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("OpenRouter returned empty content");
    }

    return JSON.parse(content);
  })();

  const result = await Promise.race([apiCallPromise, timeoutPromise]);

  logger.info(
    {
      stage: "classify",
      provider: "openrouter",
      model: modelName,
      file: fileName,
      durationMs: Date.now() - startTime,
      attempt,
    },
    `Classified using OpenRouter (${modelName})`,
  );

  return result;
}

async function callOllama(
  cleanedEmail: CleanedEmail,
  fileName: string,
  attempt: number,
  startTime: number,
  modelName: string,
): Promise<unknown> {
  const baseUrl = CONFIG.OLLAMA_BASE_URL!.replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(CONFIG.API_TIMEOUT_MS),
    body: JSON.stringify({
      model: modelName,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: formatEmailContext(cleanedEmail) },
      ],
      think: false,
      stream: false,
      format: ollamaResponseSchema,
      options: { temperature: 0, num_predict: 200 },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Ollama API error ${response.status}: ${errorText}`);
  }

  const data = (await response.json()) as { message?: { content?: string } };
  const content = data.message?.content;
  if (!content) {
    throw new Error("Ollama returned empty content");
  }

  const result = JSON.parse(content);

  logger.info(
    {
      stage: "classify",
      provider: "ollama",
      model: modelName,
      file: fileName,
      durationMs: Date.now() - startTime,
      attempt,
    },
    `Classified using Ollama (${modelName})`,
  );

  return result;
}
