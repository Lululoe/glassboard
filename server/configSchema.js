import { z } from 'zod';
import {
    ALIGNMENTS, CONDITION_OPERATORS, HEADER_AUTO_HIDE, ENTITY_ID, LAYOUTS, LINE_TYPES, MAX_TEMPLATE_LENGTH, MAX_WIDGETS, MIN_TEMPLATE_REFRESH, STYLES, WIDGET_TYPE,
    WIDGET_TYPES,
    isHeaderColor,
} from '../shared/pageHeader.js';
import { childCardsOf } from '../shared/containerCards.js';
import { APPEARANCE_STYLES, isAccent } from '../shared/appearance.js';
import { BACKGROUND_MOTIONS, WEATHER_EFFECTS } from '../shared/pageBackground.js';
import { CLOCK_FACES, KIOSK_ENTITY_FIELDS, TOGGLE_DOMAINS, isEntityOf } from '../shared/kiosk.js';

/**
 * An entity id of one of the domains, for the kiosk options.
 * @param {string[]} domains - Allowed domains.
 * @returns {import('zod').ZodType} The schema.
 */
const kioskEntity = (domains) => z.string().refine(id => isEntityOf(id, domains), `Use an entity of ${domains.join(', ')}`);

/** Kiosk mode: what takes over the screen, the clock, the control center and the sensors. */
export const kioskSchema = z.looseObject({
    media_players: z.array(kioskEntity(['media_player'])).optional(),
    toggles: z.array(kioskEntity(TOGGLE_DOMAINS)).optional(),
    clock: z.enum(CLOCK_FACES).optional(),
    idle_timeout: z.number().min(5).max(3600).optional(),
    pause_timeout: z.number().min(0).max(86400).optional(),
    night_below: z.number().min(0).optional(),
    ...Object.fromEntries(Object.entries(KIOSK_ENTITY_FIELDS).map(([key, domains]) => [key, kioskEntity(domains).optional()])),
});

/** The dashboard's style, accent color and the transparency of Glass and Liquid Glass cards. */
export const appearanceSchema = z.object({
    style: z.enum(APPEARANCE_STYLES).optional(),
    accent: z.string().refine(isAccent, 'Use a #rrggbb color').optional(),
    transparency: z.number().min(0).max(1).optional(),
    /** Keeps the style, accent and transparency of config.yaml: the Theme menu can't change them. */
    locked: z.boolean().optional(),
});

const id = z.union([z.string().min(1), z.number()]);

// `false` hides a line and a string is a text; both become objects so problems point at the option
const headerLine = z.preprocess(
    value => (value === false ? undefined : typeof value === 'string' ? { type: 'text', text: value } : value),
    z.looseObject({
        type: z.enum(LINE_TYPES).optional(),
        format: z.string().optional(),
        text: z.string().optional(),
        template: z.string().max(MAX_TEMPLATE_LENGTH).optional(),
        refresh: z.number().positive().optional(),
        color: z.string().refine(isHeaderColor, 'Use a color name, #hex, rgb(), hsl() or var(--…)').optional(),
    }).refine(line => line.type !== 'template' || !!line.template, 'Template lines require a template').optional(),
);

// Widget types can come from plugins, which the server doesn't know, so only the built-in ones need an entity
const headerWidget = z.looseObject({
    id: z.string().optional(),
    type: z.string().regex(WIDGET_TYPE, 'Use a widget type such as ring, or one from a plugin').optional(),
    entity_id: z.string().regex(ENTITY_ID, 'Use an entity id such as sensor.outside_temperature').optional(),
    entity_id2: z.string().regex(ENTITY_ID, 'Use an entity id such as sensor.outside_temperature').optional(),
    name: z.string().optional(),
    icon: z.union([z.string(), z.literal(false)]).optional(),
    color: z.string().refine(isHeaderColor, 'Use a color name, #hex, rgb(), hsl() or var(--…)').optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    // Home Assistant templates, rendered by the server like template lines: a condition for every
    // widget, the bounds of an open ring
    condition_template: z.string().min(1).max(MAX_TEMPLATE_LENGTH).optional(),
    min_template: z.string().min(1).max(MAX_TEMPLATE_LENGTH).optional(),
    max_template: z.string().min(1).max(MAX_TEMPLATE_LENGTH).optional(),
    refresh: z.number().min(MIN_TEMPLATE_REFRESH).max(86400).optional(),
    condition: z.looseObject({
        operator: z.enum(CONDITION_OPERATORS),
        value: z.union([z.string(), z.number()]),
    }).optional(),
}).refine(
    widget => widget.entity_id !== undefined || (widget.type !== undefined && !WIDGET_TYPES.includes(widget.type)),
    { message: 'Built-in widgets need an entity_id', path: ['entity_id'] },
);

