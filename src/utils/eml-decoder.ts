import { readFile } from "node:fs/promises";
import PostalMime, { type Email } from "postal-mime";

/**
 * Reads and decodes a raw EML file.
 * Must read as raw Buffer to prevent quoted-printable/base64 corruption.
 */
export async function decodeEml(filePath: string): Promise<Email> {
  const rawBytes = await readFile(filePath);
  const email = await PostalMime.parse(rawBytes);
  return email;
}
