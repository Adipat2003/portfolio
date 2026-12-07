#!/usr/bin/env node
/** Serve the local full-detail Atlas corpus over loopback so the renderer can be proven. */
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";

const args = process.argv.slice(2);
const value = (flag, fallback) => {
  const index = args.indexOf(flag);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const root = resolve(value("--root", "/private/tmp/atlas-full-detail-v1"));
const port = Number(value("--port", "8787"));

const TYPES = {
  ".glb": "model/gltf-binary",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".txt": "text/plain; charset=utf-8",
};

const server = createServer(async (request, response) => {
  const started = Date.now();
  const send = (status, body, headers = {}) => {
    response.writeHead(status, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Range",
      ...headers,
    });
    response.end(body ?? undefined);
    if (process.env.ATLAS_DETAIL_VERBOSE) {
      console.log(`${request.method} ${request.url} ${status} ${Date.now() - started}ms`);
    }
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    send(405, "Method not allowed");
    return;
  }
  const path = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const target = resolve(join(root, normalize(path)));
  if (target !== root && !target.startsWith(root + sep)) {
    send(403, "Outside the corpus root");
    return;
  }
  try {
    const info = await stat(target);
    if (!info.isFile()) {
      send(404, "Not found");
      return;
    }
    const type = TYPES[extname(target).toLowerCase()] ?? "application/octet-stream";
    const cache = path.endsWith("index.json")
      ? "no-cache"
      : "public, max-age=31536000, immutable";
    if (request.method === "HEAD") {
      send(200, null, { "Content-Type": type, "Content-Length": info.size, "Cache-Control": cache });
      return;
    }
    response.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": type,
      "Content-Length": info.size,
      "Cache-Control": cache,
    });
    createReadStream(target).pipe(response);
    if (process.env.ATLAS_DETAIL_VERBOSE) {
      console.log(`GET ${path} ${info.size} bytes ${Date.now() - started}ms`);
    }
  } catch {
    send(404, "Not found");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`full-detail Atlas corpus: http://127.0.0.1:${port}/ (${root})`);
});
