import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function plaidBaseUrl() {
  // Never silently fall back to Sandbox. Require an explicit environment so a
  // misconfigured Production deployment cannot present fake test institutions.
  const environment = process.env.PLAID_ENV;
  if (!environment) {
    throw new Error("PLAID_ENV must be explicitly set to sandbox, development, or production.");
  }
  if (environment === "sandbox") return "https://sandbox.plaid.com";
  if (environment === "development") return "https://development.plaid.com";
  if (environment === "production") return "https://production.plaid.com";
  throw new Error("PLAID_ENV must be sandbox, development, or production.");
}

export function plaidIsConfigured() {
  return Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);
}

export async function plaidRequest<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const clientId = process.env.PLAID_CLIENT_ID;
  const secret = process.env.PLAID_SECRET;
  if (!clientId || !secret) throw new Error("Plaid server credentials are not configured.");

  let response: Response;
  try {
    response = await fetch(`${plaidBaseUrl()}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "PLAID-CLIENT-ID": clientId,
        "PLAID-SECRET": secret,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    // Log only the error class. Never log request headers, credentials, or body.
    console.error("Plaid API transport failure", {
      path,
      error_name: error instanceof Error ? error.name : "UnknownError",
    });
    throw new Error("Plaid request could not reach the API.");
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    console.error("Plaid API returned a non-JSON response", { path, status: response.status });
    throw new Error("Plaid returned an unreadable response.");
  }

  if (!response.ok) {
    // Plaid's stable diagnostic fields help identify configuration issues.
    // Deliberately omit provider messages, credentials, request headers, and body.
    const details = payload && typeof payload === "object"
      ? payload as Record<string, unknown>
      : {};
    console.error("Plaid API request rejected", {
      path,
      status: response.status,
      error_type: typeof details.error_type === "string" ? details.error_type : undefined,
      error_code: typeof details.error_code === "string" ? details.error_code : undefined,
      request_id: typeof details.request_id === "string" ? details.request_id : undefined,
    });
    throw new Error("Plaid could not complete the request.");
  }
  return payload as T;
}

export function encryptPlaidAccessToken(accessToken: string) {
  const rawKey = process.env.PLAID_TOKEN_ENCRYPTION_KEY;
  if (!rawKey) throw new Error("Plaid token encryption key is not configured.");
  const key = Buffer.from(rawKey, "base64");
  if (key.length !== 32) throw new Error("PLAID_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(accessToken, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64"), tag.toString("base64"), encrypted.toString("base64")].join(".");
}

export function decryptPlaidAccessToken(payload: string) {
  const rawKey = process.env.PLAID_TOKEN_ENCRYPTION_KEY;
  if (!rawKey) throw new Error("Plaid token encryption key is not configured.");
  const key = Buffer.from(rawKey, "base64");
  if (key.length !== 32) throw new Error("PLAID_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  const [ivText, tagText, encryptedText] = payload.split(".");
  if (!ivText || !tagText || !encryptedText) throw new Error("Stored Plaid token is malformed.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivText, "base64"));
  decipher.setAuthTag(Buffer.from(tagText, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
