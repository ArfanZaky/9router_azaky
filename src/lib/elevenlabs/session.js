// Login bundle for an ElevenLabs account.
//
// A login is a Chrome profile, but only a few files inside it carry the auth:
// the Firebase user record in IndexedDB (that is what survives a restart), the
// session cookies, and the cookie key in "Local State". Exporting those lets a
// second 9router pick the login up without the person signing in again.
//
// The rest of the profile (cache, GPU shaders, history) is noise and is skipped,
// which keeps one session around 60 KB instead of 14 MB.
import fs from "node:fs";
import path from "node:path";
import { profileDir, profileHasSession, profileSlug } from "./profiles.js";

const SESSION_PATHS = [
  "Default/IndexedDB/https_elevenlabs.io_0.indexeddb.leveldb",
  "Default/Network/Cookies",
  "Local State",
];
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;

function filesUnder(abs) {
  const st = fs.statSync(abs);
  if (!st.isDirectory()) return [{ rel: "", abs }];
  return fs
    .readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => ({ rel: e.name, abs: path.join(abs, e.name) }));
}

/**
 * Chrome holds an exclusive handle on the cookie jar while the profile is open, so a
 * plain read throws EBUSY. Copying still works, so read through a temp copy instead of
 * failing the whole export: an account in active use is exactly when it is worth backing up.
 */
function readBytes(abs) {
  try {
    return fs.readFileSync(abs);
  } catch (e) {
    if (!["EBUSY", "EPERM", "EACCES"].includes(e?.code)) throw e;
    const tmp = `${abs}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.copyFileSync(abs, tmp);
      return fs.readFileSync(tmp);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
}

/** Base64 files that make up a profile's login. Null when the profile never signed in. */
export function readProfileSession(profile) {
  const name = profileSlug(profile);
  if (!name || !profileHasSession(name)) return null;
  const root = profileDir(name);
  const files = [];
  let bytes = 0;
  for (const rel of SESSION_PATHS) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) continue;
    for (const f of filesUnder(abs)) {
      try {
        const size = fs.statSync(f.abs).size;
        if (!size || size > MAX_FILE_BYTES || bytes + size > MAX_TOTAL_BYTES) continue;
        const buf = readBytes(f.abs);
        bytes += buf.length;
        files.push({ path: f.rel ? `${rel}/${f.rel}` : rel, data: buf.toString("base64") });
      } catch {
        // A file that vanished or stayed locked is not worth failing the export over.
      }
    }
  }
  return files.length ? { files, bytes } : null;
}

/**
 * Write a session bundle into the profile, so the next browser open is signed in.
 * Only the three known prefixes are accepted, and never a path outside the profile.
 */
export function writeProfileSession(profile, session) {
  const name = profileSlug(profile);
  const files = Array.isArray(session?.files) ? session.files : [];
  if (!name || !files.length) return 0;
  const root = path.resolve(profileDir(name));
  let written = 0;
  for (const f of files) {
    const rel = String(f?.path || "").replace(/\\/g, "/");
    if (!SESSION_PATHS.some((p) => rel === p || rel.startsWith(`${p}/`))) continue;
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(root + path.sep)) continue;
    const buf = Buffer.from(String(f.data || ""), "base64");
    if (!buf.length || buf.length > MAX_FILE_BYTES) continue;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, buf);
    written += 1;
  }
  return written;
}
