/*
 * A stand-in for the OpenIDEA workbench around the editor page, for the
 * end-to-end tests: an HTTP server that serves web/ as the desktop serves a
 * plugin's web view (the same CSP, with this server's origin in place of the
 * `openidea-plugin` scheme, and the IDE's own frame bridge injected first),
 * and a host page that frames it in `<iframe sandbox="allow-scripts">` and
 * answers the bridge's document calls like a custom editor's document.
 *
 * The bridge is read from an OpenIDEA checkout: $OPENIDEA_DIR, default
 * ../openidea next to this repository.
 */
"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const OPENIDEA = process.env.OPENIDEA_DIR || path.resolve(ROOT, "..", "openidea");
const BRIDGE = path.join(OPENIDEA, "src/features/plugins/views/frame-bridge.js");

const MIME = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  gif: "image/gif",
  jpg: "image/jpeg",
  txt: "text/plain; charset=utf-8",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  wasm: "application/wasm",
};

/** src-tauri/src/plugin_web.rs HTML_CSP, for an origin of this server. */
function csp(origin) {
  return [
    "sandbox allow-scripts",
    "default-src 'none'",
    `script-src ${origin} 'unsafe-inline' 'wasm-unsafe-eval'`,
    `style-src ${origin} 'unsafe-inline'`,
    `img-src ${origin} data: blob:`,
    `font-src ${origin} data:`,
    `media-src ${origin} data: blob:`,
    `connect-src ${origin} data: blob:`,
  ].join("; ");
}

/** plugin_web.rs `with_bridge`: the bridge as the first script, after `<head …>`, else `<html …>`, else first. */
function withBridge(html, bridge) {
  const script = `<script>(${bridge.trim().replace(/;$/, "")})(null);</script>`;
  const lower = html.toLowerCase();
  const after = (tag) => (lower.indexOf(tag) >= 0 ? lower.indexOf(">", lower.indexOf(tag)) + 1 : 0);
  const at = after("<head") || after("<html");
  return html.slice(0, at) + script + html.slice(at);
}

const HOST = `<!doctype html><meta charset="utf-8"><title>host</title>
<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style>
<iframe id="frame" sandbox="allow-scripts"></iframe>
<script>
const TAG = "openidea-view";
const frame = document.getElementById("frame");
const theme = (dark) => ({ dark, vars: dark
  ? { "--openidea-bg": "rgb(30, 31, 34)", "--openidea-fg": "rgb(223, 225, 229)" }
  : { "--openidea-bg": "rgb(255, 255, 255)", "--openidea-fg": "rgb(30, 31, 34)" } });
window.host = {
  doc: null, replaces: [], keys: [], dark: false, errors: [],
  open(name, text, dark, readOnly) {
    this.doc = { name, text, version: 0, readOnly: !!readOnly };
    this.dark = !!dark;
    frame.src = "/web/index.html";
  },
  post(message) { frame.contentWindow.postMessage({ tag: TAG, ...message }, "*"); },
  setTheme(dark) { this.dark = dark; this.post({ theme: theme(dark) }); },
  /** A change made elsewhere (the text editor, Undo). */
  external(text) { this.doc.text = text; this.doc.version++; this.post({ document: { version: this.doc.version, text } }); },
};
frame.addEventListener("load", () => host.post({ theme: theme(host.dark) }));
addEventListener("message", (e) => {
  const m = e.data;
  if (e.source !== frame.contentWindow || !m || m.tag !== TAG) return;
  if (m.key) { host.keys.push(m.key); return; }
  if (typeof m.call !== "number") return;
  const d = host.doc;
  try {
    let value;
    if (m.op === "document.get") value = { version: d.version, text: d.text, readOnly: d.readOnly, name: d.name };
    else if (m.op === "document.replace") {
      if (d.readOnly) throw new Error("the document is read-only");
      if (m.args.version !== d.version) throw new Error("stale");
      if (m.args.text !== d.text) { d.text = m.args.text; d.version++; host.replaces.push(m.args.text); }
      value = { version: d.version };
    } else throw new Error("unsupported: " + m.op);
    host.post({ reply: m.call, value });
  } catch (err) {
    host.errors.push(String(err.message));
    host.post({ reply: m.call, error: String(err.message) });
  }
});
</script>`;

function start(webDir = path.join(ROOT, "web")) {
  const bridge = fs.readFileSync(BRIDGE, "utf8");
  const server = http.createServer((req, res) => {
    const origin = `http://${req.headers.host}`;
    const url = new URL(req.url, origin);
    if (url.pathname === "/") {
      res.writeHead(200, { "content-type": MIME.html });
      return res.end(HOST);
    }
    let file = null;
    try {
      file = path.join(webDir, decodeURIComponent(url.pathname).replace(/^\/web\//, ""));
    } catch {
      // A malformed escape: not one of the page's files.
    }
    if (!url.pathname.startsWith("/web/") || !file || !file.startsWith(webDir + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      res.writeHead(404, { "access-control-allow-origin": "*" });
      return res.end();
    }
    const type = MIME[path.extname(file).slice(1)] || "application/octet-stream";
    const headers = { "content-type": type, "access-control-allow-origin": "*", "x-content-type-options": "nosniff" };
    let body = fs.readFileSync(file);
    if (type.startsWith("text/html")) {
      headers["content-security-policy"] = csp(origin);
      body = withBridge(body.toString("utf8"), bridge);
    }
    res.writeHead(200, headers);
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

module.exports = { start };
