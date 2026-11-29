#!/usr/bin/env node
/*
 * Builds web/, the editor page of the plugin: the draw.io web app of a pinned
 * release of jgraph/drawio (its `draw.war`, checked against its SHA-256),
 * without what an offline editor in the IDE has no use for, plus this
 * repository's glue in src/.
 *
 * The package holds files of at most 8 MiB, so js/app.min.js is split into
 * parts at top-level statements, loaded in order by index.html.
 *
 *   node scripts/build.js        # downloads the release once into build/
 */
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const acorn = require("acorn");

const DRAWIO = {
  version: "32.7.4",
  url: "https://github.com/jgraph/drawio/releases/download/v32.7.4/draw.war",
  sha256: "caf784637155f444e0b6fb7c154cae5dbad27cfc31cb16286054d43f996be42f",
};

const ROOT = path.resolve(__dirname, "..");
const BUILD = path.join(ROOT, "build");
const WEB = path.join(ROOT, "web");
const SRC = path.join(ROOT, "src");
/** Under the package's 8 MiB per file. */
const MAX_PART = 7 << 20;

/** What the page does not need, relative to the web app's root. */
const EXCLUDED = [
  // The server, other pages and their scripts, the service worker.
  /^(WEB-INF|META-INF|connect|plugins)\//,
  /^[^/]+\.html$/,
  /^(service-worker|workbox-)[^/]*$/,
  /^(favicon\.ico|monday-app-association\.json|export-fonts\.css)$/,
  // Sources of the bundles (draw.io's development mode) and other builds.
  /^js\/(diagramly|grapheditor|onedrive|simplepeer)\//,
  /^mxgraph\/(src\/|mxClient\.js$)/,
  /^js\/(integrate|viewer|viewer-static)\.min\.js$/,
  /^js\/(bootstrap|main|PreConfig|PostConfig|embed\.dev|clear|open|export|export-init|vsdxImporter)\.js$/,
  /\.map$/,
  /(^|\/)(README|CONTRIBUTING)\.md$/,
];

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

async function download() {
  const war = path.join(BUILD, `draw-${DRAWIO.version}.war`);
  if (!fs.existsSync(war)) {
    fs.mkdirSync(BUILD, { recursive: true });
    console.log(`downloading ${DRAWIO.url}`);
    const response = await fetch(DRAWIO.url);
    if (!response.ok) throw new Error(`${DRAWIO.url}: HTTP ${response.status}`);
    fs.writeFileSync(`${war}.part`, Buffer.from(await response.arrayBuffer()));
    fs.renameSync(`${war}.part`, war);
  }
  const actual = sha256(war);
  if (actual !== DRAWIO.sha256) {
    fs.rmSync(war);
    throw new Error(`${war}: SHA-256 ${actual}, expected ${DRAWIO.sha256}`);
  }
  return war;
}

function extract(war) {
  const out = path.join(BUILD, `drawio-${DRAWIO.version}`);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  execFileSync("unzip", ["-q", war, "-d", out]);
  return out;
}

function copyApp(from) {
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(from, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(name);
      } else if (entry.isFile() && !EXCLUDED.some((re) => re.test(name))) {
        fs.mkdirSync(path.join(WEB, rel), { recursive: true });
        fs.copyFileSync(path.join(from, name), path.join(WEB, name));
      }
    }
  };
  walk("");
}

/** Names a top-level statement declares: hoisted in one script, not across two. */
function declared(statement) {
  if (statement.type === "FunctionDeclaration" || statement.type === "ClassDeclaration") return [statement.id.name];
  if (statement.type === "VariableDeclaration") {
    return statement.declarations.flatMap((d) => (d.id.type === "Identifier" ? [d.id.name] : []));
  }
  return [];
}

/** A function the call runs right away: `(function(){})()`, `!function(){}()`, `(function(){}).call(this)`. */
function invokedFunction(call) {
  const callee = call.callee.type === "MemberExpression" ? call.callee.object : call.callee;
  return /Function/.test(callee.type) ? callee : null;
}

/**
 * Identifiers used by code that runs at load time (not property names):
 * outside functions, in functions called right away, and in the top-level
 * functions `functions` (name to declaration) that such code calls.
 */
