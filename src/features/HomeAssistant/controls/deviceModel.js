/**
 * Turns Home Assistant states of covers, standing desks, fans and switches into what their
 * control dialogs and tiles show. See `entityDetails` on the server for the extras.
 */

/** Default color of curtains, shades and other covers: lavender. */
export const COVER_COLOR = '#a78bfa';
/** Default color of standing desks: mint. */
export const DESK_COLOR = '#3dd6a3';

const COVER = { open: 1, close: 2, setPosition: 4, stop: 8, setTilt: 128 };
const FAN = { setSpeed: 1, oscillate: 2, direction: 4, presetMode: 8 };

const has = (features, bit) => (Number(features) & bit) === bit;
const num = (value) => {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : null;
};
const isAvailable = (state) => Boolean(state) && state.state !== 'unavailable' && state.state !== 'unknown';
const nameOf = (entityId, state, name) => name || state?.attributes?.friendly_name || entityId;

/**
 * Whether a cover counts as on (open) on its tile: anything but closed.
 * @param {string|undefined} state - The cover's state.
 * @returns {boolean} True while open, opening or closing.
 */
export const coverIsOn = (state) => isAvailable({ state }) && state !== 'closed';

/**
 * Whether a state looks like a standing desk, for the tile before the dialog knows for sure.
 * @param {Object|undefined} state - A cover's state, with the icon Home Assistant shows.
 * @returns {boolean} True for covers with a desk icon.
 */
export const looksLikeDesk = (state) => /desk/.test(String(state?.icon || state?.attributes?.icon || ''));

/**
 * A cover for its dialog.
 * @param {string} entityId - The cover.
 * @param {Object|null|undefined} state - Its state.
 * @param {Object} [override] - Values shown before Home Assistant confirms them (`position`, `tilt`, `moving`).
 * @param {string} [name] - Name from the card.
 * @param {Object} [extras] - `cover` from the details: kind, favorite positions and the desk.
 * @returns {Object} The cover.
 */
export function toCover(entityId, state, override = {}, name, extras) {
    const attrs = state?.attributes || {};
    const features = attrs.supported_features;
    const s = state?.state;
    const position = num(attrs.current_position) ?? (s === 'closed' ? 0 : s === 'open' ? 100 : null);
    const kind = extras?.kind || (looksLikeDesk(state) ? 'desk' : attrs.device_class === 'curtain' ? 'curtain' : 'shade');
    const deskInfo = extras?.desk;
    const numberAttrs = deskInfo?.number?.attributes || {};
    const desk = kind === 'desk' ? {
        height: num(deskInfo?.height?.state) ?? num(deskInfo?.number?.state),
        unit: deskInfo?.height?.attributes?.unit_of_measurement || numberAttrs.unit_of_measurement || 'cm',
        min: num(numberAttrs.min),
        max: num(numberAttrs.max),
        step: num(numberAttrs.step) || 1,
        numberId: deskInfo?.number?.entity_id || null,
        since: Date.parse(deskInfo?.height?.last_changed || state?.last_changed || '') || null,
        presets: Array.isArray(deskInfo?.presets) ? deskInfo.presets : [],
    } : null;
    if (desk && override.height !== undefined) desk.height = override.height;
    return {
        id: entityId,
        name: nameOf(entityId, state, name),
        available: isAvailable(state),
        kind,
        position: override.position ?? position,
        tilt: override.tilt ?? num(attrs.current_tilt_position),
        moving: override.moving ?? (s === 'opening' ? 1 : s === 'closing' ? -1 : 0),
        can: {
            open: has(features, COVER.open),
            close: has(features, COVER.close),
            stop: has(features, COVER.stop),
            position: has(features, COVER.setPosition) && position !== null,
            tilt: has(features, COVER.setTilt),
        },
        positions: Array.isArray(extras?.positions) ? extras.positions : [],
        tiltPositions: Array.isArray(extras?.tilt_positions) ? extras.tilt_positions : [],
        desk,
    };
}

/**
 * The name of a favorite position: Closed, Open or a percentage.
 * @param {number} position - 0-100.
 * @returns {string} The name.
 */
export const positionName = (position) => (position <= 0 ? 'Closed' : position >= 100 ? 'Open' : `${position}%`);

/**
 * Whether a standing desk is up: in the upper part of its range, or more than 40% open.
 * @param {Object} cover - The desk (see toCover).
 * @returns {boolean} True when standing.
 */
export function isStanding(cover) {
    const { desk } = cover;
    if (desk?.height !== null && desk?.height !== undefined && desk.min !== null && desk.max !== null && desk.max > desk.min) {
        return desk.height >= desk.min + (desk.max - desk.min) * 0.4;
    }
    return (cover.position ?? 0) > 40;
}

