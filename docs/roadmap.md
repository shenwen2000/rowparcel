# Roadmap

[Project overview](../README.md) · [Contributing](../CONTRIBUTING.md)

The long-term goal is to make repeat handoffs predictable. A reviewer should be able to answer four questions quickly. Which rows are complete? What is missing? What changed since the last delivery? Which exact files went out?

The following priorities are proposals. They are open to changes based on actual batches and contributor feedback. No release dates are implied.

## Available in 0.1

- Offline HTML and a standalone Node CLI using the same typed matching engine.
- Spreadsheet and folder or ZIP inputs, explicit version choices and five template families.
- Local backups, metadata-only projects, rescan differences and repeated-content review.
- Bilingual requests, Excel and CSV reports, delivery ZIPs and streamed folder copies.

## Next priorities

| Priority | Workflow | Acceptance test |
| --- | --- | --- |
| 1 | Create a request sheet for each supplier | A supplier can open their sheet without seeing another owner’s filenames, then return a package that maps back to the original rows |
| 2 | Configurable delivery names | The preview and final archive agree even when two names normalize to the same path or contain reserved characters |
| 3 | Recheck an outgoing package | Starting with a delivery record, identify missing, substituted, extra and renamed files without keeping the original folder |
| 4 | Faster large batches | Keep review and cancellation responsive during a 50,000-file scan. Record file I/O, matching and rendering separately |
| 5 | Multiple worksheets and per-row requirements | Reviewers can select a sheet, skip preamble rows and mark which requirements apply to each product category |

## Longer-term collaboration

- Share review decisions separately from originals. Import a second review as a diff. If both reviewers changed the same assignment, require a human decision.
- Offer a documented adapter interface for other file formats without making a network connection necessary for the built-in workflow.
- Add a community template library where every template includes synthetic inputs, expected output and a small regression test.
- Evaluate a Malay translation with native speakers and practical examples. Keep project names, category labels and file paths intact when switching the UI language.

A proposal earns priority when someone can reproduce the problem with a small, fictional example. Please avoid uploading real customer lists or private assets.
