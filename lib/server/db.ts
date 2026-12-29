import "server-only";
import fs from "fs";
import os from "os";
import path from "path";
import type { DB } from "../types";
import { ApiError } from "./http";
import { seed } from "./seed";

/**
 * Persistence layer:
 * 1. When SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 *    are set, persists to the `adels_coffee_state` table in Supabase Postgres
 *    using optimistic concurrency (CAS on updated_at) and skips writes when
 *    nothing changed — preventing polling GETs from overwriting concurrent orders.
 * 2. Otherwise falls back to a local JSON file (./data/db.json locally, or
 *    /tmp/adels-coffee-db.json on Vercel serverless), auto-seeded on first access.
 */
const TMP_DB_PATH = path.join(os.tmpdir(), "adels-coffee-db.json");
let dbPath =
  process.env.DATA_FILE ||
  (process.env.VERCEL ? TMP_DB_PATH : path.join(process.cwd(), "data", "db.json"));

type SbCfg = { url: string; key: string };

function supabaseConfig(): SbCfg | null {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "").trim();
  return url && key ? { url, key } : null;
}

export function storageMode(): "supabase" | "file" {
  return supabaseConfig() ? "supabase" : "file";
}

async function sbFetch(cfg: SbCfg, init: RequestInit & { query?: string } = {}) {
  const { query = "", ...rest } = init;
  const isJwt = cfg.key.split(".").length === 3;
  const authHeaders: Record<string, string> = isJwt
    ? { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` }
    : { apikey: cfg.key };
  const res = await fetch(`${cfg.url}/rest/v1/adels_coffee_state${query}`, {
    ...rest,
    cache: "no-store",
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
      ...(rest.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Supabase (${res.status}): ${body || res.statusText}`);
  }
  return res;
}

async function readSupabaseRow(cfg: SbCfg): Promise<{ db: DB; updatedAt: string }> {
  const res = await sbFetch(cfg, { query: "?id=eq.main&select=data,updated_at" });
  const rows = (await res.json()) as { data: DB; updated_at: string }[];
  if (rows.length && rows[0]?.data) {
    return { db: rows[0].data, updatedAt: rows[0].updated_at };
  }
  const initial = seed();
  const now = new Date().toISOString();
  // ignore-duplicates prevents concurrent cold starts from clobbering each other
  await sbFetch(cfg, {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ id: "main", data: initial, updated_at: now }),
  });
  const check = await sbFetch(cfg, { query: "?id=eq.main&select=data,updated_at" });
  const created = (await check.json()) as { data: DB; updated_at: string }[];
  if (created.length && created[0]?.data) {
    return { db: created[0].data, updatedAt: created[0].updated_at };
  }
  return { db: initial, updatedAt: now };
}

/**
 * Compare-and-swap update on `updated_at`. Returns true if our write won,
 * or false if another request updated the row concurrently (caller will retry).
 */
async function saveSupabaseCas(cfg: SbCfg, db: DB, prevUpdatedAt: string): Promise<boolean> {
  const prevMs = Date.parse(prevUpdatedAt);
  const nextMs = Math.max(Date.now(), Number.isFinite(prevMs) ? prevMs + 2 : 0);
  const nextUpdatedAt = new Date(nextMs).toISOString();
  const res = await sbFetch(cfg, {
    method: "PATCH",
    query: `?id=eq.main&updated_at=eq.${encodeURIComponent(prevUpdatedAt)}&select=updated_at`,
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ data: db, updated_at: nextUpdatedAt }),
  });
  const updated = (await res.json()) as { updated_at: string }[];
  return updated.length > 0;
}

function saveFile(db: DB) {
  const writeTo = (target: string) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, target);
  };
  try {
    writeTo(dbPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if ((code === "EROFS" || code === "EACCES") && dbPath !== TMP_DB_PATH) {
      dbPath = TMP_DB_PATH;
      writeTo(dbPath);
    } else {
      throw err;
    }
  }
}

function readFile(): DB {
  if (!fs.existsSync(dbPath)) {
    const db = seed();
    saveFile(db);
    return db;
  }
  return JSON.parse(fs.readFileSync(dbPath, "utf8")) as DB;
}

export async function readDb(): Promise<DB> {
  const cfg = supabaseConfig();
  return cfg ? (await readSupabaseRow(cfg)).db : readFile();
}

/**
 * Run `fn` against the DB and persist ONLY if `db` actually changed and `fn` didn't throw.
 * Uses optimistic concurrency retries on Supabase so concurrent polls never erase new orders.
 */
export async function mutate<T>(fn: (db: DB) => T): Promise<T> {
  const cfg = supabaseConfig();
  if (!cfg) {
    const db = readFile();
    const before = JSON.stringify(db);
    const result = fn(db);
    if (JSON.stringify(db) !== before) saveFile(db);
    return result;
  }

  for (let attempt = 0; attempt < 6; attempt++) {
    const { db, updatedAt } = await readSupabaseRow(cfg);
    const before = JSON.stringify(db);
    const result = fn(db);
    if (JSON.stringify(db) === before) return result;
    const saved = await saveSupabaseCas(cfg, db, updatedAt);
    if (saved) return result;
    await new Promise((r) => setTimeout(r, 30 + Math.floor(Math.random() * 70)));
  }
  throw new ApiError(503, "النظام مشغول لحظة، حاول مرة أخرى");
}
