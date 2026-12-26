# Changelog

## 0.2.0

Collect missing files with a separate offline form for each supplier.

- Select one owner’s missing or invalid requirements. The exported HTML includes a bilingual submission page and works without a RowParcel installation.
- Suppliers can send a partial ZIP, replace a file that fails a check and keep their original filenames. Review each return, choose competing versions, and undo the whole edit.
- Saved projects and backups carry a batch identifier. Reopen a 0.1 project in the current app and save it again before sending a form.
- Follow-up messages now keep potentially ambiguous filenames inside the internal report and separate owners whose names differ only in spacing.
- Added a practice photo, a [bilingual walkthrough](docs/requests.md) and a browser test covering the reviewer, supplier and restored project in separate offline sessions.

## 0.1.0

First public release of RowParcel · 齐件.

- Offline HTML with English and Simplified Chinese, a 12-product sample and five rule templates.
- Shared CLI and browser checks for text IDs, aliases, keywords, competing versions, file sizes and image dimensions.
- Manual assignment, undo and redo, ignored files and repeated-content review.
- Project files, full backups, incremental imports and rescan comparisons.
- Four-sheet Excel reports, CSV manifests, owner-specific follow-ups and delivery packages.
- Self-contained CLI, offline browser tests, a synthetic benchmark and contributor documentation.
