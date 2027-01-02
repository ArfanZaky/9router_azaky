// Chrome profiles for the ElevenLabs SSO automation.
//
// A profile is a real Chrome --user-data-dir, so the login state lives there:
// cookies in Default/Network/Cookies, the Firebase auth token in
// Default/Local Storage. A profile that finished a login is already signed in the
// next time Chrome opens it, which is what the "Akses" button relies on.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { DATA_DIR } from "@/lib/dataDir";

export const PROFILES_DIR = path.join(DATA_DIR, "elevenlabs", "profiles");
export const APP_URL = "https://elevenlabs.io/app";

export function profileSlug(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function profileDir(profile) {
  return path.join(PROFILES_DIR, profile);
}

/** True when Chrome already wrote a cookie jar, i.e. this profile was used to sign in. */
export function profileHasSession(profile) {
  if (!profile) return false;
  try {
    return fs.existsSync(path.join(profileDir(profile), "Default", "Network", "Cookies"));
  } catch {
    return false;
  }
}

function profileExists(profile) {
  try {
    return fs.existsSync(profileDir(profile));
  } catch {
    return false;
  }
}

/**
 * Profile that belongs to an account name.
 *
 * The SSO automation names the profile after the account it was creating, so the
 * slug matches. When two accounts shared a name the second one was saved as
 * "<name>-2" while still using the first one's profile directory, so a missing
 * exact match falls back to the longest "<name>-N" prefix that does exist.
 */
export function accountProfile(name) {
  const slug = profileSlug(name);
  if (!slug) return "default";
  if (profileExists(slug)) return slug;
  for (let cut = slug.lastIndexOf("-"); cut > 0; cut = slug.lastIndexOf("-", cut - 1)) {
    const prefix = slug.slice(0, cut);
    if (/^\d+$/.test(slug.slice(cut + 1)) && profileExists(prefix)) return prefix;
  }
  return slug;
}

export function findChrome() {
  const env = process.env.ELEVENLABS_CHROME_PATH || process.env.CHROME_PATH;
  const candidates = [
    env,
    process.platform === "win32" && path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"),
    process.platform === "win32" && path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
    process.platform === "win32" && process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google\\Chrome\\Application\\chrome.exe"),
    process.platform === "darwin" && "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    process.platform === "linux" && "/usr/bin/google-chrome",
    process.platform === "linux" && "/usr/bin/google-chrome-stable",
    process.platform === "linux" && "/usr/bin/chromium",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

/**
 * Open the account's saved Chrome profile on elevenlabs.io/app.
 *
 * Chrome keeps cookies and localStorage inside the profile directory, so a
 * profile that signed in once opens already logged in. A profile that never
 * signed in opens the sign-in page and saves the session for the next click.
 */
export function openAccountBrowser(profile) {
  const name = profileSlug(profile) || "default";
  const chrome = findChrome();
  if (!chrome) throw new Error("Google Chrome tidak ditemukan. Set env ELEVENLABS_CHROME_PATH ke chrome.exe.");

  const dir = profileDir(name);
  fs.mkdirSync(dir, { recursive: true });
  const hadSession = profileHasSession(name);

  const child = spawn(
    chrome,
    [`--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", APP_URL],
    { detached: true, stdio: "ignore", windowsHide: false }
  );
  // Detached: the browser outlives this request, so the dashboard never holds it.
  child.unref();

  return { profile: name, dir, hadSession, url: APP_URL };
}
