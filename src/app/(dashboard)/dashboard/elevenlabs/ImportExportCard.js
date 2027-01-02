"use client";

import { useRef, useState } from "react";
import { Badge, Button, Card, ConfirmModal } from "@/shared/components";

const STATUS_VARIANT = { imported: "success", session: "info", skipped: "default", failed: "error", invalid: "error" };
const STATUS_LABEL = { imported: "Masuk", session: "Sesi", skipped: "Dilewati", failed: "Gagal", invalid: "Tidak valid" };
// A JSON export with sessions is roughly 60 KB per account, so the old 512 KB cap is gone.
const MAX_FILE_BYTES = 64 * 1024 * 1024;

const textareaClass =
  "w-full min-h-[120px] resize-y rounded-[10px] border border-transparent bg-surface-2 px-3 py-2.5 font-mono text-[16px] text-text-main placeholder-text-muted/70 focus:border-brand-500/40 focus:outline-none focus:ring-2 focus:ring-brand-500/30 sm:text-xs";

export default function ImportExportCard({ accountCount, onReload }) {
  const [exportFormat, setExportFormat] = useState(null);
  const [withSession, setWithSession] = useState(true);
  const [data, setData] = useState("");
  const [fileName, setFileName] = useState("");
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);

  async function download(format) {
    setExportFormat(null);
    setError("");
    try {
      const query = format === "json" ? `?format=json&sessions=${withSession ? 1 : 0}` : "?format=txt";
      const res = await fetch(`/api/elevenlabs/accounts/export${query}`, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Export gagal");
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "")?.[1] || `elevenlabs-accounts.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(String(e.message || e));
    }
  }

  async function pickFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError("File terlalu besar (maks 64 MB)");
      return;
    }
    setError("");
    setFileName(file.name);
    setData(await file.text());
    e.target.value = "";
  }

  async function runImport(e) {
    e.preventDefault();
    setImporting(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/elevenlabs/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import", data }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Import gagal");
      setResult(body);
      if (body.imported || body.sessions) setData("");
      await onReload();
    } catch (err) {
      setError(String(err.message || err));
    } finally {
      setImporting(false);
    }
  }

  return (
    <Card title="Export / Import akun" subtitle="Nama, API key, dan sesi login, untuk backup atau pindah ke 9router lain">
      <div className="space-y-5">
        <div className="space-y-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-text-main">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-brand-500"
              checked={withSession}
              onChange={(e) => setWithSession(e.target.checked)}
            />
            Sertakan sesi login (cookies dan localStorage)
          </label>
          <p className="text-xs text-text-muted">
            Dengan sesi, akun hasil import langsung terbuka dalam keadaan login saat tombol Akses diklik. Tanpa sesi, file jauh lebih kecil
            tetapi setiap akun perlu login Google sekali lagi. Cookie Chrome terikat ke mesin asal, jadi setelah pindah mesin biasanya perlu
            login ulang sekali; sesi tetap utuh kalau di-import ke 9router di mesin yang sama.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" icon="download" disabled={!accountCount} onClick={() => setExportFormat("json")}>
              Export JSON
            </Button>
            <Button variant="outline" size="sm" icon="description" disabled={!accountCount} onClick={() => setExportFormat("txt")}>
              Export TXT (name|apiKey)
            </Button>
            <span className="text-xs text-text-muted">{accountCount} akun</span>
          </div>
        </div>

        <form onSubmit={runImport} className="space-y-3">
          {error ? <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-500">{error}</div> : null}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="el-import" className="text-sm font-medium text-text-main">
              Import
            </label>
            <textarea
              id="el-import"
              className={textareaClass}
              value={data}
              onChange={(e) => {
                setData(e.target.value);
                setFileName("");
              }}
              placeholder={"eleven_utama|sk_xxxxxxxx\neleven_kedua|sk_yyyyyyyy\n\natau tempel isi file JSON hasil export"}
              spellCheck={false}
              autoComplete="off"
            />
            <p className="text-xs text-text-muted">
              Satu akun per baris: <span className="font-mono">nama|apiKey</span> (pemisah | , ; atau tab), atau API key saja. File JSON hasil
              export juga bisa. Akun yang sudah ada tidak diduplikasi: kalau emailnya cocok tetapi sesi loginnya belum ada, hanya sesi yang
              dipasang. Setiap key baru dicek ke ElevenLabs dulu.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <input ref={fileRef} type="file" accept=".json,.txt,.csv,text/plain,application/json" className="hidden" onChange={pickFile} />
              <Button type="button" variant="ghost" size="sm" icon="upload_file" onClick={() => fileRef.current?.click()}>
                Pilih file
              </Button>
              {fileName ? <span className="text-xs text-text-muted">{fileName}</span> : null}
            </div>
            <Button type="submit" variant="primary" size="sm" icon="upload" loading={importing} disabled={!data.trim()}>
              Import
            </Button>
          </div>
        </form>

        {result ? (
          <div className="space-y-2">
            <p className="text-sm text-text-main">
              {result.imported} masuk · {result.sessions || 0} sesi dipasang · {result.skipped} dilewati · {result.failed} gagal
            </p>
            <ul className="max-h-60 space-y-1 overflow-y-auto text-xs">
              {result.results.map((r, i) => (
                <li key={`${r.name}-${i}`} className="flex flex-wrap items-center gap-2">
                  <Badge size="sm" variant={STATUS_VARIANT[r.status] || "default"}>
                    {STATUS_LABEL[r.status] || r.status}
                  </Badge>
                  <span className="text-text-main">{r.name}</span>
                  {r.keyPreview ? <span className="font-mono text-text-muted">{r.keyPreview}</span> : null}
                  <span className="text-text-muted">{r.message}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <ConfirmModal
        isOpen={Boolean(exportFormat)}
        onClose={() => setExportFormat(null)}
        onConfirm={() => download(exportFormat)}
        title="Export API key?"
        message={
          exportFormat === "json" && withSession
            ? "File berisi API key ElevenLabs dalam teks biasa, ditambah sesi login tiap akun. Siapa pun yang memegang file ini bisa memakai credit akun dan masuk ke dashboard ElevenLabs sebagai akun tersebut. Simpan di tempat aman dan jangan diunggah ke repo atau chat."
            : "File berisi API key ElevenLabs dalam bentuk teks biasa. Siapa pun yang memegang file ini bisa memakai credit akun Anda. Simpan di tempat aman dan jangan diunggah ke repo atau chat."
        }
        confirmText="Download"
        cancelText="Batal"
        variant="primary"
      />
    </Card>
  );
}
