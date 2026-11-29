// Helpers of the tests. `parseXml`: the document element, or a throw on malformed XML (as the page's DOMParser one).
const { DOMParser } = require("@xmldom/xmldom");

function parseXml(text) {
  const doc = new DOMParser({
    onError(level, message) {
      if (level !== "warning") throw new Error(message);
    },
  }).parseFromString(text, "text/xml");
  if (!doc.documentElement) throw new Error("no root element");
  return doc.documentElement;
}

/** A `.drawio.svg` file with `xml` in its `content` attribute, escaped as draw.io writes it. */
function svgFile(xml) {
  const attr = xml
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "&#xa;");
  return `<svg xmlns="http://www.w3.org/2000/svg" content="${attr}"><g/></svg>`;
}

module.exports = { parseXml, svgFile };
