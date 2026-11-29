const test = require("node:test");
const assert = require("node:assert/strict");
const { kindOf, readDiagram, matchFormat, svgFromExport } = require(process.env.DIAGRAM_MODULE || "../src/diagram.js");
const { parseXml, svgFile } = require("./xml.js");

const PAGE = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>';
const FILE = `<mxfile><diagram id="a" name="Page-1">${PAGE}</diagram></mxfile>`;
const TWO_PAGES = `<mxfile><diagram id="a" name="One">${PAGE}</diagram><diagram id="b" name="Two">${PAGE}</diagram></mxfile>`;

const svgWith = (content) => `<?xml version="1.0" encoding="UTF-8"?>\n${svgFile(content)}\n`;

test("kindOf: .drawio.svg is an image, the rest is XML", () => {
  assert.equal(kindOf("arch.drawio.svg"), "svg");
  assert.equal(kindOf("ARCH.DRAWIO.SVG"), "svg");
  assert.equal(kindOf("arch.drawio"), "xml");
  assert.equal(kindOf("arch.dio"), "xml");
  assert.equal(kindOf(undefined), "xml");
});

test("readDiagram: an empty or blank file is a new diagram", () => {
  assert.deepEqual(readDiagram("", "xml", parseXml), { xml: "" });
  assert.deepEqual(readDiagram(" \r\n\t", "xml", parseXml), { xml: "" });
  assert.deepEqual(readDiagram("", "svg", parseXml), { xml: "" });
});

test("readDiagram: a file of pages, a bare page and several pages load as they are", () => {
  assert.deepEqual(readDiagram(FILE, "xml", parseXml), { xml: FILE });
  assert.deepEqual(readDiagram(PAGE, "xml", parseXml), { xml: PAGE });
  assert.deepEqual(readDiagram(TWO_PAGES, "xml", parseXml), { xml: TWO_PAGES });
  const crlf = FILE.replace(/></g, ">\r\n<") + "\r\n";
  assert.deepEqual(readDiagram(crlf, "xml", parseXml), { xml: crlf });
});

test("readDiagram: malformed XML is an error, not an empty diagram", () => {
  const r = readDiagram("<mxfile><diagram>", "xml", parseXml);
  assert.ok(r.error, JSON.stringify(r));
  assert.equal(r.xml, undefined);
  assert.ok(readDiagram("not xml at all", "xml", parseXml).error);
});

test("readDiagram: well-formed XML of another kind is an error", () => {
  assert.match(readDiagram("<html><body/></html>", "xml", parseXml).error, /<html>/);
  assert.match(readDiagram(svgWith(FILE), "xml", parseXml).error, /<svg>/);
});

test("readDiagram: an SVG's embedded diagram, entity-decoded", () => {
  const withText = FILE.replace('name="Page-1"', 'name="A &amp; &quot;B&quot; &lt;c&gt;"');
  assert.deepEqual(readDiagram(svgWith(withText), "svg", parseXml), { xml: withText });
});

test("readDiagram: an SVG's base64 and URI-encoded diagram (older files)", () => {
  const uri = encodeURIComponent(FILE);
  assert.deepEqual(readDiagram(svgWith(uri), "svg", parseXml), { xml: FILE });
  assert.deepEqual(readDiagram(svgWith(Buffer.from(FILE).toString("base64")), "svg", parseXml), { xml: FILE });
  assert.deepEqual(readDiagram(svgWith(Buffer.from(uri).toString("base64")), "svg", parseXml), { xml: FILE });
});

test("readDiagram: an SVG without a diagram, or with a broken one, is an error", () => {
  assert.match(readDiagram('<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>', "svg", parseXml).error, /content/);
  assert.ok(readDiagram(svgWith("<mxfile><diagram>"), "svg", parseXml).error);
  assert.ok(readDiagram(svgWith("<html/>"), "svg", parseXml).error);
  assert.ok(readDiagram("<svg", "svg", parseXml).error);
  assert.match(readDiagram(FILE, "svg", parseXml).error, /<mxfile>/);
  assert.ok(readDiagram(svgWith("!!not base64!!"), "svg", parseXml).error);
});

test("readDiagram: a large file", () => {
  const cells = [];
  for (let i = 2; i < 20000; i++) cells.push(`<mxCell id="${i}" value="cell ${i}" vertex="1" parent="1"/>`);
  const big = FILE.replace('<mxCell id="1" parent="0"/>', `<mxCell id="1" parent="0"/>${cells.join("\n")}`);
  assert.ok(big.length > 1_000_000);
  assert.deepEqual(readDiagram(big, "xml", parseXml), { xml: big });
  assert.deepEqual(readDiagram(svgWith(big), "svg", parseXml), { xml: big });
});

test("matchFormat: keeps LF files LF and adds the final newline they had", () => {
  assert.equal(matchFormat("<a>\n  <b/>\n</a>", "<x/>\n"), "<a>\n  <b/>\n</a>\n");
  assert.equal(matchFormat("<a>\n  <b/>\n</a>", "<x/>"), "<a>\n  <b/>\n</a>");
  assert.equal(matchFormat("<a/>\n\n", "<x/>"), "<a/>");
});

test("matchFormat: CRLF files stay CRLF, without doubling CRs", () => {
  assert.equal(matchFormat("<a>\n<b/>\n</a>", "<x>\r\n</x>\r\n"), "<a>\r\n<b/>\r\n</a>\r\n");
  assert.equal(matchFormat("<a>\r\n<b/>\r\n</a>", "<x>\r\n</x>"), "<a>\r\n<b/>\r\n</a>");
});

test("matchFormat: keeps the file's XML declaration and byte order mark", () => {
  const decl = '<?xml version="1.0" encoding="UTF-8"?>';
  assert.equal(matchFormat("<mxfile/>", `${decl}\r\n<mxfile></mxfile>\r\n`), `${decl}\r\n<mxfile/>\r\n`);
  assert.equal(matchFormat(`${decl}\n<mxfile/>`, `${decl}\n<x/>\n`), `${decl}\n<mxfile/>\n`);
  assert.equal(matchFormat(`${decl}\n<svg/>`, "<svg/>\n"), "<svg/>\n");
  assert.equal(matchFormat("<a/>", "\uFEFF<x/>"), "\uFEFF<a/>");
});

test("matchFormat: a new, empty file gets a final newline", () => {
  assert.equal(matchFormat("<mxfile/>", ""), "<mxfile/>\n");
});

test("svgFromExport: text, base64 data URI (UTF-8) and URI-encoded data URI", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Größe → 尺寸</text></svg>';
  assert.equal(svgFromExport(svg), svg);
  assert.equal(svgFromExport("data:image/svg+xml;base64," + Buffer.from(svg).toString("base64")), svg);
  assert.equal(svgFromExport("data:image/svg+xml," + encodeURIComponent(svg)), svg);
});

test("round trip: a .drawio.svg written from the export reads back as the same diagram", () => {
  const edited = TWO_PAGES.replace('name="Two"', 'name="Zwei &amp; drei"');
  const exported = svgWith(edited).replace(/\n/g, "\r\n");
  const written = matchFormat(svgFromExport(exported), "<svg/>\n");
  assert.equal(written.includes("\r"), false);
  assert.deepEqual(readDiagram(written, "svg", parseXml), { xml: edited });
});
