import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { plaidIsConfigured, plaidRequest } from "@/lib/plaid/server";
import { guardSensitiveApi } from "@/lib/security/api";

export const runtime = "nodejs";

// Temporary, authenticated diagnostic: verifies the configured Plaid API
// credentials independently of Link token creation. Never returns or logs keys.
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  const blocked = await guardSensitiveApi(request, user.id, "plaid-credentials-diagnostic", 3, 900);
  if (blocked) return blocked;

  if (!plaidIsConfigured()) {
    return NextResponse.json({ ok: false, result: "missing_server_credentials" }, { status: 503 });
  }

  try {
    await plaidRequest(" /institutions/get".trim(), {
      count: 1,
      offset: 0,
      country_codes: ["US"],
    });
    return NextResponse.json({
      ok: true,
      result: "credentials_accepted",
      environment: process.env.PLAID_ENV,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({
      ok: false,
      result: "plaid_rejected_or_unavailable",
      environment: process.env.PLAID_ENV,
    }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
