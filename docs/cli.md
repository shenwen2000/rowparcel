# RowParcel CLI

[README](../README.md) · [中文使用说明](../README.zh-CN.md#命令行批处理)

Use Node.js 24 or newer. Download the standalone [rowparcel.mjs](https://github.com/shenwen2000/rowparcel/releases/latest/download/rowparcel.mjs) or run `npm ci --ignore-scripts` and `npm run build` from a source checkout. From source, replace `rowparcel.mjs` in these examples with `dist/rowparcel.mjs`.

## Check a supplier delivery

```sh
node rowparcel.mjs check --list products.xlsx --files received --template catalog --out review-01 --xlsx --pack
```

For a vendor-specific sheet, choose columns by their exact header names. Quote names with spaces.

```sh
node rowparcel.mjs check --list supplier.csv --id "Material Code" --name Description --owner Buyer --aliases "Legacy Codes" --files photos.zip --recipe catalog.rules.json --json
```

## Continue a review

Save a project from the app and attach its source directory again. The original list, rules and manual decisions travel with the project. Run with a new output path to keep the previous result intact.

```sh
node rowparcel.mjs check --project review-01/project.rowparcel.json --files received --out review-02 --copy
node rowparcel.mjs check --project team.rowparcel.zip --json
```

If you pass `--files` with a full backup, the fresh selection replaces the embedded files. Decisions follow the same path and bytes. A file moved to a different path needs a new match. The changes summary compares against the saved check.

## Options

| Input | Meaning |
| --- | --- |
| `init <new-directory>` | Create a reproducible list, rules and five small files |
| `check --list <file>` | Start from the first worksheet, CSV, TSV or a list of IDs |
| `check --project <file>` | Load a saved JSON project or a full backup ZIP |
| `--files <path>` | Recurse into a folder, or expand a regular ZIP. Archives found inside a folder are treated as files |
| `--template <name>` | Use `single` (default), `catalog`, `portraits`, `receipts` or `course` |
| `--recipe <path>` | Use a version 1 rule set exported from the app |
| `--id`, `--name`, `--owner`, `--aliases` | Map an exact header for each role. Otherwise use header detection |
| `--lang en` or `--lang zh` | Choose report language. Custom category names stay unchanged |
| `--strict` | Unmatched files also count as a failed check. Ignored files stay excluded |
| `--json` | Print counts, problems and repeated content groups as JSON |
| `--out <new-directory>` | Write issues.csv, manifest.csv, requests.txt, project.rowparcel.json and summary.json |
| `--pack` | Include ready.zip when there are deliverable files |
| `--copy` | Stream complete files to the ready directory and recheck their bytes. Useful above the ZIP limit |
| `--xlsx` | Add report.xlsx with the checklist, issues, manifest and messages |

Output options require `--out`. The parent directory must exist. Use a new path outside the source directory. Running `check` without `--out` writes nothing.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | All required checks passed |
| 1 | Pending rows, or unmatched files with `--strict`. Complete rows can still be delivered |
| 2 | Bad arguments, invalid configuration, an unreadable file or a failed export. Discard any incomplete output |

Keep reports private. JSON, CSV, XLSX and terminal output can include file paths and people’s names. Do not upload them as unrestricted CI artifacts.

## CI example

```sh
node dist/rowparcel.mjs check --list catalog.csv --files assets --template catalog --strict --json
```

This exits nonzero for missing, invalid, ambiguous or unmatched input. If the CLI itself is unavailable, the shell can return its own error code.
