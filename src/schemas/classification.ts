import { z } from "zod";

export const ClassificationSchema = z.object({
  service: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/)
    .describe(
      "Lowercase name of the service, derived from sender and content.",
    ),
  type: z
    .enum(["otp", "link", "unknown"])
    .describe("Type of authentication email."),
  extracted_value: z
    .string()
    .min(1)
    .describe("The exact numeric code for OTP, or full URL for link."),
  confidence: z
    .enum(["high", "medium", "low"])
    .describe("AI confidence in the classification."),
  is_sensitive: z
    .boolean()
    .describe("Whether the email contains sensitive personal document details (e.g., SSN, Aadhaar, Passport, PAN Card, Driver's License, Tax returns)."),
});

export type Classification = z.infer<typeof ClassificationSchema>;
