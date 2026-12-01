// app/api/admin/pos/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getAdminPOSTransactions } from "@/lib/db/admin";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { verifyAdminAuth } from "@/lib/auth/adminAuth";
import { calculatePlatformFeeCents, PLATFORM_FEE_MINIMUM_CENTS, PLATFORM_FEE_RATE_BPS } from "@/lib/commerce/platformFee";
import { getHubLedgerConfig, processHubLedgerTransaction } from "@/lib/hub/ledger";

export async function GET(request: NextRequest) {
  const auth = await verifyAdminAuth(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
  }

  const transactions = await getAdminPOSTransactions();
  return NextResponse.json({ transactions });
}

export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAdminAuth(request);
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const body = await request.json();
    if (!body.sku || !body.productTitle) {
      return NextResponse.json(
        { error: "Missing required fields: sku and productTitle" },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServiceRoleClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Database persistence not configured" },
        { status: 503 }
      );
    }

    const grossCents = typeof body.price === "number" && Number.isFinite(body.price)
      ? Math.max(0, Math.round(body.price))
      : 0;
    const platformFeeCents = calculatePlatformFeeCents(grossCents);

    const txRow: Record<string, unknown> = {
      brand_id: body.brandId || "b0000001-0000-0000-0000-000000000001",
      sku: body.sku,
      product_title: body.productTitle,
      price_cents: grossCents,
      mode: body.mode || "HIGH_TOUCH",
      buyer_handle: body.buyerHandle || null,
      chip_uid: body.chipUid || "04:00:00:00:00:00:00",
      status: body.status || "MINT_COMPLETE",
      nfc_tapped: Boolean(body.nfcTapped),
      qr_scanned: Boolean(body.qrScanned),
    };
    const clientTxId = typeof body.txId === "string"
      ? body.txId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 80)
      : "";
    const isStableUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientTxId);
    if (isStableUuid) {
      txRow.id = clientTxId;
    }

    const posTable = supabase.from("pos_transactions" as any) as any;
    const writeQuery = isStableUuid
      ? posTable.upsert(txRow, { onConflict: "id" })
      : posTable.insert(txRow);
    const { data, error } = await writeQuery.select().single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const hubConfig = getHubLedgerConfig();
    let hubLedger: Record<string, unknown> = { status: "disabled" };
    if (hubConfig && platformFeeCents > 0) {
      const ledgerResult = await processHubLedgerTransaction({
        config: hubConfig,
        delta: platformFeeCents,
        reason: "makerverse_pos_platform_fee_cents",
        idempotencyKey: `makerverse-pos-${clientTxId || data.id}-platform-fee`,
      });
      hubLedger = {
        status: ledgerResult.status,
        httpStatus: ledgerResult.httpStatus,
        error: ledgerResult.error,
      };
    }

    return NextResponse.json({
      success: true,
      transaction: data,
      platformFee: {
        amountCents: platformFeeCents,
        rateBps: PLATFORM_FEE_RATE_BPS,
        minimumCents: PLATFORM_FEE_MINIMUM_CENTS,
      },
      hubLedger,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to record POS transaction" }, { status: 500 });
  }
}
