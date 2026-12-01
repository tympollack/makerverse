import { describe, expect, it } from "vitest";
import {
  calculatePlatformFeeCents,
  PLATFORM_FEE_MINIMUM_CENTS,
  PLATFORM_FEE_RATE_BPS,
} from "@/lib/commerce/platformFee";

describe("calculatePlatformFeeCents", () => {
  it("uses the configured 2% rate", () => {
    expect(PLATFORM_FEE_RATE_BPS).toBe(200);
    expect(calculatePlatformFeeCents(10_000)).toBe(200);
    expect(calculatePlatformFeeCents(14_800)).toBe(296);
  });

  it("enforces the five-cent minimum for low-value sales", () => {
    expect(PLATFORM_FEE_MINIMUM_CENTS).toBe(5);
    expect(calculatePlatformFeeCents(1)).toBe(5);
    expect(calculatePlatformFeeCents(100)).toBe(5);
    expect(calculatePlatformFeeCents(249)).toBe(5);
  });

  it("rounds fractional cents to the nearest integer cent", () => {
    expect(calculatePlatformFeeCents(251)).toBe(5);
    expect(calculatePlatformFeeCents(275)).toBe(6);
  });

  it("returns zero for non-positive or invalid gross amounts", () => {
    expect(calculatePlatformFeeCents(0)).toBe(0);
    expect(calculatePlatformFeeCents(-100)).toBe(0);
    expect(calculatePlatformFeeCents(Number.NaN)).toBe(0);
  });
});
