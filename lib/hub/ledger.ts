const HUB_LEDGER_TIMEOUT_MS = 5_000;

export interface HubLedgerConfig {
  baseUrl: string;
  bearerToken: string;
  profileId: string;
}

export interface HubLedgerResult {
  status: "recorded" | "failed";
  httpStatus?: number;
  data?: unknown;
  error?: string;
}

export function getHubLedgerConfig(): HubLedgerConfig | null {
  const baseUrl = process.env.SUNSHADE_HUB_BASE_URL?.trim();
  const bearerToken = process.env.SUNSHADE_HUB_LEDGER_BEARER_TOKEN?.trim();
  const profileId = process.env.SUNSHADE_HUB_LEDGER_PROFILE_ID?.trim();

  if (!baseUrl || !bearerToken || !profileId) {
    return null;
  }

  return { baseUrl, bearerToken, profileId };
}

function normalizeHubBaseUrl(baseUrl: string): string {
  const parsed = new URL(baseUrl);
  const isLocalhost = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalhost)) {
    throw new Error("SUNSHADE_HUB_BASE_URL must use HTTPS outside local development");
  }
  return parsed.origin;
}

/**
 * Posts an idempotent transaction to SunShade Hub's process_ledger_transaction
 * API adapter. Credentials come only from server configuration; Makerverse does
 * not assume its Supabase bearer tokens are valid Hub OAuth tokens.
 */
export async function processHubLedgerTransaction(input: {
  config: HubLedgerConfig;
  delta: number;
  reason: string;
  idempotencyKey: string;
  fetchImpl?: typeof fetch;
}): Promise<HubLedgerResult> {
  const fetcher = input.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HUB_LEDGER_TIMEOUT_MS);

  try {
    const baseUrl = normalizeHubBaseUrl(input.config.baseUrl);
    const response = await fetcher(`${baseUrl}/api/ledger/transaction`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.config.bearerToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        profileId: input.config.profileId,
        currency: "hub_points",
        delta: input.delta,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
      }),
      redirect: "manual",
      signal: controller.signal,
    });

    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }

    if (!response.ok) {
      return {
        status: "failed",
        httpStatus: response.status,
        data,
        error: `Hub ledger request failed with HTTP ${response.status}`,
      };
    }

    return {
      status: "recorded",
      httpStatus: response.status,
      data,
    };
  } catch (error) {
    return {
      status: "failed",
      error: error instanceof Error ? error.message : "Hub ledger request failed",
    };
  } finally {
    clearTimeout(timeout);
  }
}
