// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    DEFAULT_COVER_POSITIONS, coverFavorites, coverKind, createOffTimers, deskParts, deviceControlCall,
    hourlyOnMinutes, meterIncrease, meterOverrides, meterParts, offTimerRequest, sanitizePositions, showsMembers,
} from './haDevices.js';

const state = (attributes, value = '1') => ({ state: value, attributes });

describe('cover favorites', () => {
    it('reads favorite positions from the registry, with Home Assistant\'s defaults', () => {
        expect(coverFavorites(null)).toEqual({ positions: DEFAULT_COVER_POSITIONS, tilt: DEFAULT_COVER_POSITIONS });
        expect(coverFavorites({ options: { cover: { favorite_positions: [100, 40.4, 'x', 40, -5, 0] } } }).positions).toEqual([0, 40, 100]);
        // An empty list means the favorites were removed
        expect(coverFavorites({ options: { cover: { favorite_positions: [] } } }).positions).toEqual([]);
        expect(sanitizePositions('25')).toBeNull();
    });
});

describe('standing desks', () => {
    const companions = [
        { id: 'sensor.desk_height', entry: {}, state: state({ unit_of_measurement: 'cm', device_class: 'distance' }, '73.4') },
        { id: 'number.desk_height', entry: {}, state: state({ unit_of_measurement: 'cm', min: 73.5, max: 123 }, '73.4') },
        { id: 'button.desk_sit', entry: { original_name: 'Sit', icon: null }, state: state({ icon: 'mdi:chair-rolling' }) },
        { id: 'button.desk_preset_1', entry: { name: 'Coding', original_name: 'Preset 1' }, state: state({}) },
        { id: 'button.desk_alarm', entry: { original_name: 'Alarm' }, state: state({}) },
        { id: 'button.desk_memory', entry: { original_name: 'Memory', entity_category: 'config' }, state: state({}) },
        { id: 'sensor.desk_wifi', entry: { entity_category: 'diagnostic' }, state: state({ unit_of_measurement: 'dBm' }) },
    ];

    it('finds the height and preset buttons on the desk\'s device', () => {
        expect(deskParts(companions)).toEqual({
            heightId: 'sensor.desk_height',
            numberId: 'number.desk_height',
            presets: [
                { entity_id: 'button.desk_sit', name: 'Sit', icon: 'mdi:chair-rolling' },
                { entity_id: 'button.desk_preset_1', name: 'Coding', icon: null },
            ],
        });
        expect(deskParts([])).toEqual({ heightId: null, numberId: null, presets: [] });
    });

    it('tells desks, curtains and shades apart', () => {
        const none = { heightId: null };
        expect(coverKind(state({ device_class: 'blind' }), 'mdi:blinds', { heightId: 'sensor.h' })).toBe('desk');
        expect(coverKind(state({ device_class: 'blind' }), 'mdi:desk', none)).toBe('desk');
        expect(coverKind(state({ device_class: 'curtain' }), null, none)).toBe('curtain');
        expect(coverKind(state({ device_class: 'shutter' }), null, none)).toBe('shade');
        expect(coverKind(state({ device_class: 'garage' }), null, none)).toBe('cover');
    });
});

describe('switch extras', () => {
    it('picks the power and energy sensors of the device', () => {
        const companions = [
            { id: 'sensor.plug_voltage', entry: {}, state: state({ device_class: 'voltage' }) },
            { id: 'sensor.plug_power', entry: {}, state: state({ device_class: 'power' }) },
            { id: 'sensor.plug_energy', entry: {}, state: state({ device_class: 'energy' }) },
        ];
        expect(meterParts(companions)).toEqual({ powerId: 'sensor.plug_power', energyId: 'sensor.plug_energy' });
        expect(meterParts([])).toEqual({ powerId: null, energyId: null });
    });

    it('takes the sensors set on the card first', () => {
        const entries = [
            { entity_id: 'switch.other', power: 'sensor.other_power' },
            { entity_id: 'switch.plug', power: 'sensor.plug_power', energy: 'light.not_a_sensor' },
            { entity_id: 'switch.plug', energy: 'sensor.plug_energy' },
        ];
        expect(meterOverrides(entries, 'switch.plug')).toEqual({ powerId: 'sensor.plug_power', energyId: 'sensor.plug_energy' });
        expect(meterOverrides(entries, 'switch.none')).toEqual({ powerId: null, energyId: null });
        expect(meterOverrides([{ entity_id: 'switch.plug', power: 'sensor.Bad Id' }], 'switch.plug').powerId).toBeNull();
    });

    it('counts the minutes on in each of the last 24 hours', () => {
        const hour = 3600000;
        const now = Date.UTC(2026, 11, 5, 12, 30);
        const start = Date.UTC(2026, 11, 4, 13);
        const { hours, start: first } = hourlyOnMinutes([
            { state: 'on', t: start - hour }, // on before the window
            { state: 'off', t: start + 15 * 60000 },
            { state: 'on', t: Date.UTC(2026, 11, 5, 8, 50) },
            { state: 'off', t: Date.UTC(2026, 11, 5, 9, 20) },
            { state: 'on', t: Date.UTC(2026, 11, 5, 12, 0) },
        ], now);
        expect(first).toBe(start);
        expect(hours).toHaveLength(24);
        expect(hours[0]).toBe(15);
        expect(hours[19]).toBe(10); // 08:50-09:00
        expect(hours[20]).toBe(20); // 09:00-09:20
        expect(hours[23]).toBe(30); // the current hour so far
        expect(hours.reduce((a, b) => a + b)).toBe(75);
    });

    it('adds up a meter\'s increases across resets', () => {
        expect(meterIncrease([10, 10.5, 11, 0.2, 0.4])).toBeCloseTo(1.4);
        expect(meterIncrease([5])).toBe(0);
        expect(meterIncrease([NaN])).toBeNull();
    });
});

