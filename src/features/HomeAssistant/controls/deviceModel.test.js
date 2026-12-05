import { describe, it, expect } from 'vitest';
import {
    activityLevel, agoText, coverIsOn, coverStateText, coverTileText, durationText, fanStateText, fanTileText,
    isStanding, meterText, positionName, speedSteps, switchStateText, toCover, toFan, toSwitch,
} from './deviceModel';

const CURTAIN = { state: 'open', attributes: { friendly_name: 'Bedroom Curtain', current_position: 60, device_class: 'curtain', supported_features: 271 } };
const DESK = {
    state: 'closed', icon: 'mdi:desk', last_changed: '2026-12-05T10:00:00Z',
    attributes: { friendly_name: 'Desk', current_position: 0, device_class: 'blind', supported_features: 15 },
};
const DESK_EXTRAS = {
    kind: 'desk', positions: [0, 25, 75, 100], tilt_positions: [],
    desk: {
        height: { state: '73.4', attributes: { unit_of_measurement: 'cm' }, last_changed: '2026-12-05T10:00:00Z' },
        number: { entity_id: 'number.desk_height', state: '73.4', attributes: { min: 73.5, max: 123, step: 0.1, unit_of_measurement: 'cm' } },
        presets: [{ entity_id: 'button.desk_sit', name: 'Sit', icon: 'mdi:chair-rolling' }],
    },
};
const FAN = {
    state: 'on',
    attributes: { percentage: 50, percentage_step: 25, preset_modes: ['Auto', 'Sleep'], preset_mode: null, oscillating: true, direction: 'forward', supported_features: 63 },
};

describe('cover model', () => {
    it('reads position, features and favorites', () => {
        const cover = toCover('cover.bedroom_curtain', CURTAIN, {}, undefined, { kind: 'curtain', positions: [0, 50, 100] });
        expect(cover).toMatchObject({ name: 'Bedroom Curtain', kind: 'curtain', position: 60, moving: 0, positions: [0, 50, 100] });
        expect(cover.can).toEqual({ open: true, close: true, stop: true, position: true, tilt: false });
        expect(coverStateText(cover)).toBe('60% open');
        expect(coverStateText(toCover('c', { ...CURTAIN, state: 'closing' }))).toBe('Closing · 60%');
        expect(coverStateText(toCover('c', { state: 'closed', attributes: { current_position: 0 } }))).toBe('Closed');
        expect(positionName(0)).toBe('Closed');
        expect(positionName(100)).toBe('Open');
        expect(positionName(25)).toBe('25%');
    });

    it('treats closed covers as off and shows positions on tiles', () => {
        expect(coverIsOn('closed')).toBe(false);
        expect(coverIsOn('opening')).toBe(true);
        expect(coverIsOn('unavailable')).toBe(false);
        expect(coverTileText(CURTAIN)).toBe('60% open');
        expect(coverTileText({ state: 'open', attributes: {} })).toBe('Open');
        expect(coverTileText({ state: 'unavailable', attributes: {} })).toBe('Unavailable');
    });

    it('reads a standing desk\'s height and presets', () => {
        const desk = toCover('cover.desk', DESK, {}, undefined, DESK_EXTRAS);
        expect(desk.desk).toMatchObject({ height: 73.4, unit: 'cm', min: 73.5, max: 123, numberId: 'number.desk_height' });
        expect(desk.desk.presets).toHaveLength(1);
        expect(isStanding(desk)).toBe(false);
        expect(coverStateText(desk)).toBe('Sitting · 73 cm');
        const up = toCover('cover.desk', DESK, { height: 112 }, undefined, DESK_EXTRAS);
        expect(isStanding(up)).toBe(true);
        // Without the details, the tile guesses from the icon and position
        expect(coverTileText(DESK)).toBe('Sitting');
    });
});

describe('fan model', () => {
    it('reads speed, presets and options', () => {
        const fan = toFan('fan.bedroom', FAN);
        expect(fan).toMatchObject({ on: true, percentage: 50, step: 25, presetModes: ['Auto', 'Sleep'], oscillating: true, direction: 'forward' });
        expect(fan.can).toEqual({ speed: true, oscillate: true, direction: true, preset: true });
        expect(speedSteps(fan).map(s => s.name)).toEqual(['Low', 'Medium', 'High', 'Max']);
        expect(fanStateText(fan)).toBe('Medium · 50% · Oscillating');
        expect(fanStateText(toFan('f', FAN, { preset: 'Auto' }))).toBe('Auto · Oscillating');
        expect(fanTileText(FAN)).toBe('On · 50%');
        expect(fanTileText({ state: 'off', attributes: {} })).toBe('Off');
    });

    it('leaves out what the fan can\'t do', () => {
        const dyson = toFan('fan.dyson', { state: 'on', attributes: { percentage: 30, percentage_step: 10, supported_features: 1 } });
        expect(dyson.can).toEqual({ speed: true, oscillate: false, direction: false, preset: false });
        // Ten speeds are too many for buttons
        expect(speedSteps(dyson)).toEqual([]);
        expect(fanStateText(dyson)).toBe('30%');
    });
});

describe('switch model', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    const extras = {
        power: { state: '1240.4', attributes: { unit_of_measurement: 'W' } },
        energy: { state: '128', attributes: { unit_of_measurement: 'kWh' } },
        energy_today: 0.4234,
        history: Array(24).fill(0),
        history_start: now - 23 * 3600000,
        off_at: now + 15 * 60000,
    };

    it('reads meters, history and the off timer', () => {
        const sw = toSwitch('switch.coffee', { state: 'on', attributes: { friendly_name: 'Coffee' }, last_changed: '2026-12-05T11:42:00Z' }, {}, undefined, extras);
        expect(sw.power).toEqual({ value: (1240).toLocaleString(), unit: 'W' });
        expect(sw.energyToday).toEqual({ value: '0.42', unit: 'kWh' });
        expect(sw.history).toHaveLength(24);
        expect(switchStateText(sw, now)).toBe('On since 18 min ago · off in 15 min');
        // An off switch has no timer
        expect(toSwitch('switch.coffee', { state: 'off', attributes: {} }, {}, undefined, extras).offAt).toBeNull();
        expect(meterText({ state: 'unknown', attributes: {} })).toBeNull();
    });

    it('formats times and activity levels', () => {
        expect(agoText(now - 30000, now)).toBe('just now');
        expect(agoText(now - 3 * 3600000, now)).toBe('3 h ago');
        expect(durationText(now - 47 * 60000, now)).toBe('47 min');
        expect(durationText(now - 125 * 60000, now)).toBe('2 h 5 min');
        expect([0, 1, 15, 16, 45, 60].map(activityLevel)).toEqual([0, 1, 1, 2, 3, 4]);
    });
});