/**
 * A length for display, e.g. `74 cm`.
 * @param {number|null} value - The length.
 * @param {string} unit - Its unit.
 * @returns {string} The text, or `–`.
 */
export const lengthText = (value, unit) => (value === null || value === undefined ? '–' : `${Math.round(value)} ${unit}`);

/**
 * The state line of a cover: `Opening · 40%`, `60% open`, `Closed`; desks give `Sitting · 74 cm`.
 * @param {Object} cover - See toCover.
 * @returns {string} The text.
 */
export function coverStateText(cover) {
    if (!cover.available) return 'Unavailable';
    if (cover.desk) {
        const height = cover.desk.height !== null ? ` · ${lengthText(cover.desk.height, cover.desk.unit)}` : '';
        if (cover.moving) return `Moving${height}`;
        return `${isStanding(cover) ? 'Standing' : 'Sitting'}${height}`;
    }
    const pos = cover.position === null ? '' : `${Math.round(cover.position)}%`;
    if (cover.moving > 0) return pos ? `Opening · ${pos}` : 'Opening';
    if (cover.moving < 0) return pos ? `Closing · ${pos}` : 'Closing';
    if (cover.position === null) return 'Open';
    return cover.position <= 0 ? 'Closed' : cover.position >= 100 ? 'Open' : `${pos} open`;
}

/**
 * The state line of a cover's tile.
 * @param {Object|undefined} state - The cover's state, with its icon.
 * @returns {string} E.g. `60% open`, or `Sitting` for a desk.
 */
export function coverTileText(state) {
    if (!isAvailable(state)) return state?.state === 'unknown' ? 'Unknown' : 'Unavailable';
    const cover = toCover('cover.tile', state);
    if (cover.desk) return cover.moving ? 'Moving' : isStanding(cover) ? 'Standing' : 'Sitting';
    if (cover.position === null) {
        const text = { open: 'Open', closed: 'Closed', opening: 'Opening', closing: 'Closing' }[state.state];
        return text || state.state;
    }
    return coverStateText(cover);
}

/**
 * A fan for its dialog.
 * @param {string} entityId - The fan.
 * @param {Object|null|undefined} state - Its state.
 * @param {Object} [override] - Values shown before Home Assistant confirms them.
 * @param {string} [name] - Name from the card.
 * @returns {Object} The fan.
 */
export function toFan(entityId, state, override = {}, name) {
    const attrs = state?.attributes || {};
    const features = attrs.supported_features;
    const step = num(attrs.percentage_step);
    const presetModes = Array.isArray(attrs.preset_modes) ? attrs.preset_modes.map(String) : [];
    const on = override.on ?? state?.state === 'on';
    return {
        id: entityId,
        name: nameOf(entityId, state, name),
        available: isAvailable(state),
        on,
        percentage: override.percentage ?? (on ? num(attrs.percentage) ?? 0 : 0),
        step: step && step > 0 && step <= 100 ? step : 1,
        presetModes,
        preset: override.preset !== undefined ? override.preset : (on ? attrs.preset_mode ?? null : null),
        oscillating: override.oscillating ?? attrs.oscillating === true,
        direction: override.direction ?? (attrs.direction === 'reverse' ? 'reverse' : 'forward'),
        can: {
            speed: has(features, FAN.setSpeed),
            oscillate: has(features, FAN.oscillate),
            direction: has(features, FAN.direction),
            preset: has(features, FAN.presetMode) && presetModes.length > 0,
        },
    };
}

/** Names of a fan's speeds when it has up to five of them. */
const SPEED_NAMES = {
    2: ['Low', 'High'],
    3: ['Low', 'Medium', 'High'],
    4: ['Low', 'Medium', 'High', 'Max'],
    5: ['Lowest', 'Low', 'Medium', 'High', 'Max'],
};

/**
 * A fan's speeds as named steps (Low, Medium, …), when it has few enough for buttons.
 * @param {Object} fan - See toFan.
 * @returns {Array<{name: string, percentage: number}>} The steps, or none for fans with many speeds.
 */
export function speedSteps(fan) {
    const count = Math.round(100 / fan.step);
    const names = SPEED_NAMES[count];
    if (!names) return [];
    return names.map((n, i) => ({ name: n, percentage: Math.round((i + 1) * fan.step) }));
}

/**
 * The state line of a fan: `Off`, `Auto`, `Medium · 50% · Oscillating`.
 * @param {Object} fan - See toFan.
 * @returns {string} The text.
 */
