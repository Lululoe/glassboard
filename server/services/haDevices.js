import { HttpError } from '../errors.js';

/**
 * What the control dialogs of covers, standing desks, fans and switches need beyond an entity's
 * own state, and the service calls they may make. Pure functions; reading Home Assistant is up
 * to the caller (see entityDetails in homeassistant.js).
 */

/** Home Assistant's default favorite positions of a cover, used until some are set. */
export const DEFAULT_COVER_POSITIONS = [0, 25, 75, 100];

/** Cover feature bits (CoverEntityFeature). */
export const COVER_FEATURES = { open: 1, close: 2, setPosition: 4, stop: 8, setTilt: 128 };

/** Fan feature bits (FanEntityFeature). */
export const FAN_FEATURES = { setSpeed: 1, oscillate: 2, direction: 4, presetMode: 8 };

/** Domains whose entities a dialog can switch off after a while. */
const TIMER_DOMAINS = ['switch', 'input_boolean'];

/** The longest off timer, in minutes. */
export const MAX_TIMER_MINUTES = 24 * 60;

const domainOf = (id) => String(id).split('.')[0];

/**
 * Keeps the well-formed favorite positions of a cover: whole numbers from 0 to 100, sorted,
 * without repeats.
 * @param {*} positions - `options.cover.favorite_positions` from the entity registry.
 * @returns {number[]|null} The positions, or null when none are stored (Home Assistant then
 *   shows DEFAULT_COVER_POSITIONS).
 */
export function sanitizePositions(positions) {
    if (!Array.isArray(positions)) return null;
    const valid = positions.filter(p => Number.isFinite(p) && p >= 0 && p <= 100).map(p => Math.round(p));
    return [...new Set(valid)].sort((a, b) => a - b);
}

/**
 * The favorite positions of a cover as Home Assistant's own cover dialog shows them.
 * @param {Object|null} entry - The cover's entity registry entry.
 * @returns {{positions: number[], tilt: number[]}} Positions and tilt positions.
 */
export function coverFavorites(entry) {
    const options = entry?.options?.cover;
    return {
        positions: sanitizePositions(options?.favorite_positions) ?? DEFAULT_COVER_POSITIONS,
        tilt: sanitizePositions(options?.favorite_tilt_positions) ?? DEFAULT_COVER_POSITIONS,
    };
}

const LENGTH_UNITS = ['mm', 'cm', 'm', 'in', 'ft'];

/**
 * Whether a state reports a length, like a desk's height.
 * @param {Object|null} state - A sensor or number state.
 * @returns {boolean} True for distances.
 */
const isLength = (state) => state?.attributes?.device_class === 'distance'
    || LENGTH_UNITS.includes(state?.attributes?.unit_of_measurement);

/** Sorts Sit before Stand before everything else. */
const postureRank = (name) => (/\bsit/i.test(name) ? 0 : /\bstand/i.test(name) ? 1 : 2);

/** Names of a desk's buttons that move it to a stored height. */
const PRESET_NAME = /\b(sit|sitting|stand|standing|preset|position|favou?rite|memory \d)\b|^m\d$/i;

/**
 * The name Home Assistant shows for an entity of a device, without the device's name.
 * @param {Object|null} entry - Its registry entry.
 * @param {Object|null} state - Its state.
 * @returns {string} The name.
 */
const ownName = (entry, state) => String(entry?.name || entry?.original_name || state?.attributes?.friendly_name || '');

/**
 * Finds what makes a cover a standing desk among the other entities of its device: a height
 * sensor, a number that sets the height and buttons that move it to stored heights (Sit, Stand,
 * Preset 1, …). Configuration and diagnostic entities are left out.
 * @param {Array<{id: string, entry: Object|null, state: Object|null}>} companions - The device's
 *   other entities with their registry entries and states.
 * @returns {{heightId: string|null, numberId: string|null, presets: Array<{entity_id: string, name: string, icon: string|null}>}}
 *   The desk's parts; all empty for covers that aren't desks.
 */
