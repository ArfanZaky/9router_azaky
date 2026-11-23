import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import os from "node:os";
import path from "node:path";

// Account rotation in generateElevenSpeech: a drained active account must not strand the request.
const state = vi.hoisted(() => ({ config: {}, snapshots: {}, saved: [], conns: [], resetUnix: 0 }));

vi.mock("@/lib/dataDir", () => ({ DATA_DIR: path.join(os.tmpdir(), "9r-eleven-rotation-test") }));
vi.mock("@/lib/network/publicProxyManager.js", () => ({ publicProxyManager: {} }));
vi.mock("@/lib/db/repos/settingsRepo.js", () => ({
  getSettings: async () => ({ elevenlabsConfig: state.config }),
  updateSettings: async (patch) => {
    state.saved.push(patch.elevenlabsConfig);
    state.config = patch.elevenlabsConfig;
  },
}));
vi.mock("@/lib/db/repos/connectionsRepo.js", () => ({
  getProviderConnections: async () => state.conns,
  getProviderConnectionById: async (id) => state.conns.find((c) => c.id === id) || null,
  createProviderConnection: async () => null,
  updateProviderConnection: async () => null,
  deleteProviderConnection: async () => null,
}));
vi.mock("@/lib/db/repos/elevenlabsRepo.js", () => ({
  createElevenJob: async (job) => ({ id: job.id || "failed-job", ...job, hasAudio: Boolean(job.mediaPath) }),
  getElevenJobRow: async () => null,
  deleteElevenJob: async () => null,
  sumElevenCostSince: async () => 0,
  insertElevenCreditSnapshot: async (s) => {
    state.snapshots[s.connectionId] = { ...s, remaining: s.characterLimit - s.characterCount };
  },
  getLatestElevenCreditSnapshot: async (id) => state.snapshots[id] || null,
  deleteElevenCreditSnapshots: async () => null,
}));

const { generateElevenSpeech } = await import("@/lib/elevenlabs/service");

const conn = (id, name, apiKey) => ({ id, name, apiKey, provider: "elevenlabs", authType: "apikey", isActive: true });
const snap = (connectionId, remaining) => ({ connectionId, tier: "free", characterLimit: 10000, characterCount: 10000 - remaining, remaining });

function mockElevenApi({ drainedKeys = [], badKeys = [] } = {}) {
  const calls = [];
  vi.stubGlobal("fetch", async (url, init) => {
    const key = init.headers["xi-api-key"];
    if (String(url).endsWith("/v1/models")) return new Response("{}", { status: 500 });
    if (String(url).endsWith("/v1/user/subscription")) {
      return Response.json({
        tier: "free",
        character_count: 0,
        character_limit: 10000,
        next_character_count_reset_unix: state.resetUnix,
      });
    }
    calls.push(key);
    if (drainedKeys.includes(key)) {
      return Response.json({ detail: { status: "quota_exceeded", message: "You have 72 credits remaining" } }, { status: 401 });
    }
    if (badKeys.includes(key)) {
      return Response.json({ detail: { status: "invalid_api_key", message: "Invalid API key" } }, { status: 401 });
    }
    return new Response(new Uint8Array(2048), { status: 200, headers: { "character-cost": "5" } });
  });
  return calls;
}

const nowUnix = () => Math.floor(Date.now() / 1000);

