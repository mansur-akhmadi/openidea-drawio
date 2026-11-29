/*
 * The globals draw.io's js/bootstrap.js defines for the scripts after it, in
 * place of that file: it reads the page's URL, redirects on draw.io's own
 * hosts and loads js/app.min.js itself, which this page does not have (the
 * build splits it, see scripts/build.js). The parameters are set in
 * js/PreConfig.js instead of the URL.
 *
 * Adapted from draw.io's js/bootstrap.js (Apache-2.0, JGraph Holdings Ltd).
 */
var urlParams = {};
var mxIsElectron = false;
// The page runs in a sandboxed frame without storage.
var isLocalStorage = false;
var t0 = new Date();

/** Adds a script to the page (draw.io loads its optional parts this way). */
function mxscript(src, onLoad, id, dataAppKey, noWrite, onError) {
  var s = document.createElement("script");
  s.setAttribute("type", "text/javascript");
  s.setAttribute("defer", "true");
  s.setAttribute("src", src);
  if (id != null) s.setAttribute("id", id);
  if (dataAppKey != null) s.setAttribute("data-app-key", dataAppKey);
  if (onLoad != null) s.onload = onLoad;
  if (onError != null) {
    s.onerror = function (e) {
      onError("Failed to load " + src, e);
    };
  }
  document.head.appendChild(s);
}

/** Adds a script to the page without waiting for it. */
function mxinclude(src) {
  var s = document.createElement("script");
  s.type = "text/javascript";
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

/** Adds a meta tag to the page. */
function mxmeta(name, content, httpEquiv) {
  var s = document.createElement("meta");
  if (name != null) s.setAttribute("name", name);
  s.setAttribute("content", content);
  if (httpEquiv != null) s.setAttribute("http-equiv", httpEquiv);
  document.head.appendChild(s);
}
