# Changelog

Notable changes to Quire. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

## [0.1.3]

- **Tools** in the top bar (⌘/Ctrl E) puts every everyday tool in one place, each with an icon, and you can search them. The common ones are on the home screen. A tool asks for a file when none is open.
- New tools: pictures to PDF, pages to pictures (PNG or JPG), page numbers, watermark, add or remove a password, and save the text. They all work offline. A scanned TIFF with several pages keeps them all.
- Page numbers and Watermark preview the current page as you choose. Tool sheets glide from one to the next, dropped files settle into place, and saving many pictures shows its progress.
- Dropping pictures on the window offers to make a PDF of them.
- Combined, extracted and newly made documents ask to be saved before they close.
- Esc closes every tool sheet, also when nothing in it is selected, and Tab stays inside it.
- Marking something for redaction opens the panel with **Apply redactions**, so a file isn't shared with the marked words still in it.
- Fixed: areas stayed listed as marked for redaction after they were applied.
- Fixed: ⌘/Ctrl S and other shortcuts did nothing while the cursor was in the Find box.
- Fixed: Compare could do nothing when it had to ask for both files.
- Fixed: presenting or going full screen closed the Linux app on Ubuntu 22.04.
- Fixed: with two pages in view, the Linux app could show one page in the place of another.
- Fixed: dropping files on the window did nothing in the Linux app.
- Fixed: Ctrl+Shift+Tab goes to the previous tab in the Linux app too.
- Fixed: the Linux app's Open dialog hid files ending in capitals, like `.PDF`.

## [0.1.2]

- Scanned documents are read by themselves, in the background, starting with the page you are on and the contents pages. Several pages are read at once with a faster model, so a book takes a fraction of the time, and each scan is read only once.
- Text recognition comes with Quire: English needs no download. Other languages download once, when you choose them under **Text recognition…**.
- Reading a scan no longer marks the document as edited or adds to Undo. Saving a copy still includes the text, except in signed files.
- Contents found in the text nest parts, chapters and sections properly, keep part titles that have no page number, and cope with numbers that a scan garbles.
- The desktop app no longer asks "Allow this site to view and copy…" when you reopen a recent document. Documents opened with an earlier version have to be chosen once more.
- The desktop app asks once whether to become your PDF app. macOS and Linux switch right away; Windows opens Settings, where you confirm it. **Make Quire your PDF app** on the home screen does the same at any time.
- **Fixed: saving twice could damage the file.** Saving or printing, then editing and saving again without reopening, wrote a damaged file that could be missing edits. Undo after a save could bring back edits you had removed, and signing after printing could leave edits out.
- The desktop app asks about unsaved edits before its window closes. It closed without asking before.
- A save that fails says so and keeps the document open. "Unsaved" no longer clears after printing or saving a flattened copy.
- Looking at an earlier signed version keeps your unsaved edits.
- Flattened and reduced copies of password-protected files open properly and keep their password.
- In the desktop app, web links open in your browser, and split files, comments, certificates and digital ID backups ask where to go.
- When a check for updates fails, Quire says why and links to the download.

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

[Unreleased]: https://github.com/kreatzzz/quire/compare/v0.1.3...HEAD
[0.1.3]: https://github.com/kreatzzz/quire/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/kreatzzz/quire/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/kreatzzz/quire/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/kreatzzz/quire/releases/tag/v0.1.0
