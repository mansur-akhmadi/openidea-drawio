const test = require("node:test");
const assert = require("node:assert/strict");
const { createSync } = require(process.env.SYNC_MODULE || "../src/sync.js");
const { parseXml, svgFile } = require("./xml.js");

const FILE = '<mxfile><diagram id="a" name="Page-1"><mxGraphModel><root><mxCell id="0"/></root></mxGraphModel></diagram></mxfile>\n';
const EDITED = FILE.replace("Page-1", "Edited");

/** The IDE's document as the frame bridge shows it: versions, `stale`, no echo of the frame's own edits. */
function fakeDocument(text, name = "a.drawio", readOnly = false) {
  const listeners = [];
  const d = {
    text,
    version: 1,
    replaces: [],
    gate: null,
    get: async () => ({ version: d.version, text: d.text, readOnly, name }),
    onChange: (fn) => listeners.push(fn),
    replace: async (version, next) => {
      if (d.gate) await d.gate;
      if (version !== d.version) throw new Error("stale");
      d.replaces.push(next);
      d.text = next;
      d.version++;
      return { version: d.version };
    },
    /** A change made elsewhere: the text editor, Undo. */
    external(next) {
      d.text = next;
      d.version++;
      for (const l of listeners) l({ version: d.version, text: next });
    },
  };
  return d;
}