export function deskParts(companions) {
    const usable = companions.filter(c => c.state && !c.entry?.entity_category && !c.entry?.disabled_by);
    const height = usable.find(c => domainOf(c.id) === 'sensor' && isLength(c.state));
    const number = usable.find(c => domainOf(c.id) === 'number' && isLength(c.state));
    const presets = usable
        // A preset renamed in Home Assistant (Preset 1 → Coding) still counts by its original name
        .filter(c => domainOf(c.id) === 'button'
            && [ownName(c.entry, c.state), c.entry?.original_name].some(n => PRESET_NAME.test(String(n || ''))))
        .map(c => ({ entity_id: c.id, name: ownName(c.entry, c.state), icon: c.entry?.icon || c.state.attributes?.icon || null }))
        // Sit and Stand first, then the numbered presets
        .sort((a, b) => postureRank(a.name) - postureRank(b.name) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    return { heightId: height?.id ?? number?.id ?? null, numberId: number?.id ?? null, presets };
}

/**
 * What kind of cover the dialog shows: a standing desk (one with a height on its device, or a
 * desk icon), curtains, or shades and blinds (also shutters, awnings and windows). Garage doors,
 * gates and the like are plain covers.
 * @param {Object|null} state - The cover's state.
 * @param {string|null} icon - The icon Home Assistant shows for it.
 * @param {{heightId: string|null}} desk - Its desk parts (see deskParts).
 * @returns {'desk'|'curtain'|'shade'|'cover'} The kind.
 */
export function coverKind(state, icon, desk) {
    if (desk.heightId || /desk/.test(String(icon || ''))) return 'desk';
    const deviceClass = state?.attributes?.device_class;
    if (deviceClass === 'curtain') return 'curtain';
    if (['shade', 'blind', 'shutter', 'awning', 'window'].includes(deviceClass)) return 'shade';
    return 'cover';
}

const SENSOR_ID = /^sensor\.[a-z0-9_]+$/;

/**
 * The power and energy sensors set for a switch on its hacontrol card (`power`, `energy`), which
 * replace the ones found on its device. The first card entry of the switch that sets one wins.
 * @param {Array<Object>} entries - The entity entries of hacontrol cards.
 * @param {string} entityId - The switch.
 * @returns {{powerId: string|null, energyId: string|null}} The sensors set, or null for each not set.
 */
export function meterOverrides(entries, entityId) {
    const own = entries.filter(e => e?.entity_id === entityId);
    const of = (key) => own.map(e => e[key]).find(id => typeof id === 'string' && SENSOR_ID.test(id)) ?? null;
    return { powerId: of('power'), energyId: of('energy') };
}

/**
 * Picks a switch's power and energy sensors among the other entities of its device.
 * @param {Array<{id: string, entry: Object|null, state: Object|null}>} companions - The device's
 *   other entities.
 * @returns {{powerId: string|null, energyId: string|null}} The sensors.
 */
export function meterParts(companions) {
    const sensors = companions.filter(c => domainOf(c.id) === 'sensor' && c.state && !c.entry?.disabled_by);
    const of = (deviceClass) => sensors.find(c => c.state.attributes?.device_class === deviceClass)?.id ?? null;
    return { powerId: of('power'), energyId: of('energy') };
}

/**
 * Minutes an entity was on in each hour of the last 24, from its state history.
 * @param {Array<{state: string, t: number}>} changes - State changes in time order; the first
 *   is the state at or before `start`.
 * @param {number} now - The current time in ms.
 * @returns {{hours: number[], start: number}} Minutes per hour, oldest first (the last is the
 *   current hour, so far), and when the first hour starts.
 */
export function hourlyOnMinutes(changes, now) {
    const hour = 3600000;
    const start = Math.floor(now / hour) * hour - 23 * hour;
    const hours = Array(24).fill(0);
    changes.forEach((change, i) => {
        if (change.state !== 'on') return;
        const from = Math.max(change.t, start);
        const to = Math.min(changes[i + 1]?.t ?? now, now);
        for (let h = 0; h < 24; h++) {
            const a = Math.max(from, start + h * hour);
            const b = Math.min(to, start + (h + 1) * hour);
            if (b > a) hours[h] += (b - a) / 60000;
        }
    });
    return { hours: hours.map(m => Math.round(Math.min(60, m))), start };
}

/**
 * How much a meter counted, from its readings: the sum of its increases, where a drop means it
 * was reset and counts from zero again.
 * @param {Array<number|null>} values - Readings in time order.
 * @returns {number|null} The increase, or null without two readings.
 */
export function meterIncrease(values) {
    const numbers = values.filter(Number.isFinite);
    if (numbers.length < 2) return numbers.length === 1 ? 0 : null;
    let total = 0;
    for (let i = 1; i < numbers.length; i++) {
        const d = numbers[i] - numbers[i - 1];
        total += d < 0 ? numbers[i] : d;
    }
    return total;
}

/**
 * Switch-off timers of the switch dialog, kept by the server (and lost when it restarts).
 * @param {(entityId: string) => Promise<*>} turnOff - Switches an entity off.
 * @returns {{set: (entityId: string, minutes: number) => number|null, get: (entityId: string) => number|null, clear: (entityId: string) => void, clearAll: () => void}}
 *   Timers by entity; `set` with 0 minutes cancels and returns when it fires (ms) or null.
 */
export function createOffTimers(turnOff) {
    const timers = new Map();
    const clear = (entityId) => {
        clearTimeout(timers.get(entityId)?.timer);
        timers.delete(entityId);
    };
    return {
        set(entityId, minutes) {
            clear(entityId);
            if (!minutes) return null;
            const at = Date.now() + minutes * 60000;
            const timer = setTimeout(() => {
                timers.delete(entityId);
                Promise.resolve(turnOff(entityId)).catch(() => {});
            }, minutes * 60000);
            timer.unref?.();
            timers.set(entityId, { at, timer });
            return at;
        },
        get: (entityId) => timers.get(entityId)?.at ?? null,
        clear,
        clearAll: () => [...timers.keys()].forEach(clear),
    };
}

/** Actions of the cover, desk and fan dialogs (see deviceControlCall). */
export const DEVICE_CONTROL_ACTIONS = [
    'open_cover', 'close_cover', 'stop_cover', 'set_cover_position', 'set_cover_tilt_position',
    'set_value', 'press',
    'set_percentage', 'set_preset_mode', 'oscillate', 'set_direction',
];

/**
 * Validates an action of the cover, desk or fan dialog and returns the Home Assistant service
 * call for it. Desk heights must lie in the number's range and presets must be ones the fan lists.
 * @param {Object} params - `entity_id`, `action` (see DEVICE_CONTROL_ACTIONS) and its value:
 *   `position` or `tilt_position` (0-100), `value`, `percentage` (0-100), `preset_mode`,
 *   `oscillating` (boolean) or `direction` (`forward`/`reverse`).
 * @param {Set<string>} allowed - Entities that may be controlled.
 * @param {(id: string) => Promise<Object|null>} readState - Reads an entity's state.
 * @returns {Promise<{domain: string, service: string, body: Object}>} The call.
 * @throws {HttpError} 403 for entities that are not allowed, 400 for invalid values.
 */
export async function deviceControlCall(params, allowed, readState) {
    const entityId = params.entity_id;
    const { action } = params;
    if (typeof entityId !== 'string' || !entityId.includes('.')) throw new HttpError(400, 'entity_id is required');
    if (!allowed.has(entityId)) throw new HttpError(403, `Entity not authorized: ${entityId}`);
    const domain = domainOf(entityId);
    const body = { entity_id: entityId };
    const need = (wanted) => {
        if (domain !== wanted) throw new HttpError(400, `${action} needs a ${wanted} entity`);
    };
    const percent = (value, name) => {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 0 || n > 100) throw new HttpError(400, `${name} must be a whole number from 0 to 100`);
        return n;
    };

    switch (action) {
        case 'open_cover':
        case 'close_cover':
        case 'stop_cover':
            need('cover');
            return { domain, service: action, body };
        case 'set_cover_position':
            need('cover');
            return { domain, service: action, body: { ...body, position: percent(params.position, 'position') } };
        case 'set_cover_tilt_position':
            need('cover');
            return { domain, service: action, body: { ...body, tilt_position: percent(params.tilt_position, 'tilt_position') } };
        case 'set_value': {
            need('number');
            const value = Number(params.value);
            const attrs = (await readState(entityId))?.attributes || {};
            const min = Number.isFinite(attrs.min) ? attrs.min : -Infinity;
            const max = Number.isFinite(attrs.max) ? attrs.max : Infinity;
            if (!Number.isFinite(value) || value < min || value > max) throw new HttpError(400, `value must be between ${min} and ${max}`);
            return { domain, service: action, body: { ...body, value } };
        }
        case 'press':
            need('button');
            return { domain, service: action, body };
        case 'set_percentage':
            need('fan');
            return { domain, service: action, body: { ...body, percentage: percent(params.percentage, 'percentage') } };
        case 'set_preset_mode': {
            need('fan');
            const modes = (await readState(entityId))?.attributes?.preset_modes;
            if (!Array.isArray(modes) || !modes.includes(params.preset_mode)) throw new HttpError(400, `Unknown preset mode: ${params.preset_mode}`);
            return { domain, service: action, body: { ...body, preset_mode: params.preset_mode } };
        }
        case 'oscillate':
            need('fan');
            if (typeof params.oscillating !== 'boolean') throw new HttpError(400, 'oscillating must be true or false');
            return { domain, service: action, body: { ...body, oscillating: params.oscillating } };
        case 'set_direction':
            need('fan');
            if (params.direction !== 'forward' && params.direction !== 'reverse') throw new HttpError(400, 'direction must be forward or reverse');
            return { domain, service: action, body: { ...body, direction: params.direction } };
        default:
            throw new HttpError(400, `Unknown control action: ${action}`);
    }
}