function usedAtLoad(statements, functions) {
  const names = new Set();
  const entered = new Set();
  const visit = (node) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "CallExpression") {
      const fn = invokedFunction(node) || (node.callee.type === "Identifier" && functions.get(node.callee.name));
      if (fn && !entered.has(fn)) {
        entered.add(fn);
        visit(fn.body);
      }
    }
    if (/Function/.test(node.type) || node.type === "ClassBody") return;
    if (node.type === "Identifier") names.add(node.name);
    for (const key of Object.keys(node)) {
      if ((node.type === "MemberExpression" && key === "property" && !node.computed) ||
          (node.type === "Property" && key === "key" && !node.computed)) continue;
      const value = node[key];
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") visit(value);
    }
  };
  statements.forEach(visit);
  return names;
}

/**
 * Splits `source` into consecutive parts of at most MAX_PART bytes, each a
 * run of whole top-level statements. Refuses a split where code that runs
 * while a part loads uses a name only a later part declares (hoisting makes
 * that work in one script, not across two).
 */
function splitScript(source, maxPart = MAX_PART) {
  const statements = acorn.parse(source, { ecmaVersion: "latest", sourceType: "script" }).body;
  // Each statement with the text before it, the last one with the rest of the file.
  const bounds = statements.map((s, i) => [i === 0 ? 0 : statements[i - 1].end, i === statements.length - 1 ? source.length : s.end]);
  const sizes = bounds.map(([from, to]) => Buffer.byteLength(source.slice(from, to)));
  const parts = [];
  for (let first = 0; first < statements.length; ) {
    let last = first;
    let size = sizes[first];
    while (last + 1 < statements.length && size + sizes[last + 1] <= maxPart) size += sizes[++last];
    if (size > maxPart) throw new Error(`a top-level statement is larger than ${maxPart} bytes`);
    parts.push({ text: source.slice(bounds[first][0], bounds[last][1]), statements: statements.slice(first, last + 1) });
    first = last + 1;
  }
  // The first part declaring each name, and the top-level functions.
  const firstPart = new Map();
  const functions = new Map();
  parts.forEach((part, p) =>
    part.statements.forEach((statement) => {
      for (const name of declared(statement)) if (!firstPart.has(name)) firstPart.set(name, p);
      if (statement.type === "FunctionDeclaration") functions.set(statement.id.name, statement);
    }),
  );
  parts.forEach((part, p) => {
    for (const name of usedAtLoad(part.statements, functions)) {
      if (firstPart.get(name) > p) {
        throw new Error(`part ${p + 1} uses ${name} at load time, which only a later part declares`);
      }
    }
  });
  return parts.map((part) => part.text);
}

function writeApp() {
  const app = path.join(WEB, "js", "app.min.js");
  const parts = splitScript(fs.readFileSync(app, "utf8"));
  fs.rmSync(app);
  return parts.map((text, i) => {
    const name = `js/app.min.${i + 1}.js`;
    fs.writeFileSync(path.join(WEB, name), text);
    return name;
  });
}

function writeGlue(appParts) {
  const index = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  const tag = '<script src="js/app.min.js"></script>';
  if (!index.includes(tag)) throw new Error(`src/index.html: no ${tag}`);
  const tags = appParts.map((name) => `<script src="${name}"></script>`).join("\n  ");
  fs.writeFileSync(path.join(WEB, "index.html"), index.replace(tag, tags));
  fs.copyFileSync(path.join(SRC, "PreConfig.js"), path.join(WEB, "js", "PreConfig.js"));
  fs.copyFileSync(path.join(SRC, "PostConfig.js"), path.join(WEB, "js", "PostConfig.js"));
  fs.mkdirSync(path.join(WEB, "openidea"), { recursive: true });
  for (const name of ["boot.js", "diagram.js", "sync.js", "main.js"]) {
    fs.copyFileSync(path.join(SRC, name), path.join(WEB, "openidea", name));
  }
}

function summary(dir) {
  let files = 0;
  let bytes = 0;
  let largest = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const size = fs.statSync(p).size;
        files++;
        bytes += size;
        largest = Math.max(largest, size);
      }
    }
  };
  walk(dir);
  return `${files} files, ${(bytes / (1 << 20)).toFixed(1)} MiB, largest ${(largest / (1 << 20)).toFixed(1)} MiB`;
}

async function main() {
  const app = extract(await download());
  fs.rmSync(WEB, { recursive: true, force: true });
  copyApp(app);
  const parts = writeApp();
  writeGlue(parts);
  fs.writeFileSync(path.join(WEB, "DRAWIO_VERSION"), `${DRAWIO.version}\n${DRAWIO.url}\nsha256 ${DRAWIO.sha256}\n`);
  console.log(`web/: draw.io ${DRAWIO.version}, ${summary(WEB)}`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}

module.exports = { splitScript, EXCLUDED };
