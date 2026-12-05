import { DEFAULT_COVER_POSITIONS, createOffTimers, deviceControlCall, offTimerRequest } from './haDevices.js';

/**
 * Covers, standing desks, fans and switch meters in demo mode: covers move over a few seconds
 * like real motors, a desk has a height and preset buttons, fans keep their speed and options,
 * and switches report power, energy and a day of history. Everything is kept in memory.
 */

const DESK_MIN = 62;
const DESK_MAX = 127;
/** Percent per second: curtains are slower than shades, desks slower still. */
const SPEED = { curtain: 9, shade: 12, desk: 6, cover: 10 };
const DESK_PRESETS = [
    { suffix: 'sit', name: 'Sit', icon: 'mdi:chair-rolling', height: 74 },
    { suffix: 'stand', name: 'Stand', icon: 'mdi:human-handsup', height: 112 },
    { suffix: 'preset_1', name: 'Preset 1', icon: 'mdi:numeric-1-box', height: 92 },
];
const FAN_PRESETS = ['Auto', 'Sleep', 'Breeze'];

/** Covers by entity id: a move `from` → `to` that started `at`, and when the last move ended. */
const covers = new Map();
/** Fans by entity id. */
const fans = new Map();
/** When demo switches were last switched, for their history. */
const switchedAt = new Map();

const domainOf = (id) => id.split('.')[0];
const baseOf = (id) => id.split('.')[1];
const titleOf = (id) => baseOf(id).replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());

/**
 * The kind of a demo cover, from its id: desks, curtains, or shades for everything else.
 * @param {string} id - A cover.
 * @returns {'desk'|'curtain'|'shade'} The kind.
 */
const kindOf = (id) => (/desk|table/.test(id) ? 'desk' : /curtain|drape/.test(id) ? 'curtain' : 'shade');

const heightAt = (pos) => DESK_MIN + (pos / 100) * (DESK_MAX - DESK_MIN);
const posAt = (height) => ((height - DESK_MIN) / (DESK_MAX - DESK_MIN)) * 100;

function cover(id) {
    if (!covers.has(id)) {
        const kind = kindOf(id);
        const start = kind === 'desk' ? posAt(74) : kind === 'curtain' ? 60 : 100;
        covers.set(id, { from: start, to: start, at: 0, settledAt: Date.now() - 47 * 60000, tilt: 50 });
    }
    return covers.get(id);
}

/**
 * Where a demo cover is now, and which way it moves.
 * @param {string} id - The cover.
 * @returns {{pos: number, moving: number}} Position (0-100) and direction (1 opening, -1 closing, 0 still).
 */
function coverNow(id) {
    const c = cover(id);
    const travelled = ((Date.now() - c.at) / 1000) * SPEED[kindOf(id)];
    const distance = c.to - c.from;
    if (Math.abs(distance) <= travelled) return { pos: c.to, moving: 0 };
    return { pos: c.from + Math.sign(distance) * travelled, moving: Math.sign(distance) };
}

function moveCover(id, to) {
    const c = cover(id);
    const { pos } = coverNow(id);
    const target = Math.min(100, Math.max(0, to));
    const seconds = Math.abs(target - pos) / SPEED[kindOf(id)];
    Object.assign(c, { from: pos, to: target, at: Date.now(), settledAt: Date.now() + seconds * 1000 });
}

function coverState(id) {
    const { pos, moving } = coverNow(id);
    const kind = kindOf(id);
    const position = Math.round(pos);
    const state = moving > 0 ? 'opening' : moving < 0 ? 'closing' : position > 0 ? 'open' : 'closed';
    return {
        entity_id: id,
        state,
        attributes: {
            friendly_name: titleOf(id),
            current_position: position,
            ...(kind === 'shade' ? { current_tilt_position: cover(id).tilt } : {}),
            device_class: kind === 'desk' ? 'blind' : kind,
            ...(kind === 'desk' ? { icon: 'mdi:desk' } : {}),
            supported_features: kind === 'shade' ? 15 + 128 : 15,
        },
        last_changed: new Date(cover(id).settledAt).toISOString(),
    };
}

