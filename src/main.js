/*
 * The IDE side of draw.io's embed protocol, inside the editor's own page.
 *
 * draw.io in embed mode talks to its host with postMessage. Here the host is
 * this page: `EditorUi.embedMessageSource` is a MessagePort whose
 * `postMessage` hands draw.io's messages to the sync (openidea/sync.js), and
 * messages to draw.io are dispatched on the window with that port as their
 * source, the only source it then accepts. Nothing goes to the IDE's
 * workbench but what `window.openidea` sends.
 */
(function () {
  "use strict";

  var bridge = window.openidea;
  var errorBox = document.getElementById("openidea-error");
  var noticeBox = document.getElementById("openidea-notice");
  var port = new MessageChannel().port1;
  var ui = null;

  function show(box, text) {
    box.hidden = text == null;
    box.textContent = text || "";
  }

  /** Why the file is not shown as a diagram (it is then never written), or null. */
  function showError(message) {
    show(errorBox, message == null ? null : "This file can't be opened as a diagram: " + message + "\n\nUse Open as Text to edit it.");
  }

  /** A change that could not be written, above the diagram, or null. */
  function showNotice(message) {
    show(noticeBox, message);
  }

  if (!bridge || !bridge.document) {
    showError("the page is not running in an OpenIDEA editor tab.");
    return;
  }

  function parseXml(text) {
    var doc = new DOMParser().parseFromString(text, "text/xml");
    var error = Editor.extractParserError(doc, "malformed XML");
    if (error) throw new Error(error);
    return doc.documentElement;
  }

  var sync = OpenideaDrawioSync.createSync({
    document: bridge.document,
    parseXml: parseXml,
    showError: showError,
    showNotice: showNotice,
    send: function (message) {
      // Asynchronously, as postMessage would.
      setTimeout(function () {
        window.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message), source: port }));
      }, 0);
    },
  });

  port.postMessage = function (data) {
    setTimeout(function () {
      var message;
      try {
        message = typeof data === "string" ? JSON.parse(data) : data;
      } catch (e) {
        return;
      }
      sync.receive(message).catch(function (e) {
        showNotice(OpenideaDrawioDiagram.messageOf(e));
      });
    }, 0);
  };
  EditorUi.prototype.embedMessageSource = port;

  // draw.io reports a diagram it can't read with an error, then edits an empty one.
  var handleError = EditorUi.prototype.handleError;
  EditorUi.prototype.handleError = function (e) {
    sync.loadFailed(OpenideaDrawioDiagram.messageOf(e));
    return handleError.apply(this, arguments);
  };

  function applyTheme(theme) {
    if (!theme) return;
    if (ui) ui.setDarkMode(!!theme.dark);
    else urlParams.dark = theme.dark ? "1" : "0";
  }
  applyTheme(bridge.theme);
  bridge.onThemeChange(applyTheme);

  window.addEventListener("load", function () {
    App.main(function (app) {
      ui = app;
      applyTheme(bridge.theme);
    });
  });
})();
