#!/usr/bin/env node
/**
 * Optional local API proxy for GlossStream so users who prefer keeping
 * OPENAI_API_KEY / GEMINI_API_KEY in a local .env file never paste keys
 * into the browser.
 *
 * Usage (run by the user manually if desired):
 *   npm run proxy
 * Then set in API Keys -> Custom base URLs:
 *   OpenAI Base URL: http://localhost:8787/openai/v1
 *   Gemini Base URL: http://localhost:8787/gemini/v1beta
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadDotEnv();

const PORT = Number(process.env.PROXY_PORT || 8787);
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
}

const server = http.createServer(async (req, res) => {
  setCors(res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const urlObj = new URL(req.url || "/", `http://localhost:${PORT}`);
  let upstreamUrl = "";
  const headers = {};
  if (req.headers["content-type"]) headers["content-type"] = req.headers["content-type"];

  if (urlObj.pathname.startsWith("/openai/")) {
    const subPath = urlObj.pathname.slice("/openai".length);
    upstreamUrl = `https://api.openai.com${subPath}${urlObj.search}`;
    const auth = req.headers.authorization || (OPENAI_API_KEY ? `Bearer ${OPENAI_API_KEY}` : "");
    if (!auth) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "OPENAI_API_KEY not configured on proxy" }));
      return;
    }
    headers.authorization = auth;
  } else if (urlObj.pathname.startsWith("/gemini/")) {
    const subPath = urlObj.pathname.slice("/gemini".length);
    const params = new URLSearchParams(urlObj.search);
    if (!params.get("key") && GEMINI_API_KEY) params.set("key", GEMINI_API_KEY);
    if (!params.get("key")) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "GEMINI_API_KEY not configured on proxy" }));
      return;
    }
    upstreamUrl = `https://generativelanguage.googleapis.com${subPath}?${params.toString()}`;
  } else if (urlObj.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        openaiConfigured: Boolean(OPENAI_API_KEY),
        geminiConfigured: Boolean(GEMINI_API_KEY),
      }),
    );
    return;
  } else {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Use /openai/v1/* or /gemini/v1beta/*" }));
    return;
  }

  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;

    const upstream = await fetch(upstreamUrl, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });

    const outHeaders = {
      "Content-Type": upstream.headers.get("content-type") || "application/json",
      "Access-Control-Allow-Origin": "*",
    };
    if (outHeaders["Content-Type"].includes("text/event-stream")) {
      outHeaders["Cache-Control"] = "no-cache";
      outHeaders["Connection"] = "keep-alive";
    }
    res.writeHead(upstream.status, outHeaders);

    if (!upstream.body) {
      res.end();
      return;
    }
    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (err) {
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[GlossStream Proxy] Listening on http://127.0.0.1:${PORT}`);
  console.log(`  OpenAI key: ${OPENAI_API_KEY ? "configured" : "missing"}`);
  console.log(`  Gemini key: ${GEMINI_API_KEY ? "configured" : "missing"}`);
});
