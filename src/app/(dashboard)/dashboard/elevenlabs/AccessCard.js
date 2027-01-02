"use client";

import { useState } from "react";
import { Badge, Button, Card } from "@/shared/components";

/**
 * Opens the Chrome profile that belongs to an account. The profile keeps cookies
 * and localStorage, so an account that already signed in opens already logged in.
 */
export default function AccessCard({ accounts = [], onReload }) {
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function openBrowser(account) {
    setError("");
    setNotice("");
    setBusyId(account.id);
    try {
      const res = await fetch("/api/elevenlabs/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "open_browser", id: account.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Gagal membuka browser");
      setNotice(
        body.hadSession
          ? `Browser profil '${body.profile}' dibuka. Sesi tersimpan, jadi ElevenLabs langsung login.`
          : `Browser profil '${body.profile}' dibuka. Login sekali di jendela itu, sesinya tersimpan untuk klik berikutnya.`
      );
      await onReload();
    } catch (e) {
      setError(String(e.message || e));
    } finally {
      setBusyId("");
    }
  }

  return (
    <Card
      title="Akses browser per akun"
      subtitle="Tiap akun punya profil Chrome sendiri di server ini. Cookie dan localStorage disimpan di profil itu, jadi setelah login sekali, klik Akses berikutnya langsung masuk ke ElevenLabs tanpa login ulang."
    >
      {error ? <div className="mb-3 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-500">{error}</div> : null}
      {notice ? <div className="mb-3 rounded-lg border border-green-500/40 bg-green-500/10 p-3 text-sm text-green-600">{notice}</div> : null}

      {accounts.length === 0 ? (
        <p className="text-sm text-text-muted">Belum ada akun. Tambahkan API key dulu di bawah.</p>
      ) : (
        <ul className="space-y-2">
          {accounts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border p-3">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-text-main">{a.name}</span>
                  {a.hasSession ? (
                    <Badge variant="success" size="sm" dot>
                      Sesi tersimpan
                    </Badge>
                  ) : (
                    <Badge variant="default" size="sm">
                      Belum login
                    </Badge>
                  )}
                </span>
                <span className="mt-0.5 block truncate font-mono text-xs text-text-muted">profil: {a.profile || "-"}</span>
              </span>
              <Button
                variant="outline"
                size="md"
                className="h-11"
                icon="open_in_new"
                loading={busyId === a.id}
                disabled={Boolean(busyId)}
                onClick={() => openBrowser(a)}
              >
                Akses
              </Button>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-xs leading-relaxed text-text-muted">
        Browser terbuka di mesin yang menjalankan 9router, bukan di perangkat yang membuka dashboard. Profil disimpan di folder data 9router
        (elevenlabs/profiles). Hapus akun di 9router tidak menghapus profil, jadi sesi login tetap ada kecuali folder profil dihapus manual.
      </p>
    </Card>
  );
}
