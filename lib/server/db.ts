import "server-only";
import fs from "fs";
import os from "os";
import path from "path";
import type { DB } from "../types";
import { seed } from "./seed";

/**
 * Zero-config persistence: a single JSON file (default ./data/db.json locally,
 * or /tmp/adels-coffee-db.json on Vercel serverless where /var/task is read-only),
 * auto-seeded on first access. All reads/writes are synchronous so a mutation
 * (load → change → save) is atomic within the Node process. Writes go to a temp
 * file then rename, so a crash never leaves a half-written database.
 *
 * For durable multi-instance / serverless production, swap these functions for
 * Supabase (see supabase/migrations/0001_init.sql).
 */
const TMP_DB_PATH = path.join(os.tmpdir(), "adels-coffee-db.json");
let dbPath =
  process.env.DATA_FILE ||
  (process.env.VERCEL ? TMP_DB_PATH : path.join(process.cwd(), "data", "db.json"));

function save(db: DB) {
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

export function readDb(): DB {
  if (!fs.existsSync(dbPath)) {
    const db = seed();
    save(db);
    return db;
  }
  return JSON.parse(fs.readFileSync(dbPath, "utf8")) as DB;
}

/** Run `fn` against the DB and persist only if it doesn't throw. */
export function mutate<T>(fn: (db: DB) => T): T {
  const db = readDb();
  const result = fn(db);
  save(db);
  return result;
}
