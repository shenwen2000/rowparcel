# Contributing to RowParcel

Start from a small, fictional batch that shows what you want to change. Matching and delivery changes should include a failing case and a regression test. Please keep customer data, real file paths and private backups out of examples, screenshots, issues and CI logs.

## Local development

Use Node.js 24 or newer, npm and a current Chrome or Chromium installation.

```sh
npm ci --ignore-scripts
npm run dev
```

Open [the local app](http://127.0.0.1:4183), edit a file under `src` and reload the page after the rebuild. The local server only serves the built HTML. To change its port, run `npm run dev -- --port 5080`.

```sh
npm run check
npm test
npm run build
npm run test:ui
npm run bench
```

`npm run verify` runs the first four commands. The UI tests launch a temporary headless browser against the actual downloaded-file format with networking disabled. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to an installed browser executable when auto-detection fails. Alternatively run `npx --no-install playwright install chromium` once. Run `npm run format` before submitting changes.

Use `node scripts/preview.mjs` after a build to inspect the responsive layout. Screenshots and temporary test outputs go in the ignored `.local` directory. Only use the synthetic sample for published screenshots.

## Prepare a release

Run `npm run verify` from a clean checkout and then `node scripts/package.mjs`. To build and package in one command, use `npm run package`. The packaging script includes an explicit list of files, adds the five templates in both languages, reads the archive back and compares every entry. The four release assets are the HTML, CLI, portable ZIP and SHA256SUMS under `dist`.

## Code map

| Location | Responsibility |
| --- | --- |
| `src/model.ts` | Shared entry, requirement, match and audit types |
| `src/engine/` | Input validation, token matching, ambiguity, cell and row status |
| `src/io/table.ts`, `xlsx.ts`, `zip.ts` | Bounded text, workbook and archive reading |
| `src/io/files.ts`, `inspect.ts` | Source blobs, file identity, known signatures and image dimensions |
| `src/project.ts` | Decisions, snapshots, backups, repeated content and rechecks |
| `src/io/delivery.ts`, `reports.ts`, `workbook.ts` | Path planning, ZIP, CSV, messages and Excel reports |
| `src/templates.ts` | Shared rule presets and labels |
| `src/app/` | Browser interface and original catalog illustrations |
| `src/cli/` | Arguments, filesystem traversal, output files and exit codes |

## Design constraints

- A file can belong to at most one cell. Never pick a winner silently when there are multiple candidates.
- A manual assignment must still pass validation. Delivery contains complete rows only.
- The browser and CLI must agree on the same input. Keep the matcher independent of filesystem APIs and file bytes.
- Do not introduce telemetry, external assets or background uploads. Keep source files read-only. Treat list fields and file paths as untrusted data.
- Add user-facing labels in English and Simplified Chinese. Keep imported labels and project content as supplied.
- For a project format change, increment the version and include migration or clear rejection tests.

## Licensing

The project is under the [MIT license](LICENSE). Distributed builds include third-party notices. The saxes package omits its license file from the npm tarball, so the build uses the [upstream v6.0.0 license](https://github.com/lddubeau/saxes/blob/v6.0.0/LICENSE) kept in `scripts/licenses/saxes.txt`.
