# Server API Documentation

The server exposes one service endpoint, a configuration endpoint and a configuration change stream.

## Base URL
All APIs are prefixed with `/api`. Unknown `/api/...` paths return `404` with a JSON body.

The API is meant for the dashboard served from the same origin; no CORS headers are sent.

## Errors
Errors are returned as JSON with a matching HTTP status:

```json
{ "error": "Entity not authorized: lock.front_door" }
```

| Status | Meaning |
|--------|---------|
| `400` | Missing or invalid parameters, or a picture download from a private network address. |
| `401` | A change needs the edit password (`"code": "edit_locked"`), or the password entered is wrong (`"code": "wrong_password"`). See [Edit password](#edit-password). |
| `403` | The request targets something not present in `config.yaml` (an entity, an action), or editing is off. |
| `404` | Unknown service, card or API path. |
| `421` | The request was sent to a host name Glassboard doesn't answer to. See [Host names](#host-names). |
| `502` | The upstream service (Home Assistant, Proxmox, ...) returned an error. |
| `503` | The service is not configured in `services.yaml` / environment variables. |
| `500` | Unexpected server error. |

Outside production (`NODE_ENV !== 'production'`) the body also contains a `stack` field.

---

## Host names
Glassboard only answers requests sent to IP addresses, `localhost`, names without a dot (such as `glassboard`), names
that only work inside a home network (`.local`, `.lan`, `.home`, `.home.arpa`, `.internal`) and the names listed in
`ALLOWED_HOSTS`, such as `ALLOWED_HOSTS=dash.example.com,*.home.example.com`. Others get `421`. This stops a website
from pointing a name it owns at your network and using the dashboard through your browser (DNS rebinding).
`/health` always answers. `ALLOWED_HOSTS=*` turns the check off.

---

## 1. Service API
**Endpoint**: `POST /api` with a JSON body (`Content-Type: application/json`)

URL parameters are ignored, other content types answer `415`, and `GET /api` answers `404`: some services
change things, so they can't be reached through a link, an image or a form on another website.
**Description**: Single entry point for all dashboard services. Dispatch is based on the `service` parameter.

| Name | Type | Description |
|------|------|-------------|
| `service` | string | Required. One of the services below. |
| `...params` | mixed | Service-specific parameters. |
| `preview_cards` | array | Optional. Unsaved cards to check the request against, sent by the dashboard while it is being edited. Only used with the edit key (`X-Glassboard-Edit`) while editing is on, and only for that request; draft cards replace saved cards with the same id. Ignored otherwise, so the request is checked against the saved cards. |

Services are added by plugins, listed in `server/plugins/builtin.js` (see [Creating New Cards](CREATING_NEW_CARDS.md#5-add-a-backend-service-optional)).

In demo mode (`demo: true` in `config.yaml`, or `GLASSBOARD_DEMO=true`) every service is answered by the
simulated handlers each plugin gives (in `server/services/demo.js` for the built-in ones) instead, with the same response shapes and validation errors
for missing parameters. Home Assistant actions change the simulated state in memory only.

### `transmission`
- **Parameters**: None.
- **Response**:
  ```json
  {
    "torrents": [
      { "id": 1, "name": "Linux ISO", "progress": 50, "speedDown": "2.00 MB/s", "status": 4, ... }
    ],
    "totalRateDown": 2048000,
    "totalRateUp": 1024,
    "totalCount": 1
  }
  ```

### `media`
- **Parameters**:
  - `start` (string): Start date, `YYYY-MM-DD`.
  - `end` (string): End date, `YYYY-MM-DD`.
- **Response**: Events from all configured Sonarr/Radarr instances, sorted by date.
  ```json
  [
    {
      "id": "sonarr-123",
      "type": "sonarr",
      "title": "Series Name",
      "secondary": "1x05",
      "datetime": "2023-10-27T20:00:00Z",
      "status": "upcoming",
      "url": "http://sonarr.local/series/series-name"
    }
  ]
  ```

### `homeassistant`
States are answered from a live copy that the server keeps over Home Assistant's websocket API, or fetched over
REST while that connection is down, so polling is cheap.
Only entities that appear on an `hacontrol` card, as the `entity_id` of a `thermostat` card, in the first six
`rooms` of a `thermostats` card, as a player or speaker of a `mediaplayer` card, or in a page header widget
(`entity_id` and `entity_id2`, for all pages or a single page), or in the [kiosk options](KIOSK_MODE) can be read. Of
`hacontrol` entities only the configured `on_action` / `off_action` and the control dialog actions below can be called; thermostat entities only accept
the climate actions below.

- **Get several states**: `{ "service": "homeassistant", "endpoint": "states", "entity_ids": ["light.office", "switch.fan"] }`
  returns `{ "light.office": { ...state }, "switch.fan": null }` (`null` when a single state could not be fetched).
  With `"icons": true`, each state also has an `icon` (e.g. `"mdi:lightbulb-off"`): the icon Home Assistant shows for
  the entity, picked like its frontend does (an icon set on the entity, its `icon` attribute, its integration's icon,
  its domain's icon for the device class and state). Without the live connection, only the attribute and a fallback
  per domain are used.
- **Get one state**: `{ "service": "homeassistant", "endpoint": "states/light.office" }`
- **Call an action**: `{ "service": "homeassistant", "endpoint": "services", "entity_id": "light.office", "action": "light.turn_on" }`
- **Control a thermostat**: `{ "service": "homeassistant", "endpoint": "climate", "entity_id": "climate.living", "action": "set_temperature", "temperature": 21.5 }`.
  `action` is one of:
  For a room of a `thermostats` card, the room's `presets`, `hvac_mode`, `min` and `max` apply, falling back to the card's.
  - `set_temperature` with `temperature`, within the card's `min`/`max` if set (`400` otherwise),
  - `set_preset_mode` with `preset_mode`; when the card has `presets`, only their `preset` values (`403` otherwise),
  - `set_hvac_mode` with `hvac_mode` `off` or the card's `hvac_mode` (default `heat`).
- **Control a media player**: `{ "service": "homeassistant", "endpoint": "media", "entity_id": "media_player.living_room", "action": "volume_set", "volume_level": 0.4 }`.
  The entity must be a player or speaker of a `mediaplayer` card, or a kiosk player or `volume_entity`. `action` is one of `media_play_pause`,
  `media_next_track`, `media_previous_track`, `media_seek` (with `seek_position` in seconds), `volume_set` (with
  `volume_level` 0–1), `join` (with `group_members`, other players or speakers of media player cards) and `unjoin`.
- **Load a graph card**: `{ "service": "homeassistant", "endpoint": "graph", "card_id": "temperatures", "range": "24h" }`
  returns `{ "chart": "line", "range": "24h", "minutes": 10, "times": [...], "end": 1793530000000, "series": [{ "entity_id", "name", "unit", "color", "kind", "current", "values": [...] }] }`:
  one value per period (starting at `times`, `minutes` long, the last ending at `end`) for each sensor of the card,
  `null` where there is no data. `range` must be one of the card's ranges (the week comparison ignores it and returns
  14 days). `kind` is `mean` (an average) or `change` (what a meter used). Values come from Home Assistant's long-term
  statistics where it keeps them and from the state history otherwise; answers are cached for 30 seconds.
- **Load a control dialog**: `{ "service": "homeassistant", "endpoint": "details", "entity_id": "group.living_room" }`
  returns `{ "entity": { ...state }, "members": { "light.lamp": { ...state } }, "favorites": { "light.lamp": [{ "hs_color": [24, 85] }, { "color_temp_kelvin": 2700 }] } }`.
  The entity must be on an `hacontrol` card; `members` lists the states of a group's `entity_id` attribute (empty for
  single entities). The entity and member states include their `icon`, as with `"icons": true` above. `favorites` has the favorite colors set in Home Assistant for the lights among them, each with one of
  `hs_color`, `rgb_color`, `rgbw_color`, `rgbww_color`, `xy_color` or `color_temp_kelvin`; lights without favorites
  are left out.
- **Control from a dialog**: `{ "service": "homeassistant", "endpoint": "control", "entity_ids": ["light.lamp"], "action": "turn_on", "brightness_pct": 60 }`.
  Every entity must be on an `hacontrol` card or a member of a group on one (members are read from Home Assistant,
  `403` otherwise); 1–50 entities. `action` is `turn_on` or `turn_off`. Lights are called with `light.turn_on` /
  `light.turn_off` and, for `turn_on`, optional `brightness_pct` (1–100), `color_temp_kelvin` (1000–12000) or
  `hs_color` (`[hue 0–360, saturation 0–100]`); other entities with `homeassistant.turn_on` / `turn_off`.
  Media players on an `hacontrol` card also take `action` `select_source` (with `source`, one of the player's
  `source_list`), `volume_set` (with `volume_level`, 0–1), `volume_up`, `volume_down` and `volume_mute` (with
  `is_volume_muted`, `true` or `false`), called as the `media_player` service of the same name.
- **Kiosk control center**: `{ "service": "homeassistant", "endpoint": "kiosk", "action": "brightness", "value": 60 }`.
  `action` is one of:
  - `brightness` with `value` 0–100, the share of the `brightness_entity`'s range (its `min` to `max`), set with
    `number.set_value` / `input_number.set_value`,
  - `screen` with `on` (a boolean), which turns the `screen_entity` on or off,
  - `toggle` with `entity_id` (one of the kiosk `toggles`) and `on`, using `homeassistant.turn_on` / `turn_off`.
  - `logout`, which presses the `logout_entity` (`button.press` / `input_button.press`, or `script.turn_on` for a
    script).

  `403` when the entity isn't set in the kiosk options, `400` for other values. See [Kiosk Mode](KIOSK_MODE).
- **Render a page header template**: `{ "service": "homeassistant", "endpoint": "template", "page": "home", "line": "title" }`
  returns `{ "text": "21.5 °C" }`. `page` is the page key (its id, or its position without one, `default` for
  top-level `cards`) and `line` is `title` or `subtitle`. Only the template that line has in the config is rendered,
  never one sent with the request; `404` when the line has none. Each template is rendered at most once every 10
  seconds, and the result is cut to one line of plain text of at most 200 characters. In demo mode `{{ … }}` parts
  are replaced with a simulated number. See [Page Header](HEADER_CONFIGURATION#page-header).

### `vacuum`
The vacuum cards' robots, through Home Assistant (`503` if it isn't configured).
- **Load a vacuum card**: `{ "service": "vacuum", "endpoint": "robots", "card_id": "robo" }` returns
  `{ "robots": [{ "entity_id", "name", "state", "battery", "progress", "fan": { "value", "options" }, "wetness", "stats", "rooms", "consumables", "camera", "map" }] }`.
- **Control a robot**: `{ "service": "vacuum", "endpoint": "action", "card_id": "robo", "entity_id": "vacuum.robo", "action": "start" }`.
  The robot must be on the card (`403` otherwise). `action` is `start`, `pause`, `stop`, `return_to_base`, `locate`,
  `clean_rooms` (with `areas`, rooms of the robot), `set_fan` and `set_wetness` (with `value`, one of the options Home
  Assistant reports) or `reset_consumable` (with `index`, a consumable with a `reset` button).
- **Load a robot's map**: `{ "service": "vacuum", "endpoint": "map", "card_id": "robo", "entity_id": "camera.robo_map_data" }`
  returns `{ "kind": "image" }` for an ordinary camera, or for Valetudo's map data camera
  `{ "kind": "valetudo", "viewBox", "segments": [{ "id", "name", "d", "x", "y" }], "floor", "walls", "path", "robot", "charger" }`,
  with SVG paths in map pixels. The entity must be a `camera` or `map` of the card.

### `weather`
- **Parameters**:
  - `cardId` (string): Id of a `weather` card. Its `latitude`/`longitude` or `location` and `units` are used.
  - `type` (string): `daily` (default, 7 days) or `hourly` (next 24 hours).
- **Response**: Forecast from the public Open-Meteo API, cached for 30 minutes:
  ```json
  {
    "units": "metric",
    "forecast": [
      { "datetime": "2026-10-27T12:00:00+01:00", "condition": "Partly cloudy", "temperature": 14.2, "templow": 4.8, "precipitation": 10 }
    ]
  }
  ```
  `templow` is only present for daily forecasts; `precipitation` is the probability in percent.

### `proxmox`
- **Parameters**: None.
- **Response**:
  ```json
  {
    "nodes": [
      { "id": 100, "name": "docker-host", "type": "vm", "status": "running", "cpu": 5.5, "ram": 40.2, "disk": 12.0 }
    ],
    "summary": { "running": 5, "total": 6, "cpuAvg": 10 }
  }
  ```

### `serverstats`
- **Parameters**: None.
- **Response** (sizes in GB, network in bytes):
  ```json
  {
    "info": { "hostname": "server", "ip": "192.168.1.10" },
    "cpu": 15.2,
    "ram": { "used": 8.5, "total": 16 },
    "storage": { "used": 120.4, "free": 380.1, "total": 500.5 },
    "network": { "in": 1048576, "out": 524288 },
    "temp": 45
  }
  ```

### `appstatus`
- **Parameters**:
  - `cardId` (string): Id of an `appgrid` card. The app URLs (`statusUrl` or `url`) are read from that
    card's configuration, or from `launcher.apps` when the card has none; they cannot be passed in the request.
- **Response** (one entry per app, `null` when not checked; results cached for 30 seconds per URL):
  ```json
  { "statuses": [true, false, null] }
  ```

### `git`
- **Parameters**:
  - `cardId` (string): Id of a `git` card. The repositories and filters are read from that card's
    configuration on the server; they cannot be passed in the request.
- **Response** (cached for one minute per card):
  ```json
  {
    "prs": [ { "id": "github-1", "title": "...", "repo": "owner/repo", "state": "open", ... } ],
    "stats": { "count": 1, "open": 1 }
  }
  ```

---

### Material Design Icons
`GET /api/icons/mdi` returns `{ "names": [...] }` with every Material Design Icon name, for the card editor's icon
search. `GET /api/icons/mdi/<name>.svg` returns a Material Design Icon (the icons Home Assistant uses) as SVG, e.g.
`/api/icons/mdi/lightbulb-off.svg`; `404` for unknown names. Responses may be cached for a week.

### Robot camera
`GET /api/plugins/vacuum/camera?card_id=robo&entity_id=camera.robo` returns the picture of a robot's `camera` or `map` entity
(`403` for others), so Home Assistant's token stays on the server.

### Plugins
`GET /api/plugins` returns:

```json
{
  "version": "2.0.1",
  "plugins": [{ "id": "hello", "services": ["hello"], "routes": false, "builtIn": false,
                "name": "Hello", "version": "1.0.0", "external": true, "hasServer": true,
                "client": "/_plugins/hello/client.js?v=1.0.0-…", "style": null,
                "source": { "url": "https://github.com/you/glassboard-hello", "ref": "v1.0.0" } }],
  "failed": [{ "id": "broken", "error": "plugin.json is not valid JSON", "builtIn": false }],
  "install": { "allowed": false, "reason": "Installing plugins is off; …", "folder": "/app/plugins" }
}
```

the plugins the server has set up, in order, with the services each adds and whether it adds routes under
`/api/plugins/<id>/`; those that failed and were skipped; and whether plugins can be installed from the settings
window. Plugins from the plugins folder also carry their manifest's details and the URLs of their browser files,
which are served from `/_plugins/<id>/`. See [Plugins](PLUGINS).

`install.folder` is only given to requests with the edit key.

These change the plugins folder. They need `editable: true` and `plugins.install: true` in `config.yaml` (`403`
otherwise) and the edit key (`401` otherwise), take JSON only (`415` otherwise), and installs run one at a time:

| Endpoint | Body | |
| --- | --- | --- |
| `POST /api/plugins/preview` | `{ "source": "owner/repo" }` or `{ "id": "hello" }` | Downloads and checks a plugin without installing it: from a GitHub repository (also its URL, or `owner/repo@ref`), or the newest release of an installed plugin. Returns `{ "preview", "upToDate", "plugin", "repository", "release", "sha256", "installed" }`. `409` for the id of a built-in plugin, for an update that is another plugin, and when the installed release's tag now points at other code; `422` when the download isn't a plugin. |
| `POST /api/plugins/install` | `{ "preview": "…" }` | Installs exactly what a preview downloaded, within 10 minutes and once (`410` otherwise), and loads it; the old version is kept if the new one fails to load (`422`). Returns `{ "plugin", "updated", "restartRecommended" }`. |
| `POST /api/plugins/remove` | `{ "id": "hello" }` | Removes the plugin's folder and unloads it. Returns `{ "restartRecommended" }`. |

`restartRecommended` is true when an old version's server part may keep running until Glassboard restarts.

### Media player artwork
**Endpoint**: `GET /api/ha/artwork?entity_id=media_player.living_room`
**Description**: Returns the cover art of a player or speaker of a `mediaplayer` card. The server reads the picture
URL from the entity's state and fetches it with the Home Assistant token (external picture URLs without it). `404`
when there is no artwork, including in demo mode; `403` for other entities.

### Kiosk profile picture
**Endpoint**: `GET /api/ha/kiosk-avatar`
**Description**: Returns the profile picture of whoever is logged in on the kiosk tablet: the `entity_picture` of
the Home Assistant `person` whose display name or id matches the state of the kiosk's `user_entity` (see
[Kiosk Mode](KIOSK_MODE#who-is-logged-in)). Only that person's picture can be fetched. `404` when nobody is logged
in, nobody has that name or the person has no picture; `403` without a `user_entity`. In demo mode a drawn
portrait is returned while the demo person is logged in.

## 2. Configuration API
**Endpoint**: `GET /api/config`
**Description**: Returns the frontend configuration. The `services` section is removed and credential-like
keys (`apiKey`, `token`, `secret`, `tokenId`, `password`, `username`) are stripped at any depth.

```json
{
  "pages": [ ... ],
  "theme": "default",
  "demo": false
}
```

`demo` is always present and reflects both the config and the `GLASSBOARD_DEMO` environment variable.

## 3. Configuration Change Stream
**Endpoint**: `GET /api/config/events`
**Description**: [Server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) stream.
A `config` event is sent whenever `config.yaml`, `services.yaml`, `theme.yaml` or `layout.yaml` changes; open
dashboards reload their configuration when they receive it.

## 4. Layout API
Used by edit mode to store the dashboard in `layout.yaml`. Every endpoint that changes something, and
`GET /api/config/entities`, answers `403` unless `editable: true` is set, and `401` without the edit key. The
config reloads right away.

### Edit password
The dashboard has no login, so every change needs the edit password set in `EDIT_PASSWORD` (at least 8
characters). Without it, editing is off: `GET /api/config` reports `"editable": false` and changes answer `403`.

- `GET /api/config/edit` returns `{ "editable", "unlocked" }`: whether editing is on, and whether the request
  carries a valid edit key.
- `POST /api/config/edit/unlock` with `{ "password" }` (JSON only) returns `{ "key" }`. Send it in the
  `X-Glassboard-Edit` header with each change. The key is derived from the password, so it works until the password
  changes. `401` for a wrong password; after 10 wrong passwords an address must wait 15 minutes (`429`).

### `PUT /api/config/layout`
Saves the whole dashboard. `pages` maps each grid page key (the page `id`, the page's index for pages without one,
or `default` for a top-level `cards` list) to its cards in order, with all their properties. Every grid page must
be included, and every card needs a unique `id` and a `type` (`400` otherwise). Cards from `config.yaml` that are
missing are stored as removed; cards with unknown ids are stored as new cards. Credential-like keys the browser
never received are kept from the server's copy of the card.

Optionally, `launcher` saves the header menu (`apps` and `links` need a `name` and `url` string), `iconBackgrounds`
the list of icon background presets (CSS strings) and `background` the page background: `{ "color": "#rrggbb" }`
or `{ "image": "https://…" | "/…", "dim": 0–0.8 }`, or `null` for the one in `config.yaml`. Left out, the saved
ones are kept. A `launcher` or `background` equal to `config.yaml` isn't stored. After saving, uploaded background
pictures that neither the saved layout, `config.yaml` nor `layout.yaml.bak` use are deleted.

`pageBackgrounds` maps page keys to a page's own background: the same shapes as `background`, or `{ "theme": true }`
for the theme's gradient on that page, or `null` for the background of all pages (which also clears one set on the
page in `config.yaml`). Only backgrounds that differ from `config.yaml` are stored; left out, the saved ones are
kept.

`addedPages` lists the pages added in the browser, in order, as `{ "id": "garden", "name": "Garden" }`. Ids are
lowercase letters, digits, `-` and `_` (up to 48 characters) and must not be used by a page of `config.yaml`
(iframe pages included) or another added page. Every added page must also be in `pages`. Left out, the saved
list is kept; pages no longer listed are removed along with their cards. In `GET /api/config` these pages follow
the pages of `config.yaml` and are marked `"addedInEditor": true`; a config with top-level `cards` then gets a
`default` page for them.

`sidebar` saves the [sidebar](SIDEBAR): `enabled` and `items`, its pages (`{ "page": "home", "icon": "lu-House" }`)
and folders (`{ "folder": "rooms", "name": "Rooms", "pages": [...] }`) in order, each with an optional `icon`,
`iconColor` and `iconBackground`. Folder ids are letters, digits, `-` and `_`; folders can't hold folders. `null`
goes back to the sidebar of `config.yaml`; left out, the saved one is kept. One equal to `config.yaml` isn't stored.

```json
{
  "pages": {
    "home": [{ "id": "weather", "type": "weather", "colSpan": 2, "location": "Berlin" }],
    "admin": [{ "id": "gap", "type": "spacer", "tileSize": "half", "hideOn": ["phone"] }]
  }
}
```

### `PUT /api/config/kiosk`
Saves the [kiosk options](KIOSK_MODE) in `layout.yaml` (`403` when editing is off). The body has the same keys as
`kiosk` in `config.yaml`; entity options may be `null` to leave them unset. Unknown keys, entities of the wrong
domain, more than 12 players or toggles and numbers out of range are rejected with `400`. Options equal to
`config.yaml`'s are not stored. Answers `{ "ok": true }`; open dashboards pick up the change from the configuration change stream.

### `DELETE /api/config/kiosk`
Removes the kiosk options saved from the browser, so `config.yaml`'s apply again. Answers `{ "ok": true }`.

### `GET /api/config/entities`
Lists Home Assistant entities the kiosk options can pick from (`403` when editing is off):
`{ "domains": ["media_player", ...], "entities": [{ "entity_id", "name", "device_class", "unit" }] }`, sorted by
entity id. In demo mode a fixed list is returned.

### `DELETE /api/config/layout`
Removes everything saved from the browser, so the dashboard goes back to `config.yaml`. A copy is kept as
`layout.yaml.bak`.

### `POST /api/config/layout/restore`
Undoes the last reset by putting that copy back; `404` when there is none.

### `POST /api/config/background`
Stores a picture for the page background. The body is the picture itself, with its `Content-Type`: `image/jpeg`,
`image/png`, `image/webp`, `image/gif` or `image/avif`, up to 20 MB (`400` for other types or when the content isn't
such a picture, `413` when larger,
`403` when editing is off). Answers `{ "url": "/api/config/background/<hash>.<ext>" }`; the picture is used once a
layout with that URL as its `background.image` is saved.

### `POST /api/config/background/download`
Downloads a picture from `{ "url": "https://…" }` and stores it like an uploaded one; answers the same
`{ "url": … }`. The file must really be a JPEG, PNG, WebP, GIF or AVIF (checked from its content) of up to 20 MB:
`400` for other addresses or files, `413` when larger, `502` when the site can't be reached or answers with an
error. Like other edits, this lets anyone who can edit the dashboard make the server fetch an address.

### `GET /api/config/background/:name`
Serves an uploaded picture, cached for good since its name is a hash of its content; `404` for unknown names.