export function fanStateText(fan) {
    if (!fan.available) return 'Unavailable';
    if (!fan.on) return 'Off';
    const parts = [];
    if (fan.preset) parts.push(fan.preset);
    else if (fan.can.speed) {
        const named = speedSteps(fan).find(s => Math.abs(s.percentage - fan.percentage) < fan.step / 2);
        parts.push(named ? `${named.name} · ${Math.round(fan.percentage)}%` : `${Math.round(fan.percentage)}%`);
    } else parts.push('On');
    if (fan.can.oscillate && fan.oscillating) parts.push('Oscillating');
    return parts.join(' · ');
}

/**
 * The state line of a fan's tile.
 * @param {Object|undefined} state - The fan's state.
 * @returns {string} E.g. `On · 50%`.
 */
export function fanTileText(state) {
    const fan = toFan('fan.tile', state);
    if (!fan.available) return state?.state === 'unknown' ? 'Unknown' : 'Unavailable';
    if (!fan.on) return 'Off';
    if (fan.preset) return `On · ${fan.preset}`;
    return fan.can.speed && fan.percentage ? `On · ${Math.round(fan.percentage)}%` : 'On';
}

/**
 * A meter reading for display, e.g. `1,240 W`.
 * @param {Object|null|undefined} state - A sensor state.
 * @param {number} [digits] - Decimal places; by default none from 100 up, one below.
 * @returns {{value: string, unit: string}|null} The reading, or null without a number.
 */
export function meterText(state, digits) {
    const value = num(state?.state);
    if (value === null) return null;
    const places = digits ?? (Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 2);
    return {
        value: value.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: places }),
        unit: String(state.attributes?.unit_of_measurement || ''),
    };
}

/**
 * A switch for its dialog.
 * @param {string} entityId - The switch.
 * @param {Object|null|undefined} state - Its state.
 * @param {Object} [override] - Values shown before Home Assistant confirms them (`on`, `offAt`).
 * @param {string} [name] - Name from the card.
 * @param {Object} [extras] - `switch` from the details: meters, history and off timer.
 * @returns {Object} The switch.
 */
export function toSwitch(entityId, state, override = {}, name, extras) {
    const on = override.on ?? state?.state === 'on';
    const history = Array.isArray(extras?.history) && extras.history.length === 24 ? extras.history.map(m => Number(m) || 0) : null;
    return {
        id: entityId,
        name: nameOf(entityId, state, name),
        available: isAvailable(state),
        on,
        since: Date.parse(state?.last_changed || '') || null,
        power: meterText(extras?.power),
        energyToday: Number.isFinite(extras?.energy_today) && extras?.energy
            ? meterText({ state: extras.energy_today, attributes: extras.energy.attributes }, 2)
            : null,
        history,
        historyStart: Number(extras?.history_start) || null,
        offAt: override.offAt !== undefined ? override.offAt : (on ? extras?.off_at ?? null : null),
    };
}

/**
 * How long ago something happened, e.g. `18 min ago`.
 * @param {number|null} at - The time in ms.
 * @param {number} [now] - The current time.
 * @returns {string} The text, or an empty string without a time.
 */
export function agoText(at, now = Date.now()) {
    if (!at) return '';
    const minutes = Math.max(0, Math.floor((now - at) / 60000));
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 48) return `${hours} h ago`;
    return `${Math.round(hours / 24)} days ago`;
}

/**
 * The state line of a switch: `On since 18 min ago · off in 15 min`.
 * @param {Object} sw - See toSwitch.
 * @param {number} [now] - The current time.
 * @returns {string} The text.
 */
export function switchStateText(sw, now = Date.now()) {
    if (!sw.available) return 'Unavailable';
    const since = sw.since ? ` since ${agoText(sw.since, now)}` : '';
    const timer = sw.on && sw.offAt ? ` · off in ${Math.max(1, Math.ceil((sw.offAt - now) / 60000))} min` : '';
    return `${sw.on ? 'On' : 'Off'}${since}${timer}`;
}

/**
 * The level of an hour in the switch's history, as in GitHub's activity graph.
 * @param {number} minutes - Minutes on in that hour.
 * @returns {number} 0 (off all hour) to 4 (on all hour).
 */
export const activityLevel = (minutes) => (minutes <= 0 ? 0 : Math.min(4, Math.ceil((minutes / 60) * 4)));

/**
 * How long something has lasted, e.g. `47 min` or `2 h 5 min`.
 * @param {number|null} since - When it started, in ms.
 * @param {number} [now] - The current time.
 * @returns {string} The text, or an empty string without a start.
 */
export function durationText(since, now = Date.now()) {
    if (!since) return '';
    const minutes = Math.max(0, Math.floor((now - since) / 60000));
    if (minutes < 1) return 'less than a minute';
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours >= 24) return `${Math.floor(hours / 24)} d ${hours % 24} h`;
    return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}
