# Diagrams (.drawio) for OpenIDEA

Opens `.drawio`, `.dio` and `.drawio.svg` files in an [OpenIDEA](https://github.com/l0ng-ai/openidea)
editor tab with the open-source [draw.io](https://github.com/jgraph/drawio) editor (32.7.4),
bundled in the package. It works offline, and diagrams never leave the machine.

![A .drawio file in an OpenIDEA editor tab, light theme](docs/ide-light.png)

- **The file's document.** Every change in the diagram is one edit of the file's document: the
  text editor of the same file follows, Undo there steps back one diagram change at a time, and
  Save, the dirty mark and the close prompt are the IDE's. ⌘S / Ctrl+S saves, as in other
  editors. Changes made elsewhere (the text editor, Undo, Git) are loaded back into the diagram.
- **`.drawio.svg`.** The image is rewritten on every change with the diagram in its `content`
  attribute, as draw.io writes it, so the file stays a valid SVG that also opens in draw.io.
- **Theme.** The editor follows the IDE's light or dark theme.
- **Raw XML.** _Open as Text_ shows the file's XML. A file that is not a diagram (malformed XML,
  an SVG without a diagram in it, a diagram draw.io can't read) is shown as an error and never
  overwritten.
- **New diagram.** _New › Diagram (.drawio)_ creates an empty diagram; an empty file opens as one.
- Line endings (LF or CRLF), the final newline and the XML declaration of a file are kept.

![The same diagram with the IDE's dark theme](docs/ide-dark.png)

![A .drawio.svg file in the editor](docs/ide-svg.png)

![The diagram beside its XML (Open as Text in a split)](docs/ide-split.png)

## Permissions

None. The plugin has no code and asks for no capabilities: the editor is a web page of the
package, which the IDE runs in a sandboxed frame with no network access, and which sees only
the document of the tab it is open in. draw.io is configured not to reach any service either:
no storage clients (Google Drive, OneDrive, GitHub…), plugins, icon search, export server,
logging or service worker.

## Limitations

- draw.io keeps its own undo history inside the tab (⌘Z there undoes the last diagram change,
  which is again one edit of the document). When the file changes elsewhere, the diagram is
  reloaded: draw.io's undo history and view start over.
- Features that need draw.io's servers are not available: PDF export through the export server
  (PDF uses the print dialog), PlantUML rendering, web fonts, icon search, AI generation.
  Links and _Open in new window_ don't open (the frame may not open windows).
- `.drawio.png` and `.vsdx` files are not opened.

## Building

The package's `web/` is built from the draw.io release's own web application (`draw.war` of
[jgraph/drawio v32.7.4](https://github.com/jgraph/drawio/releases/tag/v32.7.4), checked against
its SHA-256 in `scripts/build.js`) and this repository's glue in `src/`. See [NOTICE](NOTICE)
for what the build changes.

```sh
pnpm install
pnpm build                       # downloads draw.war once into build/, writes web/
openidea-plugin check .          # OpenIDEA 0.1.55 or later
pnpm test                        # unit tests (file reading and writing, sync with the document)
pnpm e2e                         # the page in Chromium and WebKit, framed as the IDE frames it
openidea-plugin pack . --key <key> --publisher mansur
```

`pnpm e2e` reads the IDE's frame bridge from an OpenIDEA checkout (`$OPENIDEA_DIR`, default
`../openidea`) and checks loading, writing edits, changes from elsewhere, Save, the theme,
`.drawio.svg` files, broken files, and that the page requests nothing outside its own files.
The screenshots above are of OpenIDEA 0.1.55 built from `main` (ae34054), on macOS.

## License

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE). draw.io is a registered trademark;
this project is not affiliated with, endorsed by or sponsored by draw.io.