describe("ElevenLabs account rotation", () => {
  beforeEach(() => {
    state.conns = [conn("a", "drained", "key-a"), conn("b", "second", "key-b"), conn("c", "third", "key-c")];
    state.snapshots = {};
    state.saved = [];
    state.resetUnix = nowUnix() + 27 * 86400;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("active_only moves to the next account when the active one is out of credit (known balance)", async () => {
    state.config = { rotationStrategy: "active_only", activeAccountId: "a" };
    state.snapshots.a = snap("a", 72);
    const calls = mockElevenApi();
    const { job, switchedTo } = await generateElevenSpeech({ text: "x".repeat(500), voiceId: "bIHbv24MWmeRgasZH58o" });
    expect(calls).toEqual(["key-b"]); // drained account skipped without an API call
    expect(job.accountName).toBe("second");
    expect(switchedTo).toEqual({ id: "b", name: "second" });
    expect(state.config.activeAccountId).toBe("b");
  });

  it("active_only moves on when ElevenLabs answers quota_exceeded (unknown balance)", async () => {
    state.config = { rotationStrategy: "active_only", activeAccountId: "a" };
    const calls = mockElevenApi({ drainedKeys: ["key-a"] });
    const { job } = await generateElevenSpeech({ text: "Halo", voiceId: "bIHbv24MWmeRgasZH58o" });
    expect(calls).toEqual(["key-a", "key-b"]);
    expect(job.accountName).toBe("second");
  });

  it("active_only does not rotate past a non-credit account error", async () => {
    state.config = { rotationStrategy: "active_only", activeAccountId: "a" };
    const calls = mockElevenApi({ badKeys: ["key-a"] });
    await expect(generateElevenSpeech({ text: "Halo", voiceId: "bIHbv24MWmeRgasZH58o" })).rejects.toThrow(/Invalid API key/);
    expect(calls).toEqual(["key-a"]);
  });

  it("fallback rotates past non-credit account errors too", async () => {
    state.config = { rotationStrategy: "fallback", activeAccountId: "a" };
    const calls = mockElevenApi({ badKeys: ["key-a"] });
    const { job } = await generateElevenSpeech({ text: "Halo", voiceId: "bIHbv24MWmeRgasZH58o" });
    expect(calls).toEqual(["key-a", "key-b"]);
    expect(job.accountName).toBe("second");
  });

  it("returns 402 only when every account is out of credit", async () => {
    state.config = { rotationStrategy: "active_only", activeAccountId: "a" };
    const calls = mockElevenApi({ drainedKeys: ["key-a", "key-b", "key-c"] });
    const err = await generateElevenSpeech({ text: "Halo", voiceId: "bIHbv24MWmeRgasZH58o" }).catch((e) => e);
    expect(err.status).toBe(402);
    expect(err.message).toMatch(/semua akun habis/);
    expect(calls).toEqual(["key-a", "key-b", "key-c"]);
  });

  it("a pinned account_id is not rotated, and the 402 says so", async () => {
    state.config = { rotationStrategy: "fallback", activeAccountId: "a" };
    const calls = mockElevenApi({ drainedKeys: ["key-a"] });
    const err = await generateElevenSpeech({ text: "Halo", voiceId: "bIHbv24MWmeRgasZH58o", accountId: "a" }).catch((e) => e);
    expect(err.status).toBe(402);
    expect(err.message).toMatch(/account_id dipaksa/);
    expect(calls).toEqual(["key-a"]);
  });

  // A stored balance belongs to one billing period. Once that period is over the
  // number is worthless: ElevenLabs has handed the credits back.
  it("retries an account whose stored balance is from a finished billing period", async () => {
    state.config = { rotationStrategy: "fallback", activeAccountId: "a" };
    state.snapshots.a = { ...snap("a", 0), nextResetUnix: nowUnix() - 86400 };
    state.snapshots.b = { ...snap("b", 0), nextResetUnix: nowUnix() - 86400 };
    const calls = mockElevenApi();
    const { job } = await generateElevenSpeech({ text: "Halo", voiceId: "bIHbv24MWmeRgasZH58o" });
    expect(calls).toEqual(["key-a"]);
    expect(job.accountName).toBe("drained");
  });

  it("keeps skipping an account whose stored balance is still inside the current period", async () => {
    state.config = { rotationStrategy: "fallback", activeAccountId: "a" };
    state.snapshots.a = { ...snap("a", 0), nextResetUnix: nowUnix() + 86400 };
    const calls = mockElevenApi();
    const { job } = await generateElevenSpeech({ text: "Halo", voiceId: "bIHbv24MWmeRgasZH58o" });
    expect(calls).toEqual(["key-b"]);
    expect(job.accountName).toBe("second");
  });

  it("records the live reset time when ElevenLabs answers quota_exceeded", async () => {
    state.config = { rotationStrategy: "fallback", activeAccountId: "a" };
    state.snapshots.a = { ...snap("a", 0), nextResetUnix: nowUnix() - 86400 };
    mockElevenApi({ drainedKeys: ["key-a"] });
    await generateElevenSpeech({ text: "Halo", voiceId: "bIHbv24MWmeRgasZH58o" });
    expect(state.snapshots.a.nextResetUnix).toBe(state.resetUnix);
    expect(state.snapshots.a.characterCount).toBe(10000 - 72);
  });
});
