import { tokenFrom } from "@/lib/server/auth";
import { mutate } from "@/lib/server/db";
import { handle } from "@/lib/server/http";

/** Sign out: revoke this device's session token. */
export async function DELETE(req: Request) {
  return handle(async () => {
    const token = tokenFrom(req);
    await mutate((db) => {
      db.sessions = db.sessions.filter((s) => s.token !== token);
    });
    return { ok: true };
  });
}
