/*
 * Keeps the draw.io editor and the IDE's document of the file in step.
 *
 * The editor runs in embed mode (JSON protocol): it says `init` when it is
 * ready, gets the diagram with `load`, and reports every change with
 * `autosave`. Each change becomes one edit of the document, so Undo, the
 * dirty mark and Save are the IDE's. Changes made elsewhere (the text editor,
 * Undo, another window) are loaded back into the editor. Writes go one at a
 * time, the newest change winning; a write that finds the document changed
 * under it (`stale`) gives way to the document.
 *
 * `options`:
 * - `document`: `window.openidea.document` (`get`, `replace`, `onChange`);
 * - `send(message)`: posts a message to the editor;
 * - `parseXml(text)`: the document element of `text`, or throws;
 * - `showError(message | null)`: shows why the file can't be edited, or clears it;
 * - `showNotice(message | null)`: shows that a change could not be written, or clears it;
 * - `exportTimeout`: milliseconds an image file's export may take (default 10 s).
 *
 * Returns `{ receive(message) }`, for the editor's messages, and
 * `loadFailed(message)`, for an error the editor reports while loading.
 */
(function (root) {
  "use strict";

  var diagram = typeof module === "object" && module.exports ? require("./diagram.js") : root.OpenideaDrawioDiagram;

  /** The bridge rejects a write made against an older version with exactly this. */
  function isStale(e) {
    return diagram.messageOf(e) === "stale";
  }

  function createSync(options) {
    var doc = options.document;
    var kind = "xml";
    var version = 0;
    var text = "";
    var readOnly = false;
    // The text does not hold a diagram: the editor shows nothing and writes nothing.
    var invalid = true;
    var started = false;
    var writing = false;
    // The newest change not yet written, and an export being awaited.
    var pending = null;
    var exported = null;
    // The document changed while a write was out: load it once the write is done.
    var reload = false;
    // A `load` was sent and the editor has not answered it yet.
    var loading = false;

    function load() {
      var read = diagram.readDiagram(text, kind, options.parseXml);
      invalid = read.error != null;
      options.showError(invalid ? read.error : null);
      if (invalid) return;
      loading = true;
      options.send({ action: "load", xml: read.xml, autosave: 1, readOnly: readOnly });
    }

    /** The file's text for the editor's current diagram (`xml`, or its SVG for an image). */
    function nextText(xml) {
      if (kind !== "svg") return Promise.resolve(xml);
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          exported = null;
          reject(new Error("the editor did not export the image"));
        }, options.exportTimeout || 10000);
        exported = function (data) {
          clearTimeout(timer);
          resolve(data);
        };
        // `light`: the file looks the same whatever the IDE's theme is.
        options.send({ action: "export", format: "xmlsvg", asText: true, theme: "light" });
      }).then(diagram.svgFromExport);
    }

    function write(xml) {
      // Against the document as it was when the editor made the change: one
      // changed since (onChange) makes the write stale instead of overwriting it.
      var base = version;
      var previous = text;
      return nextText(xml).then(function (next) {
        next = diagram.matchFormat(next, previous);
        if (next === previous) return;
        return doc.replace(base, next).then(function (r) {
          version = r.version;
          text = next;
        });
      });
    }

    function flush() {
      if (writing || pending === null) return Promise.resolve();
      var xml = pending;
      pending = null;
      writing = true;
      return write(xml).then(
        function () {
          writing = false;
          options.showNotice(null);
          if (reload) {
            reload = false;
            pending = null;
            load();
          }
          return flush();
        },
        function (e) {
          writing = false;
          pending = null;
          reload = false;
          if (!isStale(e)) {
            options.showNotice("The change could not be written to the file: " + diagram.messageOf(e));
          }
          // The document wins: the editor shows what the file holds.
          return doc.get().then(function (d) {
            version = d.version;
            text = d.text;
            load();
          });
        },
      );
    }

    doc.onChange(function (state) {
      version = state.version;
      if (state.text === text) return;
      text = state.text;
      if (!started) return;
      if (writing) reload = true;
      else load();
    });

    function receive(message) {
      switch (message && message.event) {
        case "init":
          return doc.get().then(function (d) {
            kind = diagram.kindOf(d.name);
            version = d.version;
            text = d.text;
            readOnly = !!d.readOnly;
            started = true;
            load();
          });
        case "autosave":
        case "save":
          if (invalid || readOnly || typeof message.xml !== "string") return Promise.resolve();
          pending = message.xml;
          return flush();
        case "load":
          loading = false;
          return Promise.resolve();
        case "export":
          if (exported) {
            var done = exported;
            exported = null;
            done(String(message.data));
          }
          return Promise.resolve();
        default:
          return Promise.resolve();
      }
    }

    /**
     * The editor failed to read the diagram it was sent (it reports that as
     * an error, then edits an empty diagram): treat the file as not a diagram,
     * so it is never overwritten.
     */
    function loadFailed(message) {
      if (!loading) return;
      loading = false;
      invalid = true;
      pending = null;
      options.showError(message);
    }

    return { receive: receive, loadFailed: loadFailed };
  }

  var api = { createSync: createSync };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OpenideaDrawioSync = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