/**
 * Validates an off timer request of the switch dialog.
 * @param {Object} params - `entity_id` and `minutes` (0 cancels).
 * @param {Set<string>} allowed - Entities that may be controlled.
 * @returns {{entityId: string, minutes: number}} The timer.
 * @throws {HttpError} 403 for entities that are not allowed, 400 for invalid values.
 */
export function offTimerRequest(params, allowed) {
    const entityId = params.entity_id;
    if (typeof entityId !== 'string' || !TIMER_DOMAINS.includes(domainOf(entityId))) throw new HttpError(400, 'entity_id must be a switch');
    if (!allowed.has(entityId)) throw new HttpError(403, `Entity not authorized: ${entityId}`);
    const minutes = Number(params.minutes);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_TIMER_MINUTES) {
        throw new HttpError(400, `minutes must be a whole number from 0 to ${MAX_TIMER_MINUTES}`);
    }
    return { entityId, minutes };
}

/**
 * Whether an entity's control dialog lists group members. Covers and fans are shown as one
 * entity even when Home Assistant groups them (a curtain made of two motors).
 * @param {string} entityId - The entity.
 * @returns {boolean} True when its members are shown.
 */
export const showsMembers = (entityId) => !['cover', 'fan'].includes(domainOf(entityId));

/** Domains whose dialog shows a switch's meters, history and off timer. */
export const isSwitchLike = (entityId) => TIMER_DOMAINS.includes(domainOf(entityId));
