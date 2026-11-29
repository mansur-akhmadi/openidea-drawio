/*
 * Reading and writing the text of draw.io files, without the editor: what a
 * file holds (a diagram, nothing yet, or something the editor must not
 * overwrite) and the text written back, in the file's own line endings.
 *
 * A classic script (the page loads it with a <script> tag) that is also a
 * CommonJS module for the tests. XML is parsed by the `parseXml` function the
 * caller passes: it returns the document element or throws.
 */
(function (root) {
  "use strict";

  /** Root elements of a draw.io diagram: a file of pages, or one bare page. */
  var DIAGRAM_ROOTS = ["mxfile", "mxGraphModel"];

  /** `svg` for `.drawio.svg` files (the diagram is in the image), else `xml`. */
  function kindOf(name) {
    return /\.svg$/i.test(name || "") ? "svg" : "xml";
  }

  /** The text of an error (or of anything thrown). */
  function messageOf(e) {
    return e && e.message ? e.message : String(e);
  }

  /** `element`, when its name is one of `names`; throws otherwise. */
  function expectRoot(element, names) {
    var name = element.localName || element.nodeName;
    if (names.indexOf(name) < 0) throw new Error("the root element is <" + name + ">, not <" + names[0] + ">");
    return element;
  }

  /** The diagram of a `.drawio.svg` file's `content` attribute, decoded as draw.io writes it. */
  function decodeSvgContent(content) {
    var text = content;
    // Older files keep the diagram base64-encoded, or URI-encoded, or both.
    if (text.charAt(0) !== "<" && text.charAt(0) !== "%") {
      text = unescape(atob(text));
    }
    if (text.charAt(0) === "%") {
      text = decodeURIComponent(text);
    }
    return text;
  }

  function checkDiagram(xml, parseXml) {
    expectRoot(parseXml(xml), DIAGRAM_ROOTS);
  }

  /**
   * What the editor shows for the text of a file of `kind`: `{ xml }` (the
   * diagram, `""` for an empty file: a new diagram), or `{ error }` when the
   * text is not a diagram, which the editor must then not replace.
   */
  function readDiagram(text, kind, parseXml) {
    if (text.trim() === "") return { xml: "" };
    try {
      if (kind !== "svg") {
        checkDiagram(text, parseXml);
        return { xml: text };
      }
      var content = expectRoot(parseXml(text), ["svg"]).getAttribute("content");
      if (!content) {
        throw new Error("the image has no draw.io diagram in it (no `content` attribute)");
      }
      var xml = decodeSvgContent(content);
      checkDiagram(xml, parseXml);
      return { xml: xml };
    } catch (e) {
      return { error: messageOf(e) };
    }
  }

  /** A leading byte order mark and XML declaration, as in `<?xml version="1.0" encoding="UTF-8"?>`. */
  var PROLOG = /^\uFEFF?(<\?xml[^>]*\?>\s*)?/;

  /**
   * `text` as the file `previous` would have it: its byte order mark and XML
   * declaration (draw.io's downloads start with one, its editor's text does
   * not), its line endings (CRLF when it uses them) and its final newline (a
   * new, empty file gets one).
   */
  function matchFormat(text, previous) {
    var crlf = previous.indexOf("\r\n") >= 0;
    var out = text.replace(/\r\n/g, "\n").replace(/\n+$/, "");
    out = previous.match(PROLOG)[0].replace(/\r\n/g, "\n") + out.replace(PROLOG, "");
    if (previous === "" || /\n$/.test(previous)) out += "\n";
    return crlf ? out.replace(/\n/g, "\r\n") : out;
  }

  /** The SVG text of the editor's `xmlsvg` export, which may come as a data URI. */
  function svgFromExport(data) {
    var prefix = "data:image/svg+xml;base64,";
    if (data.indexOf(prefix) === 0) {
      var binary = atob(data.slice(prefix.length));
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }
    if (data.indexOf("data:image/svg+xml,") === 0) {
      return decodeURIComponent(data.slice("data:image/svg+xml,".length));
    }
    return data;
  }

  var api = {
    kindOf: kindOf,
    readDiagram: readDiagram,
    matchFormat: matchFormat,
    svgFromExport: svgFromExport,
    messageOf: messageOf,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OpenideaDrawioDiagram = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
