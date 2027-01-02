"use client";

import { Button, Input, SegmentedControl, Select } from "@/shared/components";

/** Voice list picker: account voices (My Voices) or the community Voice Library. */
export default function VoicePicker({
  source,
  onSourceChange,
  filter,
  onFilterChange,
  list,
  listLabel,
  loading,
  error,
  voice,
  voiceId,
  onVoiceChange,
  options,
  hint,
  warning,
  inAccount,
  onPreview,
  previewRef,
}) {
  const inList = new Set(list.map((v) => v.id));
  const shown = options.filter((o) => inList.has(o.value)).length;
  const count = loading ? " (memuat…)" : list.length ? ` (${shown}/${list.length})` : "";
  return (
    <div className="space-y-3 rounded-[10px] border border-border-subtle bg-surface-2 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          size="sm"
          value={source}
          onChange={onSourceChange}
          className="[&>button]:min-h-11 sm:[&>button]:min-h-0"
          options={[
            { value: "account", label: "Voice akun" },
            { value: "library", label: "Voice Library" },
          ]}
        />
        <span className="text-xs text-text-muted">{loading ? "Memuat voice…" : listLabel}</span>
      </div>

      <Input
        value={filter}
        onChange={(e) => onFilterChange(e.target.value)}
        placeholder="Cari nama, gender, aksen…"
        icon="search"
        aria-label="Cari voice"
      />

      <p className="text-xs text-text-muted">{hint}</p>
      {warning ? <p className="text-xs text-yellow-700 dark:text-yellow-400">{warning}</p> : null}

      <div className="flex flex-wrap items-end gap-3">
        <Select
          className="min-w-0 flex-1 basis-64"
          label={`${source === "library" ? "Voice Library" : "Voice akun"}${count}`}
          value={voiceId}
          onChange={(e) => onVoiceChange(e.target.value)}
          options={options}
          placeholder="Pilih voice"
        />
        <Button type="button" variant="outline" size="sm" icon="play_arrow" disabled={!voice?.previewUrl} onClick={onPreview}>
          Preview
        </Button>
      </div>

      {voice ? (
        <p className="text-xs text-text-muted">
          {[voice.source === "library" ? "Voice Library" : "Voice akun", voice.locale || voice.language, voice.category, voice.description]
            .filter(Boolean)
            .join(" · ")}{" "}
          · <span className="font-mono">{voice.id}</span>
          {voice.source === "library" && inAccount ? " · sudah ada di akun" : ""}
        </p>
      ) : null}
      {error ? <p className="text-xs text-red-500">{error}</p> : null}
      <audio ref={previewRef} className="hidden" />
    </div>
  );
}