function setup(doc, extra = {}) {
  const sent = [];
  const errors = [];
  const notices = [];
  const sync = createSync({
    document: doc,
    send: (m) => sent.push(m),
    parseXml,
    showError: (e) => errors.push(e),
    showNotice: (n) => notices.push(n),
    ...extra,
  });
  return { sync, sent, errors, notices, loads: () => sent.filter((m) => m.action === "load") };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("init loads the document with autosave", async () => {
  const doc = fakeDocument(FILE);
  const { sync, loads, errors } = setup(doc);
  await sync.receive({ event: "init" });
  assert.deepEqual(loads(), [{ action: "load", xml: FILE, autosave: 1, readOnly: false }]);
  assert.deepEqual(errors, [null]);
});

test("an autosave becomes one edit of the document", async () => {
  const doc = fakeDocument(FILE);
  const { sync } = setup(doc);
  await sync.receive({ event: "init" });
  await sync.receive({ event: "autosave", xml: EDITED.trimEnd() });
  assert.deepEqual(doc.replaces, [EDITED]);
});

test("an autosave that changes nothing writes nothing", async () => {
  const doc = fakeDocument(FILE);
  const { sync } = setup(doc);
  await sync.receive({ event: "init" });
  await sync.receive({ event: "autosave", xml: FILE.trimEnd() });
  assert.deepEqual(doc.replaces, []);
});

test("the frame's own edits are not loaded back (no loop)", async () => {
  const doc = fakeDocument(FILE);
  const { sync, loads } = setup(doc);
  await sync.receive({ event: "init" });
  await sync.receive({ event: "autosave", xml: EDITED });
  // The workbench echoes nothing for the frame's edits; a stray notification with the same text is ignored too.
  doc.external(doc.text);
  assert.equal(loads().length, 1);
});

test("changes made elsewhere are loaded into the editor", async () => {
  const doc = fakeDocument(FILE);
  const { sync, loads } = setup(doc);
  await sync.receive({ event: "init" });
  doc.external(EDITED);
  assert.equal(loads().length, 2);
  assert.equal(loads()[1].xml, EDITED);
  // And the next write is made against the new version.
  await sync.receive({ event: "autosave", xml: FILE });
  assert.deepEqual(doc.replaces, [FILE]);
});

test("autosaves while a write is out coalesce: the newest wins, in order", async () => {
  const doc = fakeDocument(FILE);
  const { sync } = setup(doc);
  await sync.receive({ event: "init" });
  let open;
  doc.gate = new Promise((r) => (open = r));
  const first = sync.receive({ event: "autosave", xml: "<mxfile>1</mxfile>" });
  sync.receive({ event: "autosave", xml: "<mxfile>2</mxfile>" });
  sync.receive({ event: "autosave", xml: "<mxfile>3</mxfile>" });
  doc.gate = null;
  open();
  await first;
  await tick();
  assert.deepEqual(doc.replaces, ["<mxfile>1</mxfile>\n", "<mxfile>3</mxfile>\n"]);
});

test("a write that went stale gives way to the document", async () => {
  const doc = fakeDocument(FILE);
  const { sync, loads } = setup(doc);
  await sync.receive({ event: "init" });
  let open;
  doc.gate = new Promise((r) => (open = r));
  const write = sync.receive({ event: "autosave", xml: EDITED });
  doc.external("<mxfile>from elsewhere</mxfile>\n");
  doc.gate = null;
  open();
  await write;
  await tick();
  assert.equal(doc.text, "<mxfile>from elsewhere</mxfile>\n");
  assert.equal(loads().at(-1).xml, "<mxfile>from elsewhere</mxfile>\n");
  assert.deepEqual(doc.replaces, []);
});

test("broken XML is shown as an error and never overwritten", async () => {
  const doc = fakeDocument("<mxfile><diagram>");
  const { sync, loads, errors } = setup(doc);
  await sync.receive({ event: "init" });
  assert.equal(loads().length, 0);
  assert.ok(errors.at(-1));
  await sync.receive({ event: "autosave", xml: FILE });
  assert.deepEqual(doc.replaces, []);
  // Fixed in the text editor: the diagram loads.
  doc.external(FILE);
  assert.equal(loads().length, 1);
  assert.equal(errors.at(-1), null);
});

test("an empty file loads as a new diagram and gets the first change", async () => {
  const doc = fakeDocument("");
  const { sync, loads } = setup(doc);
  await sync.receive({ event: "init" });
  assert.equal(loads()[0].xml, "");
  await sync.receive({ event: "autosave", xml: FILE.trimEnd() });
  assert.deepEqual(doc.replaces, [FILE]);
});

test("a read-only document loads read-only and is never written", async () => {
  const doc = fakeDocument(FILE, "a.drawio", true);
  const { sync, loads } = setup(doc);
  await sync.receive({ event: "init" });
  assert.equal(loads()[0].readOnly, true);
  await sync.receive({ event: "autosave", xml: EDITED });
  assert.deepEqual(doc.replaces, []);
});

test("CRLF files are written back with CRLF", async () => {
  const crlf = FILE.replace(/></g, ">\r\n<").replace(/\n$/, "\r\n");
  const doc = fakeDocument(crlf);
  const { sync } = setup(doc);
  await sync.receive({ event: "init" });
  await sync.receive({ event: "autosave", xml: "<mxfile>\n  <diagram/>\n</mxfile>" });
  assert.deepEqual(doc.replaces, ["<mxfile>\r\n  <diagram/>\r\n</mxfile>\r\n"]);
});

test(".drawio.svg: loads the embedded diagram, writes the SVG export", async () => {
  const svg = (xml) => svgFile(xml.trimEnd());
  const doc = fakeDocument(svg(FILE) + "\n", "arch.drawio.svg");
  const { sync, sent, loads } = setup(doc);
  await sync.receive({ event: "init" });
  assert.equal(loads()[0].xml, FILE.trimEnd());
  const write = sync.receive({ event: "autosave", xml: EDITED });
  await tick();
  const exportRequest = sent.at(-1);
  assert.equal(exportRequest.action, "export");
  assert.equal(exportRequest.format, "xmlsvg");
  await sync.receive({ event: "export", data: svg(EDITED) });
  await write;
  assert.deepEqual(doc.replaces, [svg(EDITED) + "\n"]);
  assert.deepEqual(loads().length, 1);
});

test("a write that fails otherwise is reported, and the document is loaded again", async () => {
  const doc = fakeDocument(FILE);
  const replace = doc.replace;
  doc.replace = async () => {
    throw new Error("the document is read-only");
  };
  const { sync, errors, notices, loads } = setup(doc);
  await sync.receive({ event: "init" });
  await sync.receive({ event: "autosave", xml: EDITED });
  assert.match(notices.at(-1), /could not be written.*read-only/);
  assert.equal(errors.at(-1), null, "the diagram stays usable");
  assert.equal(loads().length, 2);
  // The next change that is written clears the notice.
  doc.replace = replace;
  await sync.receive({ event: "autosave", xml: EDITED });
  assert.deepEqual(doc.replaces, [EDITED]);
  assert.equal(notices.at(-1), null);
});

test("a change made elsewhere during a write that fails is not lost", async () => {
  const doc = fakeDocument(FILE);
  let open;
  const gate = new Promise((r) => (open = r));
  doc.replace = async () => {
    await gate;
    throw new Error("the edit is too large");
  };
  const { sync, loads } = setup(doc);
  await sync.receive({ event: "init" });
  const write = sync.receive({ event: "autosave", xml: EDITED });
  doc.external("<mxfile>from elsewhere</mxfile>\n");
  open();
  await write;
  await tick();
  assert.equal(loads().at(-1).xml, "<mxfile>from elsewhere</mxfile>\n");
});

test("a diagram the editor fails to load is never overwritten", async () => {
  const doc = fakeDocument('<mxfile><diagram id="a">!!corrupt!!</diagram></mxfile>\n');
  const { sync, errors } = setup(doc);
  await sync.receive({ event: "init" });
  sync.loadFailed("Invalid data");
  // draw.io answers the load and goes on with an empty diagram.
  await sync.receive({ event: "load" });
  await sync.receive({ event: "autosave", xml: FILE });
  assert.deepEqual(doc.replaces, []);
  assert.equal(errors.at(-1), "Invalid data");
});

test("errors after the editor has loaded the diagram don't stop it", async () => {
  const doc = fakeDocument(FILE);
  const { sync, errors } = setup(doc);
  await sync.receive({ event: "init" });
  await sync.receive({ event: "load" });
  sync.loadFailed("a later error");
  await sync.receive({ event: "autosave", xml: EDITED });
  assert.deepEqual(doc.replaces, [EDITED]);
  assert.deepEqual(errors, [null]);
});

test(".drawio.svg: an export that never comes is reported, and writes go on", async () => {
  const doc = fakeDocument("", "arch.drawio.svg");
  const { sync, sent, notices } = setup(doc, { exportTimeout: 20 });
  await sync.receive({ event: "init" });
  await sync.receive({ event: "autosave", xml: EDITED });
  assert.match(notices.at(-1), /did not export/);
  const write = sync.receive({ event: "autosave", xml: EDITED });
  await tick();
  assert.equal(sent.at(-1).action, "export");
  await sync.receive({ event: "export", data: svgFile(EDITED) });
  await write;
  assert.equal(doc.replaces.length, 1);
});

test("messages the editor sends before init, or unknown ones, are ignored", async () => {
  const doc = fakeDocument(FILE);
  const { sync, sent } = setup(doc);
  await sync.receive({ event: "autosave", xml: EDITED });
  await sync.receive({ event: "zoom" });
  await sync.receive(null);
  doc.external(EDITED);
  assert.deepEqual(doc.replaces, []);
  assert.deepEqual(sent, []);
});
