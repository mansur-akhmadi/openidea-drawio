/*
 * The built page (web/) in a real browser, framed as the IDE frames it (see
 * harness.js): loading, editing, changes from elsewhere, Save, the theme,
 * .drawio.svg files, broken files, and that nothing leaves the page's origin.
 *
 *   node scripts/build.js && node --test e2e/
 *   SHOTS=docs node --test e2e/     # also writes the README's screenshots
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const playwright = require("playwright");
const { start } = require("./harness.js");
const { parseXml, svgFile } = require("../test/xml.js");
const { readDiagram } = require("../src/diagram.js");

const SAMPLE = fs.readFileSync(path.join(__dirname, "sample.drawio"), "utf8");
const ENGINES = (process.env.ENGINES || "chromium,webkit").split(",");
const MOD = process.platform === "darwin" ? "Meta" : "Control";

async function open(browser, server, name, text, { dark = false, readOnly = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const requests = [];
  const problems = [];
  page.on("request", (r) => requests.push(r.url()));
  page.on("response", (r) => r.status() >= 400 && problems.push(`HTTP ${r.status()} ${r.url()}`));
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => /^CSP /.test(m.text()) && problems.push(m.text()));
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP ${e.violatedDirective} ${e.blockedURI}`)),
  );
  await page.goto(`${server.url}/`);
  await page.evaluate(([n, t, d, r]) => host.open(n, t, d, r), [name, text, dark, readOnly]);
  const frame = await (await page.waitForSelector("iframe")).contentFrame();
  await frame.waitForLoadState("load");
  return { page, frame, requests, problems };
}

/** Waits until the editor shows the diagram (or the error). */
async function ready(frame) {
  await frame.waitForFunction(
    () => !document.getElementById("openidea-error").hidden || document.querySelector(".geDiagramContainer svg g g"),
  );
  // The first load's messages settle.
  await frame.waitForTimeout(300);
}

const host = (page) => page.evaluate(() => ({ text: host.doc.text, replaces: host.replaces, keys: host.keys, errors: host.errors }));

/** The ids of a diagram's cells (on its uncompressed pages). */
const cells = (xml) => Array.from(parseXml(xml).getElementsByTagName("mxCell"), (c) => c.getAttribute("id"));

/** Clicks an empty part of the diagram, which gives it the keyboard. */
async function focusCanvas(frame) {
  await frame.locator(".geDiagramContainer").click({ position: { x: 600, y: 560 } });
}

/** The diagram in a `.drawio.svg` file's text, its pages decompressed as draw.io stores them. */
function svgDiagram(text) {
  const read = readDiagram(text, "svg", parseXml);
  assert.equal(read.error, undefined);
  return read.xml.replace(/(<diagram[^>]*>)([^<]+)(<\/diagram>)/g, (_, open, data, close) =>
    open + decodeURIComponent(zlib.inflateRawSync(Buffer.from(data, "base64")).toString("latin1")) + close);
}

/** Adds the General palette's first shape (a rectangle) to the diagram. */
async function addRectangle(frame) {
  await frame.locator(".geSidebarContainer a.geItem").first().click();
}

