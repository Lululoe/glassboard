// @vitest-environment node
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, it, expect, onTestFinished } from 'vitest';
import {
    applyLayout, buildLayout, gridPages, readLayout, resetLayout, withAddedPages, writeLayout,
} from './layout.js';

const base = () => ({
    pages: [
        { id: 'home', cards: [{ id: 'a', type: 'x', colSpan: 2 }, { id: 'b', type: 'x', tileSize: 'half' }, { id: 'c', type: 'x' }] },
        { id: 'web', type: 'iframe', url: 'http://example.com' },
        { cards: [{ id: 'd', type: 'x' }, { id: 'e', type: 'x', hideOn: ['phone'] }] },
    ],
});
const ids = (config, page) => config.pages[page].cards.map(c => c.id);

describe('applyLayout', () => {
    it('orders and sizes saved cards, then appends cards added to config.yaml since', () => {
        const result = applyLayout(base(), { pages: { home: [{ id: 'b', colSpan: 1 }, { id: 'gone' }, { id: 'a', tileSize: 'quarter' }] } });
        expect(result.pages[0].cards).toEqual([
            { id: 'b', type: 'x', colSpan: 1 },
            { id: 'a', type: 'x', colSpan: 2, tileSize: 'quarter' },
            { id: 'c', type: 'x' },
        ]);
    });

    it('moves cards between pages, by page id or index', () => {
        const result = applyLayout(base(), { pages: { 2: [{ id: 'a' }, { id: 'd' }] } });
        expect(ids(result, 0)).toEqual(['b', 'c']);
        expect(ids(result, 2)).toEqual(['a', 'd', 'e']);
        expect(result.pages[1]).toEqual(base().pages[1]);
    });

    it('uses browser-defined cards, applies visibility and drops removed cards', () => {
        const result = applyLayout(base(), {
            pages: {
                home: [{ id: 'new', colSpan: 1, config: { type: 'spacer' } }, { id: 'a', colSpan: 2, config: { type: 'x', title: 'Edited' } }],
                2: [{ id: 'e', colSpan: 1, hideOn: [] }, { id: 'd', colSpan: 1, hideOn: ['desktop'] }],
            },
            removed: ['c'],
        });
        expect(result.pages[0].cards).toEqual([
            { id: 'new', type: 'spacer', colSpan: 1 },
            { id: 'a', type: 'x', title: 'Edited', colSpan: 2 },
            { id: 'b', type: 'x', tileSize: 'half' },
        ]);
        expect(result.pages[2].cards).toEqual([{ id: 'e', type: 'x', colSpan: 1 }, { id: 'd', type: 'x', colSpan: 1, hideOn: ['desktop'] }]);
    });

    it('supports top-level cards under the key "default"', () => {
        const flat = applyLayout({ cards: [{ id: 'x' }, { id: 'y' }] }, { pages: { default: [{ id: 'y' }] } });
        expect(flat.cards.map(c => c.id)).toEqual(['y', 'x']);
    });
});

describe('buildLayout', () => {
    it('stores unchanged cards by id and changed or new cards with their config', () => {
        const pages = gridPages(base());
        const layout = buildLayout(pages, {
            home: [
                { id: 'b', type: 'x', tileSize: 'half' },
                { id: 'a', type: 'x', colSpan: 1, title: 'Edited' },
                { id: 'n', type: 'spacer', tileSize: 'quarter', hideOn: ['phone'] },
            ],
            2: [{ id: 'e', type: 'x' }, { id: 'd', type: 'x', colSpan: 3 }],
        });

        expect(layout.pages.home).toEqual([
            { id: 'b', tileSize: 'half' },
            { id: 'a', colSpan: 1, config: { type: 'x', title: 'Edited' } },
            { id: 'n', tileSize: 'quarter', hideOn: ['phone'], config: { type: 'spacer' } },
        ]);
        // Clearing hideOn of a config.yaml card is stored explicitly
        expect(layout.pages[2]).toEqual([{ id: 'e', colSpan: 1, hideOn: [] }, { id: 'd', colSpan: 3 }]);
        expect(layout.removed).toEqual(['c']);
    });

    it('round-trips through applyLayout', () => {
        const edited = {
            home: [{ id: 'n', type: 'spacer', colSpan: 1 }, { id: 'a', type: 'x', colSpan: 2 }],
            2: [{ id: 'd', type: 'x', colSpan: 1 }, { id: 'b', type: 'x', tileSize: 'half' }, { id: 'e', type: 'x', colSpan: 1, hideOn: ['phone'] }],
        };
        const result = applyLayout(base(), buildLayout(gridPages(base()), edited));
        expect(result.pages[0].cards).toEqual(edited.home);
        expect(result.pages[2].cards).toEqual(edited[2]);
    });
});

