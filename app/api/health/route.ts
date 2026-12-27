import { NextResponse } from "next/server";
import { readDb, storageMode } from "@/lib/server/db";

/** Safely identifies whether the configured key is service_role/secret vs anon/publishable (never returns the key). */
function detectKeyKind(): string {
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!key) return "missing";
  if (key.startsWith("sb_secret_")) return "sb_secret (ok)";
  if (key.startsWith("sb_publishable_")) return "sb_publishable (WRONG: use sb_secret_ or service_role)";
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { role?: string };
      if (payload.role === "service_role") return "jwt:service_role (ok)";
      if (payload.role) return `jwt:${payload.role} (WRONG: use service_role)`;
    } catch {
      /* ignore malformed jwt */
    }
    return "jwt:unknown";
  }
  return "unknown_format";
}

/** Quick check for Vercel: confirms storage mode, key role, and DB connectivity. */
export async function GET() {
  const storage = storageMode();
  const keyKind = storage === "supabase" ? detectKeyKind() : "n/a";
  try {
    const db = await readDb();
    return NextResponse.json(
      {
        ok: true,
        storage,
        keyKind,
        products: db.products.filter((p) => !p.isArchived).length,
        shops: db.shops.length,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    return NextResponse.json(
      { ok: false, storage, keyKind, error: (e as Error).message },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
