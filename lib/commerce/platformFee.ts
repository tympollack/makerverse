export const PLATFORM_FEE_RATE_BPS = 200;
export const PLATFORM_FEE_MINIMUM_CENTS = 5;

/**
 * Calculates the Makerverse platform fee for a gross sale amount.
 *
 * The commercial rule is 2% with a five-cent minimum. Fractional cents are
 * rounded up because the ledger records integer cents and must never undercharge.
 */
export function calculatePlatformFeeCents(grossCents: number): number {
  if (!Number.isFinite(grossCents) || grossCents <= 0) {
    return 0;
  }

  const normalizedGrossCents = Math.ceil(grossCents);
  const percentageFeeCents = Math.ceil(
    (normalizedGrossCents * PLATFORM_FEE_RATE_BPS) / 10_000,
  );

  return Math.max(PLATFORM_FEE_MINIMUM_CENTS, percentageFeeCents);
}

export function describePlatformFee(): string {
  return "2% platform fee, $0.05 minimum";
}