describe('layout file', () => {
    let dir;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glassboard-layout-'));
        process.env.LAYOUT_FILE = path.join(dir, 'layout.yaml');
    });

    afterEach(() => {
        delete process.env.LAYOUT_FILE;
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('treats a missing or empty file as no overrides', () => {
        expect(readLayout()).toEqual({ pages: {}, removed: [] });
        fs.writeFileSync(process.env.LAYOUT_FILE, '');
        expect(readLayout()).toEqual({ pages: {}, removed: [] });
    });

    it('writes, reads and resets the overlay', () => {
        writeLayout({ pages: { home: [{ id: 'a', colSpan: 1 }] }, removed: ['c'] });
        expect(fs.readFileSync(process.env.LAYOUT_FILE, 'utf8')).toMatch(/^# Written by Glassboard/);
        expect(readLayout()).toEqual({ pages: { home: [{ id: 'a', colSpan: 1 }] }, removed: ['c'] });

        expect(resetLayout()).toBe(true);
        expect(readLayout()).toEqual({ pages: {}, removed: [] });
    });
});

describe('shared settings in the layout overlay', () => {
    it('applies the header menu and icon backgrounds over config.yaml', () => {
        const config = { cards: [], launcher: { apps: [{ name: 'Old', url: 'http://old' }] } };
        const launcher = { apps: [{ name: 'New', url: 'http://new' }] };
        const result = applyLayout(config, { launcher, iconBackgrounds: ['#123456'] });
        expect(result.launcher).toEqual(launcher);
        expect(result.iconBackgrounds).toEqual(['#123456']);
    });

    it('keeps config.yaml when the overlay has neither', () => {
        const config = { cards: [], launcher: { apps: [] }, iconBackgrounds: ['#abcdef'] };
        expect(applyLayout(config, { pages: {} })).toEqual(config);
    });
});

describe('withAddedPages', () => {
    it('adds the pages after those of config.yaml, marked as added in the editor', () => {
        const config = { pages: [{ id: 'home', cards: [] }, { id: 'web', type: 'iframe', url: 'http://x' }] };
        expect(withAddedPages(config, [{ id: 'garden', name: 'Garden' }, { id: 'web' }]).pages).toEqual([
            { id: 'home', cards: [] },
            { id: 'web', type: 'iframe', url: 'http://x' },
            { id: 'garden', name: 'Garden', cards: [], addedInEditor: true },
        ]);
    });

    it('turns top-level cards into a default page first', () => {
        const config = { cards: [{ id: 'a', type: 'x' }] };
        expect(withAddedPages(config, [{ id: 'more' }])).toEqual({
            pages: [{ id: 'default', cards: [{ id: 'a', type: 'x' }] }, { id: 'more', cards: [], addedInEditor: true }],
        });
        expect(withAddedPages(config, [])).toBe(config);
    });

    it('puts saved cards on an added page', () => {
        const config = { pages: [{ id: 'home', cards: [{ id: 'a', type: 'x' }] }] };
        const applied = applyLayout(config, { pages: { home: [], more: [{ id: 'a' }] }, addedPages: [{ id: 'more' }] });
        expect(applied.pages.map(p => [p.id, p.cards.map(c => c.id)])).toEqual([['home', []], ['more', ['a']]]);
    });
});

describe('page backgrounds', () => {
    it("sets, keeps and clears pages' own backgrounds", () => {
        const config = { pages: [{ id: 'a', background: { color: '#111111' }, cards: [] }, { id: 'b', cards: [] }, { id: 'c', cards: [] }] };
        const applied = applyLayout(config, { pages: {}, pageBackgrounds: { a: null, b: { theme: true } } });
        expect(applied.pages.map(p => p.background)).toEqual([undefined, { theme: true }, undefined]);
    });
});


describe('page headers', () => {
    const TEMPLATE = "{{ states('sensor.x') }}";

    it('replaces the header of all pages and of single pages, and clears one set in config.yaml', () => {
        const config = {
            pageHeader: true,
            pages: [{ id: 'a', pageHeader: { align: 'right' }, cards: [] }, { id: 'b', cards: [] }, { id: 'c', cards: [] }],
        };
        const applied = applyLayout(config, {
            pages: {},
            pageHeader: { align: 'center' },
            pageHeaders: { a: null, b: false },
        });
        expect(applied.pageHeader).toEqual({ align: 'center' });
        expect(applied.pages.map(p => p.pageHeader)).toEqual([undefined, false, undefined]);
    });

    it('takes templates only from config.yaml, never from layout.yaml', () => {
        const config = {
            pageHeader: { title: { type: 'template', template: TEMPLATE } },
            pages: [{ id: 'a', pageHeader: { subtitle: { type: 'template', template: '{{ 1 }}' } }, cards: [] }, { id: 'b', cards: [] }],
        };
        const applied = applyLayout(config, {
            pages: {},
            pageHeader: { title: { type: 'template', template: '{{ states.lock }}', color: 'red' } },
            pageHeaders: {
                a: { subtitle: { type: 'template', template: '{{ evil }}' }, title: { type: 'template' } },
                b: { subtitle: { type: 'template', template: '{{ evil }}' } },
            },
        });
        expect(applied.pageHeader.title).toEqual({ type: 'template', template: TEMPLATE, color: 'red' });
        expect(applied.pages[0].pageHeader).toEqual({
            subtitle: { type: 'template', template: '{{ 1 }}' },
            title: { type: 'template', template: TEMPLATE },
        });
        expect(applied.pages[1].pageHeader.subtitle).toEqual({ type: 'template' });
    });

    it("gives open rings the bound templates of their widget in config.yaml, never layout.yaml's", () => {
        const config = {
            pageHeader: { widgets: [
                { type: 'gauge', entity_id: 'sensor.t', min_template: '{{ low }}' },
                { id: 'hi', type: 'gauge', entity_id: 'sensor.t', max_template: '{{ high }}' },
            ] },
            pages: [{ id: 'a', cards: [] }],
        };
        const applied = applyLayout(config, {
            pages: {},
            pageHeader: { widgets: [
                { id: 'hi', type: 'gauge', entity_id: 'sensor.t', max: 40, max_template: '{{ evil }}', min_template: '{{ evil }}' },
                { id: 'widget-0', type: 'gauge', entity_id: 'sensor.t' },
                { id: 'new', type: 'gauge', entity_id: 'sensor.t', min_template: '{{ evil }}' },
            ] },
        });
        expect(applied.pageHeader.widgets).toEqual([
            { id: 'hi', type: 'gauge', entity_id: 'sensor.t', max: 40, max_template: '{{ high }}' },
            { id: 'widget-0', type: 'gauge', entity_id: 'sensor.t', min_template: '{{ low }}' },
            { id: 'new', type: 'gauge', entity_id: 'sensor.t' },
        ]);
    });

    it("gives every widget the condition template of its widget in config.yaml", () => {
        const config = {
            pageHeader: { widgets: [{ id: 'n', type: 'number', entity_id: 'sensor.t', condition_template: '{{ c }}', max_template: '{{ m }}', refresh: 15 }] },
            pages: [{ id: 'a', cards: [] }],
        };
        const applied = applyLayout(config, { pages: {}, pageHeader: { widgets: [{ id: 'n', type: 'ring', entity_id: 'sensor.t', condition_template: '{{ evil }}' }] } });
        // A ring has no bound templates, so only the condition is given back, with how often it updates
        expect(applied.pageHeader.widgets).toEqual([{ id: 'n', type: 'ring', entity_id: 'sensor.t', condition_template: '{{ c }}', refresh: 15 }]);
        const own = applyLayout(config, { pages: {}, pageHeader: { widgets: [{ id: 'n', type: 'ring', entity_id: 'sensor.t', refresh: 120 }] } });
        expect(own.pageHeader.widgets[0].refresh).toBe(120);
    });

    it('drops templates when reading layout.yaml', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glassboard-layout-'));
        process.env.LAYOUT_FILE = path.join(dir, 'layout.yaml');
        onTestFinished(() => {
            delete process.env.LAYOUT_FILE;
            fs.rmSync(dir, { recursive: true, force: true });
        });
        writeLayout({ pages: {}, removed: [], pageHeader: { title: { type: 'template', template: '{{ x }}' } }, pageHeaders: { a: false } });
        expect(readLayout()).toMatchObject({ pageHeader: { title: { type: 'template' } }, pageHeaders: { a: false } });
        expect(readLayout().pageHeader.title).not.toHaveProperty('template');
    });
});

