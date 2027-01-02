// Proxy selection for the ElevenLabs Chrome automation.
//
// Chrome's --proxy-server flag cannot carry proxy credentials, so an
// authenticated upstream proxy is fronted by a loopback relay that adds the
// Proxy-Authorization header itself. Chrome then talks to 127.0.0.1 with no auth.
import http from "node:http";
import net from "node:net";
import { getProxyPools } from "@/models";
import { publicProxyManager } from "@/lib/network/publicProxyManager.js";

export const PROXY_MODES = ["none", "public", "pool"];

export const PROXY_MODE_LABEL = {
  none: "tanpa proxy",
  public: "public proxy",
  pool: "proxy pool non public",
};

// Rotates across queued accounts so each login gets a different exit IP.
let poolCursor = 0;

export function normalizeProxyUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  return /^[a-z0-9]+:\/\//i.test(value) ? value : `http://${value}`;
}

export function proxyHostLabel(url) {
  try {
    const u = new URL(normalizeProxyUrl(url));
    return `${u.hostname}:${u.port || (u.protocol === "https:" ? 443 : 80)}`;
  } catch {
    return "proxy";
  }
}

function parseProxy(url) {
  const u = new URL(normalizeProxyUrl(url));
  const scheme = u.protocol.replace(/:$/, "").toLowerCase();
  if (!["http", "https", "socks4", "socks5"].includes(scheme)) {
    throw new Error(`Skema proxy '${scheme}' tidak didukung Chrome`);
  }
  return {
    scheme,
    host: u.hostname,
    port: Number(u.port || (scheme === "https" ? 443 : scheme.startsWith("socks") ? 1080 : 80)),
    auth: u.username
      ? `Basic ${Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString("base64")}`
      : "",
  };
}

/** Loopback forward proxy in front of an authenticated upstream proxy. */
export async function startProxyRelay(upstreamUrl) {
  const up = parseProxy(upstreamUrl);
  if (up.scheme.startsWith("socks")) {
    throw new Error("Proxy SOCKS dengan username/password tidak didukung Chrome. Pakai proxy http.");
  }

  const sockets = new Set();
  const track = (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
  };

  const server = http.createServer((req, res) => {
    const headers = { ...req.headers };
    if (up.auth) headers["proxy-authorization"] = up.auth;
    const request = http.request(
      { host: up.host, port: up.port, method: req.method, path: req.url, headers },
      (response) => {
        res.writeHead(response.statusCode || 502, response.headers);
        response.pipe(res);
      }
    );
    request.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(request);
  });

  server.on("connection", track);
  server.on("connect", (req, client, head) => {
    const upstream = net.connect(up.port, up.host, () => {
      upstream.write(
        `CONNECT ${req.url} HTTP/1.1\r\nHost: ${req.url}\r\n${up.auth ? `Proxy-Authorization: ${up.auth}\r\n` : ""}\r\n`
      );
      if (head?.length) upstream.write(head);
    });
    track(upstream);
    track(client);

    let buffer = "";
    const onData = (chunk) => {
      buffer += chunk.toString("latin1");
      const end = buffer.indexOf("\r\n\r\n");
      if (end === -1) return;
      upstream.off("data", onData);
      if (!/^HTTP\/1\.[01] 200/.test(buffer)) {
        client.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
        upstream.destroy();
        return;
      }
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      const rest = Buffer.from(buffer.slice(end + 4), "latin1");
      if (rest.length) client.write(rest);
      upstream.pipe(client);
      client.pipe(upstream);
    };
    upstream.on("data", onData);
    upstream.on("error", () => client.destroy());
    client.on("error", () => upstream.destroy());
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  let closed = false;
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close() {
      if (closed) return;
      closed = true;
      try {
        server.close();
      } catch {}
      for (const socket of sockets) socket.destroy();
      sockets.clear();
    },
  };
}

async function pickProxyUrl(mode) {
  if (mode === "public") {
    if (!publicProxyManager._settingsLoaded) {
      publicProxyManager._settingsLoaded = true;
      await publicProxyManager.initSettings().catch(() => {});
    }
    const url = normalizeProxyUrl(publicProxyManager.getNextProxy());
    if (!url) {
      throw new Error("Public proxy pool kosong. Jalankan scan di halaman Proxy Pools atau pilih mode proxy lain.");
    }
    return url;
  }
  if (mode === "pool") {
    const pools = (await getProxyPools({ isActive: true })).filter(
      (pool) => (pool.type || "http") === "http" && pool.proxyUrl
    );
    if (!pools.length) {
      throw new Error("Belum ada proxy pool non public aktif bertipe http. Tambahkan dulu di halaman Proxy Pools.");
    }
    const picked = pools[poolCursor % pools.length];
    poolCursor += 1;
    return normalizeProxyUrl(picked.proxyUrl);
  }
  return "";
}

/**
 * Resolve the proxy for one job.
 * Returns { server, relay, label, modeLabel } where server is the value for
 * --proxy-server ("" = direct connection) and relay must be closed when Chrome exits.
 */
export async function prepareChromeProxy(mode) {
  const safeMode = PROXY_MODES.includes(mode) ? mode : "none";
  const url = await pickProxyUrl(safeMode);
  if (!url) return { server: "", relay: null, label: "", modeLabel: PROXY_MODE_LABEL.none };

  const label = proxyHostLabel(url);
  const modeLabel = PROXY_MODE_LABEL[safeMode];
  if (!parseProxy(url).auth) return { server: url, relay: null, label, modeLabel };

  const relay = await startProxyRelay(url);
  return { server: relay.url, relay, label: `${label} (auth via relay lokal)`, modeLabel };
}
