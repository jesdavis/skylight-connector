// Puts the stdio skylight-mcp server online for claude.ai custom connectors.
// Each person gets their own secret URL: https://<host>/mcp/<ACCESS_KEY>
// Set one variable per person, e.g. ACCESS_KEY_JESSICA=<random 24+ chars>
// (or ACCESS_KEYS="jessica:key1,husband:key2").
import http from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { createRequire } from "node:module";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const require = createRequire(import.meta.url);
const SKYLIGHT_BIN = require.resolve("skylight-mcp/package.json").replace(/package\.json$/, "dist/index.js");
const PORT = Number(process.env.PORT || 8080);
const IDLE_MS = 30 * 60 * 1000;

const keys = [
  ...(process.env.ACCESS_KEYS || "").split(",").map((e) => {
    const i = e.indexOf(":");
    return [e.slice(0, i).trim(), e.slice(i + 1).trim()];
  }),
  ...Object.entries(process.env)
    .filter(([k]) => k.startsWith("ACCESS_KEY_"))
    .map(([k, v]) => [k.slice("ACCESS_KEY_".length).toLowerCase(), (v || "").trim()]),
]
  .map(([name, key]) => ({ name, key: Buffer.from(key || "") }))
  .filter((k) => k.name && k.key.length >= 24);
if (keys.length === 0) {
  console.error("Set at least one ACCESS_KEY_<NAME> variable with a key of 24+ characters.");
  process.exit(1);
}

function whoIs(candidate) {
  const c = Buffer.from(candidate || "");
  for (const k of keys) {
    if (c.length === k.key.length && timingSafeEqual(c, k.key)) return k.name;
  }
  return null;
}

// One skylight-mcp process per MCP session. The token cache on the volume is shared.
const sessions = new Map(); // sessionId -> { http, child, user, timer }

function touch(s) {
  clearTimeout(s.timer);
  s.timer = setTimeout(() => close(s), IDLE_MS);
}
async function close(s) {
  clearTimeout(s.timer);
  for (const [id, v] of sessions) if (v === s) sessions.delete(id);
  await s.child.close().catch(() => {});
  await s.http.close().catch(() => {});
}

async function newSession(user) {
  const child = new StdioClientTransport({
    command: process.execPath,
    args: [SKYLIGHT_BIN],
    env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("ACCESS_KEY"))),
    stderr: "inherit",
  });
  const s = { child, user, timer: null };
  s.http = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (id) => { sessions.set(id, s); console.log(`session ${id} opened for ${user}`); },
  });
  s.http.onmessage = (msg) => child.send(msg).catch((e) => console.error("to child:", e.message));
  child.onmessage = (msg) => {
    const related = "id" in msg && msg.id !== undefined && !("method" in msg) ? msg.id : undefined;
    s.http.send(msg, { relatedRequestId: related }).catch((e) => console.error("to client:", e.message));
  };
  child.onclose = () => close(s);
  s.http.onclose = () => close(s);
  await child.start();
  await s.http.start();
  touch(s);
  return s;
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : undefined;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/health") { res.writeHead(200).end("ok"); return; }
    const m = url.pathname.match(/^\/mcp\/([^/]+)\/?$/);
    const user = m && whoIs(decodeURIComponent(m[1]));
    if (!user) { res.writeHead(404).end("Not found"); return; }

    const sid = req.headers["mcp-session-id"];
    let s = sid ? sessions.get(sid) : undefined;
    if (sid && (!s || s.user !== user)) {
      res.writeHead(404, { "content-type": "application/json" })
        .end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: "Session not found" }, id: null }));
      return;
    }
    const body = req.method === "POST" ? await readBody(req) : undefined;
    if (!s) {
      const isInit = Array.isArray(body) ? body.some((b) => b?.method === "initialize") : body?.method === "initialize";
      if (req.method !== "POST" || !isInit) {
        res.writeHead(400, { "content-type": "application/json" })
          .end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "No session" }, id: null }));
        return;
      }
      s = await newSession(user);
    }
    touch(s);
    await s.http.handleRequest(req, res, body);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500).end("Server error");
  }
});

server.listen(PORT, () => console.log(`Skylight connector listening on ${PORT} for: ${keys.map((k) => k.name).join(", ")}`));
