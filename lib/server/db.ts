import "server-only";
import fs from "fs";
import os from "os";
import path from "path";
import type { DB } from "../types";
import { seed } from "./seed";

/**
 * Persistence layer:
 * 1. When SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 *    are set, persists to the `adels_coffee_state` table in Supabase Postgres
 *    (see supabase/setup.sql).
 * 2. Otherwise falls back to a local JSON file (./data/db.json locally, or
 *    /tmp/adels-coffee-db.json on Vercel serverless), auto-seeded on first access.
 */
const TMP_DB_PATH = path.join(os.tmpdir(), "adels-coffee-db.json");
let dbPath =
  process.env.DATA_FILE ||
  (process.env.VERCEL ? TMP_DB_PATH : path.join(process.cwd(), "data", "db.json"));

function supabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "").trim();
  return url && key ? { url, key } : null;
}

export function storageMode(): "supabase" | "file" {
  return supabaseConfig() ? "supabase" : "file";
}

async function sbFetch(cfg: { url: string; key: string }, init: RequestInit & { query?: string } = {}) {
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

async function readSupabase(cfg: { url: string; key: string }): Promise<DB> {
  const res = await sbFetch(cfg, { query: "?id=eq.main&select=data" });
  const rows = (await res.json()) as { data: DB }[];
  if (rows.length && rows[0]?.data) return rows[0].data;
  const initial = seed();
  await saveSupabase(cfg, initial);
  return initial;
}

async function saveSupabase(cfg: { url: string; key: string }, db: DB) {
  await sbFetch(cfg, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ id: "main", data: db, updated_at: new Date().toISOString() }),
  });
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
  return cfg ? readSupabase(cfg) : readFile();
}

/** Run `fn` against the DB and persist only if it doesn't throw. */
export async function mutate<T>(fn: (db: DB) => T): Promise<T> {
  const cfg = supabaseConfig();
  const db = cfg ? await readSupabase(cfg) : readFile();
  const result = fn(db);
  if (cfg) await saveSupabase(cfg, db);
  else saveFile(db);
  return result;
}
