import fs from "node:fs";
import type { IncomingMessage, Server as HttpServer, ServerResponse } from "node:http";
import path from "node:path";
import type { Duplex } from "node:stream";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { WebSocket as UpstreamWebSocket, WebSocketServer } from "ws";

function readLocalEnvKeys(rootDir: string): { openaiKey: string; geminiKey: string } {
  const fileVals: Record<string, string> = {};
  for (const filename of [".env", ".env.local"]) {
    const fullPath = path.resolve(rootDir, filename);
    if (!fs.existsSync(fullPath)) continue;
    try {
      for (const rawLine of fs.readFileSync(fullPath, "utf8").split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eq = line.indexOf("=");
        if (eq <= 0) continue;
        const k = line.slice(0, eq).trim();
        const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        if (v) fileVals[k] = v;
      }
    } catch {
      // ignore unreadable .env
    }
  }
  return {
    openaiKey: fileVals.OPENAI_API_KEY || process.env.OPENAI_API_KEY || "",
    geminiKey: fileVals.GEMINI_API_KEY || process.env.GEMINI_API_KEY || "",
  };
}

function attachEnvProxyMiddleware(
  middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void },
  rootDir: string,
) {
  middlewares.use((req, res, next) => {
    const rawUrl = req.url || "";
    if (!rawUrl.startsWith("/__gloss_proxy/")) {
      next();
      return;
    }

    void (async () => {
      const { openaiKey, geminiKey } = readLocalEnvKeys(rootDir);
      const urlObj = new URL(rawUrl, "http://127.0.0.1");

      if (urlObj.pathname === "/__gloss_proxy/health") {
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(
          JSON.stringify({
            ok: true,
            openaiConfigured: Boolean(openaiKey),
            geminiConfigured: Boolean(geminiKey),
          }),
        );
        return;
      }

      let upstreamUrl = "";
      const headers: Record<string, string> = {};
      if (typeof req.headers["content-type"] === "string") {
        headers["content-type"] = req.headers["content-type"];
      }

      if (urlObj.pathname.startsWith("/__gloss_proxy/openai/")) {
        const subPath = urlObj.pathname.slice("/__gloss_proxy/openai".length);
        upstreamUrl = `https://api.openai.com${subPath}${urlObj.search}`;
        const auth =
          (typeof req.headers.authorization === "string" && req.headers.authorization) ||
          (openaiKey ? `Bearer ${openaiKey}` : "");
        if (!auth) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "OPENAI_API_KEY not found in .env" }));
          return;
        }
        headers.authorization = auth;
      } else if (urlObj.pathname.startsWith("/__gloss_proxy/gemini/")) {
        const subPath = urlObj.pathname.slice("/__gloss_proxy/gemini".length);
        const params = new URLSearchParams(urlObj.search);
        const queryKey = params.get("key");
        if (!queryKey) {
          if (!geminiKey) {
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "GEMINI_API_KEY not found in .env" }));
            return;
          }
          headers["x-goog-api-key"] = geminiKey;
        }
        const qs = params.toString();
        upstreamUrl = `https://generativelanguage.googleapis.com${subPath}${qs ? `?${qs}` : ""}`;
      } else {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unknown local proxy route" }));
        return;
      }

      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
        const upstream = await fetch(upstreamUrl, {
          method: req.method,
          headers,
          body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
        });

        const contentType = upstream.headers.get("content-type") || "application/json";
        const outHeaders: Record<string, string> = { "Content-Type": contentType };
        if (contentType.includes("text/event-stream")) {
          outHeaders["Cache-Control"] = "no-cache";
          outHeaders.Connection = "keep-alive";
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
    })();
  });
}

