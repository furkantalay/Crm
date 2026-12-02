import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

async function signOut(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" }); // yalnız bu tarayıcı: telefondaki arama uygulamasının oturumu kapanmasın
  return NextResponse.redirect(new URL("/giris", request.url), { status: 303 });
}

export const GET = signOut;
export const POST = signOut;
