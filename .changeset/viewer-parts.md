---
"@balade/viewer": minor
---

A host with its own page header can now leave the viewer's title out. `Walkthrough.Header` is split into parts that render on their own: `Title` (the icon, the title and the pull request number), `PullRequest` (the state badge and the "wants to merge" line), `Stats` (files changed, additions and deletions, the pinned commit and the meta chips) and `Banners` (the stale banner, the save warning, the reset banner, the "all reviewed" banner and the errors that belong to no section). `Header` still renders all four. `Walkthrough.SheetNav`, the section list below 768px, and `Walkthrough.Footer`, the source path line, are new parts too. Every part is also a named export: `WalkthroughRoot`, `WalkthroughHeader`, `WalkthroughTitle`, `WalkthroughPullRequest`, `WalkthroughStats`, `WalkthroughBanners`, `WalkthroughNav`, `WalkthroughSheetNav`, `WalkthroughSections`, `WalkthroughFooter` and `WalkthroughClarifications`.

Every part, `WalkthroughView` and `Diff` take a `className` that is merged into the part's own classes with tailwind-merge, so a host's `px-0` replaces the part's `px-4` instead of competing with it. `WalkthroughView` also takes `classNames: { layout, aside, main }` for the elements of its layout that are not parts. The integration guide explains how a host's Tailwind classes meet the viewer's stylesheet. `@balade/viewer` depends on `tailwind-merge`.

A long section title no longer drops below its icon in a narrow column: the icon stays on the title's first line and the title wraps under itself, with tighter line spacing. The section's dot on the reading rail lines up with the title's first line.
