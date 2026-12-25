![ScheduleForge — Oncilla Digital Archive, illustrative cover](docs/brand/cover.jpg)

# ScheduleForge

**[Open the app online →](https://oncillaa.github.io/apps/scheduleforge/)** · [Downloads](https://github.com/Oncillaa/scheduleforge/releases) · [All 15 portable tools](https://github.com/Oncillaa/oncilla-offline-studio/releases/tag/v1.1.0)

**A weekly timetable that understands odd and even weeks.** Your calendar stays in your browser.

[Русский](README.ru.md) · [Screenshots](#screenshots) · [Run locally](#run-locally)

![ScheduleForge showing a week grid, project blocks, and an overlap warning](docs/desktop.png)

## What it does

- **Alternating timetables.** Add lessons, labs, clubs, or work blocks that repeat every week or only in odd/even ISO weeks.
- **Precise rescheduling.** Select an entry, set its weekday and exact start/end times, and save. Overlaps appear in the editor and week summary. Adjacent events and odd/even slots do not conflict.
- **Two layouts.** A seven-day grid on desktop; a day-by-day agenda on phone. **All rules** opens both week cycles in one searchable list.
- **Backups and calendar files.** Use JSON to back up and restore your timetable, or choose a date window to download an .ics for manual import in a calendar of your choice.
- **Local by design.** English and Russian UI, zero runtime dependencies, no telemetry. Optional browser storage. The offline app shell works after an initial successful load on HTTPS or loopback.

## Run locally

Requires **Node.js 20+**. There is nothing to install.

```sh
npm start
```

Open **http://127.0.0.1:8787/**. The app comes with an explicitly fictional example. For a fresh schedule, choose **Files & settings → Clear timetable**. To create an event, enter a title, weekday, time, and recurrence. Use **All rules** if an odd/even event is hidden in the current week. Press `/` to focus search on desktop.

Use the local server rather than opening `index.html` as a file, because browsers usually block local ES modules.

## Data and calendar behavior

- By default a changed timetable is stored in this browser, scoped to this app path. Turn off **Remember this timetable** to remove the saved copy and use the current tab as a temporary editor. **Clear timetable** clears the schedule after confirmation. The app does not sync across browsers, devices, or tabs; if you edit in multiple tabs, later saves may overwrite earlier ones.
- JSON import replaces the timetable only after validation and confirmation. It accepts ScheduleForge v1 JSON, up to 120 rules or 512 KiB. Timetable rules are restricted to a single day; use two rules for overnight periods.
- The calendar window is inclusive and capped at 366 days. Exports contain individual dated events so consecutive odd weeks across an ISO-year boundary are represented correctly. Times are **floating local time**, with no assumed timezone. Your calendar's settings determine how those times are displayed after manual import. ScheduleForge does not update or remove imported events when you edit a timetable later.
- The service worker caches **bundled static app files only**, never events or backups. The initial download and app updates still need a working connection when hosted remotely. Files you downloaded remain on disk until you remove them.

## Screenshots

All images show fictional test data captured in Chromium.

| Phone · English | Телефон · Русский |
|---|---|
| <img src="docs/mobile.png" alt="Tuesday agenda, English UI" width="270"> | <img src="docs/mobile-ru.png" alt="Расписание на вторник, русский интерфейс" width="270"> |

[View the event editor and conflict warning →](docs/editor.png)

## Verify and host

```sh
npm test
```

The optional Chromium smoke test exercises the local entry point and a GitHub-Pages-style subpath, as well as week navigation, editing, import/export, storage, locale switching, and offline reload. It uses Python Playwright, which is not an app dependency:

```sh
python -m pip install playwright
python -m playwright install chromium
python test/browser-smoke.py
# Add --screenshots to refresh the four images in docs/.
```

The browser smoke test does not write to external calendars or need an account. Physical Android, browser installation UX and third-party calendar clients are not part of the test suite.

To host the app, deploy the following folders and files together to a static server. Relative paths support a GitHub Pages project subdirectory; serve with HTTPS and JavaScript MIME types for `.mjs` and `.js`.

```text
index.html             manifest.webmanifest   sw.js
src/app.mjs            src/core.mjs           src/i18n.mjs       src/style.css
assets/mark.svg        assets/mark-192.png    assets/mark-512.png
```

When changing files for a release, increment the worker cache version in `sw.js` together with the app assets.

[MIT License](LICENSE)
