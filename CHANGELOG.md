# Changelog

All notable changes to Chiplog are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.23.2] - 2026-12-14

### Fixed

- **Anchorages off an islet get its name**: off Cayo Icacos, Puerto Rico, the geocoding service named nothing nearer
  than the state, so the stop kept its coordinates. Away from any town, a departure or arrival with no bay is now named
  for the islet it lies off. Departures and arrivals still named from their coordinates are looked up once more after
  the update.

## [2.23.1] - 2026-12-14

### Fixed

- **No empty passage when the anchor alarm is disarmed**: signalk-autostate reports the boat under way the moment its
  anchor alarm is disarmed, so disarming it on waking up opened a passage that closed again ten minutes later. A passage
  now only starts once speed over ground shows the boat moving.

## [2.23.0] - 2026-12-13

### Added

- **Import from JSON files**: the webapp's new **Import** page adds passages from a Chiplog JSON export — another
  logbook's, or this one's before a reinstallation — with their log entries and crew. Passages already in the logbook
  are skipped, so a file can be imported twice safely. A passage the logbook refuses is listed at the end without
  stopping the others.
- **API**: `POST /entries` takes the passage's `events` and `crew` (feature `importEvents`).

### Changed

- The **Retrospective** page is now part of the **Import** page.

### Fixed

- **No summary email for a reconstructed passage**: a passage the retrospective analysis rebuilds is no longer mailed,
  even when it ended within the last week. Imported passages are not mailed either.

### Removed

- The command-line passage import script: passages are imported from the **Import** page.

## [2.22.0] - 2026-12-12

### Added

- **Engine time and estimated fuel**: the Statistics page shows the time under engine, with its share, the time under
  sail, and the fuel burnt, estimated from the new **Engine fuel consumption** setting.
- **One position at a time**: a button on each side of the track scrubber moves the boat back or forward by one point.

### Changed

- **Fewer false erroneous readings**: a wind or speed reading is now suspect only when it stands out sharply from the
  readings just before and just after it. Gusts and a wind that varies a lot are no longer listed.

## [2.21.1] - 2026-12-11

### Fixed

- **Places named where there is no town**: a departure or arrival whose Nominatim answer had a district but no town —
  Puerto Rico's barrios, which sit directly under a municipality — kept its coordinates for good. It is now named from
  the municipality and the district, such as "Culebra (Fraile)" off Isla Culebrita.

## [2.21.0] - 2026-12-07

### Added

- **A shared cache for landmarks**: the areas other boats have already fetched are asked of a cache run by the project
  (`landmarks.chiplog.boats`) before the public Overpass service, which is often busy. It receives the area's two grid
  numbers and nothing that identifies the boat, and Overpass is asked as before when it does not hold the area or cannot
  be reached. **Ask the Chiplog landmark cache before Overpass** turns it off.

## [2.20.1] - 2026-12-06

### Fixed

- **Anchorages named for their bay**: a departure or arrival in a bay is named for the bay (`Francis Bay`) instead of
  the town it belongs to (`Coral Bay`, miles away). Marinas and harbours are named as before. A name already recorded is
  not changed: rename it in the passage page to correct it, which also fixes the following passages there.

## [2.20.0] - 2026-12-02

### Added

- **Erroneous readings**: wind, speed and position readings that stand out are listed on the passage page and can be
  searched for over a period from the statistics page. An administrator can discard them — or any kind of reading over a
  period, optionally above a value — so they no longer set records; removing a position jump corrects the distance. Each
  correction is noted in the log and can be undone. The highest speed and wind of a passage lead to where the track saw
  them.

## [2.19.0] - 2026-11-18

### Added

- **The boat's characteristics in the online backup**: its MMSI, flag, port, VHF call sign, length, beam, draft, air
  draft and displacement, as Signal K gives them, are sent to the service whenever they change (`PUT /v1/vessel`), for
  the boat's page there. Only to a service that says it keeps them; the boat's name is not sent.

### Fixed

- **Passage map across the antimeridian**: the track, the departure and arrival markers and the position marker are
  drawn on one continuous line instead of a segment across the whole world.
- **Readings that are not numbers**: `GET /entries/:id/observations` and the track now answer `null` for a reading
  SQLite holds as text (`NaN`, an empty string), which a REAL column keeps as it is; a client reading the page failed on
  the whole of it, a companion app's sync with it.

### Added

- **Close for good during the grace period**: a passage detection closed can still be closed by hand while a departure
  would reopen it (`stopClosureMinutes`, 30 by default). The passage view keeps its button, now "Close for good", and a
  departure right after then starts a new passage instead of continuing that one. `GET /entries/:id` reports it as
  `inGracePeriod`, and `POST /entries/:id/close` accepts such an entry instead of answering `409`.

## [2.18.0] - 2026-11-07

### Changed

- **Autopilot modes are translated** in the logbook lines and the PDF: `heading`, `wind`, `route`, `compass`, `gps` and
  `auto` read cap, vent, route… in French; a mode the pilot names itself is shown as published.

### Fixed

- **Autopilot engagement missed with an enabled/disabled state**: `disabled` and `off-line` states, and a mode of `off`
  when no state is published, now count as disengaged; before, such an autopilot was seen as engaged for good and its
  disengagements never logged.

### Added