describe('off timers', () => {
    afterEach(() => vi.useRealTimers());

    it('switches off when the time is up, and can be cancelled', async () => {
        vi.useFakeTimers();
        const turnOff = vi.fn(async () => {});
        const timers = createOffTimers(turnOff);
        const at = timers.set('switch.plug', 15);
        expect(timers.get('switch.plug')).toBe(at);
        timers.set('switch.kettle', 30);
        expect(timers.set('switch.kettle', 0)).toBeNull();
        await vi.advanceTimersByTimeAsync(31 * 60000);
        expect(turnOff.mock.calls).toEqual([['switch.plug']]);
        expect(timers.get('switch.plug')).toBeNull();
    });

    it('only takes switches it may control and sensible times', () => {
        const allowed = new Set(['switch.plug', 'light.lamp']);
        expect(offTimerRequest({ entity_id: 'switch.plug', minutes: 30 }, allowed)).toEqual({ entityId: 'switch.plug', minutes: 30 });
        expect(() => offTimerRequest({ entity_id: 'switch.other', minutes: 30 }, allowed)).toThrow(expect.objectContaining({ status: 403 }));
        expect(() => offTimerRequest({ entity_id: 'light.lamp', minutes: 30 }, allowed)).toThrow(expect.objectContaining({ status: 400 }));
        expect(() => offTimerRequest({ entity_id: 'switch.plug', minutes: 2.5 }, allowed)).toThrow(expect.objectContaining({ status: 400 }));
        expect(() => offTimerRequest({ entity_id: 'switch.plug', minutes: 99999 }, allowed)).toThrow(expect.objectContaining({ status: 400 }));
    });
});

describe('device control calls', () => {
    const allowed = new Set(['cover.curtain', 'number.desk_height', 'button.desk_sit', 'fan.dyson', 'switch.plug']);
    const states = {
        'number.desk_height': state({ min: 73.5, max: 123 }),
        'fan.dyson': state({ preset_modes: ['Auto', 'Normal'] }, 'on'),
    };
    const call = (params) => deviceControlCall(params, allowed, async (id) => states[id] || null);

    it('turns dialog actions into service calls', async () => {
        expect(await call({ entity_id: 'cover.curtain', action: 'set_cover_position', position: 40 }))
            .toEqual({ domain: 'cover', service: 'set_cover_position', body: { entity_id: 'cover.curtain', position: 40 } });
        expect((await call({ entity_id: 'cover.curtain', action: 'stop_cover' })).service).toBe('stop_cover');
        expect((await call({ entity_id: 'number.desk_height', action: 'set_value', value: 110 })).body.value).toBe(110);
        expect(await call({ entity_id: 'button.desk_sit', action: 'press' }))
            .toEqual({ domain: 'button', service: 'press', body: { entity_id: 'button.desk_sit' } });
        expect((await call({ entity_id: 'fan.dyson', action: 'set_preset_mode', preset_mode: 'Auto' })).body.preset_mode).toBe('Auto');
        expect((await call({ entity_id: 'fan.dyson', action: 'oscillate', oscillating: false })).body.oscillating).toBe(false);
        expect((await call({ entity_id: 'fan.dyson', action: 'set_direction', direction: 'reverse' })).body.direction).toBe('reverse');
        expect((await call({ entity_id: 'fan.dyson', action: 'set_percentage', percentage: 0 })).body.percentage).toBe(0);
    });

    it('refuses other entities, wrong domains and invalid values', async () => {
        await expect(call({ entity_id: 'cover.garage', action: 'open_cover' })).rejects.toMatchObject({ status: 403 });
        const bad = [
            { entity_id: 'switch.plug', action: 'open_cover' },
            { entity_id: 'cover.curtain', action: 'set_cover_position', position: 101 },
            { entity_id: 'cover.curtain', action: 'set_cover_position', position: 12.5 },
            { entity_id: 'number.desk_height', action: 'set_value', value: 50 },
            { entity_id: 'fan.dyson', action: 'set_preset_mode', preset_mode: 'Turbo' },
            { entity_id: 'fan.dyson', action: 'oscillate', oscillating: 'yes' },
            { entity_id: 'fan.dyson', action: 'set_direction', direction: 'up' },
            { entity_id: 'fan.dyson', action: 'explode' },
        ];
        for (const params of bad) await expect(call(params)).rejects.toMatchObject({ status: 400 });
    });

    it('shows grouped covers and fans as one entity', () => {
        expect(showsMembers('cover.bedroom_curtain')).toBe(false);
        expect(showsMembers('fan.ceiling')).toBe(false);
        expect(showsMembers('group.living')).toBe(true);
        expect(showsMembers('light.kitchen')).toBe(true);
    });
});