function deskParts(id) {
    const base = baseOf(id);
    const { pos } = coverNow(id);
    const height = Math.round(heightAt(pos) * 10) / 10;
    const lastChanged = new Date(Math.min(Date.now(), cover(id).settledAt)).toISOString();
    const attrs = { unit_of_measurement: 'cm', device_class: 'distance', friendly_name: `${titleOf(id)} height` };
    return {
        height: { entity_id: `sensor.${base}_height`, state: String(height), attributes: attrs, last_changed: lastChanged },
        number: { entity_id: `number.${base}_height`, state: String(height), attributes: { ...attrs, min: DESK_MIN, max: DESK_MAX, step: 0.1 }, last_changed: lastChanged },
        presets: DESK_PRESETS.map(p => ({ entity_id: `button.${base}_${p.suffix}`, name: p.name, icon: p.icon })),
    };
}

function fan(id) {
    if (!fans.has(id)) fans.set(id, { on: true, pct: 50, preset: null, osc: true, dir: 'forward' });
    return fans.get(id);
}

function fanState(id) {
    const f = fan(id);
    return {
        entity_id: id,
        state: f.on ? 'on' : 'off',
        attributes: {
            friendly_name: titleOf(id),
            percentage: f.on ? f.pct : 0,
            percentage_step: 25,
            preset_modes: FAN_PRESETS,
            preset_mode: f.on ? f.preset : null,
            oscillating: f.osc,
            direction: f.dir,
            supported_features: 63,
        },
    };
}

/**
 * Whether demo mode simulates an entity here rather than as a plain on/off state.
 * @param {string} id - The entity.
 * @returns {boolean} True for covers and fans.
 */
export const isDemoDevice = (id) => ['cover', 'fan'].includes(domainOf(id));

/**
 * The state of a demo cover or fan.
 * @param {string} id - The entity (see isDemoDevice).
 * @returns {Object} Its state.
 */
export const demoDeviceState = (id) => (domainOf(id) === 'cover' ? coverState(id) : fanState(id));

/**
 * Switches a demo cover (open/close) or fan.
 * @param {string} id - The entity (see isDemoDevice).
 * @param {boolean} on - On (open) or off (closed).
 */
export function demoDeviceSetOn(id, on) {
    if (domainOf(id) === 'cover') {
        moveCover(id, on ? 100 : 0);
        return;
    }
    const f = fan(id);
    f.on = on;
    if (on && !f.pct) f.pct = 25;
}

/** A small number from an entity id, so every demo switch has its own history. */
const seedOf = (id) => [...id].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 9973, 7);

/**
 * What the switch dialog shows in demo mode: power, energy, a day of history and the off timer.
 * @param {string} id - The switch.
 * @param {boolean} on - Whether it is on.
 * @param {number|null} offAt - When its off timer fires.
 * @returns {Object} Like switchExtras in homeassistant.js.
 */
export function demoSwitchExtras(id, on, offAt) {
    const seed = seedOf(id);
    const now = Date.now();
    const hourStart = Math.floor(now / 3600000) * 3600000;
    const history = Array.from({ length: 24 }, (_, h) => {
        const r = (seed * (h + 3) * 7919) % 100;
        return r < 62 ? 0 : Math.round(((r - 62) / 38) * 60);
    });
    const since = switchedAt.get(id) ?? hourStart - 18 * 60000;
    history[23] = on ? Math.round((now - Math.max(hourStart, since)) / 60000) : Math.min(history[23], 20);
    const watts = on ? 900 + Math.round(Math.sin(now / 20000) * 300 + 340) : 0.8;
    return {
        power: { entity_id: `sensor.${baseOf(id)}_power`, state: String(watts), attributes: { unit_of_measurement: 'W', device_class: 'power' } },
        energy: { entity_id: `sensor.${baseOf(id)}_energy`, state: '128.4', attributes: { unit_of_measurement: 'kWh', device_class: 'energy' } },
        energy_today: Math.round((0.3 + (seed % 40) / 100) * 100) / 100,
        history,
        history_start: hourStart - 23 * 3600000,
        off_at: offAt,
    };
}