- **Delete an engine/sail period**: a trash button on each period of a passage removes it and the previous one is
  extended over it (`DELETE /propulsion/:id`); the first period cannot be deleted. The periods' detail is folded by
  default, under the bar and a summary of the hours and share of each.
- **Watch change on the entry pad**: the `watch_change` shortcut opens a list of the crew (the passage's crew and the
  roster) to tick who is on watch from now, with the current watch ticked, and a button to end the watches. The entry
  keeps the names in `payload.crew` (empty once the watches end), the log words it, and a companion app can log the
  same.
- **Weather observation on the entry pad**: the new `weather_observation` shortcut opens a form for a reading taken by
  hand — wind force and direction, sea state, visibility, barometer pressure, cloud cover, each optional, one tap each —
  and logs a `companion.observation` annotation, the one a companion app can log (docs/API.md). The shortcut is a
  built-in manoeuvre type, so it is ordered and turned on or off with the others. A logbook created before it gets the
  type from a migration, after the shortcuts it has.
- **Shortcuts edited from the entry app**: a button over the manoeuvre pad opens the list of shortcuts, to reorder them,
  turn them on or off, and add, rename or delete the crew's own. Adding, editing and deleting a manoeuvre type (`POST`,
  `PATCH` and `DELETE /manoeuvre-types`) now take read/write access instead of administrator access, so a tablet can do
  it.
- **Sails and engines on the entry pad**: the sail change opens a list to tick, several sails at once (mainsail +
  genoa), starting from the sails up now, and logs one entry; unticking a sail brings it down. A new Engines button
  lists the engines Signal K knows (or a single one) with one switch each, and logs one entry whatever the number of
  engines changed. The server side is `POST /entries/:id/propulsion` (feature `propulsionSwitch`), which ends the
  segment under way and starts the other, held as manual until the engine data itself changes, and `engines` in
  `GET /state`.
- **Shared scenarios** (`test/scenarios/`, `npm run scenarios`): scenarios of a boat's data and its crew's actions,
  played on the logbook engine, with the logbook it makes of each recorded next to them and checked by the tests. A
  companion app that keeps the logbook itself on boats without a server can play the same scenarios on its port of these
  rules and compare.

## [2.17.0] - 2026-11-03

### Added

- **A companion app's own data on a plan** (`companion`, feature `planCompanion`): any JSON object the app keeps on the
  plan and reads back — the kinds of passage, the go/no-go decision, the briefing, the preparation check-lists and the
  debriefing — so that a plan prepared on one device is found whole on another. Chiplog stores it as sent, in the online
  backup too, and never reads it.

## [2.16.0] - 2026-11-02

### Added

- **An API for companion apps**, described in [docs/API.md](docs/API.md):
  - **Versioned**: the public routes are also served under `/plugins/signalk-chiplog/api/v1`, described by an OpenAPI
    document (`GET /api/v1/openapi.json`, also listed by the Signal K server). `GET /state` now says `apiVersions`,
    `pluginVersion`, `features` and the `logbookId`.
  - **Planned passages** (`/plans`): departure, arrival, Signal K route and fallback points, criteria, crew and watches;
    linking a plan to the passage that opens puts the planned crew aboard.
  - **Defects** (`/defects`), with severity, status and links to the passage, plan or journal line they came from.
  - **Tanks at arrival** (`endTanks`): noted as a passage closes, by detection or by the crew, beside those noted at
    departure; both can be set by hand with `PATCH /entries/:id`, and imported with `POST /entries`.
  - **A changes feed** (`GET /changes?since=`), listing the passages, events, crew, plans and defects changed since a
    cursor, deletions included.
  - Every new route is open to read/write users; none needs admin.
- **Plans and defects in the online backup**, sent whole like the places to a service that keeps them, and brought back
  by a restore.

### Changed

- The first backup run after the update sends every passage's content again, without its track: a passage now carries
  its tanks at arrival.

## [2.15.0] - 2026-10-30

### Added

- **Delete an instrument reading.** An administrator can delete any reading from a passage's journal (trash icon on its
  row), including those taken at departure and arrival. Any log line, automatic ones included, can now be deleted from
  the journal too.
- **Link to the passage in the summary emails.** A new **Server address for the summary link** setting; each summary
  then ends with a link that opens the passage in the webapp. Without it, no link.
- **Icon buttons in the journal**: edit and delete are a pencil and a bin instead of words.
- **Hour scale on the tide graph**: the passage page's curve is graduated every three hours, in the logbook's time zone.

## [2.14.0] - 2026-10-25

### Added

- **Edit the crew from the webapp.** The crew card of a passage has an Edit button: tick or untick names from the crew
  list, add a new one with an optional role, and save.

### Fixed

- **Deleting a logbook line also deletes its instrument reading.** A note or manoeuvre logged live took a snapshot that
  stayed in the logbook, and in the PDF, after the line was deleted.

## [2.13.0] - 2026-10-24

### Added

- **Remove the pairing** from the Export page, after a confirmation: the plugin forgets its token and the backup stops.
  What is already on the service stays there.

### Changed

- **Online backup says why the service cannot be reached.** Instead of "fetch failed", pairing, backup and restore name
  the host and the cause (name not resolved, connection refused, certificate refused, no answer in time), with a hint
  for the common ones — a wrong clock behind a certificate refused. A pairing that cannot start is written to the server
  log.
