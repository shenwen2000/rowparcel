# How RowParcel decides what belongs together

[README](../README.md) · [CLI](cli.md)

## From a list to a matrix

Each list entry has a unique text ID. `Name` is for display, `Owner` groups follow-ups, and `Aliases` contains alternate identifiers separated by `|`. Each rule defines one column. For a reusable rule set, edit **Rules** and save the JSON.

```json
{
  "version": 1,
  "name": "Catalog covers",
  "rules": [
    {
      "id": "hero",
      "name": "Cover",
      "keywords": ["cover", "front", "主图"],
      "extensions": ["jpg", "jpeg", "png", "webp"],
      "min": 1,
      "max": 1,
      "minWidth": 800,
      "minHeight": 800,
      "maxBytes": 5242880
    }
  ]
}
```

Rule IDs are stable references for manual choices. Rule names appear in the UI and output filenames. At least one rule is required. A minimum of zero makes a category optional. A nonempty file assigned to an optional category still has to pass its checks. Set `extensions` to an empty array to accept any suffix. Omit unused pixel and byte limits.

## Matching order

1. Use relative folder components and filename stems. Normalize text to Unicode NFKC and lowercase for comparison. Keep original strings in the list.
2. Look for literal IDs and aliases. Letters and digits stay together. Separators inside a code matter. Chinese, Japanese and Korean text can touch a code. Names surrounded by other East Asian characters require a separator or an adjacent configured keyword.
3. Match rule keywords in the same path. If any keyword matches, only the named rules apply. Otherwise test rules with empty keyword lists by extension. When there is exactly one such rule, it also catches incorrect types so they can be flagged.
4. A single row and a single rule assign the file. No target leaves it unmatched. Multiple targets mark all affected cells for review. An explicit manual assignment takes priority. Ignored files stay outside the delivery.
5. Validate every assigned file. Empty input fails. Extensions, known signatures, pixel bounds and byte limits are applied independently of how the match was chosen.

| Example | Expected result |
| --- | --- |
| IDs `A1` and `A10`, file `A10_front.jpg` | A10 only |
| ID `001`, file `1_cover.jpg` | Unmatched |
| ID `AB-12`, file `AB_12_cover.jpg` | Unmatched |
| ID `AB-12`, file `AB-12/主图.jpg` | Cover |
| IDs `张三` and `张三丰`, file `张三丰主图.jpg` | 张三丰 only |
| Two `A1_cover` files in different folders, maximum one | Review both versions |
| A JPEG renamed to `A1_cover.png` | Invalid signature |
| `A1_front.pdf`, rule accepts JPEG or PNG | Invalid extension, even if another column accepts PDF |

The browser strips the single selected root folder. Keep identifiers in paths below that root. ZIP entries retain their internal directory structure. There is no fuzzy guessing or automatic “latest version wins”.

## Status and delivery

The row displays its highest-priority state. Review comes first, followed by invalid, missing and ready. A row counted as review may also need a missing file. The issue report lists all affected categories.

A ready row contributes original bytes to paths such as `A10/A10_Cover_01.jpg`. Components are cleaned for common filesystem constraints. Case-insensitive collisions receive a suffix. The order is based on the roster, rules, original paths and file IDs. Review the manifest for exact names. A row with no files and only optional requirements contributes no entries.

Two files under different paths may have identical content. **Files → Same content** groups these together. This is advisory. For instance, multiple models can share the same manual. Ignored and empty files are excluded from this view.

## Limits

| Area | Boundaries |
| --- | --- |
| Lists | 16 MiB, 100,000 data rows, 512 columns, 1,000,000 data cells. Multi-column imports use the first nonempty row as a header. A single unrecognized value in the first row is an ID |
| Text formats | UTF-8 or BOM-marked UTF-16. Commas, tabs and semicolons supported. Keep long IDs as text |
| XLSX input | First worksheet, stored formula values, shared and inline strings. Simple all-zero number masks preserve padding. Other custom formats use underlying values. Numeric integers beyond 15 digits are rejected. No legacy XLS. At most 2,048 ZIP entries, 32 MiB per part, 64 MiB expanded |
| Matching | 50,000 source files, 128 rules, 1,000,000 matrix cells, 1,000,000 candidate links and 1,000,000 index nodes. Split larger batches |
| File inspection | The first 4 MiB are inspected for known headers. Pixel dimensions refer to stored pixels, before EXIF rotation. Preview is limited to 36 megapixels. The entire file is read to identify its contents |
| ZIP | UTF-8 names, one volume, STORE or DEFLATE. No encrypted, ZIP64, symlink, duplicate or unsafe paths. Input is limited to 256 MiB before and after expansion. The delivery ZIP uses STORE and must fit 256 MiB including headers |
| Projects | Up to 16 MiB of JSON metadata. A full backup is limited to 128 MiB combined file bytes and metadata. Backups are unencrypted |
| XLSX output | At most 250,000 cells, with earlier size checks for very large worksheets and a 32,767-character limit per text cell. Use CSV and message files for larger reports |

Hidden paths, temporary Office files, common OS housekeeping files and macOS ZIP metadata are skipped. The CLI skips symlinks. Browser file pickers may expose a different set of files than a shell. Memory use depends on the input. The numerical limits do not guarantee that every device can process a batch of that size.