// `true` and `false` turn the header on with its defaults or off
const pageHeader = z.preprocess(
    value => (typeof value === 'boolean' ? { enabled: value } : value),
    z.looseObject({
        enabled: z.boolean().optional(),
        align: z.enum(ALIGNMENTS).optional(),
        layout: z.enum(LAYOUTS).optional(),
        scroll: z.boolean().optional(),
        style: z.enum(STYLES).optional(),
        locale: z.string().optional(),
        title: headerLine,
        subtitle: headerLine,
        widgets: z.array(headerWidget).max(MAX_WIDGETS).optional(),
    }),
);

const card = z.looseObject({
    id,
    type: z.string().min(1),
    colSpan: z.number().int().min(1).max(3).optional(),
    rowSpan: z.number().int().min(1).max(3).optional(),
    tileSize: z.enum(['half', 'quarter']).optional(),
    hideOn: z.array(z.enum(['phone', 'tablet', 'desktop'])).optional(),
    primaryColor: z.string().optional(),
});

const page = z.looseObject({
    id: id.optional(),
    name: z.string().optional(),
    type: z.enum(['grid', 'iframe']).optional(),
    url: z.string().optional(),
    hidden: z.boolean().optional(),
    cards: z.array(card).optional(),
    pageHeader: pageHeader.optional(),
});

const launcherItem = z.looseObject({
    name: z.string(),
    url: z.string(),
});

const sidebarIcon = {
    icon: z.string().optional(),
    iconColor: z.string().optional(),
    iconBackground: z.string().optional(),
};

const sidebarPage = z.looseObject({ page: z.union([z.string(), z.number()]), ...sidebarIcon });

/** The sidebar: whether it shows, and its pages and folders in order. */
const sidebar = z.looseObject({
    enabled: z.boolean().optional(),
    items: z.array(z.union([
        sidebarPage,
        z.looseObject({ folder: z.string().min(1), name: z.string().optional(), pages: z.array(sidebarPage), ...sidebarIcon }),
    ])).optional(),
});

export const configSchema = z.looseObject({
    theme: z.string().optional(),
    themeToggle: z.boolean().optional(),
    appearance: appearanceSchema.optional(),
    headerAutoHide: z.enum(HEADER_AUTO_HIDE).optional(),
    demo: z.boolean().optional(),
    editable: z.boolean().optional(),
    plugins: z.looseObject({ install: z.boolean().optional() }).optional(),
    pageHeader: pageHeader.optional(),
    themes: z.array(z.looseObject({ id: z.string() })).optional(),
    pages: z.array(page).optional(),
    cards: z.array(card).optional(),
    launcher: z.looseObject({
        apps: z.array(launcherItem).optional(),
        links: z.array(launcherItem).optional(),
        links_title: z.string().optional(),
    }).optional(),
    sidebar: sidebar.optional(),
    kiosk: kioskSchema.optional(),
    background: z.looseObject({
        color: z.string().optional(),
        image: z.string().optional(),
        dim: z.number().min(0).max(1).optional(),
        motion: z.enum(Object.keys(BACKGROUND_MOTIONS)).optional(),
        weather: z.enum(Object.keys(WEATHER_EFFECTS)).optional(),
    }).optional(),
    services: z.record(z.string(), z.unknown()).optional(),
}).superRefine((config, ctx) => {
    const pages = config.pages || [{ cards: config.cards || [] }];
    const seenCardIds = new Set();
    const seenPageIds = new Set();

    pages.forEach((p, pageIdx) => {
        const pagePath = config.pages ? ['pages', pageIdx] : [];

        if (p.id !== undefined) {
            if (seenPageIds.has(p.id)) {
                ctx.addIssue({ code: 'custom', path: [...pagePath, 'id'], message: `Duplicate page id "${p.id}"` });
            }
            seenPageIds.add(p.id);
        }

        if (p.type === 'iframe' && !p.url) {
            ctx.addIssue({ code: 'custom', path: [...pagePath, 'url'], message: 'Iframe pages require a url' });
        }

        const checkCards = (cards, path) => (cards || []).forEach((c, cardIdx) => {
            const cardPath = [...path, 'cards', cardIdx];
            if (c?.id !== undefined) {
                if (seenCardIds.has(c.id)) {
                    ctx.addIssue({ code: 'custom', path: [...cardPath, 'id'], message: `Duplicate card id "${c.id}"` });
                }
                seenCardIds.add(c.id);
            }
            checkCards(childCardsOf(c), cardPath);
        });
        checkCards(p.cards, pagePath);
    });
});

/**
 * Formats a zod issue path as `pages[0].cards[2].colSpan`.
 * @param {PropertyKey[]} path - Issue path segments.
 * @returns {string} Readable path.
 */
function formatPath(path) {
    const formatted = path
        .map(seg => (typeof seg === 'number' ? `[${seg}]` : `.${String(seg)}`))
        .join('')
        .replace(/^\./, '');
    return formatted || '(root)';
}

/**
 * Validates a merged configuration object.
 * @param {Object} config - The merged configuration.
 * @returns {string[]} Human-readable problems; empty when the config is valid.
 */
export function validateConfig(config) {
    const result = configSchema.safeParse(config);
    if (result.success) return [];
    return result.error.issues.map(issue => `${formatPath(issue.path)}: ${issue.message}`);
}