- **Pairing no longer asks for the service address.** It is `https://app.tibord.com` for a new plugin; another one, for
  testing or development, is set in the plugin configuration.

## [2.12.0] - 2026-10-24

### Added

- **Helm entry beside the chart.** Chartplotters supporting the Plotter Extensions API can open Chiplog from a toolbar
  button. The iframe panel keeps drafts while hidden and follows the plotter's night mode when available. The standalone
  tablet app and its offline queue remain available.

### Fixed

- Event and crew deletion confirmations work inside sandboxed plotter panels.

## [2.11.0] - 2026-10-24

### Added

- **Alarms can be left out of the log.** **Log Signal K alarms** turns them off altogether, and **Alarms left out of the
  log** lists the ones never to record, `*` standing for any characters: `notifications.chartplotter.unknown*` silences
  a chart plotter raising `unknown114`, `unknown115` and so on. An alarm already in the log is still closed when it
  clears.
- **Reconnecting after the server drops out.** When the Signal K server stops answering, or your login expires, the
  webapp says which in a banner at the bottom of the screen, seen wherever you are on the page, and offers **Reconnect**
  (with **Sign in** for an expired login, in another tab); once the server answers, pages reload on their own and the
  banner says when a failed correction can be done again. On the tablet, **Not connected** gets a **Reconnect** button
  that sends waiting entries at once, and corrections or crew changes that fail offline say so with the same button.

### Changed