/**
 * Notes that a demo switch was switched, for the current hour of its history.
 * @param {string} id - The switch.
 */
export const demoSwitched = (id) => switchedAt.set(id, Date.now());

/**
 * What the cover dialog shows in demo mode (see coverExtras in homeassistant.js).
 * @param {string} id - The cover.
 * @returns {Object} `{ kind, positions, tilt_positions, desk }`.
 */
export function demoCoverExtras(id) {
    const kind = kindOf(id);
    return {
        kind,
        positions: kind === 'shade' ? [0, 25, 60, 100] : DEFAULT_COVER_POSITIONS,
        tilt_positions: DEFAULT_COVER_POSITIONS,
        desk: kind === 'desk' ? deskParts(id) : null,
    };
}

/**
 * The entities a demo desk adds to those the dialogs may control: its height and preset buttons.
 * @param {Iterable<string>} ids - Configured entities.
 * @returns {string[]} The desks' parts.
 */
export function demoDeskIds(ids) {
    return [...ids].filter(id => domainOf(id) === 'cover' && kindOf(id) === 'desk').flatMap(id => {
        const base = baseOf(id);
        return [`number.${base}_height`, ...DESK_PRESETS.map(p => `button.${base}_${p.suffix}`)];
    });
}

/** The desk a demo height or preset button belongs to. */
const deskOf = (partId, allowed) => [...allowed].find(id => domainOf(id) === 'cover' && partId.split('.')[1].startsWith(`${baseOf(id)}_`));

/**
 * Applies a cover, desk or fan action in demo mode, validated like the real one.
 * @param {Object} params - The request (see deviceControlCall).
 * @param {Set<string>} allowed - Entities that may be controlled.
 * @returns {Promise<Array>} An empty result, like Home Assistant's.
 */
export async function demoDeviceControl(params, allowed) {
    const read = async (id) => {
        if (domainOf(id) === 'number') return deskParts(deskOf(id, allowed)).number;
        return demoDeviceState(id);
    };
    const { service, body } = await deviceControlCall(params, allowed, read);
    const id = body.entity_id;
    const f = domainOf(id) === 'fan' ? fan(id) : null;
    switch (service) {
        case 'open_cover': moveCover(id, 100); break;
        case 'close_cover': moveCover(id, 0); break;
        case 'stop_cover': moveCover(id, coverNow(id).pos); break;
        case 'set_cover_position': moveCover(id, body.position); break;
        case 'set_cover_tilt_position': cover(id).tilt = body.tilt_position; break;
        case 'set_value': moveCover(deskOf(id, allowed), posAt(body.value)); break;
        case 'press': {
            const preset = DESK_PRESETS.find(p => id.endsWith(`_${p.suffix}`));
            if (preset) moveCover(deskOf(id, allowed), posAt(preset.height));
            break;
        }
        case 'set_percentage': Object.assign(f, { pct: body.percentage, on: body.percentage > 0, preset: null }); break;
        case 'set_preset_mode': Object.assign(f, { preset: body.preset_mode, on: true }); break;
        case 'oscillate': f.osc = body.oscillating; break;
        case 'set_direction': f.dir = body.direction; break;
        default: break;
    }
    return [];
}

/**
 * Off timers of demo switches.
 * @param {(id: string) => void} turnOff - Switches a demo entity off.
 * @returns {ReturnType<typeof createOffTimers>} The timers.
 */
export const createDemoTimers = (turnOff) => createOffTimers(async (id) => turnOff(id));

export { offTimerRequest };

/** Forgets the simulated covers, fans and switches. Intended for tests. */
export function resetDemoDevices() {
    covers.clear();
    fans.clear();
    switchedAt.clear();
}
