import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { builtinPlugins } from '../features/registry';
import {
    getCardComponent, getCardInfo, getCardTypes, getPluginFailures, getPluginIds, getPlugins, getWidgetComponent, getWidgetInfo,
    getWidgetTypes, loadPlugins, registerPlugin, subscribe, unregisterPlugin, useCardTypes, useWidgetTypes,
} from './registry';

const Card = () => null;
const card = (extra = {}) => ({ Component: Card, name: 'Test', icon: 'lu-Star', ...extra });
const Widget = () => null;
const widget = (extra = {}) => ({ Component: Widget, name: 'Test Widget', icon: 'lu-Circle', ...extra });

describe('plugin registry', () => {
    it('registers every built-in plugin and card type', () => {
        expect(getPluginIds()).toEqual(expect.arrayContaining(builtinPlugins.map(p => p.id)));
        expect(Object.keys(getCardTypes())).toEqual(expect.arrayContaining([
            'appgrid', 'container', 'git', 'graph', 'hacontrol', 'media', 'mediaplayer', 'proxmox',
            'serverstats', 'spacer', 'thermostat', 'thermostats', 'transmission', 'vacuum', 'vacuums', 'weather',
        ]));
        expect(getCardInfo('vacuums')).toMatchObject({ plugin: 'vacuum', name: 'Multiple Vacuums' });
        expect(getCardInfo('vacuums')).not.toHaveProperty('Component');
        expect(getPlugins().find(p => p.id === 'vacuum')).toEqual({ id: 'vacuum', name: 'Vacuum', cards: ['vacuum', 'vacuums'], widgets: [], builtIn: true });
    });

    it('looks card types up case-insensitively', () => {
        expect(getCardComponent('Weather')).toBe(getCardComponent('weather'));
        expect(getCardComponent('nope')).toBeNull();
        expect(getCardInfo('constructor')).toBeUndefined();
    });

    it('adds the cards of a new plugin and tells listeners', () => {
        const listener = vi.fn();
        const unsubscribe = subscribe(listener);
        const { result } = renderHook(() => useCardTypes());
        act(() => registerPlugin({ id: 'test-new', name: 'New', register: api => api.registerCard('test_new', card()) }));
        unsubscribe();

        expect(listener).toHaveBeenCalledTimes(1);
        expect(getCardComponent('test_new')).toBe(Card);
        expect(result.current.test_new).toMatchObject({ plugin: 'test-new', name: 'Test' });
        expect(getPlugins().at(-1)).toEqual({ id: 'test-new', name: 'New', cards: ['test_new'], widgets: [], builtIn: false });
    });

    it('rejects invalid plugins and card types', () => {
        expect(() => registerPlugin({ id: 'Bad Id', register() {} })).toThrow(/Invalid plugin id/);
        expect(() => registerPlugin({ id: 'no-register' })).toThrow(/no register function/);
        expect(() => registerPlugin({ id: 'bad-type', register: api => api.registerCard('Has Space', card()) })).toThrow(/lowercase/);
        expect(() => registerPlugin({ id: 'no-component', register: api => api.registerCard('nocomp', card({ Component: null })) })).toThrow(/no Component/);
        expect(() => registerPlugin({ id: 'no-name', register: api => api.registerCard('noname', card({ name: '' })) })).toThrow(/name and an icon/);
    });

    it("doesn't let a plugin take another plugin's id or card type, and adds none of its cards then", () => {
        expect(() => registerPlugin({ id: 'weather', register() {} })).toThrow(/already registered/);
        expect(() => registerPlugin({
            id: 'test-clash',
            register: (api) => {
                api.registerCard('test_clash', card());
                api.registerCard('weather', card());
            },
        })).toThrow(/already registered by weather/);
        expect(getCardComponent('test_clash')).toBeNull();
        expect(getPluginIds()).not.toContain('test-clash');
    });

    it('replaces a plugin when asked to, as hot reloading does', () => {
        registerPlugin({ id: 'test-hot', name: 'Hot', register: api => api.registerCard('test_old', card()) });
        registerPlugin({ id: 'test-hot', name: 'Hot', register: api => api.registerCard('test_hot', card()) }, { replace: true });
        expect(getCardComponent('test_old')).toBeNull();
        expect(getCardComponent('test_hot')).toBe(Card);
    });

    it('skips bad plugins and lists why, loading the good ones around them', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const good = { id: 'test-good', name: 'Good', register: api => api.registerCard('test_good', card()) };
        loadPlugins([
            { id: 'test-throws', name: 'Throws', register(api) { api.registerCard('test_first', card()); throw new Error('Broke'); } },
            { id: 'test-takes', register: api => api.registerCard('weather', card()) },
            { name: 'Nameless', register() {} },
            good,
            { ...good, name: 'Good Twin' },
        ]);
        error.mockRestore();

        expect(Object.fromEntries(getPluginFailures().map(f => [f.id, f.error]))).toEqual({
            'test-throws': 'Broke',
            'test-takes': 'Plugin test-takes: card type "weather" is already registered by weather',
            '(no id)': 'Invalid plugin id: undefined',
            'test-good (duplicate)': 'Plugin test-good is already registered',
        });
        expect(getPluginFailures()[0]).toEqual({ id: 'test-throws', name: 'Throws', error: 'Broke', builtIn: false });
        expect(getCardComponent('test_good')).toBe(Card);
        expect(getCardComponent('test_first')).toBeNull();
        expect(getCardInfo('weather').name).toBe('Weather');
    });

    describe('widgets', () => {
        it('registers the built-in widget types', () => {
            expect(Object.keys(getWidgetTypes())).toEqual(expect.arrayContaining(['ring', 'gauge', 'number', 'rectangle']));
            expect(getWidgetInfo('rectangle')).toMatchObject({ plugin: 'header-widgets', shape: 'wide', entities: true, secondEntity: true });
            expect(getWidgetInfo('ring')).toMatchObject({ shape: 'circle' });
            expect(getPlugins().find(p => p.id === 'header-widgets')).toMatchObject({ cards: [], widgets: ['ring', 'gauge', 'number', 'rectangle'] });
        });

        it('adds the widgets of a plugin with their defaults, and takes them away with it', () => {
            const { result } = renderHook(() => useWidgetTypes());
            act(() => registerPlugin({
                id: 'test-widgets',
                name: 'Widgets',
                register: (api) => {
                    api.registerCard('test_widget_card', card());
                    api.registerWidget('test-dot', widget());
                    api.registerWidget('test-own', widget({ shape: 'wide', entities: false }));
                },
            }));
            expect(getWidgetComponent('test-dot')).toBe(Widget);
            expect(result.current['test-dot']).toEqual({ name: 'Test Widget', icon: 'lu-Circle', shape: 'circle', entities: true, plugin: 'test-widgets' });
            expect(getWidgetInfo('test-own')).toMatchObject({ shape: 'wide', entities: false });
            expect(getPlugins().at(-1)).toMatchObject({ cards: ['test_widget_card'], widgets: ['test-dot', 'test-own'] });

            act(() => {
                unregisterPlugin('test-widgets');
            });
            expect(getWidgetComponent('test-dot')).toBeNull();
            expect(result.current).not.toHaveProperty('test-own');
        });

        it('rejects invalid widget types, and then adds none of the cards or widgets', () => {
            const plugin = (id, register) => ({ id, register });
            expect(() => registerPlugin(plugin('test-w1', api => api.registerWidget('Bad Type', widget())))).toThrow(/lowercase/);
            expect(() => registerPlugin(plugin('test-w2', api => api.registerWidget('test-w2', widget({ Component: null }))))).toThrow(/no Component/);
            expect(() => registerPlugin(plugin('test-w3', api => api.registerWidget('test-w3', widget({ icon: '' }))))).toThrow(/name and an icon/);
            expect(() => registerPlugin(plugin('test-w4', api => api.registerWidget('test-w4', widget({ shape: 'square' }))))).toThrow(/circle or wide/);
            expect(() => registerPlugin(plugin('test-w5', (api) => {
                api.registerCard('test_w5', card());
                api.registerWidget('test-w5', widget());
                api.registerWidget('ring', widget());
            }))).toThrow(/widget type "ring" is already registered by header-widgets/);
            expect(getCardComponent('test_w5')).toBeNull();
            expect(getWidgetComponent('test-w5')).toBeNull();
            expect(getWidgetInfo('ring').plugin).toBe('header-widgets');
        });
    });
});
