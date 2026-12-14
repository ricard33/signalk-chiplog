# REST API

The plugin registers its routes through `registerWithRouter`, so everything below is mounted at:

```text
/plugins/signalk-chiplog/api
```

and, except for the webapp's own maintenance routes, a second time under the versioned prefix that other clients use
(see [Versioning](#versioning)):

```text
/plugins/signalk-chiplog/api/v1
```

The `/api` prefix keeps the plugin's routes clear of `GET /plugins/signalk-chiplog` and
`GET`/`POST /plugins/signalk-chiplog/config`, which the Signal K server reserves. The tablet PWA is a static webapp at
`/signalk-chiplog/entry/` and uses this API.

Implemented in [`lib/api.js`](../lib/api.js); the behaviour described here is covered by the tests in
[`test/`](../test).

## Versioning

The API is versioned so that a client and the plugin can be updated apart — a companion app through its stores, the
plugin through the Signal K appstore.

- **`/api/v1` is the contract.** Every route below is mounted there too, except the online backup (`/cloud-sync…`), the
  USB copy (`/export/usb`), the summary email (`/summary-mail`, `/entries/:id/summary-mail`) and the retrospective
  analysis (`/replay…`), which only the plugin's webapp uses. The access level of a route is the same under both
  prefixes.
- **`/api` without a version** is the webapp's: it serves the same routes today, but may change with the webapp, freely.
- **Evolution.** A field or a route added stays in `v1`; a breaking change makes a `v2`, with `v1` kept alongside for a
  transition period.
- **Discovery.** [`GET /state`](#get-state--readonly) gives `apiVersions` (`[1]`), `pluginVersion` and `features`:
  `plans`, `defects`, `changes`, `endTanks` (2.16), `planCompanion` (2.17), `propulsionSwitch`, `importEvents` (2.23) —
  what was added to `v1` after it first shipped (2.15). `schemaVersion` stays the database's migration level, not an API
  version.
- **Unknown fields** are still refused with `400`. A client therefore sends a field or calls a route of a feature only
  once `features` names it, and reads a response field it does not know as optional. Against an older plugin, a feature
  missing from `features` stays on the client's side, with a word to the user, rather than failing.
- **Machine-readable description.** [`GET /openapi.json`](#get-openapijson--readonly) is the OpenAPI 3 document of `v1`,
  which the Signal K server also lists among its API documents (`getOpenApi`). A client is generated from it.

## Conventions

**Access levels.** Signal K gives routes registered directly on the router **admin** authentication;
`router.access('readonly')` and `router.access('readwrite')` open them further. The policy here:

| Level       | What it covers                                                                                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `readonly`  | Reading the logbook and exporting it                                                                                                                            |
| `readwrite` | What the crew does underway: annotations, manoeuvres, closing an entry, correcting a name or a propulsion segment                                               |
| admin       | Destructive or configuration-shaped operations: importing a passage, deleting entries and places, managing shortcuts, triggering a USB write or a summary email |

Corrections are `readwrite` rather than admin on purpose — a crew member at the helm has to be able to fix a wrong place
name or a mis-detected engine segment without an admin login.

On a server too old to provide `router.access()`, every route falls back to admin-only: the plugin stays usable, at the
cost of requiring an admin login for reads.

**JSON is `camelCase`**, mapped from the `snake_case` columns of the [data model](DATA_MODEL.md). Positions are
`{ "lat": …, "lon": … }` in decimal degrees, or `null`.

**Units are Signal K SI units** — radians, m/s, metres, seconds. Conversion to degrees, knots and nautical miles belongs
to the client; the CSV export is the one exception (see [Export](#export)). Timestamps are ISO 8601 UTC; any parseable
timestamp is accepted in requests and normalised to millisecond precision.

**Collections** all share one envelope, `{ total, limit, offset, items }`, with `limit` from 1 to 500 (default 50) and
`offset` ≥ 0.

**Unknown fields** in a request body are rejected with `400` rather than ignored, so a client typo fails loudly.

**Errors** return the matching HTTP status with a body of:

```json
{ "error": { "code": "entry_already_closed", "message": "Entry 42 is already closed" } }
```

| Status | When                                                               | Codes                                                                                                                                                                                                                                                                        |
| ------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | Malformed request                                                  | `invalid_request`, `unknown_manoeuvre_type`                                                                                                                                                                                                                                  |
| `404`  | Unknown resource                                                   | `entry_not_found`, `event_not_found`, `place_not_found`, `propulsion_segment_not_found`, `manoeuvre_type_not_found`, `crew_member_not_found`, `plan_not_found`, `defect_not_found`, `tide_not_found`, `weather_not_found`                                                    |
| `409`  | The request conflicts with current state                           | `no_passage`, `entry_active`, `entry_already_closed`, `entry_overlaps`, `entries_not_consecutive`, `entry_has_plan`, `manoeuvre_type_exists`, `builtin_manoeuvre_type`, `usb_export_not_configured`, `usb_export_unavailable`, `summary_mail_failed`, `constraint_violation` |
| `410`  | A changes cursor this logbook never gave                           | `cursor_expired`                                                                                                                                                                                                                                                             |
| `500`  | Unexpected failure — detail goes to the server log, not the client | `internal_error`                                                                                                                                                                                                                                                             |
| `503`  | The plugin is disabled or stopped                                  | `plugin_not_started`                                                                                                                                                                                                                                                         |

The server registers plugin routes once and never removes them, so they keep answering while the plugin is disabled —
with `503` until it is started again.

## Plotter extension discovery

On servers supporting `app.registerResourceProvider`, Chiplog contributes a read-only `signalk-chiplog` manifest to
`/signalk/v2/api/resources/plotterExtensions`. It declares API version `1`, requires `panels.iframe` and `buttons`, and
optionally uses `nightMode`. The `helm-entry` iframe panel uses `/signalk-chiplog/entry/?plotterExtension=1` with
`keepAlive`; `open-helm-entry` toggles it from `mapToolbar`. The resource is unavailable while Chiplog is stopped, and
writes/deletes are rejected. This does not change the REST endpoints or permissions below.

## Plugin state

### `GET /state` — `readonly`

What the UI needs to render its header, in one call.

```json
{
  "activeEntryId": 42,
  "detection": "autostate",
  "motion": "underway",
  "propulsion": "engine",
  "engines": [{ "id": "port", "running": true }],
  "stateIssue": null,
  "schemaVersion": 26,
  "logbookId": "37ff7ef8-28e8-4a28-9277-c34df9391976",
  "apiVersions": [1],
  "pluginVersion": "2.17.0",
  "features": ["plans", "defects", "changes", "endTanks", "planCompanion", "propulsionSwitch", "importEvents"]
}
```

As of the last detection cycle, at most 15 seconds old:

- `detection` is `autostate` while a current, recognised `navigation.state` is driving detection — which is what
  `signalk-autostate` provides — and `fallback` when the speed fallback is (SPEC §4.2). The UI must show the
  degraded-mode indicator in the latter case (SPEC §2).
- `motion` is `underway`, `stopped`, or `unknown` when there is no current data to decide.
- `propulsion` is `engine` or `sail` while under way — from engine data, `navigation.state` or the configured default
  (SPEC §4.2) — and `null` otherwise.
- `engines` lists the engines Signal K publishes (`propulsion.<id>`), each `running`, stopped (`false`), or `null` when
  there is no fresh data; empty when the boat has none.
- `activeEntryId` is `null` when no passage is open.
- `stateIssue` says why `navigation.state` is not followed, and is `null` in `autostate` mode: `{ "reason": "absent" }`
  when nothing publishes it; otherwise `{ reason, source, value, updatedAt }` with `reason` `pending` (a `null` value,
  as signalk-autostate publishes while starting), `stale` (not updated for 20 minutes) or `unrecognised` (a value such
  as `default`). `source` is the Signal K source reference, `null` when the server gives none. When signalk-autostate is
  among several sources of `navigation.state`, its value is the one used.

`logbookId` identifies this logbook (the one the online backup files it under, SPEC §4.17): a client that keeps a copy
tells by it that it is talking to another logbook — a reinstalled plugin, another boat — and starts again.
`apiVersions`, `pluginVersion` and `features` are described under [Versioning](#versioning).

### `GET /openapi.json` — `readonly`

The OpenAPI 3.0 document of `v1` ([`lib/openapi.js`](../lib/openapi.js)): every `v1` route with its parameters, bodies
and responses, its Signal K access level as `x-signalk-access`, and `servers` set to `/plugins/signalk-chiplog/api/v1`.
Request bodies are described closed (`additionalProperties: false`), as the server refuses unknown fields; responses
open, as a field may be added within `v1`. `test/openapi.test.js` fails when a `v1` route is missing from it, or
described at another access level.

## Entries

### `GET /entries` — `readonly`

Query: `from` (inclusive) and `to` (exclusive), both filtering on `startTime`; `limit`, `offset`.

Newest first. Day grouping (SPEC §3.2) is done by the client, which is why a flat list is returned.

### `GET /entries/stats` — `readonly`

Query: `from`/`to`, filtering the same way as `GET /entries`.

```json
{ "count": 42, "distance": 1234567, "duration": 456789 }
```

Totals across every entry the range matches, not just a loaded page: the number of passages, the summed `distance`
(metres), and the summed elapsed time (seconds) — each entry's `endTime` minus `startTime`, `now` for one still open.
For a summary line above the day-grouped list.

### `GET /statistics` — `readonly`

Query: `from`/`to`, filtering on `startTime` like `GET /entries`. The figures of the statistics page (SPEC §4.14):

```json
{
  "count": 42,
  "distance": 1234567,
  "duration": 456789,
  "engineDuration": 54000,
  "sailDuration": 370800,
  "fuelConsumption": 0.045,
  "firstTime": "2026-03-14T07:30:00.000Z",
  "lastTime": "2026-09-13T15:47:30.000Z",
  "maxSpeed": 5.2,
  "maxWindSpeed": 14.5,
  "maxWindApparent": false,
  "longestNonStop": {
    "entryId": 12,
    "startTime": "2026-08-02T06:10:00.000Z",
    "endTime": "2026-08-02T18:40:00.000Z",
    "distance": 84500,
    "duration": 45000,
    "startPlaceName": "La Rochelle (Les Minimes)",
    "endPlaceName": "Gijón"
  },
  "countries": [{ "code": "FR", "firstTime": "2026-03-14T07:30:00.000Z" }],
  "top": { "duration": [], "distance": [], "averageSpeed": [], "maxSpeed": [], "maxWindSpeed": [] }
}
```

- `count`, `distance` (metres) and `duration` (seconds) are those of `GET /entries/stats`; a passage in progress counts
  up to now everywhere. `firstTime` is the earliest start and `lastTime` the latest end, or `null` when nothing matches.
- `engineDuration` and `sailDuration` (seconds) sum those of the passages; stops count in neither. `fuelConsumption`
  (m³) is the engine time multiplied by the configured `engineFuelRate`, or `null` when none is set.
- `maxSpeed` and `maxWindSpeed` are in m/s, `null` when no passage has a reading. The wind is true wind, or apparent
  where a passage had no true one; `maxWindApparent` says which it is for the strongest.
- `longestNonStop` is the greatest distance of a stretch between two stops — a passage cut at each of its `stopover`
  events, each stretch measured from its track — or of a whole passage that never stopped. `startTime` of a stretch that
  follows a stop is the first track point after it. Its place names are those of the passage, or the stopover's. `null`
  when there is no track distance at all.
- `countries` lists the upper-case ISO 3166-1 alpha-2 code of every place a departure or arrival in the range was at,
  each with the time of its first visit, in that order. A place whose country is not known is left out.
- `top` holds up to five passages for each ranking, the highest first. Each has the same shape:

  ```json
  {
    "id": 12,
    "startTime": "2026-08-02T06:10:00.000Z",
    "endTime": "2026-08-02T18:40:00.000Z",
    "startPlaceName": "La Rochelle (Les Minimes)",
    "endPlaceName": "Gijón",
    "startPlacePending": false,
    "endPlacePending": false,
    "distance": 84500,
    "duration": 45000,
    "averageSpeed": 1.9,
    "maxSpeed": 5.2,
    "maxWindSpeed": 14.5,
    "maxWindApparent": false
  }
  ```

  `averageSpeed` is `distance` over `duration`. A passage with no value for a ranking's figure is left out of it.

### `GET /entries/:id` — `readonly`

One entry, with the counts the detail view needs:

```json
{
  "id": 42,
  "state": "closed",
  "startTime": "2026-09-13T06:12:00.000Z",
  "endTime": "2026-09-13T15:47:30.000Z",
  "stoppedSince": null,
  "startPosition": { "lat": 46.1591, "lon": -1.1522 },
  "endPosition": { "lat": 46.5012, "lon": -1.7899 },
  "startPlaceId": 3,
  "endPlaceId": 7,
  "startPlaceName": "La Rochelle",
  "endPlaceName": "Les Sables-d'Olonne",
  "startPlacePending": false,
  "endPlacePending": false,
  "distance": 68500,
  "engineDuration": 4200,
  "sailDuration": 30330,
  "openedByEventId": null,
  "startTanks": [{ "type": "fuel", "id": "0", "level": 0.8, "volume": 0.096, "capacity": 0.12 }],
  "startBatteries": [{ "id": "house", "voltage": 12.8, "current": -3.2, "stateOfCharge": 0.86 }],
  "endTanks": [{ "type": "fuel", "id": "0", "level": 0.65, "volume": 0.078, "capacity": 0.12 }],
  "createdAt": "2026-09-13T06:12:00.000Z",
  "updatedAt": "2026-09-13T15:47:30.000Z",
  "previousEntryId": 41,
  "nextEntryId": null,
  "counts": { "trackPoints": 1187, "observations": 11, "events": 9 },
  "inGracePeriod": false,
  "maxSpeed": 6.7,
  "maxWindSpeed": 12.9,
  "maxWindApparent": false,
  "crew": [{ "id": 5, "crewMemberId": 3, "name": "Alex Martin", "role": "skipper" }]
}
```

On an active entry, `endPosition` is the last position detection saw — not yet an arrival.

`previousEntryId` and `nextEntryId` are the passages just before and just after this one in the log's order (start time,
then id), `null` for the first and the last, so a page can step from one passage to the next.

`maxSpeed` is the highest speed over ground seen in the track, `null` with none. `maxWindSpeed` is the highest true wind
speed seen, from the track and the instrument snapshots (SPEC §4.5.1) combined, falling back to apparent wind — flagged
by `maxWindApparent` — only for a passage with no true-wind reading at all; `null` with neither.

`startTanks` — `[{ type, id, name?, level?, volume?, capacity? }]` — and `startBatteries` —
`[{ id, name?, voltage?, current?, stateOfCharge?, temperature? }]` — are the boat's state noted as the passage opened
(SPEC §4.5.1): ratios, m³, V, A (negative discharging), K, a field absent when not published. `null` when the boat
published none, for a passage opened after the fact (a queued tablet entry, a retrospective replay), or one opened
before migration 11.

`endTanks` (feature `endTanks`) is the tanks again as the passage ended, shaped like `startTanks`: what it consumed is
the difference. Noted as detection closes the passage, or as the crew closes it with
[close](#post-entriesidclose--readwrite); `null` while the passage is under way, when the boat published none, for a
closure detection only noticed after a restart, and for passages closed before 2.16. Both can be noted by hand with
[`PATCH /entries/:id`](#patch-entriesid--readwrite).

`startPlacePending`/`endPlacePending` mean the name was generated from coordinates (`"46.1234N 1.5678W"`) and online
geocoding has not answered yet (SPEC §4.8); the name may still change on its own. A UI can show it as provisional.
Geocoded names from the public instance are OpenStreetMap data and need its attribution.

`crew` is who was recorded aboard, in the order they were added — see [Crew](#crew) for how it is set. `name`/`role` are
denormalised at assignment time like `startPlaceName`, so correcting or deleting a roster member never rewrites a past
passage's recorded crew.

### `POST /entries` — admin

Adds a finished passage recorded elsewhere, such as another logbook's export, with its log entries and crew — SPEC
§4.15. The webapp's Import page uses it for Chiplog JSON exports. One passage per request, all or nothing: `201` with
the entry as [`GET /entries/:id`](#get-entriesid--readonly) gives it.

```json
{
  "startTime": "2026-08-16T12:16:50.731Z",
  "endTime": "2026-08-16T14:46:54.122Z",
  "startPosition": { "lat": 14.541493, "lon": -61.035652 },
  "endPosition": { "lat": 14.687516, "lon": -61.176903 },
  "startPlaceName": "Les Trois-Îlets",
  "endPlaceName": "Anse Four à Chaux",
  "distance": 23872,
  "startTanks": [{ "type": "fuel", "id": "0", "level": 0.95 }],
  "startBatteries": [{ "id": "house", "voltage": 13.3, "stateOfCharge": 0.6 }],
  "trackPoints": [{ "time": "2026-08-16T12:16:50.731Z", "lat": 14.541493, "lon": -61.035652, "sog": 2.1, "tws": 6 }],
  "observations": [
    {
      "time": "2026-08-16T12:16:50.731Z",
      "reason": "entry_start",
      "position": { "lat": 14.541493, "lon": -61.035652 },
      "airTemp": 300.7
    }
  ],
  "propulsion": [{ "type": "sail", "startTime": "2026-08-16T12:16:50.731Z", "endTime": "2026-08-16T14:46:54.122Z" }]
}
```

- `startTime` and `endTime` are required, `endTime` not before `startTime`. Everything else is optional: the positions
  and place names, `distance` in metres, and the three lists.
- `startTanks` are the tanks as noted at departure, shaped as in `startTanks` of `GET /entries/:id`: `type`, `id`, and a
  `level` (ratio) or a `volume` (m³), with optionally a `name` and a `capacity` (m³).
- `endTanks` (feature `endTanks`) are the tanks as noted at arrival, shaped like `startTanks`.
- `startBatteries` are the batteries as noted at departure, shaped as in `startBatteries` of `GET /entries/:id`: an `id`
  and, of `voltage` (V), `current` (A, negative discharging), `stateOfCharge` (ratio) and `temperature` (K), at least
  one, with optionally a `name`.
- `trackPoints` take `time`, `lat` and `lon` and, when known, `sog`, `cog`, `stw`, `heading`, `tws`, `twd`, `aws` and
  `awa` — the fields of [`GET /entries/:id/track`](#get-entriesidtrack--readonly) points, in Signal K units. `null`, or
  absent, for a reading not made.
- `observations` take `time`, `reason` (`periodic`, `entry_start`, `entry_end` or `event`), `position`, the readings
  above, and `depth`, `pressure`, `airTemp`, `waterTemp`, `tripLog`, `engineRuntime` — the fields of
  [`GET /entries/:id/observations`](#get-entriesidobservations--readonly).
- `propulsion` periods take `type` (`engine` or `sail`), `startTime` and `endTime`. The entry's `engineDuration` and
  `sailDuration` are worked out from them.
- `events` (feature `importEvents`) are the passage's log entries, shaped as in
  [`GET /entries/:id/events`](#get-entriesidevents--readonly): `time`, `type`, and optionally `subtype`, `position`,
  `comment`, `payload`, `source` (`auto` or `manual`, default `manual`) and `clientRef`. Any type but
  `manual_correction`, whose payload points at rows of the logbook it was made in. A note needs its `comment` and a
  drawing its `payload.strokes`, as for `POST /entries/:id/events`; a manoeuvre's `subtype` is kept even when this
  logbook has no such manoeuvre type. A `clientRef` already used here is dropped rather than refused.
- `crew` (feature `importEvents`) is who was aboard: `name` and optionally `role`. Each is tied to the roster member of
  the same name, the roster gaining whoever it lacks, as with [`PUT /entries/:id/crew`](#put-entriesidcrew--readwrite);
  a name given twice counts once.
- Every time in the lists must fall between `startTime` and `endTime`.
- **Names.** A place name is kept as given. With a position, it is tied to the known place within the matching radius
  (`placeMatchRadius`), else to one of the same name within 500 m, else a new place is made of it (`source: "manual"`),
  so later passages from there are named alike. Without a name, a position is named as for a passage detected live: a
  known place, else its coordinates, pending geocoding.
- **Distance** defaults to the sum over `trackPoints`, as for a passage logged live.
- **Nothing is reopened.** The passage is closed by neither detection nor the crew (`closed_by` empty), so a departure
  soon after it starts another passage instead of continuing it.

`409 entry_overlaps` when the passage overlaps one on record, the one in progress included — a passage that ends where
another starts does not. That makes an import safe to repeat: what is already there is refused, whatever else is sent.

### `PATCH /entries/:id` — `readwrite`

Accepts `startTime`, `endTime`, `startPosition`, `endPosition`, `startPlaceName`, `endPlaceName`, `distance`, and
(feature `endTanks`) `startTanks`, `endTanks`.

- `startTanks` and `endTanks` are the tanks noted by hand, for a boat that publishes none — shaped as in
  [`POST /entries`](#post-entries--admin); `null` or `[]` clears them. `endTanks` is refused with `409 entry_active` on
  an entry still in progress.

- `endTime` can only be set on a closed entry — `409 entry_active` otherwise; use
  [close](#post-entriesidclose--readwrite). An end before the start is `400`.
- `endPosition` and `endPlaceName` are likewise refused with `409 entry_active` on an entry still in progress: there is
  no arrival yet, only the last position detection saw, which keeps moving.
- **Renaming a place here is remembered.** Per SPEC §4.8, setting `startPlaceName`/`endPlaceName` also updates the
  nearest known place within the configured matching radius, or creates one, marking it `source: "manual"`; the entry's
  `startPlaceId`/`endPlaceId` then points to it. The next passage starting or ending within the radius reuses the name
  without calling the geocoder. Any other entry that already reused that place, timestamped later than the corrected
  side, is renamed too; one timestamped earlier keeps the name it recorded.
- If the entry has no position on that side, the name is stored on the entry alone and no place is created.
- `null` clears a name or a position.
- Setting a name, or clearing it, ends any pending geocoding for that side: a lookup still on its way will not override
  it. Correcting the position of a side whose name is still pending regenerates that name from the new coordinates and
  looks it up again.

### `POST /entries/:id/close` — `readwrite`

Closes an open entry, with no request body — confirming an arrival, or ending a passage detection has not ended. If
detection has already seen the vessel stop (`stoppedSince`), that is the end time; otherwise it is now. The end position
is the one detection recorded, or failing that the vessel's current position. Unless the arrival already has a name, it
is named as detection would name it: after a known place, or from its coordinates pending geocoding. The tanks are noted
as `endTanks`. `409 entry_already_closed` if it is already closed.

A closed entry is final: detection does not reopen it, whether the boat is still moving or leaves again soon after — the
next passage starts at the next real departure. An entry detection closed, by contrast, is reopened by a departure
within `stopClosureMinutes` of its end (SPEC §4.2), which also means `stoppedSince` is only ever set on an entry opened
by casting off that has not moved yet.

While that grace period runs, closing the entry detection closed is accepted and makes the closure final: the end time,
position and arrival reading stay as detection recorded them, only `closed_by` becomes the crew. `GET /entries/:id` says
whether this is still possible with `inGracePeriod`. Once a departure would no longer reopen the entry, or a later
passage has started, `409 entry_already_closed` again.

### `POST /entries/:id/merge` — `readwrite`

```json
{ "withEntryId": 43 }
```

Manual concatenation of two passages (SPEC §3.1), for when a stop outlasted the tolerance but was really the same
outing.

- **The earlier entry survives**, whichever of the two the request is addressed to, so the passage keeps its id and
  departure. It takes the later entry's end time, end position, end place and state.
- Track points, observations, propulsion segments and events move to it; distances are summed and engine/sail durations
  recomputed from the segments.
- **Crew is unioned onto the surviving entry**, skipping anyone already aboard it — carrying a passage's crew over to
  the next one (see [Crew](#crew)) means the two lists usually overlap.
- **The place the earlier entry had stopped at is kept as a `stopover` event** on the surviving entry, at that stop's
  position, since it would otherwise be overwritten with no trace by the later entry's own end. Not added when that stop
  had no position (and so no place) to begin with.
- The two entries must be consecutive — `409 entries_not_consecutive` — and the earlier one must be closed —
  `409 entry_active`.

Returns the surviving entry.

### `DELETE /entries/:id` — admin

Removes the entry and everything attached to it. `204`.

## Track, observations, propulsion

### `GET /entries/:id/track` — `readonly`

Query `format`: `geojson` (default) or `gpx`.

GeoJSON is a single `Feature`: a `LineString`, a `Point` for a one-point track, or a `null` geometry for an empty one.
`properties` carries the entry's times and place names plus `coordTimes`, the timestamp of each coordinate, and
`readings`, one `{ sog, cog, stw, tws, twd, awa, heading }` per coordinate in the same order (SI units, `null` where not
current when sampled) — the webapp's position scrubber reads these rather than fetching each point on its own; a point
recorded before migration 9 has `stw: null`. GPX 1.1 is served as `application/gpx+xml`.

### `GET /entries/:id/observations` — `readonly`

The instrument snapshots behind the facsimile PDF, oldest first. Paginated. `reason` is `entry_start`, `periodic`,
`entry_end` or `event` (SPEC §4.5.1); readings that were not current when the snapshot was taken are `null`.
`engineRuntimes` holds every engine's hour counter in seconds, keyed by Signal K engine id
(`{ "port": 2924700, "starboard": 2873220 }`), or `null` with no counter; `engineRuntime` is the main (or first)
engine's, as before. Snapshots recorded before migration 5 only have `engineRuntime`.

### `DELETE /observations/:id` — admin

`204`; `404` for an unknown id. Deletes one instrument snapshot, whatever its `reason` — a periodic reading, the
`entry_start`/`entry_end` ones, or one taken for an event, which then stays in the log without readings. Nothing else is
recomputed. On an open passage, deleting the most recent snapshot lets the next periodic one be taken as soon as the
last remaining one is a slot old, dated at that moment rather than on the clock boundary.

### `GET /entries/:id/propulsion` — `readonly`

The engine/sail segments, oldest first. Paginated. They cover only time under way, so a stop leaves a gap; the ongoing
segment has `endTime: null`.

### `POST /entries/:id/propulsion` — `readwrite` (feature `propulsionSwitch`)

```json
{ "type": "engine", "engines": { "Port": true, "Starboard": false } }
```

The crew starts or stops an engine by hand: the passage is under `type` from now on. The segment under way ends now and
one of that type begins, flagged `source: "manual"` so that it holds until the engine data itself changes. `engines`
(optional, one to 20 names, each `true` or `false`) says which engine runs; `clientRef` (optional) is the client's id
for the event, which makes a repeated call change nothing. `engines` is kept in the payload of the `propulsion_change`
event this logs (source `manual`). With the type unchanged only the event is logged, which is how one of two engines
stopping is recorded; with nothing changed and no `engines`, nothing happens. Answers the segment under way. `409`
`entry_not_active` unless the passage is in progress, `entry_stopped` while it is stopped.

### `PATCH /propulsion/:id` — `readwrite`

```json
{ "type": "sail" }
```

Corrects a mis-detected segment (SPEC §4.2). The segment is flagged `source: "manual"`, the entry's durations are
recomputed, and a `manual_correction` event is added to the timeline at the segment's start time, with the before and
after in its payload. Setting the type a segment already has changes nothing.

Detection logs its own automatic switches the same way: a `propulsion_change` event, same payload shape, at the
segment's start time, with an instrument snapshot taken for it like a manoeuvre's. Not for the ongoing segment's first
switch when a passage opens — only an actual change partway through.

Correcting the **ongoing** segment holds until the engine data changes: detection does not revert it on its next cycle
just because the sensors — or the configured default — still say otherwise.

### `DELETE /propulsion/:id` — `readwrite`

Deletes a mis-detected segment: the segment before it is extended to the deleted one's end time (an ongoing segment
passes its `endTime: null` on) and flagged `source: "manual"`, and the entry's durations are recomputed. Answers the
extended segment. `409` `first_segment` for the first segment of a passage, which has nothing to extend.

### `GET /entries/:id/landmarks` — `readonly`

```json
{
  "total": 2,
  "limit": 50,
  "offset": 0,
  "items": [
    {
      "id": 2,
      "name": "Phare du Cap-Ferret",
      "kind": "lighthouse",
      "position": { "lat": 44.6459646, "lon": -1.2488154 },
      "lightRange": 40744,
      "osm": { "type": "way", "id": 715849418 },
      "updatedAt": "2026-09-13T08:02:11.000Z"
    }
  ]
}
```

The amers any line of this passage's journal could be read against (SPEC §4.13): those within the area it sailed
through, widened by the furthest an amer is quoted from. Paginated. `kind` is `lighthouse`, `light`, `cape`, `landmark`,
`beacon` or `harbour`; `lightRange` is the nominal range of its light in metres, or `null`.

Which landmark a given position takes, and the bearing and distance from it, are computed by the client —
`public/js/landmarks.mjs`, which the webapp and the PDF logbook share. The list is empty while the area's landmarks have
not been fetched, or with `landmarksEnabled` off: a client then shows the coordinates alone.

### `GET /entries/:id/tide` — `readonly`

```json
{
  "position": { "lat": 46.4383, "lon": -1.6769 },
  "fetchedAt": "2026-09-13T06:12:30.000Z",
  "datum": "msl",
  "points": [
    { "time": "2026-09-13T06:00:00.000Z", "height": 1.9 },
    { "time": "2026-09-13T07:00:00.000Z", "height": 2.7 }
  ]
}
```

The tide forecast fetched near this entry's departure (SPEC §4.5.2): hourly water height in metres, at the position
asked about, for the 24 h starting at departure. `404 tide_not_found` while none has been fetched yet, or none is
available for the position — the two are not distinguished, since there is nothing to show either way. High and low tide
are not a separate field: they are the local peaks and troughs of `points`, derived by the client.

`datum` is always `"msl"` today: heights are relative to mean sea level, the only reference Open-Meteo's
`sea_level_height_msl` offers — not the lowest-astronomical-tide chart datum nautical tide tables use. A client showing
`points` or the derived extremes should say so, as the webapp does, rather than imply a charted "hauteur d'eau".

### `GET /entries/:id/weather` — `readonly`

```json
{
  "position": { "lat": 46.1466, "lon": -1.1686 },
  "fetchedAt": "2026-09-13T08:00:12.000Z",
  "points": [
    {
      "time": "2026-09-13T09:00:00.000Z",
      "windSpeed": 6.2,
      "windDirection": 3.93,
      "windGust": 9.8,
      "pressure": 101600,
      "weatherCode": 80,
      "visibility": 24000,
      "precipitation": 0.0004,
      "cloudCover": 0.75,
      "airTemperature": 291.2,
      "waveHeight": 1.1,
      "waveDirection": 4.71,
      "wavePeriod": 6.5,
      "swellHeight": 0.8,
      "swellDirection": 4.89,
      "swellPeriod": 11,
      "seaTemperature": 289.6,
      "currentSpeed": 0.3,
      "currentDirection": 0.79
    }
  ]
}
```

The marine weather forecast fetched near this entry's departure (SPEC §4.5.3): hourly, in SI units, for the 24 h
starting at departure. Fields are described in the [data model](DATA_MODEL.md#weather_forecasts-migration-12); any of
them is `null` when the service did not give it — all the sea fields, far from the sea. Wind, wave and swell directions
are where they come from; the current's is where it flows to. `404 weather_not_found` while none has been fetched yet,
or none is available for the position.

## Events

### `GET /entries/:id/events` — `readonly`

Optional `type` filter. Oldest first. Paginated.

Besides what clients post, the timeline holds events the plugin logs itself — `sk_alarm`, `autopilot`,
`weather_threshold`, `manual_correction`, `propulsion_change`, `stopover` and `heading_change`, with `source: "auto"`;
their subtypes and payloads are listed in the [data model](DATA_MODEL.md#events). An alarm raised at anchor between
passages belongs to the passage that ended there, so its time can be later than that entry's `endTime`.

### `POST /events` — `readwrite`

The endpoint the tablet's manoeuvre shortcuts and annotations hit. The client does not need to know which passage is
open: the server attaches the entry to

1. the passage in progress;
2. failing that, for a **departure manoeuvre** — `cast_off` or `anchor_up` — the passage detection closed less than
   `stopClosureMinutes` before the event, which detection reopens once the vessel moves within that time of the event
   (`openedEntry` is `false`); otherwise a new passage it opens at the event's time (SPEC §4.3). The new passage starts
   stopped, at the event's position, named as detection would name it; detection carries it on as soon as the vessel
   moves, or closes it at the event if the vessel has not left within `stopClosureMinutes`. The start is never earlier
   than the previous passage's end;
3. failing that, the last passage while the vessel is within 1 nm of its arrival — a note in the marina belongs to the
   passage that ended there;
4. otherwise the request is refused with `409 no_passage`.

```json
{
  "type": "manoeuvre",
  "subtype": "reef_in",
  "comment": "25 kn, second reef",
  "payload": { "sail": "main" },
  "clientRef": "3f6c1a52-8f0e-4a0e-9d43-2a1c5d4b7e10"
}
```

Accepts `type`, `subtype`, `comment`, `payload`, `time`, `position`, `clientRef`:

- `time` defaults to now and `position` to the vessel's position at that time, so a shortcut button is a single call
  with no client-side clock or GPS; pass `"position": null` to record none. For a past `time` — an entry replayed from
  an offline queue — the position is the nearest track point within 2 minutes, else the current position if `time` is
  within 5 minutes of now, else none.
- `clientRef` (1–100 characters) is an idempotency key: posting a `clientRef` already logged answers `200` with that
  event and changes nothing, so a retry after a lost response neither duplicates the entry nor opens a second passage.

Answers `201` with the event — `entryId` says where it went — plus `"openedEntry": true` when it opened the passage.

A client-created event posted without `time` also takes an instrument snapshot (`reason: "event"`) at the event's time,
so the log shows the conditions it was made in — a manoeuvre, a keyboard note, or a handwritten one. Posted with a
`time` (an entry replayed from an offline queue), no snapshot is taken: current readings say nothing about a moment
already past.

Clients may create three types; the others are produced by the plugin itself:

| `type`                   | Requires                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `manoeuvre`              | `subtype`, the key of an existing manoeuvre type — `400 unknown_manoeuvre_type` otherwise                              |
| `text_annotation`        | `comment`                                                                                                              |
| `handwritten_annotation` | `payload.strokes`: `[{ "points": [{ "x", "y", "t", "pressure"? }], "color"?, "tool"?, "width"? }]`, non-empty, numeric |

A stroke's `color` (`"#rrggbb"`), `tool` (`"pen"` or `"highlighter"`) and `width` (canvas pixels, before pressure
scaling) are optional — a note drawn before the tablet's toolbar existed has none, and is shown in the current text
colour at a default width. `tool: "highlighter"` is the only one drawn translucent, wherever the note is later shown.

A `watch_change` manoeuvre may carry `payload.crew`: the names of the crew members on watch from its time on (as the
crew list names them), an empty array once the watches have ended. The entry app and companion apps log it so; the log
reads it as "on watch: …", and the latest one among a passage's events says who is on watch now. Without `payload.crew`
it is a plain watch change.

**Companion app records.** A companion app logs what it adds to the journal under way — a reroute, a check-list at sea,
a threshold crossed — as `text_annotation` with a `subtype` of its own, prefixed `companion.` (`companion.reroute`,
`companion.checklist`, …), a readable `comment` and its structured detail in `payload`. What belongs to the plan rather
than the passage (the go/no-go decision, the briefing, the debriefing) goes in the plan's `companion` object instead.
The plugin stores them like any annotation and needs no change for a new one.

`companion.observation` is a weather reading taken by hand, logged by the entry app and companion apps: its `payload`
holds any of `windForce` (Beaufort, 0–12), `windDirection` (radians, true, in steps of an eighth of a turn), `seaState`
(Douglas, 0–9), `visibility` (`good`, `moderate`, `poor` or `fog`), `pressure` (pascals, as read on the boat's
barometer) and `cloudCover` (oktas, 0–8); the `comment` says it in words. The `weather_observation` manoeuvre type is
the shortcut that opens the form for it.

### `POST /entries/:id/events` — `readwrite`

The same as [`POST /events`](#post-events--readwrite), for a given entry — open or closed — with no attachment rule.
`clientRef` and the snapshot behave the same; the response has no `openedEntry`.

### `PATCH /events/:id` — `readwrite`

Accepts `time`, `comment`, `subtype`, `payload`, and validates the result by the same rules as creation. On an event the
plugin produced (`sk_alarm`, `autopilot`, `weather_threshold`, `manual_correction`, `propulsion_change`, `stopover`,
`heading_change`), only `comment` may change — annotating an alarm is fine, rewriting it is not.

A new `time` redates the event, which unmoors it from where the crew was when they logged it:

- Its `position` is read back from the passage's own track, the nearest point within 2 minutes, and is `null` when the
  track recorded nothing that close. The vessel's present position is never reused — unlike creation, where a `time`
  within 5 minutes of now still falls back to it, since that is an entry replayed from the tablet's queue.
- The instrument snapshot taken when the event was first logged is dropped, unless another event of the passage still
  stands at that time: those readings belong to the moment the button was pressed, not to the moment the event is moved
  to.
- `400` if the time is in the future, if it falls outside the passage's `startTime`…`endTime` (the present, while the
  passage is open), or if the event is the departure manoeuvre that opened the passage — correct that passage's
  `startTime` instead, with [`PATCH /entries/:id`](#patch-entriesid--readwrite).

### `DELETE /events/:id` — `readwrite`

`204`. Deleting the departure manoeuvre that opened a passage, while the vessel has not moved yet and nothing else was
logged in it, deletes that passage too: this is how a mistaken "Cast off" is undone. An `sk_alarm` event is logged in
pairs — the notification reaching `alarm`/`emergency`, and the one that later cleared it — so deleting either takes the
other with it; an escalation from `alarm` to `emergency` is not a pair (both are critical) and is left alone.

The instrument snapshot taken when the event was logged (an observation with reason `event`) is deleted with it, unless
another event of the passage still stands at the same time.

## Places

### `GET /places` — `readonly`

The gazetteer, for a management screen, sorted by name — accent- and case-insensitively, so "Île de Ré" sorts among the
I's. Paginated.

Each place carries `countryCode`, the upper-case ISO 3166-1 alpha-2 code of the country it is in, or `null` while it is
not known — geocoding is off, or has not answered yet, or the position is not in any country. It is filled in by the
same background lookup as pending names (SPEC §4.8) and is not editable.

### `PATCH /places/:id` — `readwrite`

```json
{ "name": "Port des Minimes" }
```

Marks the place `source: "manual"`, which makes the name authoritative for later passages within the radius. Past
entries are untouched.

### `DELETE /places/:id` — admin

Entries that referenced it lose the reference but keep their recorded names. `204`.

## Manoeuvre shortcuts

### `GET /manoeuvre-types` — `readonly`

Ordered by `sortOrder`. Disabled types are included, so a settings screen can show them. Paginated.

### `POST /manoeuvre-types` — `readwrite`

```json
{
  "key": "spinnaker_up",
  "label": "Hoist spinnaker",
  "icon": null,
  "sortOrder": 110,
  "enabled": true
}
```

`key` is 1–40 lowercase letters, digits or underscores; `label` is required. `sortOrder` defaults to after the last
type. `409 manoeuvre_type_exists` for a taken key. Answers `201`.

### `PATCH /manoeuvre-types/:key` — `readwrite`

Accepts `label`, `icon`, `sortOrder`, `enabled` — on built-in types too. The key cannot change.

### `DELETE /manoeuvre-types/:key` — `readwrite`

`409 builtin_manoeuvre_type` for a built-in; disable it instead. Events that used a deleted type keep their `subtype`.
`204`.

## Crew

The crew list (SPEC §4.11): a global, editable roster, and the entry-scoped list of who was aboard a given passage.

### `GET /crew` — `readonly`

The roster, sorted by name — accent- and case-insensitively, like [places](#places). Paginated.

### `POST /crew` — `readwrite`

```json
{ "name": "Alex Martin", "role": "skipper" }
```

`name` is required; `role` is free text, optional. Anyone aboard can add a name here, not just an admin — the same
reasoning as a place-name correction (§4.8): a crew member at the helm has to be able to extend the roster without an
admin login. Answers `201`.

### `PATCH /crew/:id` — `readwrite`

Accepts `name`, `role`. A passage that already recorded this person keeps the name and role as they stood at the time
(see `PUT /entries/:id/crew` below).

### `DELETE /crew/:id` — `readwrite`

Removing someone from the roster is `readwrite` too, not `admin` — unlike `places` — so the crew can correct the roster
from the tablet without an admin login. Passages that already recorded this person keep their name and role. `204`.

### `PUT /entries/:id/crew` — `readwrite`

```json
{ "members": [{ "crewMemberId": 3 }, { "name": "Jo", "role": "crew" }] }
```

Replaces the entry's crew list. Each item either picks an existing roster member by id (`404 crew_member_not_found` if
unknown), or gives a `name` (and optional `role`) that extends the roster — reusing an existing member of the same name
(case- and accent-insensitively) rather than creating a duplicate, the same way an unrecognised place name becomes a new
place.

**Carried over from the previous passage.** When a new passage opens — automatically or by casting off (§4.3) — it
starts with the same crew as the one immediately before it, still adjustable here.

Not a separate read endpoint: an entry's crew is included in [`GET /entries/:id`](#get-entriesid--readonly) as `crew`.

## Plans

Feature `plans` (SPEC §4.18). A planned passage, prepared by a companion app before anything moves, then linked to the
log entry that sails it. Every route is `readwrite` at most: preparing and sailing a passage needs no admin login.

```json
{
  "id": 3,
  "clientRef": "0b7f3a1e-5c2d-4e8f-9a6b-1c2d3e4f5a6b",
  "title": "La Rochelle – Île d'Yeu",
  "status": "ready",
  "departureTime": "2026-09-14T06:00:00.000Z",
  "departurePlaceName": "La Rochelle",
  "departurePosition": { "lat": 46.15, "lon": -1.17 },
  "arrivalTime": "2026-09-14T15:00:00.000Z",
  "arrivalPlaceName": "Port-Joinville",
  "arrivalPosition": null,
  "routeRef": "/resources/routes/6f1b2c3d-0000-4000-8000-000000000001",
  "fallbackRefs": ["/resources/waypoints/aaaa", "/resources/waypoints/bbbb"],
  "criteria": { "maxWindSpeed": 12.9 },
  "companion": { "v": 1, "kinds": ["coastal"] },
  "crew": [{ "crewMemberId": 3, "name": "Alex Martin", "role": "skipper" }],
  "watches": [
    {
      "start": "2026-09-14T06:00:00.000Z",
      "end": "2026-09-14T09:00:00.000Z",
      "crewMemberId": 3,
      "name": "Alex Martin",
      "role": "skipper"
    }
  ],
  "entryId": null,
  "createdAt": "2026-09-12T18:20:00.000Z",
  "updatedAt": "2026-09-12T18:20:00.000Z"
}
```

- `status` is `draft`, `ready`, `active`, `done` or `cancelled`, set by the client; the plugin only changes it when a
  plan is linked to its passage (below).
- `routeRef` and `fallbackRefs` are Signal K resource hrefs — `/resources/routes/<id>` and `/resources/waypoints/<id>`.
  The route and the fallback points are Signal K resources, which a chart plotter such as Freeboard-SK shows; the plan
  only refers to them, and nothing checks that they still exist.
- `criteria` is any JSON object: the no-go criteria the client applied, copied as they stood.
- `companion` (feature `planCompanion`) is any JSON object, or `null`: what the companion app keeps on the plan for
  itself — its own fields, the go/no-go decision, the briefing, the preparation check-lists — so that another device of
  the app finds the plan whole. Chiplog stores and returns it as sent, never reads it, and does not show it; `null`
  clears it. A request without it leaves it as it was.
- `crew` and `watches` are lists of at most 100. In a request, each member is either `{ "crewMemberId" }` — a roster
  member, `404 crew_member_not_found` if unknown — or `{ "name" }`, a name for this plan alone; either may take a
  `role`. A watch adds `start` and `end`, `end` after `start`. The plan stores names and roles as they stand, like a
  passage's crew: correcting the roster later does not rewrite a plan.
- Times are ISO 8601; `arrivalTime` before `departureTime` is `400`.

### `GET /plans` — `readonly`

Planned departure (creation when there is none) newest first. Optional `status` and `entryId` filters — `entryId` finds
the plan of a passage. Paginated.

### `GET /plans/:id` — `readonly`

One plan. `404 plan_not_found`.

### `POST /plans` — `readwrite`

`title` is required; every other field above but `id`, `createdAt`, `updatedAt` is optional. `status` defaults to
`draft`, or `active` when `entryId` is given. `clientRef` (1–100 characters) is an idempotency key, as for events: a
plan made offline and replayed answers `200` with the plan already made, unchanged. `201` otherwise.

### `PATCH /plans/:id` — `readwrite`

Accepts the same fields, but `clientRef`; only those sent change.

**Linking the plan to its passage.** The client logs the departure with [`POST /events`](#post-events--readwrite) — the
answer says `openedEntry` and `entryId` — and then sets `entryId` here. Then:

- the planned `crew`, when there is one, replaces the passage's crew (carried over from the previous passage, SPEC
  §4.11), as [`PUT /entries/:id/crew`](#put-entriesidcrew--readwrite) would — a roster member deleted since is added
  again by name;
- a `draft` or `ready` plan becomes `active`, unless the request sets `status` itself;
- `404 entry_not_found` for an unknown entry, `409 entry_has_plan` when another plan already has it.

`"entryId": null` unlinks it. Deleting the passage unlinks it too; merging two passages carries the later one's plan to
the survivor, unless that one has its own.

### `DELETE /plans/:id` — `readwrite`

`204`. The passage it was linked to is untouched; defects that named it lose the link.

## Defects

Feature `defects` (SPEC §4.18). What broke or needs fixing, noticed under way or after.

```json
{
  "id": 7,
  "clientRef": "a3d1…",
  "title": "Bilge pump",
  "description": "Runs every ten minutes",
  "severity": "major",
  "status": "open",
  "time": "2026-09-14T10:12:00.000Z",
  "fixedAt": null,
  "entryId": 42,
  "planId": 3,
  "eventId": 811,
  "createdAt": "2026-09-14T10:12:00.000Z",
  "updatedAt": "2026-09-14T10:12:00.000Z"
}
```

- `severity` is `minor` (the default), `major` or `critical`; `status` `open` (the default) or `fixed`.
- `time` is when it was noticed, now by default. `fixedAt` is when it was fixed: set to now when `status` becomes
  `fixed` unless given, cleared when it goes back to `open`, and refused with `400` on an open defect.
- `entryId`, `planId` and `eventId` say where it came from, each optional and `404` when unknown. `eventId` is the
  journal line that reported it: the defect takes that line's passage unless `entryId` is given, and `400` if it names
  another. Deleting any of them leaves the defect, without the link.

### `GET /defects` — `readonly`

Newest first, by `time`. Optional `status`, `entryId` and `planId` filters. Paginated.

### `GET /defects/:id` — `readonly`

One defect. `404 defect_not_found`.

### `POST /defects` — `readwrite`

`title` is required. `clientRef` makes the call idempotent, as for plans: `200` with the defect already made, `201`
otherwise.

### `PATCH /defects/:id` — `readwrite`

Accepts the fields above but `clientRef`. Setting `eventId` without `entryId` moves the defect to that line's passage.

## Changes feed

### `GET /changes` — `readonly`

Feature `changes` (SPEC §4.18). What changed after a cursor, for a client keeping a copy of the logbook — offline, on a
tablet — to catch up without reading it all again:

```json
{
  "logbookId": "37ff7ef8-28e8-4a28-9277-c34df9391976",
  "cursor": 1289,
  "more": false,
  "items": [
    {
      "seq": 1288,
      "resource": "event",
      "id": 811,
      "changedAt": "2026-09-14T10:12:00.512Z",
      "deleted": false,
      "item": { "id": 811, "entryId": 42, "type": "text_annotation", "…": "…" }
    },
    { "seq": 1289, "resource": "plan", "id": 2, "changedAt": "…", "deleted": true, "item": null }
  ]
}
```

- Query: `since`, the `cursor` of the previous answer, `0` (the default) for everything; `limit` from 1 to 500 (default
  200). Ask again with the new `cursor` while `more` is `true`.
- Followed resources: `entry` (as in [`GET /entries`](#get-entries--readonly), without the figures of
  `GET /entries/:id`), `event`, `crewMember` (the roster), `entryCrew` (`id` is the entry's, `item` is
  `{ entryId, crew }`, who was aboard), `plan` and `defect`. Track points, instrument snapshots, propulsion segments and
  places are not followed: an `entry` change says the passage moved on, read what is needed of it then.
- **Each object once, as it stands now.** An object changed several times since the cursor appears once, at the place of
  its last change, with its current state. A deleted object appears with `"deleted": true` and `item` `null`, whatever
  deleted it — the API, detection, a merge, a cascade.
- Every write counts, the plugin's own included: an entry under way changes every detection cycle (distance, end
  position), and so shows again each time it is asked for.
- `410 cursor_expired` for a cursor beyond the last change: one from another logbook, or from before the database was
  replaced by an older copy. Start again from `0`. `logbookId`, the same as in [`GET /state`](#get-state--readonly),
  tells a client the logbook changed.

## Export

### `GET /export` — `readonly`

Query: `format` — `json` (default), `csv`, `gpx` or `pdf`; `from`, `to` as for [`GET /entries`](#get-entries--readonly);
for `pdf`, `lang` (`en` or `fr`) and `tz` (an IANA time zone such as `Europe/Paris`), which default to the plugin's
logbook language and time zone — `400` for an unknown value. Served as an attachment named `chiplog.<format>`.

- **`json`** — the complete record, in SI units: `{ exportedAt, schemaVersion, units, entries }`, where each entry
  carries its `trackPoints`, `observations`, `propulsion`, `events`, `landmarks` (as
  [`GET /entries/:id/landmarks`](#get-entriesidlandmarks--readonly) lists them), `weather` (the body of
  [`GET /entries/:id/weather`](#get-entriesidweather--readonly), or `null`) and `crew` (see [Crew](#crew)). This is the
  machine-readable abandon-ship payload (SPEC §4.5).
- **`csv`** — one chronological line per departure, observation, event and arrival: a paper logbook readable in any
  spreadsheet. Unlike everything else, it is **converted to nautical units** — knots, degrees, hPa, °C, nautical miles,
  engine hours — with units in the column names. After the fixed columns, one `engine_runtime_<engine>_h` column per
  engine found in the export (e.g. `engine_runtime_port_h`) keeps each engine's hour counter; `engine_runtime_h` is the
  main or first engine's. Free text that a spreadsheet would execute as a formula is prefixed with `'`.
- **`gpx`** — one track per entry.
- **`pdf`** — the facsimile logbook (SPEC §4.5): A4 landscape, a page per day in the given time zone, with time,
  position — with its bearing from the nearest amer under it (SPEC §4.13) — course, speed over ground, wind, barometer,
  depth, engine or sail and remarks; departures and arrivals with their totals, day totals, handwritten notes drawn. The
  wording is the webapp's, in `lang`.

### `GET /export/usb` — `readonly`

What the USB copy is set to do and how it last went, for the export screen.

```json
{
  "directory": "/media/usb",
  "configured": true,
  "intervalMinutes": 15,
  "onArrival": true,
  "running": false,
  "nextAt": "2026-09-13T16:00:12.000Z",
  "lastSuccess": {
    "at": "2026-09-13T15:45:12.310Z",
    "reason": "scheduled",
    "entries": 12,
    "written": 1,
    "unchanged": 11,
    "removed": 0
  },
  "lastError": null
}
```

- The copy runs by itself every `intervalMinutes` (the first one a minute after the plugin starts, leaving the drive
  time to mount) and, with `onArrival`, when a passage closes — by detection or by hand. `nextAt` is `null` without a
  periodic copy or a directory.
- `reason` is `scheduled`, `arrival` or `manual`. `lastError` — `{ at, reason, code, message }` — is the failure of the
  latest copy, cleared by the next one that succeeds; a failed copy leaves `lastSuccess` as it was. Both are kept in
  memory and start empty when the plugin starts.
- Copies never overlap: a copy requested while one is running waits for it, and requests made meanwhile share a single
  copy after it.

### `POST /export/usb` — admin

Copies the logbook to a `chiplog/` subdirectory of the directory set in the plugin configuration, as one JSON, CSV, GPX
and PDF file per passage, in the same formats as [`GET /export`](#get-export--readonly) restricted to that passage; the
PDF uses the plugin's logbook language and time zone.

- **Names sort by departure**: `<start date>_<start time>Z_<departure>_<arrival>.<format>`, in UTC, with place names
  reduced to ASCII letters, digits and hyphens — e.g. `2026-09-13_0612Z_La-Rochelle_Les-Sables-d-Olonne.json`. A passage
  in progress ends in `underway`; one with no name has `unnamed`; two passages starting in the same minute get `_2` on
  the later one.
- **Incremental.** Only passages that are new or changed since the last export are written. What was exported is
  recorded in `chiplog/.chiplog-export.json`, with a fingerprint of each passage's content, so a correction made later —
  a renamed place, a switched engine period, an edited comment, an alarm added at anchor, a weather forecast arriving
  after departure — rewrites that passage, and so does a change of the logbook language, time zone or vessel name. A new
  plugin version does not. Files already on the drive with no record are kept as they are; a missing file is written
  again.
- **Obsolete files are removed**: those of passages deleted, merged or renamed. Only files named like passage files are
  touched in `chiplog/`.
- Each file is flushed to the device and renamed into place, so pulling the drive never leaves a half-written export.

```json
{
  "directory": "/media/usb/chiplog",
  "entries": 12,
  "written": 1,
  "unchanged": 11,
  "files": ["/media/usb/chiplog/2026-09-13_0612Z_La-Rochelle_Les-Sables-d-Olonne.json", "…csv", "…gpx"],
  "removed": []
}
```

`entries` counts all passages, `written` those whose files were written, `unchanged` those left as they were; `files`
and `removed` list full paths.

`409 usb_export_not_configured` without a configured directory; `409 usb_export_unavailable` if it does not exist —
typically, the drive is not mounted. The copy made here is the same as the automatic one, and waits for one already
running.

## Passage summary email

One email per passage once it is definitively closed (SPEC §4.16), sent in the background by the plugin. These routes
are for the configuration screen; nothing here is needed for the mails to go out.

### `GET /summary-mail` — `readonly`

What the summaries are set up to do and how the last one went.

```json
{
  "enabled": true,
  "configured": true,
  "problem": null,
  "recipients": ["skipper@example.org", "crew@example.org"],
  "lastSuccess": {
    "at": "2026-09-13T16:12:40.100Z",
    "entryId": 42,
    "recipients": ["skipper@example.org", "crew@example.org"]
  },
  "lastError": null
}
```

- `enabled` is the option; `configured` says a relay, a sender and at least one recipient are set, with `problem` naming
  what is missing when they are not. Nothing is sent unless both are true.
- `lastSuccess` and `lastError` — `{ at, entryId, message }` — are kept in memory and start empty when the plugin
  starts.

### `POST /entries/:id/summary-mail` — admin

Sends that passage's summary now, whatever its state and whether or not one has already gone out: how the SMTP settings
are tried without waiting for the next arrival. The passage is then recorded as summarised, so the automatic mail does
not repeat it.

```json
{ "entryId": 42, "recipients": ["skipper@example.org"] }
```

`404` for an unknown passage; `409 summary_mail_failed` when the settings are incomplete or the relay refuses, with the
reason in the message.

## Online backup

The logbook pushed to the online service (SPEC §4.17), in the background. These routes report it and start a run;
nothing here is needed for the backup to happen.

### `GET /cloud-sync` — `readonly`

```json
{
  "enabled": true,
  "configured": true,
  "problem": null,
  "url": "https://api.example.org",
  "costlyLink": false,
  "logbookId": "37ff7ef8-28e8-4a28-9277-c34df9391976",
  "inProgress": { "total": 12, "done": 5 },
  "lastSuccess": {
    "at": "2026-09-13T16:12:40.100Z",
    "sent": 3,
    "light": 0,
    "waiting": 0,
    "deleted": 0,
    "held": 57,
    "places": false,
    "plans": false,
    "defects": false,
    "vessel": false
  },
  "lastError": null,
  "pairing": { "state": "idle" },
  "guest": null,
  "restore": {
    "restoring": false,
    "running": false,
    "possible": false,
    "inProgress": null,
    "lastResult": null,
    "lastError": null
  }
}
```

- `enabled` is the option; `configured` says the service address and the device token are set, with `problem` naming
  what is missing when they are not.
- `url` is the service address configured, `https://app.tibord.com` unless the configuration names another.
- `logbookId` is the identity the service files this logbook's passages under.
- `costlyLink` says the link is declared costly: passages go as light copies (SPEC §4.17). `lastSuccess.light` counts
  those sent that way by the last run, `lastSuccess.waiting` the passages the service does not hold in full yet.
- `inProgress` counts the passages to send or delete in the run under way, `null` between runs.
- `guest` is `null` for a boat paired to an account, or not paired. For a **guest** (SPEC §4.17, "Guest copy") it is
  `{ "tier", "copy", "maxPassages", "viewUrl", "viewQr" }`: `tier` the service's name for the formula, shown and never
  acted on; `copy`, `"summary"` or `"full"`, the most the service takes of this boat; `maxPassages` the number of
  passages it keeps in that shape, `null` for no limit; `viewUrl` the private link to the archive and `viewQr` that
  address as a QR code, in the shape of `claimQr` below. They are those of the service's last answer, `null` fields
  until a run has had one. A boat that has been claimed reports `guest: null` and the service's `copy: "full"`.
- `lastSuccess` gives the passages sent and deleted by the last complete run, those on board, and whether the lists of
  places, plans and defects were sent — plans and defects go, whole like the places, only to a service that says it
  keeps them — and whether the boat's own characteristics were (`vessel`, SPEC §4.17); `lastError` is
  `{ at, message, code }`, `code` being the service's error code when it answered one. Both are kept in memory and start
  empty when the plugin starts.

- `pairing` follows the last pairing since the plugin started: `{ "state": "idle" }`;
  `{ "state": "waiting", "url", "code", "claimUrl", "claimQr", "expiresAt" }` while the code waits to be claimed
  (`claimUrl` is `null` when the service has no public address; `claimQr` is that address as a QR code, its rows as
  strings of `1` for dark and `0` for light, without the margin around — `null` with no address, or one too long);
  `{ "state": "paired", "vesselName", "at" }`; `{ "state": "expired", "at" }`; or
  `{ "state": "failed", "error": { "message", "code" } }`, `code` being `save_failed` when the token came but the
  configuration could not be saved.

- `restore` follows the restore of an earlier logbook (below): `restoring` while one is unfinished — under way
  (`running`) or cut short and waiting to be carried on with; `possible` when one could start, the boat being paired and
  the logbook empty and the boat not a guest (a guest archive cannot be restored from, SPEC §4.17); `inProgress` as
  `{ total, done }` in passages; `lastResult` as `{ at, logbookId, passages, failed, total }` and `lastError` as
  `{ at, message, code }`, both since the plugin started. While `restoring`, the backup does not run.

### `POST /cloud-sync` — admin

Starts a run now rather than at the next interval, and answers the status as above. Asked for by hand, that run sends
every passage in full, even on a costly link. The run goes on in the background, never alongside another.
`409 cloud_sync_not_configured` while the backup is off or not set up.

### `POST /cloud-sync/costly-link` — admin

Declares the link costly or cheap again, saved into the plugin configuration; answers the status. Back to cheap, a run
starts at once.

```json
{ "costly": true }
```

`400` unless `costly` is `true` or `false`; `409 cloud_sync_save_failed` when the configuration could not be saved.

### `POST /cloud-sync/pairing` — admin

Asks the configured service — or the one at `url`, when given — for a pairing code, then waits in the background for it
to be claimed; answers the `pairing` state as above, `waiting`. A pairing already waiting is dropped. The body may be
empty.

```json
{ "url": "https://staging.example.org" }
```

`400` when `url` is given but empty or not an http or https URL; `409 cloud_pairing_failed` when the service cannot be
reached or refuses, with the reason in the message. Once claimed, the address and the token are saved into the plugin
configuration and the backup turns on.

For a **guest** the same call asks for a code that **claims the guest logbook** for an account: the plugin sends its
guest token with the request, so the code attaches that logbook to the account that enters it, instead of making a new
boat. The token is the same afterwards, `guest` becomes `null` and the next run sends everything the plan keeps (SPEC
§4.17). `url` is ignored for a guest: the logbook stays with the service that holds it.

### `DELETE /cloud-sync/token` — admin

Removes the pairing: the device token leaves the plugin configuration and the backup turns off; the service address
stays. Answers the state as `GET /cloud-sync`. The service keeps what it holds, and the device until it is revoked
there. `409 cloud_sync_save_failed` when the configuration could not be saved.

### `POST /cloud-sync/guest` — admin

Archives the logbook online as a guest, with no account (SPEC §4.17, "Guest copy"): asks the configured service for a
guest registration (`POST /v1/guests`, with the logbook's identity and the plugin version), saves the device token and
the address into the plugin configuration as a pairing does, and turns the backup on. Answers the status as above, with
`guest` filled in. The body may be empty. Nothing is sent before this call: the Export page lists what will be, and the
call is its button.

`409 cloud_guest_failed` when the service cannot be reached or refuses, with the reason in the message;
`409 cloud_already_paired` when a token is already set, guest or not; `409 cloud_sync_save_failed` when the
configuration could not be saved.

### `DELETE /cloud-sync/pairing` — admin

Stops waiting for the code to be claimed; answers the `pairing` state.

### `GET /cloud-sync/restore` — `readonly`

The `restore` state as above, with `logbooks`: the earlier logbooks of this boat the service can give back, asked of the
service now. Empty while the boat is not paired; this logbook itself is never listed.

```json
{
  "restoring": false,
  "running": false,
  "possible": true,
  "inProgress": null,
  "lastResult": null,
  "lastError": null,
  "logbooks": [
    {
      "logbookId": "37ff7ef8-28e8-4a28-9277-c34df9391976",
      "passages": 57,
      "firstStart": "2025-04-12T07:30:00.000Z",
      "lastStart": "2026-09-13T08:00:00.000Z"
    }
  ]
}
```

`409 cloud_restore_failed` when the service cannot be reached or refuses.

### `POST /cloud-sync/restore` — admin

Starts bringing an earlier logbook back into this one, in the background; answers the `restore` state. The logbook takes
the identity of the one restored, and its passages their ids (SPEC §4.17).

```json
{ "logbookId": "37ff7ef8-28e8-4a28-9277-c34df9391976" }
```

`400` without a `logbookId`; `409 cloud_sync_not_configured` while the boat is not paired, `409 logbook_not_empty` when
this logbook already holds passages — unless it is that very restore, cut short, being carried on with — and
`409 restore_running` while one is under way, and `409 restore_needs_account` for a guest.

## Erroneous readings

Finding and discarding bad sensor readings (SPEC §4.19). These serve the webapp and are not part of `/api/v1`.

### `GET /readings/suspects` — `readonly`

Readings that stand out, of one passage (`entryId`) or of the passages in a range (`from`, `to`, matched on
`startTime`), newest passage first: `{ items, truncated }`, at most 200 items. Each item is a run of consecutive suspect
readings: `entryId`, `startPlaceName`, `endPlaceName`, `endTime`, `measure` (`trueWind`, `apparentWind`, `speed`,
`waterSpeed` or `position`), `from`, `to`, `count`, and at its worst `time`, `value` (m/s; for `position`, the speed the
jump would take), `typical` (m/s, the higher of the readings just before and after the run; `null` for `position`) and
`position`. Track points and instrument snapshots are both counted.

### `POST /entries/:id/corrections` — admin

Body: `measure`, `from`, `to` (both included), optionally `above` (m/s: only readings over it; not for `position`) and
`preview`. Blanks the readings of `measure` — `tws` and `twd`, `aws` and `awa`, `sog` and `cog`, or `stw` — in track
points and instrument snapshots. `position` deletes the track points, blanks the position of the snapshots and adjusts
the entry's distance. Answers `{ measure, count, max, eventId, distance }`; with `preview: true`,
`{ measure, count, max }` and nothing is written. The correction is logged as a `manual_correction` event, subtype
`readings`, holding the original values. `409 nothing_to_correct` when nothing matches, `409 correction_too_large` over
5,000 readings.

### `POST /events/:id/revert` — admin

Undoes such a correction: values still blank are restored, removed points return, the distance is adjusted and the event
is deleted. `204`. `409 not_revertible` for any other event; `409 revert_blocked` when track points whose values it
restores have since been removed — undo that removal first.

## Retrospective analysis

Reconstructs passages for a past date range from the boat's recorded history — the server's own History API provider, or
a signalk-to-influxdb database (InfluxDB 1.x) read directly — through the same detection pipeline used live (SPEC
§4.10). One reconstruction runs at a time, in the background.

### `GET /replay` — `readonly`

```json
{
  "configured": true,
  "running": true,
  "progress": {
    "from": "2026-01-01T00:00:00.000Z",
    "to": "2026-01-08T00:00:00.000Z",
    "now": "2026-01-03T11:20:00.000Z",
    "phase": "replaying",
    "summary": {
      "passages": 2,
      "distance": 41200,
      "engineDuration": 3600,
      "sailDuration": 9800,
      "trackPoints": 1840,
      "events": 3
    },
    "retry": { "attempt": 1, "of": 3, "message": "InfluxDB at http://influx:8086 did not answer within 30s" }
  },
  "lastResult": null,
  "lastError": null
}
```

- `configured` says whether a history source is usable: with the History API selected, that the server exposes one at
  all; with InfluxDB 1.x, that a host and database are set in the plugin configuration. A server that exposes the API
  but has no provider registered still reports `true`, and the run fails with that as its `lastError`. `progress` is
  `null` while nothing runs.
- `progress.phase` is `"scanning"` while a light pass over the whole range looks for when the vessel moved, then
  `"replaying"` while each window of motion is fetched and run through the detection pipeline (SPEC §4.10);
  `progress.now` tracks whichever phase is in flight — during `"scanning"` it is how far through the range the scan has
  got, during `"replaying"` it is the detector's simulated clock, which jumps over the stretches the vessel lay still.
- `progress.summary` is recomputed after every committed slice (SPEC §4.10) with the same shape as `lastResult.summary`
  below, `null` while still scanning — so the webapp can show what has actually been saved so far rather than only the
  clock position, and a run that then times out still leaves something on screen instead of a bare error.
- `progress.retry` — `{ attempt, of, message }`, `null` outside a retry — appears while an individual history query is
  being retried after timing out (SPEC §4.10), `attempt` counting from 1 up to `of` (3); it disappears again as soon as
  a query gets through. Either history source is bounded and retried the same way.
- The scan reads a week at a time and a window's history two hours at a time, with a short pause between requests, so
  one query cannot overwhelm a resource-constrained host running both Signal K and its history (SPEC §4.10).
- `lastResult` — `{ at, from, to, cancelled?, summary }` — and `lastError` — `{ at, from, to, message, summary }` —
  describe the latest attempt. `summary` — `{ passages, distance, engineDuration, sailDuration, trackPoints, events }`,
  metres and seconds — totals what the run added, including up to a cancellation or a failure; a passage live detection
  opened meanwhile is not counted. Both are kept in memory and start empty when the plugin starts. `lastError.message`
  names the vessel contexts actually found when none match the one configured (SPEC §4.10) — the usual cause of a replay
  that runs to completion but reconstructs nothing — whichever history source was read. A query that times out is
  retried up to 3 times, 5 seconds apart, before `lastError` reports it; passages already committed before the failing
  chunk stay on record, so `lastError.summary` reports them and a follow-up run starting after them does not repeat the
  work.

### `POST /replay` — admin

Body: `{ from, to }`, ISO 8601 timestamps, `to` after `from`. Answers `{ from, to }` as soon as the reconstruction has
started, without waiting for it to finish — poll [`GET /replay`](#get-replay--readonly) for its progress.

`409 replay_not_configured` without an InfluxDB connection configured; `409 replay_running` if one is already running;
`409 replay_navigation_active` if a passage is currently under way, whatever the requested range — the replay drives the
same detector against the same database as live detection, and the two running at once would corrupt that passage;
`409 replay_overlaps` if the range overlaps a passage already on record — nothing is reconstructed in that case, on
purpose (SPEC §4.10).

### `POST /replay/cancel` — admin

Stops the reconstruction in progress, whether it is still scanning history or already replaying; `204`. The range
already reconstructed up to that point stays on record — cancelling does not roll it back. `409 replay_not_running` with
nothing to cancel.