function attachRealtimeWsProxy(httpServer: HttpServer | null, rootDir: string) {
  if (!httpServer) return;
  const openaiWss = new WebSocketServer({
    noServer: true,
    handleProtocols: (protocols) => (protocols.has("realtime") ? "realtime" : false),
  });
  const geminiWss = new WebSocketServer({ noServer: true });

  const safeClose = (ws: UpstreamWebSocket, code: number, reason: string) => {
    if (ws.readyState === UpstreamWebSocket.OPEN || ws.readyState === UpstreamWebSocket.CONNECTING) {
      const validCode =
        code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 ? code : 1000;
      try {
        ws.close(validCode, reason.slice(0, 120));
      } catch {
        ws.terminate();
      }
    }
  };

  const bridgeSockets = (
    clientWs: UpstreamWebSocket,
    upstream: UpstreamWebSocket,
    upstreamErrorLabel: string,
  ) => {
    const pending: (string | Buffer)[] = [];

    upstream.on("open", () => {
      while (pending.length > 0) {
        const msg = pending.shift();
        if (msg !== undefined) upstream.send(msg);
      }
    });

    upstream.on("message", (data, isBinary) => {
      if (clientWs.readyState === UpstreamWebSocket.OPEN) {
        clientWs.send(isBinary ? data : data.toString());
      }
    });

    upstream.on("error", (err) => {
      if (clientWs.readyState === UpstreamWebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: "error",
            error: { message: err.message || upstreamErrorLabel },
          }),
        );
        safeClose(clientWs, 1011, err.message || "Upstream error");
      }
    });

    upstream.on("close", (code, reasonBuf) => {
      safeClose(clientWs, code, reasonBuf.toString());
    });

    clientWs.on("message", (data, isBinary) => {
      const payload = isBinary ? (Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer)) : data.toString();
      if (upstream.readyState === UpstreamWebSocket.OPEN) {
        upstream.send(payload);
      } else if (upstream.readyState === UpstreamWebSocket.CONNECTING) {
        pending.push(payload);
      }
    });

    clientWs.on("close", (code, reasonBuf) => {
      safeClose(upstream, code, reasonBuf.toString());
    });

    clientWs.on("error", () => {
      safeClose(upstream, 1011, "Client error");
    });
  };

  httpServer.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const rawUrl = req.url || "";

    if (rawUrl.startsWith("/__gloss_proxy/openai-realtime")) {
      const protoHeader =
        typeof req.headers["sec-websocket-protocol"] === "string"
          ? req.headers["sec-websocket-protocol"]
          : "";
      const clientKeyProto = protoHeader
        .split(",")
        .map((s) => s.trim())
        .find((s) => s.startsWith("openai-insecure-api-key."));
      const clientKey = clientKeyProto ? clientKeyProto.slice("openai-insecure-api-key.".length) : "";
      const apiKey = clientKey || readLocalEnvKeys(rootDir).openaiKey;

      if (!apiKey) {
        socket.write(
          "HTTP/1.1 401 Unauthorized\r\nContent-Type: text/plain\r\n\r\nOPENAI_API_KEY not found in .env\r\n",
        );
        socket.destroy();
        return;
      }

      openaiWss.handleUpgrade(req, socket, head, (clientWs) => {
        const upstream = new UpstreamWebSocket(
          "wss://api.openai.com/v1/realtime?intent=transcription",
          {
            headers: {
              Authorization: `Bearer ${apiKey}`,
            },
          },
        );
        bridgeSockets(clientWs, upstream, "Upstream OpenAI Realtime WS error");
      });
      return;
    }

    if (rawUrl.startsWith("/__gloss_proxy/gemini-live")) {
      const urlObj = new URL(rawUrl, "http://127.0.0.1");
      const queryKey = urlObj.searchParams.get("key") || "";
      const apiKey = queryKey || readLocalEnvKeys(rootDir).geminiKey;

      if (!apiKey) {
        socket.write(
          "HTTP/1.1 401 Unauthorized\r\nContent-Type: text/plain\r\n\r\nGEMINI_API_KEY not found in .env\r\n",
        );
        socket.destroy();
        return;
      }

      geminiWss.handleUpgrade(req, socket, head, (clientWs) => {
        const upstream = new UpstreamWebSocket(
          `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`,
        );
        bridgeSockets(clientWs, upstream, "Upstream Gemini Live WS error");
      });
    }
  });
}

function localEnvProxyPlugin(): Plugin {
  let rootDir = process.cwd();
  return {
    name: "glossstream-local-env-proxy",
    configResolved(cfg) {
      rootDir = cfg.root;
    },
    configureServer(server) {
      attachEnvProxyMiddleware(server.middlewares, rootDir);
      attachRealtimeWsProxy(server.httpServer as HttpServer | null, rootDir);
    },
    configurePreviewServer(server) {
      attachEnvProxyMiddleware(server.middlewares, rootDir);
      attachRealtimeWsProxy(server.httpServer as HttpServer | null, rootDir);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localEnvProxyPlugin()],
  server: {
    headers: {
      // Enables SharedArrayBuffer -> 4-thread SIMD WASM for GlossTrigger-v2
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
  },
  optimizeDeps: {
    exclude: ["onnxruntime-web"],
  },
  build: {
    target: "es2022",
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
