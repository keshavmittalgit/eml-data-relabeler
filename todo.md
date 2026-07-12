Functional Architecture: EML Auto-Renamer Pipeline

System Objective

To build a highly resilient, automated pipeline that monitors a directory for raw .eml files, parses their contents to identify authentication data (OTPs or Magic Links), and renames the files according to a strict predefined schema (service__type-expectedvalue.eml) using a local Gemma 4 LLM as the decision engine.

The 5-Stage Pipeline

Stage 1: The Ingestion Trigger (Listener)

Function: Monitors a designated "Target" directory for new .eml files.

Mechanism: Operates on an event-driven file watcher or a scheduled polling interval. Once a file is detected, it is locked (marked as "in-flight") and queued for processing so that duplicate executions do not occur.

Stage 2: Pre-Processing & Sanitization (The Filter)

Function: Strips away structural noise to prevent LLM hallucination and reduce token latency.

Mechanism: * Parses the raw .eml file using a deterministic email library.

Drops all CSS, raw HTML tags, and tracking pixels.

Uses Regular Expressions to extract only the essentials: the sender domain, the subject line, a list of all URLs, and a list of all 4-to-8 digit numeric sequences.

Output: A highly condensed, lightweight text payload containing only valid potential targets.

Stage 3: The Cognitive Router (Gemma 4 API)

Function: Acts as the "brain" to classify the structured payload based on semantic context.

Mechanism: * The pre-processed payload is sent via an HTTP API request to the local LLM instance.

A strict System Prompt forces the model to evaluate the data, determine if it is an OTP or Link event, identify the service name, and select the exact matching value from the provided arrays.

Output: A raw JSON response (e.g., { "service": "amazon", "type": "otp", "extracted_value": "123456" }).

Stage 4: The Validation Gate (Schema Enforcement)

Function: Defends the file system against non-deterministic LLM behavior (hallucinations, malformed outputs, or API timeouts).

Mechanism:

Strict Typing: Passes the LLM output through a schema validator (like Zod) to ensure the keys exist, the type is strictly "otp" or "link", and no illegal characters are present.

Exponential Backoff: If the local API times out or returns malformed JSON, the system pauses (1s, 2s, 4s) and retries the request automatically.

Dead-Letter Routing: If the output repeatedly fails validation, the system abandons the file and moves it to a Failed_Emails folder for human review, keeping the pipeline unblocked.

Stage 5: Transformation & File Execution

Function: Safely applies the final naming convention rules and writes to the disk.

Mechanism:

String Mutation: If the event is a magic link, the system intercepts the URL string and replaces all forward slashes (/) with double underscores (__).

Collision Avoidance: Checks if a file with the exact desired name already exists. If a collision is detected, it appends a Unix timestamp to the filename to prevent overwriting valuable test data.

Final Action: The .eml file is renamed and formally committed to the processed directory.