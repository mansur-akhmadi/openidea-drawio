/*
 * draw.io's settings, read before js/app.min.js (replaces draw.io's
 * js/PreConfig.js). Everything that would reach the network is off: the
 * page runs in the IDE's sandboxed frame, which has none, and the diagram
 * stays on the machine.
 */
window.DRAWIO_PUBLIC_BUILD = true;
// No export server: PDF export uses the print dialog.
window.EXPORT_URL = null;
window.DRAWIO_BASE_URL = null;
window.DRAWIO_VIEWER_URL = null;
window.DRAWIO_LIGHTBOX_URL = null;
window.DRAW_MATH_URL = "math4/es5";
window.DRAWIO_LOG_URL = "";
window.PLANT_URL = null;

(function () {
  var params = {
    // Embed mode, JSON messages: the IDE glue (openidea/main.js) is the host.
    embed: "1",
    proto: "json",
    // Save, dirty mark and close are the IDE's.
    noSaveBtn: "1",
    noExitBtn: "1",
    saveAndExit: "0",
    // No storage clients, no logging, no plugins, no service worker, no realtime.
    // (Not `offline`: it also turns off the importers in js/extensions.min.js.)
    stealth: "1",
    plugins: "0",
    pwa: "0",
    sync: "manual",
    gapi: "0",
    od: "0",
    gh: "0",
    gl: "0",
    tr: "0",
    ms365: "0",
    // Shape libraries in the sidebar.
    libraries: "1",
    spin: "0",
  };
  // The IDE's theme, when it is known this early (openidea/main.js follows it).
  var theme = window.openidea && window.openidea.theme;
  params.dark = theme ? (theme.dark ? "1" : "0") : "auto";
  // The UI language, when draw.io has it.
  var lang = (navigator.language || "en").toLowerCase();
  params.lang = ["zh-tw", "pt-br"].indexOf(lang) >= 0 ? lang : lang.split("-")[0];
  for (var key in params) urlParams[key] = params[key];
})();

window.DRAWIO_CONFIG = {
  // Save (⌘S / Ctrl+S) goes to the IDE: draw.io does not take the keys.
  keyboardShortcuts: [
    { keyCode: "S", control: true },
    { keyCode: "S", control: true, shift: true },
  ],
  enableCustomLibraries: false,
  // An inserted shape is drawn at once: a .drawio.svg is exported right after the change.
  insertAnimations: false,
};