for (const engine of ENGINES) {
  test(`editor in ${engine}`, async (t) => {
    const server = await start();
    const browser = await playwright[engine].launch({ headless: true });
    t.after(async () => {
      await browser.close();
      await server.close();
    });

    await t.test("opens a diagram, writes each edit to the document, stays on its origin", async () => {
      const { page, frame, requests, problems } = await open(browser, server, "services.drawio", SAMPLE);
      await ready(frame);
      assert.equal(await frame.locator("#openidea-error").isHidden(), true);
      assert.deepEqual((await host(page)).replaces, [], "opening writes nothing");
      const before = cells(SAMPLE).length;

      await addRectangle(frame);
      await page.waitForFunction(() => host.replaces.length > 0);
      const { text, errors } = await host(page);
      assert.deepEqual(errors, []);
      assert.ok(readDiagram(text, "xml", parseXml).xml, "the document holds a diagram");
      assert.equal(cells(text).length, before + 1);
      assert.ok(text.endsWith("\n"));

      // draw.io's own Undo makes another edit of the document, back to the diagram it had.
      await focusCanvas(frame);
      await page.keyboard.press(`${MOD}+z`);
      await page.waitForFunction(() => host.replaces.length > 1);
      assert.equal(cells((await host(page)).text).length, before);

      const foreign = requests.filter((u) => !u.startsWith(server.url));
      assert.deepEqual(foreign, [], "no request leaves the page's origin");
      assert.deepEqual(problems, []);
      await page.close();
    });

    await t.test("using the editor's palettes and menus loads only the page's own files", async () => {
      const { page, frame, requests, problems } = await open(browser, server, "services.drawio", SAMPLE);
      await ready(frame);
      // Every palette of the sidebar (their shapes and images load when opened).
      const expandAll = async () => {
        await frame.evaluate(() =>
          document.querySelectorAll(".geSidebarContainer a.geTitle").forEach((title) => {
            const palette = title.nextElementSibling && title.nextElementSibling.querySelector(".geSidebar");
            if (palette && palette.style.display === "none") title.click();
          }),
        );
        // Palettes draw their shapes when they scroll into view.
        await frame.evaluate(async () => {
          const sidebar = document.querySelector(".geSidebarContainer");
          for (let y = 0; y < sidebar.scrollHeight; y += 400) {
            sidebar.scrollTop = y;
            await new Promise((r) => setTimeout(r, 20));
          }
        });
      };
      await expandAll();
      // More Shapes: every library on, applied.
      await frame.getByText("More Shapes").click();
      await frame.locator(".geDialog input[type=checkbox]").first().waitFor();
      await frame.evaluate(() =>
        document.querySelectorAll(".geDialog input[type=checkbox]").forEach((box) => box.checked || box.click()),
      );
      await frame.locator(".geDialog .geBtn.gePrimaryBtn").click();
      await expandAll();
      // The menus.
      for (const menu of ["File", "Edit", "View", "Arrange", "Extras", "Help"]) {
        await frame.locator(".geMenubar a.geItem", { hasText: menu }).first().click();
        await page.keyboard.press("Escape");
      }
      await frame.waitForTimeout(1000);
      assert.deepEqual(requests.filter((u) => !u.startsWith(server.url)), []);
      assert.deepEqual(problems, []);
      await page.close();
    });

    await t.test("loads changes made elsewhere without writing them back", async () => {
      const { page, frame } = await open(browser, server, "services.drawio", SAMPLE);
      await ready(frame);
      const renamed = SAMPLE.replace('name="Services"', 'name="Renamed elsewhere"');
      await page.evaluate((x) => host.external(x), renamed);
      await frame.waitForFunction(() => document.body.textContent.includes("Renamed elsewhere"));
      await frame.waitForTimeout(500);
      assert.deepEqual((await host(page)).replaces, []);
      await page.close();
    });

    await t.test("leaves Save to the IDE", async () => {
      const { page, frame } = await open(browser, server, "services.drawio", SAMPLE);
      await ready(frame);
      await focusCanvas(frame);
      await page.keyboard.press("Meta+s");
      await page.keyboard.press("Control+s");
      await page.waitForFunction(() => host.keys.filter((k) => k.key === "s").length >= 2);
      const keys = (await host(page)).keys
        .filter((k) => k.key === "s")
        .map((k) => `${k.metaKey ? "Meta+" : ""}${k.ctrlKey ? "Ctrl+" : ""}${k.key}`);
      assert.deepEqual(keys, ["Meta+s", "Ctrl+s"]);
      await page.close();
    });

    await t.test("follows the IDE theme", async () => {
      const { page, frame } = await open(browser, server, "services.drawio", SAMPLE, { dark: true });
      await ready(frame);
      await frame.waitForFunction(() => Editor.isDarkMode());
      await page.evaluate(() => host.setTheme(false));
      await frame.waitForFunction(() => !Editor.isDarkMode());
      await page.evaluate(() => host.setTheme(true));
      await frame.waitForFunction(() => Editor.isDarkMode());
      assert.deepEqual((await host(page)).replaces, [], "the theme is not written to the file");
      await page.close();
    });

    await t.test(".drawio.svg: edits are written as an SVG with the diagram in it", async () => {
      const { page, frame } = await open(browser, server, "services.drawio.svg", "");
      await ready(frame);
      await addRectangle(frame);
      await page.waitForFunction(() => host.replaces.length > 0);
      const { text } = await host(page);
      const svg = parseXml(text);
      assert.equal(svg.nodeName, "svg");
      assert.ok(svg.getElementsByTagName("rect").length + svg.getElementsByTagName("path").length > 0, "the image draws the shape");
      assert.equal(cells(svgDiagram(text)).length, 3);

      // Reopened, it is the same diagram, and opening writes nothing.
      const again = await open(browser, server, "services.drawio.svg", text);
      await ready(again.frame);
      assert.equal(await again.frame.locator("#openidea-error").isHidden(), true);
      assert.equal(await again.frame.evaluate(() => document.querySelectorAll(".geDiagramContainer svg g g [pointer-events]").length > 0), true);
      assert.deepEqual((await host(again.page)).replaces, []);
      await again.page.close();
      await page.close();
    });

    await t.test(".drawio.svg: every page stays in the file", async () => {
      const file = `${svgFile(SAMPLE)}\r\n`;
      const { page, frame } = await open(browser, server, "services.drawio.svg", file);
      await ready(frame);
      assert.deepEqual((await host(page)).replaces, [], "opening writes nothing");
      await addRectangle(frame);
      await page.waitForFunction(() => host.replaces.length > 0);
      const { text } = await host(page);
      assert.ok(text.endsWith("</svg>\r\n"), "CRLF and the final newline are kept");
      const pages = parseXml(svgDiagram(text)).getElementsByTagName("diagram");
      assert.deepEqual(Array.from(pages, (p) => p.getAttribute("name")), ["Services", "Notes"]);
      await page.close();
    });

    await t.test("a broken file shows why and is never written", async () => {
      const broken = SAMPLE.slice(0, SAMPLE.length / 2);
      const { page, frame } = await open(browser, server, "services.drawio", broken);
      await ready(frame);
      assert.match(await frame.locator("#openidea-error").textContent(), /can't be opened as a diagram.*Open as Text/s);
      await page.waitForTimeout(500);
      assert.equal((await host(page)).text, broken);
      // Fixed in the text editor: the diagram shows.
      await page.evaluate((x) => host.external(x), SAMPLE);
      await frame.waitForFunction(() => document.getElementById("openidea-error").hidden);
      await page.close();
    });

    await t.test("a diagram draw.io can't read is shown as an error and never written", async () => {
      const corrupt = '<mxfile><diagram id="a" name="Page-1">!!not deflate data!!</diagram></mxfile>\n';
      const { page, frame } = await open(browser, server, "services.drawio", corrupt);
      await frame.waitForFunction(() => !document.getElementById("openidea-error").hidden);
      await frame.locator(".geSidebarContainer a.geItem").first().click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(500);
      assert.equal((await host(page)).text, corrupt);
      assert.deepEqual((await host(page)).replaces, []);
      await page.close();
    });

    await t.test("a read-only document is shown, not written", async () => {
      const { page, frame } = await open(browser, server, "services.drawio", SAMPLE, { readOnly: true });
      await ready(frame);
      const { replaces, errors } = await host(page);
      assert.deepEqual(replaces, []);
      assert.deepEqual(errors, []);
      await page.close();
    });

    if (process.env.SHOTS && engine === "chromium") {
      await t.test("screenshots", async () => {
        fs.mkdirSync(process.env.SHOTS, { recursive: true });
        for (const dark of [false, true]) {
          const { page, frame } = await open(browser, server, "services.drawio", SAMPLE, { dark });
          await ready(frame);
          await frame.waitForTimeout(500);
          await page.screenshot({ path: path.join(process.env.SHOTS, dark ? "editor-dark.png" : "editor-light.png") });
          await page.close();
        }
      });
    }
  });
}
