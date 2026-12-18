import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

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

function localEnvProxyPlugin(): Plugin {
  let rootDir = process.cwd();
  return {
    name: "glossstream-local-env-proxy",
    configResolved(cfg) {
      rootDir = cfg.root;
    },
    configureServer(server) {
      attachEnvProxyMiddleware(server.middlewares, rootDir);
    },
    configurePreviewServer(server) {
      attachEnvProxyMiddleware(server.middlewares, rootDir);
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
