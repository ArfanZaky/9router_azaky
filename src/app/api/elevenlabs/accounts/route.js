import { NextResponse } from "next/server";
import {
  listElevenAccounts,
  addElevenAccount,
  activateElevenAccount,
  deleteElevenAccount,
  setElevenAccountEnabled,
  refreshElevenCredits,
  refreshAllElevenCredits,
  importElevenAccounts,
  moveElevenAccount,
} from "@/lib/elevenlabs/service";
import { getProviderConnectionById } from "@/lib/db/repos/connectionsRepo";
import { accountProfile, openAccountBrowser, profileHasSession } from "@/lib/elevenlabs/profiles";
import { errorResponse } from "../_errors";

export const dynamic = "force-dynamic";

/** Accounts with masked keys only — the raw API key never leaves the server. */
export async function GET() {
  try {
    const data = await listElevenAccounts();
    // Which Chrome profile backs this account, and whether it already holds a login.
    const accounts = data.accounts.map((a) => {
      const profile = accountProfile(a.name);
      return { ...a, profile, hasSession: profileHasSession(profile) };
    });
    return NextResponse.json({ ...data, accounts });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body.action || "").trim();
    const id = String(body.id || "").trim();

    if (action === "add") {
      const res = await addElevenAccount({
        name: body.name,
        apiKey: body.apiKey,
        email: body.email,
        setActive: body.setActive !== false,
      });
      return NextResponse.json({ ok: true, ...res });
    }
    if (action === "import") {
      const res = await importElevenAccounts(body.data, { restoreSessions: body.restoreSessions !== false });
      return NextResponse.json({ ok: true, ...res });
    }
    if (action === "refresh_all") {
      return NextResponse.json({ ok: true, results: await refreshAllElevenCredits() });
    }
    if (action === "delete_many") {
      const ids = Array.isArray(body.ids)
        ? [...new Set(body.ids.map((value) => String(value || "").trim()).filter(Boolean))]
        : [];
      if (!ids.length) return NextResponse.json({ error: "ids akun wajib diisi" }, { status: 400 });
      const deleted = [];
      const failed = [];
      for (const target of ids) {
        try {
          await deleteElevenAccount(target);
          deleted.push(target);
        } catch (error) {
          failed.push({ id: target, error: String(error?.message || error) });
        }
      }
      return NextResponse.json({ ok: failed.length === 0, deleted, failed });
    }
    if (!id) return NextResponse.json({ error: "id akun wajib diisi" }, { status: 400 });

    if (action === "use") {
      await activateElevenAccount(id);
      return NextResponse.json({ ok: true });
    }
    if (action === "enable" || action === "disable") {
      await setElevenAccountEnabled(id, action === "enable");
      return NextResponse.json({ ok: true });
    }
    if (action === "refresh_credits") {
      return NextResponse.json({ ok: true, snapshot: await refreshElevenCredits(id) });
    }
    if (action === "open_browser") {
      const conn = await getProviderConnectionById(id);
      if (!conn) return NextResponse.json({ error: "Akun tidak ditemukan" }, { status: 404 });
      const opened = openAccountBrowser(accountProfile(conn.name));
      return NextResponse.json({ ok: true, ...opened });
    }
    if (action === "move") {
      await moveElevenAccount(id, body.direction === "up" ? "up" : "down");
      return NextResponse.json({ ok: true });
    }
    if (action === "delete") {
      await deleteElevenAccount(id);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: `Unknown action '${action}'` }, { status: 400 });
  } catch (error) {
    return errorResponse(error);
  }
}
