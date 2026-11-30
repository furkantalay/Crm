// Web sitesi siparişleri (sistemler.io "Payment Received" otomasyonu) -> CRM satışı
// verify_jwt=false; erişim ?t=<token> ile (sync_control.name='web_orders').
import { createClient } from "jsr:@supabase/supabase-js@2";

const COMPANY = "7d11b3ec-2a90-4714-beb6-d3fc88a7668b";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const url = new URL(req.url);
  const token = url.searchParams.get("t") ?? req.headers.get("x-crm-token") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: ctl } = await sb.from("sync_control").select("token").eq("name", "web_orders").maybeSingle();
  if (!ctl?.token || token !== ctl.token) return new Response("unauthorized", { status: 401 });

  let payload: Record<string, unknown> = {};
  const ct = req.headers.get("content-type") ?? "";
  try {
    if (ct.includes("application/json")) payload = await req.json();
    else {
      const txt = await req.text();
      try { payload = JSON.parse(txt); } catch {
        payload = Object.fromEntries(new URLSearchParams(txt));
      }
    }
  } catch { payload = {}; }

  const { data, error } = await sb.rpc("web_order_ingest", { p_company: COMPANY, p: payload });
  if (error) {
    console.error(error);
    return new Response(JSON.stringify({ ok: false, error: error.message }), { status: 500, headers: { "content-type": "application/json" } });
  }
  return new Response(JSON.stringify({ ok: true, ...data }), { headers: { "content-type": "application/json" } });
});