- **The online backup sends only what the boat's plan keeps.** When the service says its plan keeps the passages from a
  date on (Ti Bord's free plan: the last 30 days), older closed passages stay on board and are not sent, and the
  passages counted for the backup's progress are those of that window. A passage under way is always sent; once the boat
  is subscribed, everything is sent again, newest first.

## [2.10.0] - 2026-10-20

### Added

- **The online backup card points at the service's own site.** Under its opening lines, a link to
  [tibord.com](https://tibord.com) for what the backups are for and what sharing your passages and voyages from them
  looks like — worth knowing before deciding to pair.

## [2.9.0] - 2026-10-20

### Added

- **Online backup.** Turn **Back the logbook up online** on, paste the service address and the device token it gave your
  boat, and Chiplog sends each passage — track, events, handwriting, readings, crew and forecasts — to the Ti Bord
  service whenever there is a connection: every 15 minutes, at each departure and arrival, newest passage first. Only
  what changed goes out, compressed, and a track that grew only sends its new points. Passages deleted or merged on
  board are removed from the service too, and the places go with their position and country, which is how the service
  tells the countries visited. Each run also says how many passages are on board, so that the service can show how far a
  first backup is. Off by default; nothing leaves the boat while it is.
- **Costly link.** A tick box for satellite or roaming: the online backup then sends only a summary of each passage and
  a thinned-out track, a few kilobytes, at departures and arrivals and every six hours. Full tracks, readings, forecasts
  and places wait until it is unticked, or until **Back up now** is chosen.
- **A QR code beside the pairing code.** Scan it with a phone and the service opens with the code already filled in:
  nothing to type from the chart table's screen.
- **Restoring the logbook from the online service.** After a lost SD card or on a new computer, pair the new
  installation with the same boat and the Export page offers the logbook the service kept: one button brings every
  passage back — track, events, handwriting, readings, crew, forecasts and places — and the backup carries on where it
  stopped, without sending anything again. Only an empty logbook can take one back; a restore cut short picks up by
  itself.
- **Pairing with the online service by a short code.** On the Export page, ask the service for a code, enter it on the
  service signed in to your account, and the backup turns on by itself: no token to copy. The same card shows the last
  backup and a **Back up now** button.
- **A summary of each passage, by email.** Turn it on, give it your SMTP relay and a few addresses, and Chiplog mails
  the day's run once the passage is over for good — once it has stayed closed past the delay within which leaving again
  would have carried it on, so a lock or a lunch anchorage never sets one off. The mail opens on the map of the track,
  drawn on the server over OpenStreetMap tiles (or your own tile server, or a plain background) and carried inside the
  message rather than attached, and goes on with the departure and arrival places and times, the distance, the duration,
  the time under way, under engine and under sail, the average and maximum speed and the maximum wind, in the logbook's
  language and the ship's time zone. At sea the relay is usually out of reach: a passage stays on the list and is tried
  again, less and less often, then the backlog goes out oldest first on the next connection, with anything older than a
  week dropped. Switching the option on sends nothing retroactively, and `POST /entries/:id/summary-mail` sends one
  passage's summary straight away to try the settings out.

### Changed

- **A new app icon:** a chartplotter at the chart table, its screen showing a route plotted across a chart, in place of
  the open book. It is what the Signal K admin shows and what the tablet app installs on a home screen. The browser tab
  and the logbook's own header get a simplified version of it — the chart, a stretch of coast and the route — because at
  that size the plotter's case, grid and compass turn to mush. The tablet app's colour in the phone's task switcher
  follows the icon's case rather than the old blue.
- **Coming back from a passage lands where you left the logbook.** Going back — with the browser's back button, with
  "Back to the logbook" or from the nav bar — reopened the logbook at the top of the page, with only the first page of
  passages: whatever had been loaded with "Load older passages" was gone, and so was the place you had scrolled to. The
  logbook is now put back as it was, the older pages included, and rendered from what it was showing rather than from an
  empty page, so it comes back at its old height and the scroll goes straight back where it was instead of jumping once
  the passages arrive. Every other page still opens at the top.
- **A button takes you back to the top of the logbook.** Once you have scrolled a way down — further still with the
  older pages loaded — a round button in the corner brings you back up, rather than scrolling back through a season.

## [2.8.0] - 2026-10-01

### Added

- **A manual entry's time can be typed in or corrected.** A note can be written up after the fact with the time it
  happened, and any manoeuvre, note or sketch the crew logged can be redated later from the logbook's timeline or from
  the tablet — an entry still waiting for the connection included. Since such an entry was not made where it happened,
  its position is read back from the track at that time and left empty when the track has nothing within 2 minutes of
  it, along with the instrument readings taken when the button was pressed. A time outside the passage or in the future
  is refused, and the departure manoeuvre that opened a passage is still moved through that passage's departure time.

### Changed

- **The tablet's confirmation banner no longer reads as a question.** Logging an entry put up two buttons the size of
  the app's primary actions, "Add a comment" and "Undo", which looked like a dialog waiting for an answer — it was not
  clear the entry was already in, nor that "Undo" deleted it rather than dismissing the banner. The banner now confirms
  first (a check mark, or a clock for an entry held on the tablet), carries a close button and a bar draining over the
  ten seconds it stays, and puts the two follow-ups below the message at a smaller size, the undo in red and labelled
  with what it undoes.

## [2.7.0] - 2026-09-22

### Added

- **Heading changes are logged automatically.** A turn of 30° or more (configurable), held steady for a minute above 2
  knots, is added to the timeline as the average heading it settled on. Can be turned off in settings.

- **The retrospective analysis can read the Signal K History API.** Instead of connecting to an InfluxDB 1.x database
  itself, Chiplog can now read whichever history provider the server has registered — signalk-to-influxdb2, QuestDB,
  TimescaleDB — with no database credentials to set. Pick it with **History source** in the settings; InfluxDB 1.x stays
  the default, so an existing installation is untouched.
- **Engine and sail segments are reconstructed from an InfluxDB 1.x history too.** The retrospective analysis read the
  engine RPMs but never listed the boat's engines, so a reconstructed passage carried no propulsion segment and no
  engine hours.

### Changed

- **The 3D animation starts on the medium boat size.** The 3D view opened with the smallest of the three; it now opens
  on the middle one, where the boat is large enough to be read. **Boat size** still offers all three.

- **The 3D animation's boat is drawn as a cartoon.** The generated sailboat has been rebuilt: a fuller hull with a
  proper sheer and overhangs, a planked deck with a covering board, a coachroof with portholes, a cockpit with a crew on
  the weather rail, a roached mainsail with a stripe and a burgee at the masthead — all in flat colours with an inked
  silhouette, so it still reads when the boat is only a hundred pixels long. Nothing changes for a crew who load their
  own `.glb`.

- **`navigation.state` is followed whatever its source.** Chiplog no longer prefers signalk-autostate's value over
  another source of the same path: it uses the one Signal K resolves the path to. On a boat where the AIS transponder
  and signalk-autostate both publish it, which one wins is settled in the server's source priorities — that is also
  where a transponder left at "under way using engine" while moored is corrected.

## [2.6.0] - 2026-09-20

### Changed

- **The animation's date range is kept in the address.** Picking a period updates the page's URL, so reloading the page
  or sharing the link keeps the same dates.
- **The boat no longer disappears when a passage leaves from where the last one arrived.** There is then no camera move
  at all: the boat stays in the frame through the short rest and the next passage starts from it. It is still hidden
  while the camera flies between two different places.
- **The animation opens and closes on the whole navigation.** It starts on a view of everything that will be sailed,
  zooms down to the first position in two seconds, and after the last arrival pulls back out to the whole navigation in
  two seconds, the boat not drawn during either move: it appears where the sailing begins. The rest at the end of each
  passage is shortened to a beat (0.3 s at ×1), so the boat no longer stands still for a second or more between
  passages.

### Added

- **A 3D view of the animation.** The Animation page has a new _View_ switch: the same film, at the map's own scale and
  with north at the top, seen by a camera tilted down onto a 3D sailboat, with the map laid flat under it. The boat
  follows the general direction of the track rather than every sampled heading, yet turns with it at a tack or a
  headland, heels and trims its sails to the wind, rides the waves with a pitch and a light roll, and you can frame it
  closer or wider than the map and choose the boat's size. Load your own boat as a `.glb` file and it is used instead —
  with its sails trimmed to the wind too, if their nodes are named `Mainsail` and `Jib` (the README has a guide to
  preparing a model) — kept in that browser. **Export the video** films whichever view is showing (`-3d` in the file
  name). The 3D view needs WebGL 2 and is loaded only when asked for; without it, the map view is used. It adds three.js
  to the vendored libraries (about 600 KB, MIT).

## [2.5.1] - 2026-09-19

### Fixed

- The webapp icon now shows on the Signal K Webapps page. `signalk.appIcon` was `./public/icon.svg`, but the server
  builds the icon URL from the served `public/` folder (`/signalk-chiplog/public/icon.svg`, which does not exist); it is
  now `./icon.svg`, which the Webapps page and the App Store both resolve.

## [2.5.0] - 2026-09-18

### Added

- **Import a PostgSail logbook.** `node scripts/import-postgsail.js <trips.geojson> --url <server>` reads PostgSail's
  GeoJSON export and adds each trip as a passage — track, wind, engine and sail periods, place names, fuel level, house
  battery, instrument snapshots — through the API, so the logbook can be on the boat's server. It is safe to run again:
  a passage already on record is skipped. The route it uses, `POST /entries` (administrator), adds any finished passage
  and answers `409 entry_overlaps` when it overlaps one on record. See the README's _Importing from PostgSail_.

## [2.4.0] - 2026-09-18

### Added

- **Previous and next passage links at the top of a passage page**, to step through the log without going back to it.
  `GET /entries/:id` gives them as `previousEntryId` and `nextEntryId`, in the log's order. Alt+← and Alt+→ do the same
  from the keyboard.
- **A Statistics page** sums the logbook up over a period: number of passages, first and last dates, total distance,
  time under way, top speed, strongest wind, the longest passage without a stop (a passage is cut at its stopovers, each
  stretch measured on its own), the flags of the countries visited, and the top 5 passages by duration, distance,
  average speed, top speed and wind. The period is a shortcut — all time, this month, last month, the last 12 months,
  this year, last year — or a range picked in a calendar with two clicks, the first and the last day. It reads
  `GET /statistics`.
- **One range picker for every date range** in the webapp: the Animation, Export and Retrospective pages use the same
  calendar — two clicks, the first and the last day — instead of a pair of date fields, so a range with its end before
  its start can no longer be entered.
- **Places now know their country** (`countryCode` on `GET /places`), from the same geocoding lookup that names them;
  places saved earlier, or added by hand, are asked about in the background once pending names are done. Database
  migration 16.

## [2.3.1] - 2026-09-18

### Added

- **Retrospective analysis now shows what has been reconstructed so far while it is still running**, not only once it
  finishes: passages, distance, engine/sail time, track points and events update after every committed slice instead of
  only the clock position. A run that fails partway — an InfluxDB query timing out on a slow host — keeps that same
  summary next to the error, instead of leaving a bare error message with no way to tell what was saved.
- **A retrospective replay retries an InfluxDB query that times out** up to 3 times, 5 seconds apart, instead of failing
  the whole run on what is often just a Raspberry Pi momentarily busy sharing its InfluxDB with Signal K itself; the
  webapp shows which attempt is under way while it waits. The timeout covers the whole round trip, including a chunk's
  JSON still streaming in after the connection answered, not just getting a connection in the first place. Each window
  of history is also fetched in smaller, two-hour chunks instead of six, so a slow host has less to answer per request.

### Fixed

- **A retrospective replay running alongside live tracking** could have a live detection tick, track sample or event
  check land on the passage the replay was reconstructing — mistaking it for the current one, since both read the same
  `active` row — and close it early or splice live position and instrument data into a past passage. Live detection,
  track sampling and event watching now pause for as long as a replay is running.

## [2.3.0] - 2026-09-18

### Added

- **InfluxDB query timeout** setting (`influxQueryTimeoutSeconds`, 30 s by default): how long a retrospective replay
  waits for the InfluxDB server to answer before giving up on it as unreachable or overloaded, now configurable instead
  of a fixed 30 seconds — useful against a Raspberry Pi that is simply slow to answer a six-hour chunk.

### Fixed

- **Retrospective replay backfilling a gap before passages already logged live** no longer dated every reconstructed
  passage to the most recent existing passage's end time. Detection's guard against an out-of-order departure looked at
  the latest `end_time` in the whole logbook rather than only at passages that actually preceded the new one, so filling
  in an earlier gap — installing Chiplog after the fact, or after a stop — pinned every reconstructed departure to that
  unrelated, later date, and the replay summary reported no passage found for the requested period even though entries
  had been created.

## [2.2.0] - 2026-09-18

### Added

- **Landmark bearings (amers)** — every position in the log is now also given the way a paper logbook gives one: a
  distance and a bearing from the nearest landmark, "2,3 M ENE (065°) — Phare de Chauveau", under the coordinates in a
  lighter grey, on the passage page and in the PDF logbook. The coordinates themselves are unchanged. Landmarks —
  lighthouses, capes, named towers, harbours — are fetched from OpenStreetMap area by area and kept, so past passages
  fill in as soon as their area is known and the same waters are never asked for twice; the bearing is computed when the
  page is drawn, never stored. The landmark quoted is the one closest relative to its own range, so a lighthouse three
  miles off wins over a marina alongside, and offshore the coordinates stay alone. A new setting, **Read each journal
  line against the nearest landmark**, turns it off.
- **Animation** — a new page that replays passages on the map. Pick a start and an end date and every passage between
  them plays in sequence, the time spent in port skipped, so a week's cruise takes seconds. The map follows the boat at
  a scale chosen for each passage — a short hop stays readable instead of being magnified, a long crossing gets a wider
  view without leaving the boat crawling across empty water — and a bubble on the chart shows the speed, the distance
  covered since the animation began and the date and hour. Play, pause, four speeds (×0,5, ×1, ×2, ×4 — an hour of
  sailing per second at ×1) and a slider over the animation's own time. A passage page links straight to it with its own
  dates filled in.
- **Save an animation as an MP4** — Mobile (9:16), Portrait (3:4), Square (1:1), Landscape (4:3) or Widescreen (16:9),
  encoded in the browser: nothing is uploaded, and the Signal K server renders nothing. Each frame's map is downloaded
  just before that frame is drawn, so the film is the same whatever the connection was doing and no range is ever too
  long to export. Needs a browser with WebCodecs (Chrome, Edge, Safari 17, Firefox 130 and later); without one the
  animation still plays on screen.
- **Delete an alarm** — a logged alarm can now be removed from a passage's log, like a crew-entered line already could.
  Deleting either the alarm or the line that later cleared it removes both, so no orphaned half is left behind.

## [2.1.0] - 2026-09-17

### Added

- Crew list: a per-passage roster of who is aboard, shown as a compact list on the tablet's main screen and editable
  from a dialog that picks from — and can extend — a global crew roster (name + optional role, e.g. skipper/crew),
  without an admin login the same way a place name can be corrected. A name typed there is added to the roster and
  picked at once, immediately correctable or permanently removable with its own icons, right alongside every other name.
  A new passage starts with the same crew as the one before it, still adjustable. Shown read-only, one member per line,
  in its own card on the webapp's passage page, and in the PDF logbook's departure line; included in the JSON export
  (`GET /entries/:id`'s `crew`, `GET /crew`, `PATCH`/`DELETE /crew/:id`, `PUT /entries/:id/crew`).
- Marine weather forecast: fetched near the departure position for the next 24 hours when a passage opens (Open-Meteo
  Forecast and Marine, free and keyless, can be turned off with its own setting), shown — titled with the departure
  place — on the passage page as a table every 3 hours (sky and rain, wind as a Beaufort force with direction, speed and
  gusts, waves, swell, pressure, visibility, air and sea temperature, and current), in a full-width block of its own
  above the day's table in the PDF logbook, and in the JSON export (`GET /entries/:id/weather`). Far from the sea, the
  atmospheric part is kept on its own.
- PDF logbook: the tide forecast's high and low times and heights, and the tanks and batteries noted as the passage
  opened, now print side by side in a block of their own, below the weather forecast and above the day's table.

### Changed

- A passage now closes as soon as the boat stops, instead of 30 minutes later: its arrival is named, its arrival reading
  taken and the USB copy written straight away. Leaving again within that tolerance reopens the same passage, the stop
  being kept on its timeline as a stopover line naming the place, as a merge does, followed by a departure line at the
  time the boat set off again — with its instrument reading, and in the PDF as "Departure from" the stopover's place. A
  passage closed from the webapp is never reopened. Casting off from the tablet within the tolerance of an arrival goes
  to the passage that just ended, which carries on once the boat moves. The "Stop duration that ends a passage" setting
  (`stopClosureMinutes`, unchanged) is now titled "Stop duration within which a new departure continues the passage".
- The "Tide service" setting is now titled "Marine service", since the weather forecast also reads the sea state and
  current from it. The setting itself (`tideUrl`) is unchanged.

### Fixed

- A new passage's tide and weather forecasts are fetched as soon as it opens, instead of up to a minute later — or up to
  an hour later when an earlier passage's fetch had kept failing while offline, since the retry delay carried over from
  one passage to the next.
- On a phone, the webapp no longer scrolls sideways: the top navigation wraps onto a second line when it does not fit,
  and the cards shown side by side on a wide screen (tide, engine and sail, boat status) now shrink to the screen width
  instead of staying 420 px wide.

## [2.0.0] - 2026-09-16

### Added

- The passage page has a **Boat status** card: each engine's hour counter, at departure and arrival, and every tank's
  level (and volume) and every battery's charge, voltage and current as noted at departure. Tanks and batteries are
  noted once on the passage as it opens (`startTanks`, `startBatteries`), whether detection or the crew opens it, and
  included in the JSON export.
- Merging two entries now keeps a record of the stop between them: a `stopover` line on the surviving passage's
  timeline, naming the place and its position — previously that information was silently lost once the merge took the
  later entry's arrival as its own.
- The passage page's track map now shows a small boat marker at the selected point, pointing along its heading, and a
  scrubber under the map to step back and forth through the track's history — it defaults to the latest point, doubling
  as the current position on a passage in progress. A band below it shows that point's time, SOG, COG, STW, TWS, TWD,
  TWA and AWA. Speed through water now rides along with every track point like wind and heading already did, not just
  the hourly instrument snapshot.
- Retrospective analysis: a new **Retrospective** page reconstructs past passages for a date range from a
  [signalk-to-influxdb](https://github.com/tkurki/signalk-to-influxdb) history (InfluxDB 1.x, local or remote — a new
  recommended companion plugin), through the exact same detection pipeline used live rather than a separate
  implementation. Runs in the background with a progress bar, refuses a range that overlaps a passage already on record,
  refuses to run at all while a passage is under way (it would be driving that same live passage through the replay's
  detector at the same time), and can be cancelled mid-way without losing what it already reconstructed. Data is matched
  to this server's own vessel identity by default, overridable (`influxSelfContext`) for running it from a different
  Signal K server than the one that wrote the history; a mismatch fails with the vessel contexts actually found, rather
  than reconstructing nothing with no explanation. An InfluxDB that never answers — unreachable, or overloaded — fails
  after 30 seconds with the actual connection problem, rather than hanging indefinitely on a generic "fetch failed". A
  quick first pass reads one mean speed per minute to find when the boat moved, and only those stretches are then
  fetched — one value per track interval — and replayed, committing once per ten simulated minutes, and the page sums up
  what a run added (passages, distance, engine and sail time, track points, events): a month now takes seconds rather
  than the best part of an hour, and no longer holds every raw reading of the range in memory. Requests stay bounded (a
  week for the scan, six hours for a stretch) with a short pause between them, so a multi-week reconstruction cannot
  overwhelm a database sharing a resource-constrained host (a Raspberry Pi) with Signal K itself; cancelling works at
  any stage. A replay wakes the place-naming lookup immediately once it finishes, rather than leaving
  newly-reconstructed departures and arrivals waiting out whatever backoff that chain was already in. Signal K alarms
  are not reconstructed, since a typical InfluxDB history does not archive notifications the way it does a numeric
  reading, nor are weather events while the boat lay still between passages, nor the extra track points live recording
  adds on turns and speed changes.

### Fixed

- The arrival instrument snapshot (`entry_end`) is now dated from the moment the passage actually ended, not from the
  later tick that found out about it once the stop had held past the closure threshold (up to `stopClosureMinutes`) — it
  could otherwise sort after an hourly reading taken during that wait, even though the passage had already ended before
  that reading was taken.

## [1.2.0] - 2026-09-15

### Added

- The tablet app's handwriting pad now fills the whole screen and has a toolbar: fine pen, thick pen, highlighter,
  eraser, undo and a choice of colour (kept to the theme's colour in night mode). The eraser removes only the points it
  touches, splitting a stroke instead of deleting all of it; undo now steps back through erasing too, not just strokes.
  A stroke's colour and tool travel with it to the webapp's timeline and the PDF export, not just the tablet.

### Fixed

- The tablet app's stylus canvas now prevents the default action on every contact, not just the pen's — a resting palm's
  touch was left to the browser, which could hijack it as a gesture and cancel the pen's in-progress stroke, or show a
  native text-selection highlight over the canvas. iOS Safari's long-press selection callout on the canvas needed the
  whole entry app, not just the canvas, to opt out of selection to reliably stay away, plus blocking
  `selectstart`/`contextmenu`/`dragstart` directly since the CSS alone is unreliable on some iOS versions.
- Quickly lifting and reapplying the pen could have its next stroke silently dropped: the previous contact's pointerup
  can arrive after the next one's pointerdown, which read as "still drawing" and refused to start the new stroke.
- Worked around an iPadOS Safari/Scribble bug that could swallow a pen's pointer events mid-stroke, dropping strokes or
  having them mistakenly typed into the comment field, by also preventing the canvas's underlying touch events directly,
  not just the pointer ones.
- An autopilot engagement, disengagement or mode change now takes an instrument snapshot like every other automatic
  event, instead of logging the change with no conditions attached.

## [1.1.0] - 2026-09-15

### Added

- A summary above the logbook's day-grouped list: number of passages, total distance and total time, across every
  passage logged rather than just the pages currently loaded (`GET /entries/stats`).
- Tide forecast: fetched near the departure position for the next 24 hours when a passage opens (Open-Meteo Marine, free
  and keyless, configurable and can be turned off), shown on the passage page with the departure's place, the date, time
  and height of each high/low tide, and the water height curve. Sits next to the engine/sail card, each taking about
  half the width on a wide screen instead of the full width. Heights are relative to mean sea level, not the chart datum
  nautical tide tables use, and the app says so (`datum: "msl"` in the API).
- Editing and deleting logbook lines from the webapp's passage page: any line's comment can be corrected, and a
  manoeuvre or note the crew logged themselves can be deleted (automatic lines — alarms, autopilot, weather, corrections
  — can only be annotated).
- Highest speed and wind seen on a passage, shown alongside the average speed on the passage page
  (`maxSpeed`/`maxWindSpeed` in the API). Wind (true and apparent) and heading now ride along with every track point,
  not just the hourly instrument snapshot, so a gust between snapshots is no longer missed.
- Automatic engine/sail switches now show as a line in the passage log, not just on the engine/sail strip, with the
  conditions at that moment (`propulsion_change` event).
- Facsimile PDF logbook: A4 landscape, a page per day in ship's time, with time, position, course, speed, wind,
  barometer, depth, engine or sail and remarks; departure and arrival lines with passage totals, day totals, handwritten
  notes drawn. Downloadable from the export page in the webapp's language and the device's time zone.
- Engine hours of every engine: each engine's hour counter is recorded in readings, shown at departure and arrival with
  the hours run on the passage page and in the PDF, and exported as one CSV column per engine and in the JSON
  (`engineRuntimes`).
- One PDF per passage in the USB copy, in the new logbook language and ship's time zone settings. Existing copies gain
  their PDFs at the next copy.
- Screenshots for the Signal K App Store listing (`signalk.screenshots` in `package.json`).

### Changed

- The tablet app's comment and delete actions on a recent entry are now icon buttons, keeping the same touch target
  size.
- Times are shown on the 24-hour clock in English too.

### Fixed

- The log reading in instrument snapshots now comes from `navigation.log` (the total, non-resettable distance log), not
  `navigation.trip.log`, which a crew resetting the trip counter could zero out mid-passage.
- Renaming a departure or arrival now also renames that place on every later passage that already reused it, as
  documented; an earlier passage keeps the name it recorded.
- An alarm's message is no longer repeated as its comment in the passage log.
- The arrival correction field no longer appears, and is refused by the API (`409 entry_active`), on a passage still in
  progress — it has no arrival yet, only a moving last-seen position.
- A note or handwritten sketch logged live now takes an instrument snapshot too, like a manoeuvre already did, so the
  conditions it was written in show in the log.
- The App Store icon (`signalk.appIcon`) pointed at a non-existent `icon.svg` at the package root; the icon has always
  lived at `public/icon.svg`.

## [1.0.0] - 2026-09-13

First release.

### Added

#### Logbook

- One logbook entry per passage, opened when the boat gets under way and closed when it arrives, with a configurable
  tolerance for short stops (30 minutes by default).
- Under way or stopped decided from `navigation.state` published by
  [signalk-autostate](https://github.com/meri-imperiumi/signalk-autostate), or from speed over ground averaged over 3
  minutes when it is absent. Departures and arrivals are dated from raw speed, so the passage starts where the boat
  actually left.
- signalk-autostate's value is preferred when another source, such as the boat's own AIS transponder, also publishes
  `navigation.state`. When detection works from speed alone, the apps say why.
- Passages closed at their last movement after a power cut; passages split by a long stop can be merged back.
- GPS track at a configurable interval (15 s by default), with extra points on turns and speed changes; distance from
  the track.
- Engine and sail periods from engine revolutions, engine state, `navigation.state` or a configurable default, with
  manual correction.
- Instrument readings at departure, every hour on the hour (configurable), at arrival and with each live manoeuvre.
- Automatic events: Signal K alarms and emergencies, autopilot changes, true wind crossing configurable thresholds,
  barometer falling over 3 hours.
- Departure and arrival names from known places, then online geocoding (any Nominatim-compatible service, can be turned
  off); a renamed place is remembered for later passages.

#### Logbook webapp

- Status bar, passages grouped by day, passage page with map (OpenStreetMap and OpenSeaMap), engine and sail periods,
  and the log of readings and events, handwritten notes included.
- Corrections: rename departure or arrival, switch an engine or sail period, close, merge and delete passages.
- Export of the whole logbook or a date range as JSON, CSV (nautical units) or GPX.
- English and French.

#### Tablet entry app

- Installable app at `/signalk-chiplog/entry/`, designed for gloves and wet fingers, with a red night mode.
- Manoeuvre shortcuts, with the sail picked on a sail change; casting off or weighing anchor opens the passage before
  the boat moves.
- Keyboard notes and stylus handwriting with pressure and palm rejection.
- Undo and comment right after each entry; latest entries with edit and delete.
- Entries kept on the tablet while the Wi-Fi is down and sent in order when it is back, never twice.
- Signal K device access requests when security is enabled; offline start-up over HTTPS.

#### Abandon-ship copy

- One JSON, CSV and GPX file per passage on a USB drive, named to sort by date, written only when new or changed, with
  obsolete files removed.
- Copied automatically every 15 minutes and at each arrival (both configurable), or on demand; a missing drive is
  reported in the plugin status and on the export page.

#### API and data

- REST API under `/plugins/signalk-chiplog/api`, documented in [docs/API.md](docs/API.md).
- Single SQLite database through Node's built-in `node:sqlite`: no native module to build.

[Unreleased]: https://github.com/ricard33/signalk-chiplog/compare/v2.23.2...HEAD
[2.23.2]: https://github.com/ricard33/signalk-chiplog/compare/v2.23.1...v2.23.2
[2.23.1]: https://github.com/ricard33/signalk-chiplog/compare/v2.23.0...v2.23.1
[2.23.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.22.0...v2.23.0
[2.22.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.21.1...v2.22.0
[2.21.1]: https://github.com/ricard33/signalk-chiplog/compare/v2.21.0...v2.21.1
[2.21.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.20.1...v2.21.0
[2.20.1]: https://github.com/ricard33/signalk-chiplog/compare/v2.20.0...v2.20.1
[2.20.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.19.0...v2.20.0
[2.19.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.18.0...v2.19.0
[2.18.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.17.0...v2.18.0
[2.17.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.16.0...v2.17.0
[2.16.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.15.0...v2.16.0
[2.15.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.14.0...v2.15.0
[2.14.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.13.0...v2.14.0
[2.13.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.12.0...v2.13.0
[2.12.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.11.0...v2.12.0
[2.11.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.10.0...v2.11.0
[2.10.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.9.0...v2.10.0
[2.9.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.8.0...v2.9.0
[2.8.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.7.0...v2.8.0
[2.7.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.6.0...v2.7.0
[2.6.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.5.1...v2.6.0
[2.5.1]: https://github.com/ricard33/signalk-chiplog/compare/v2.5.0...v2.5.1
[2.5.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.4.0...v2.5.0
[2.4.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.3.1...v2.4.0
[2.3.1]: https://github.com/ricard33/signalk-chiplog/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/ricard33/signalk-chiplog/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/ricard33/signalk-chiplog/compare/v1.2.0...v2.0.0
[1.2.0]: https://github.com/ricard33/signalk-chiplog/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/ricard33/signalk-chiplog/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/ricard33/signalk-chiplog/releases/tag/v1.0.0
