import { describe, expect, it, vi } from "vitest";
import { processHubLedgerTransaction } from "@/lib/hub/ledger";

const config = {
  baseUrl: "https://hub.sunshade.icu",
  bearerToken: "hub-token",
  profileId: "profile-1",
};

describe("processHubLedgerTransaction", () => {
  it("posts an idempotent hub_points transaction to the Hub ledger adapter", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, duplicated: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await processHubLedgerTransaction({
      config,
      delta: 296,
      reason: "makerverse_pos_platform_fee",
      idempotencyKey: "pos-1-platform-fee",
      fetchImpl: fetchImpl as typeof fetch,
    });

    expect(result.status).toBe("recorded");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://hub.sunshade.icu/api/ledger/transaction");
    expect(init.redirect).toBe("manual");
    expect(init.headers.Authorization).toBe("Bearer hub-token");
    expect(JSON.parse(init.body)).toEqual({
      profileId: "profile-1",
      currency: "hub_points",
      delta: 296,
      reason: "makerverse_pos_platform_fee",
      idempotencyKey: "pos-1-platform-fee",
    });
  });

  it("returns a failed result instead of throwing for Hub errors", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "denied" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await processHubLedgerTransaction({
      config,
      delta: -5,
      reason: "test",
      idempotencyKey: "test-key",
      fetchImpl: fetchImpl as typeof fetch,
    });

    expect(result.status).toBe("failed");
    expect(result.httpStatus).toBe(403);
  });

  it("rejects insecure non-local Hub base URLs before sending credentials", async () => {
    const fetchImpl = vi.fn();
    const result = await processHubLedgerTransaction({
      config: { ...config, baseUrl: "http://hub.sunshade.icu" },
      delta: -5,
      reason: "test",
      idempotencyKey: "test-key",
      fetchImpl: fetchImpl as typeof fetch,
    });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("must use HTTPS");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
