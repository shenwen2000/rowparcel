# RowParcel · 齐件

[简体中文](README.zh-CN.md) · [Download the offline app](https://github.com/shenwen2000/rowparcel/releases/latest/download/RowParcel.html) · [CLI](docs/cli.md) · [Matching rules](docs/rules.md) · [Roadmap](docs/roadmap.md)

**Check a folder against a spreadsheet and send the complete rows in one ZIP.**

A supplier sends 600 photos, 180 spec sheets and three different versions of the same cover. Which products can go live? Drop the list and files into RowParcel. See each missing, competing or undersized file, choose the right versions and export the products that are ready.

![RowParcel checking a twelve-item homeware catalog and comparing two lamp photos](docs/checklist.png)

## Try it in a minute

1. Save [RowParcel.html](https://github.com/shenwen2000/rowparcel/releases/latest/download/RowParcel.html) and open it in a recent desktop browser. The file includes its scripts, fonts, icons and example data. There is no sign-in or server.
2. In the sample, select **ST-101 → Cover** and keep either lamp. Ready goes from 7 to 8. Use **Undo** to reverse the choice.
3. Select **ST-103 → Spec sheet → Link existing**. Assign `Inbox/Arc kettle.pdf`. Nine products are now ready.
4. Choose **Export → Download ZIP**. The archive contains 27 original files across nine folders. The other rows and all internal reports stay out.

Click **New project** to use your own data. The sample project is disposable. The app does not automatically save a copy of your work.

Prefer everything together? The [portable kit](https://github.com/shenwen2000/rowparcel/releases/latest) includes the app, CLI, bilingual instructions, example lists and ten ready-to-use rule files.

## Collect a missing file without a shared drive

In the untouched sample, open **Follow-ups → Mika**. Expand **Try a reply with a sample photo** and download the practice image. Choose **Create form → Download form** and keep your original tab open.

Open the downloaded form as the supplier. Attach the practice photo to the clock and download the ZIP. Back in RowParcel, select **Import reply ZIP → Add selected**. The photo is filed under ST-105 and the undersized original moves to Ignored. You can undo the whole import.

Each offline form contains one recipient’s selected rows and requirements. Save your project before closing so you can accept replies later. [How to collect files, handle duplicates and resume a batch](docs/requests.md).

## Where it helps

| Built-in template | Example input | What it checks |
| --- | --- | --- |
| Product catalog | `ST-101_cover.jpg`, `ST-101_detail.jpg`, `ST-101_spec.pdf` | One cover at least 800 × 800, one to six details at least 400 × 400, one PDF |
| Class submissions | `0001/report.pdf`, `0001/source.zip` | Each student has a report and source archive |
| Team directory | `N24.png`, `N24.md` | Portrait dimensions and a short bio file |
| Expense records | `R15_receipt.jpg`, `R15_payment.pdf` | Receipts and separate payment evidence |
| One file per ID | `A10.txt` | Exactly one non-empty file per row |

Start with the [catalog CSV](examples/studio.csv) or [student list](examples/course.csv). To collect a single PDF from each student, load [these rules](examples/one-per-id.json). Edit the allowed types, keywords, counts, image dimensions or size limits. Download the rules as JSON and reuse them on the next batch.

### How matching works

- Each row has a unique text ID. `Name`, `Owner` and `Aliases` are optional. Separate aliases with `|`. Multi-column lists need a header. A pasted list of IDs can use one per line.
- The matcher looks for IDs and aliases in file and directory names. `A1` stays separate from `A10`, and `001` from `1`. Keyword rules take precedence over extension-only rules. [More examples](docs/rules.md)
- Multiple candidate rows or requirements prompt review. Manual assignments still undergo validation. Repeated content under different paths is flagged in **Files → Same content** for inspection.
- A row must meet every requirement to be delivered. Files are grouped by ID and renamed in the output only. Review original and final names in **Delivery**.

### Keep, share or recheck

| Output | Contents | Typical recipient |
| --- | --- | --- |
| Delivery ZIP | Only original bytes from complete rows, with organized paths | Recipient of the deliverables |
| Excel report | Four filterable sheets for the checklist, issues, manifest and messages. IDs are text | Internal reviewer |
| Issues and manifest CSVs | Missing items, reasons and source-to-output mapping | Operations team |
| Follow-ups | Messages to copy and individual HTML forms for collecting replacements. You send them yourself | One owner at a time |
| Reply ZIP | Submitted files and a manifest for review and assignment in the original batch | Return to the reviewer |
| Project JSON | List, rules, relative paths, content references, row status and decisions | You, with the source folder |
| Full backup ZIP | Project plus **every** imported file, including ignored and unmatched ones | Private storage |

Reopen a project and attach the same folder. RowParcel reapplies decisions to unchanged paths and contents, then shows which files appeared or disappeared and which rows became ready or fell behind. **Add to this batch** keeps previous files. **Rescan from scratch** treats the new selection as the complete set.

## Run from a terminal

Download [rowparcel.mjs](https://github.com/shenwen2000/rowparcel/releases/latest/download/rowparcel.mjs). The bundled CLI needs Node.js 24 or newer and no separately installed packages.

```sh
node rowparcel.mjs init demo
node rowparcel.mjs check --list demo/roster.csv --files demo/files --recipe demo/rules.json --out review --pack --xlsx
```

The sample intentionally exits with code `1`. Two rows are ready, one is missing and one has competing versions. Check `review/report.xlsx` and `review/ready.zip`. Supply a new output directory on each run. See [CLI usage and exit codes](docs/cli.md).

## Limits and privacy

All matching, inspection and packaging happen on the device. The downloaded HTML contains no analytics and blocks network connections. The app reads source bytes for file identity and packaging. Backups and reports are **unencrypted** and can contain sensitive names and paths. Review what you share.

- Imports support CSV, TSV, plain text and the first XLSX worksheet. Formula cells use stored results. Keep long IDs as text in the original workbook.
- Up to 50,000 source files and one million checklist cells. The table input limit is 16 MiB. Excel export has a 250,000-cell ceiling and additional text limits. Use CSV for larger reports.
- The ZIP input and delivery limit is 256 MiB per archive, including ZIP overhead on delivery. Full backups allow 128 MiB of source data plus project metadata within that limit. Use the CLI with a folder and `--copy` for larger deliveries.
- Image dimensions come from PNG, JPEG, WebP and GIF headers. A header check cannot establish that an entire file opens or that the contents are suitable. Use normal review procedures for untrusted files.

See [data formats and boundaries](docs/rules.md#limits) for details.

## Build and contribute

```sh
npm ci --ignore-scripts
npm run build
npm start
```

Open `dist/RowParcel.html` directly or visit [localhost](http://127.0.0.1:4183) while the server is running. Run `npm run verify` for type checks, unit tests, a fresh build and the offline browser test. [Contributor guide](CONTRIBUTING.md) · [MIT license](LICENSE)
