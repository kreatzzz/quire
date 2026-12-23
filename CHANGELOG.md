# Changelog

Notable changes to Quire. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

## [0.1.1]

- The desktop app updates itself. Quire checks GitHub for a new version, and **Update** then **Restart to update** installs it. The `.deb` and `.rpm` packages link to the download instead. Version 0.1.0 can't do this, so install this one by hand.
- Page layout has its own toolbar button (two sheets side by side). Themes and colours moved to the "Aa" button beside it.
- Small headings in panels are sentence case instead of capitals.
- Smoother, consistent motion: opening the side panel glides the pages instead of re-laying them out on every frame, menus and sheets fade out instead of vanishing, and everything shares one curve and three speeds. Reduced motion now keeps gentle fades.
- Text recognition reads columns in order, straightens crooked scans, turns sideways and upside-down pages, copes with shadows and uneven light, and keeps page numbers on dotted contents pages. Scans with a typed header or stamp are no longer skipped.
- Text recognition in 22 more languages, including Russian, Hindi, Arabic, Hebrew, Chinese, Japanese and Korean, and copied text keeps every script.
- Find, Contents and text selection offer text recognition when a page is a picture of text.
- Contents for documents without bookmarks, from their printed contents page or their headings.
- Bookmarks open at their place on the page, and the highlighted entry follows your reading position.

## [0.1.0]

The first release.

- **Read:** tabs, favorites, book view, presentation mode, page themes, search, and SumatraPDF's shortcuts.
- **Verify signatures:** integrity, changes after signing, certificates, revocation and timestamps, with trust from the EU and Swiss trusted lists and the government roots of India and the US.
- **Sign:** PAdES signatures with a digital ID, or a drawn signature.
- **Review:** highlights, notes, ink, shapes, stamps, comment threads, and XFDF import and export.
- **Edit:** forms, redaction, page organizing, combining, splitting and reducing.
- **Tools:** text recognition, document compare and read aloud.
- **Apps:** Windows, macOS and Linux installers, and an installable web app that works offline.

[Unreleased]: https://github.com/kreatzzz/quire/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/kreatzzz/quire/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/kreatzzz/quire/releases/tag/v0.1.0