describe('header bar auto-hide', () => {
    it('replaces the one of config.yaml', () => {
        expect(applyLayout({ headerAutoHide: 'always' }, { pages: {}, headerAutoHide: 'never' }).headerAutoHide).toBe('never');
        expect(applyLayout({ headerAutoHide: 'always' }, { pages: {} }).headerAutoHide).toBe('always');
    });
});


describe('sidebar', () => {
    it('replaces the one of config.yaml', () => {
        const sidebar = { enabled: true, items: [{ page: 'a', icon: 'lu-House' }] };
        expect(applyLayout({ sidebar: { enabled: false } }, { pages: {}, sidebar }).sidebar).toEqual(sidebar);
        expect(applyLayout({ sidebar: { enabled: false } }, { pages: {} }).sidebar).toEqual({ enabled: false });
    });
});

describe('applyLayout and a locked theme', () => {
    it("keeps config.yaml's appearance when it is locked", () => {
        const layout = { pages: {}, removed: [], appearance: { style: 'neon', accent: '#ff375f' } };
        const config = { appearance: { style: 'material', locked: true }, pages: [{ id: 'home', cards: [] }] };
        expect(applyLayout(config, layout).appearance).toEqual({ style: 'material', locked: true });
        expect(applyLayout({ ...config, appearance: { style: 'material' } }, layout).appearance)
            .toEqual({ style: 'neon', accent: '#ff375f' });
    });
});

