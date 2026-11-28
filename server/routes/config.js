import express from 'express';
import fs from 'fs';
import { z } from 'zod';
import { getBaseConfig, getConfig, getSanitizedConfig, loadConfig, onConfigChange, restoreSecrets } from '../config.js';
import { HttpError } from '../errors.js';
import { assertEditable, editingEnabled, getEditState, unlockEditing } from '../editAccess.js';
import {
    IMAGE_TYPES, MAX_IMAGE_BYTES, backgroundImagePath, downloadBackgroundImage, pruneBackgroundImages,
    saveBackgroundImage, sniffImageType,
} from '../backgrounds.js';
import {
    buildLayout, deepEqual, gridPages, pageKey, readLayout, readLayoutBackup, resetLayout, restoreLayout, stripTemplates,
    writeLayout,
} from '../layout.js';
import {
    ALIGNMENTS, CONDITION_OPERATORS, HEADER_AUTO_HIDE, ENTITY_ID, LAYOUTS, LINE_TYPES, MAX_TEXT_LENGTH, MAX_WIDGETS, MIN_TEMPLATE_REFRESH, STYLES,
    MAX_WIDGET_JSON, WIDGET_TYPE, WIDGET_TYPES, isHeaderColor,
} from '../../shared/pageHeader.js';
import logger from '../logger.js';
import { flattenCards } from '../../shared/containerCards.js';
import { isDemoMode } from '../services/demo.js';
import { appearanceSchema } from '../configSchema.js';
import { DEFAULT_TRANSPARENCY } from '../../shared/appearance.js';
import { BACKGROUND_MOTIONS, WEATHER_EFFECTS } from '../../shared/pageBackground.js';
import { CLOCK_FACES, KIOSK_ENTITY_FIELDS, MAX_PLAYERS, MAX_TOGGLES, TOGGLE_DOMAINS, isEntityOf } from '../../shared/kiosk.js';
import { listKioskEntities } from '../services/homeassistant.js';
import { LISTED_DOMAINS } from '../services/haKiosk.js';
import { demoKioskEntities } from '../services/demo.js';

const KEEP_ALIVE_INTERVAL = 30 * 1000;

const router = express.Router();

router.get('/', (req, res) => {
    // `demo` also reflects GLASSBOARD_DEMO, so the header can label simulated data. `editable`
    // is only true when editing works, which also needs EDIT_PASSWORD.
    res.set('Cache-Control', 'no-store').json({ ...getSanitizedConfig(), demo: isDemoMode(), editable: editingEnabled() });
});

/**
 * Server-sent events stream that emits a `config` event whenever the config files change,
 * so open dashboards can reload their configuration.
 */
router.get('/events', (req, res) => {
    res.set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
    });
    res.flushHeaders();
    res.write('retry: 5000\n\n');

    const unsubscribe = onConfigChange(version => res.write(`event: config\ndata: ${version}\n\n`));
    const keepAlive = setInterval(() => res.write(': ping\n\n'), KEEP_ALIVE_INTERVAL);

    req.on('close', () => {
        unsubscribe();
        clearInterval(keepAlive);
    });
});

const layoutCard = z.looseObject({
    id: z.union([z.string().min(1), z.number()]),
    type: z.string().min(1),
    colSpan: z.number().int().min(1).max(3).optional(),
    tileSize: z.enum(['half', 'quarter']).optional(),
    hideOn: z.array(z.enum(['phone', 'tablet', 'desktop'])).optional(),
});

const launcherItem = z.looseObject({ name: z.string(), url: z.string() });

/** A page background: a color its gradient is made from, or a picture (a web or uploaded URL). */
const motion = z.enum(Object.keys(BACKGROUND_MOTIONS)).optional();
/** The weather effect the weather motion always shows; without it, the current weather's. */
const weather = z.enum(Object.keys(WEATHER_EFFECTS)).optional();

const background = z.object({
    color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
    image: z.string().max(2000).regex(/^(https?:\/\/|\/)/).optional(),
    dim: z.number().min(0).max(0.8).optional(),
    motion,
    weather,
}).refine(b => !(b.color && b.image) && Boolean(b.color || b.image || b.motion), 'needs a color, a picture or a motion');

/** A single page's background: its own, or `{ theme: true }` for the theme's gradient on that page, which may move. */
const pageBackground = z.union([z.object({ theme: z.literal(true), motion, weather }), background]);

/**
 * A line of the page header as the browser saves it. There is no `template`: the object drops
 * unknown keys, so template texts sent by the browser are never stored. A template line keeps
 * the template written for it in config.yaml. A string is a text line, as config.yaml allows.
 */
const headerLine = z.union([z.literal(false), z.string().max(MAX_TEXT_LENGTH), z.object({
    type: z.enum(LINE_TYPES),
    format: z.string().max(100).optional(),
    text: z.string().max(MAX_TEXT_LENGTH).optional(),
    refresh: z.number().min(MIN_TEMPLATE_REFRESH).max(86400).optional(),
    color: z.string().max(100).refine(isHeaderColor, 'is not a color').optional(),
})]);

/**
 * A page header widget as the browser saves it. Its entities become readable by the browser,
 * like those of cards added in the browser. Widgets written in config.yaml may have no `id` or
 * `type`, and the browser sends them back as they are. A plugin's widget type has settings of its
 * own, which are kept as they are, within a size limit.
 */
const headerWidget = z.looseObject({
    id: z.string().regex(/^[a-z0-9_-]{1,40}$/i).optional(),
    type: z.string().regex(WIDGET_TYPE).max(60).optional(),
    entity_id: z.string().regex(ENTITY_ID).max(255).optional(),
    entity_id2: z.string().regex(ENTITY_ID).max(255).optional(),
    name: z.string().trim().max(60).optional(),
    icon: z.union([z.string().max(500), z.literal(false)]).optional(),
    color: z.string().max(100).refine(isHeaderColor, 'is not a color').optional(),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    condition: z.object({
        operator: z.enum(CONDITION_OPERATORS),
        value: z.union([z.string().max(100), z.number().finite()]),
    }).optional(),
})
    .refine(
        widget => widget.entity_id !== undefined || (widget.type !== undefined && !WIDGET_TYPES.includes(widget.type)),
        { message: 'needs an entity_id', path: ['entity_id'] },
    )
    .refine(widget => JSON.stringify(widget).length <= MAX_WIDGET_JSON, `is larger than ${MAX_WIDGET_JSON} characters`);

/** A page header as the browser saves it: on with the defaults, off, or its options. */
const pageHeader = z.union([z.boolean(), z.object({
    enabled: z.boolean().optional(),
    align: z.enum(ALIGNMENTS).optional(),
    layout: z.enum(LAYOUTS).optional(),
    scroll: z.boolean().optional(),
    style: z.enum(STYLES).optional(),
    locale: z.string().trim().min(1).max(35).optional(),
    title: headerLine.optional(),
    subtitle: headerLine.optional(),
    widgets: z.array(headerWidget).max(MAX_WIDGETS).optional(),
})]);

/** The icon of a sidebar page or folder, as the browser saves it. */
const sidebarIcon = {
    icon: z.string().max(500).optional(),
    iconColor: z.string().max(100).optional(),
    iconBackground: z.string().max(2000).optional(),
};

const sidebarPage = z.object({ page: z.string().min(1).max(100), ...sidebarIcon });

/** The sidebar as the browser saves it: whether it shows, and its pages and folders in order. */
const sidebar = z.object({
    enabled: z.boolean().optional(),
    items: z.array(z.union([
        sidebarPage,
        z.object({
            folder: z.string().regex(/^[a-z0-9_-]{1,48}$/i),
            name: z.string().trim().max(60).optional(),
            pages: z.array(sidebarPage).max(100),
            ...sidebarIcon,
        }),
    ])).max(200).optional(),
});

const layoutBody = z.object({
    pages: z.record(z.string(), z.array(layoutCard).max(500)),
    launcher: z.looseObject({
        apps: z.array(launcherItem).max(500).optional(),
        links: z.array(launcherItem).max(500).optional(),
        links_title: z.string().optional(),
    }).optional(),
    iconBackgrounds: z.array(z.string().max(2000)).max(200).optional(),
    background: background.nullable().optional(),
    addedPages: z.array(z.object({
        id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/),
        name: z.string().trim().min(1).max(60).optional(),
    })).max(50).optional(),
    pageBackgrounds: z.record(z.string(), pageBackground.nullable()).optional(),
    pageHeader: pageHeader.nullable().optional(),
    pageHeaders: z.record(z.string(), pageHeader.nullable()).optional(),
    headerAutoHide: z.enum(HEADER_AUTO_HIDE).nullable().optional(),
    sidebar: sidebar.nullable().optional(),
});


/**
 * Saves the whole dashboard as edited in the browser: the cards of every grid page, in order,
 * with their full properties. Every grid page must be included and every card id may appear
 * only once. Credential-like keys the browser never received are restored from the server's copy.
 * The header menu, icon background presets, page background, page header and sidebar are optional; left out,
 * the saved ones are kept. A `null` background or page header goes back to the one in config.yaml.
 * Page header templates are never taken from the browser, only from config.yaml.
 */
router.put('/layout', (req, res, next) => {
    try {
        assertEditable(req);
        const parsed = layoutBody.safeParse(req.body);
        if (!parsed.success) {
            const issue = parsed.error.issues[0];
            throw new HttpError(400, `Invalid layout: ${issue.path.join('.')} ${issue.message}`.trim());
        }

        const basePages = gridPages(getBaseConfig());
        const sent = parsed.data.pages;
        const previous = readLayout();
        const addedPages = parsed.data.addedPages ?? previous.addedPages ?? [];

        // Added pages need ids that no page of config.yaml (iframe pages included) or other added page uses
        const baseKeys = new Set((Array.isArray(getBaseConfig().pages) ? getBaseConfig().pages : [{ id: 'default' }])
            .map((page, index) => pageKey(page, index)));
        const addedKeys = new Set();
        addedPages.forEach(page => {
            if (baseKeys.has(page.id) || addedKeys.has(page.id)) throw new HttpError(400, `Page id "${page.id}" is already used`);
            addedKeys.add(page.id);
        });

        const missing = [...basePages.map(p => p.key), ...addedKeys].find(key => !Object.hasOwn(sent, key));
        if (missing) throw new HttpError(400, `Missing page: ${missing}`);
        const unknown = Object.keys(sent).find(key => !basePages.some(p => p.key === key) && !addedKeys.has(key));
        if (unknown) throw new HttpError(400, `Unknown page: ${unknown}`);

        const seen = new Set();
        flattenCards(Object.values(sent).flat()).forEach(card => {
            if (seen.has(String(card.id))) throw new HttpError(400, `Duplicate card id "${card.id}"`);
            seen.add(String(card.id));
        });

        // Restore secrets from the card as the server currently has it (config.yaml or layout.yaml)
        const current = new Map(gridPages(getConfig()).flatMap(p => p.cards).map(c => [String(c.id), c]));
        const pages = Object.fromEntries(Object.entries(sent).map(([key, cards]) => [
            key,
            cards.map(card => restoreSecrets(card, current.get(String(card.id)))),
        ]));

        const launcher = parsed.data.launcher
            ? restoreSecrets(parsed.data.launcher, getConfig().launcher)
            : previous.launcher;
        // Page backgrounds are stored where they differ from config.yaml; null clears one set there
        const baseBackgrounds = new Map(gridPages(getBaseConfig()).map(p => [p.key, getBaseConfig().pages?.[p.index]?.background]));
        const pageKeys = new Set([...basePages.map(p => p.key), ...addedKeys]);
        const sentPageBackgrounds = parsed.data.pageBackgrounds ?? previous.pageBackgrounds ?? {};
        const unknownBackground = Object.keys(sentPageBackgrounds).find(key => !pageKeys.has(key));
        if (parsed.data.pageBackgrounds && unknownBackground) throw new HttpError(400, `Unknown page: ${unknownBackground}`);
        const pageBackgrounds = Object.fromEntries(Object.entries(sentPageBackgrounds)
            .filter(([key]) => pageKeys.has(key))
            .filter(([key, value]) => !deepEqual(value ?? undefined, baseBackgrounds.get(key)))
            .filter(([key, value]) => value !== null || baseBackgrounds.get(key) !== undefined));

        // Page headers too, compared without templates, which only config.yaml has
        const baseHeaders = new Map(gridPages(getBaseConfig()).map(p => [p.key, stripTemplates(getBaseConfig().pages?.[p.index]?.pageHeader)]));
        const sentPageHeaders = parsed.data.pageHeaders ?? previous.pageHeaders ?? {};
        const unknownHeader = Object.keys(sentPageHeaders).find(key => !pageKeys.has(key));
        if (parsed.data.pageHeaders && unknownHeader) throw new HttpError(400, `Unknown page: ${unknownHeader}`);
        const pageHeaders = Object.fromEntries(Object.entries(sentPageHeaders)
            .map(([key, value]) => [key, stripTemplates(value)])
            .filter(([key]) => pageKeys.has(key))
            .filter(([key, value]) => !deepEqual(value ?? undefined, baseHeaders.get(key)))
            .filter(([key, value]) => value !== null || baseHeaders.get(key) !== undefined));
        const sentHeader = parsed.data.pageHeader;
        // Widgets are loose objects, so bound templates sent with them are dropped here
        const header = sentHeader === undefined ? previous.pageHeader : stripTemplates(sentHeader) ?? undefined;
        const baseHeader = stripTemplates(getBaseConfig().pageHeader);

        // When the header bar hides itself; null goes back to config.yaml
        const sentAutoHide = parsed.data.headerAutoHide;
        const autoHide = sentAutoHide === undefined ? previous.headerAutoHide : sentAutoHide ?? undefined;

        // The sidebar is stored where it differs from config.yaml; null goes back to config.yaml
        const sentSidebar = parsed.data.sidebar;
        const sidebarSetting = sentSidebar === undefined ? previous.sidebar : sentSidebar ?? undefined;

        const sentBackground = parsed.data.background;
        const pageBackground = sentBackground === undefined ? previous.background : sentBackground ?? undefined;
        writeLayout({
            ...buildLayout(basePages, pages),
            launcher: deepEqual(launcher, getBaseConfig().launcher) ? undefined : launcher,
            iconBackgrounds: parsed.data.iconBackgrounds ?? previous.iconBackgrounds,
            background: pageBackground && !deepEqual(pageBackground, getBaseConfig().background) ? pageBackground : undefined,
            addedPages,
            pageBackgrounds,
            pageHeader: header === undefined || deepEqual(header, baseHeader) ? undefined : header,
            pageHeaders,
            headerAutoHide: autoHide === (getBaseConfig().headerAutoHide ?? 'never') ? undefined : autoHide,
            sidebar: sidebarSetting && !deepEqual(sidebarSetting, getBaseConfig().sidebar) ? sidebarSetting : undefined,
            appearance: previous.appearance,
            kiosk: previous.kiosk,
        });
        // A reset keeps a copy of the layout it removed, so its pictures stay until that copy is gone
        const backup = readLayoutBackup();
        pruneBackgroundImages([
            pageBackground, getBaseConfig().background, backup?.background,
            ...Object.values(pageBackgrounds), ...baseBackgrounds.values(), ...Object.values(backup?.pageBackgrounds || {}),
        ].map(b => b?.image));
        logger.info('Saved dashboard layout');
        loadConfig();
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

/**
 * Stores a picture for the page background, sent as the raw request body. The picture is only
 * used once a layout that refers to its URL is saved; unused pictures are removed on the next save.
 */
router.post(
    '/background',
    express.raw({ type: Object.keys(IMAGE_TYPES), limit: MAX_IMAGE_BYTES }),
    (req, res, next) => {
        try {
            assertEditable(req);
            const type = Buffer.isBuffer(req.body) ? sniffImageType(req.body) : null;
            if (!type) throw new HttpError(400, 'Send a JPEG, PNG, WebP, GIF or AVIF picture');
            const url = saveBackgroundImage(req.body, type);
            logger.info('Stored a background picture');
            res.json({ url });
        } catch (err) {
            next(err);
        }
    },
);

/**
 * Downloads a picture from a web address (`{ url }`) and stores it like an uploaded one, so the
 * dashboard doesn't depend on the other site. Answers the URL it is served at.
 */
router.post('/background/download', async (req, res, next) => {
    try {
        assertEditable(req);
        const url = typeof req.body?.url === 'string' ? req.body.url : '';
        try {
            res.json({ url: await downloadBackgroundImage(url) });
            logger.info('Downloaded a background picture');
        } catch (err) {
            throw new HttpError(err.status || 502, err.message);
        }
    } catch (err) {
        next(err);
    }
});

/** Serves an uploaded background picture. Names are content hashes, so they can be cached for good. */
router.get('/background/:name', (req, res) => {
    const file = backgroundImagePath(req.params.name);
    if (!file || !fs.existsSync(file)) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=31536000, immutable').sendFile(file);
});

/** Body of an appearance change: a style, accent or transparency, or null to go back to the one in config.yaml. */
const appearanceBody = z.object({
    style: appearanceSchema.shape.style.nullable(),
    accent: appearanceSchema.shape.accent.nullable(),
    transparency: appearanceSchema.shape.transparency.nullable(),
}).partial().strict();

/**
 * Saves the dashboard's style, accent color and transparency, as chosen in the Theme menu. They
 * apply to every browser showing the dashboard. Left out, a setting is kept; `null` goes back to
 * config.yaml. Only settings that differ from config.yaml are stored. `appearance.locked` in
 * config.yaml refuses every change.
 */
router.put('/appearance', (req, res, next) => {
    try {
        assertEditable(req);
        if (getBaseConfig().appearance?.locked === true) throw new HttpError(403, 'The theme is locked in config.yaml');
        const parsed = appearanceBody.safeParse(req.body);
        if (!parsed.success) {
            const issue = parsed.error.issues[0];
            throw new HttpError(400, `Invalid appearance: ${issue.path.join('.')} ${issue.message}`.trim());
        }
        const previous = readLayout();
        // Unset in config.yaml means the defaults: Glass, the theme's accent and the style's own transparency
        const base = { style: 'glass', accent: null, transparency: DEFAULT_TRANSPARENCY, ...getBaseConfig().appearance };
        const merged = { ...previous.appearance };
        Object.entries(parsed.data).forEach(([key, value]) => {
            if (value === null || value === base[key]) delete merged[key];
            else merged[key] = value;
        });
        writeLayout({ ...previous, appearance: Object.keys(merged).length > 0 ? merged : undefined });
        logger.info('Saved dashboard appearance');
        loadConfig();
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

/**
 * An entity setting of the kiosk options: an id of one of the domains, or null for none.
 * @param {string[]} domains - Allowed domains.
 * @returns {import('zod').ZodType} The schema.
 */
const kioskEntity = (domains) => z.string().max(255)
    .refine(id => isEntityOf(id, domains), `must be an entity of ${domains.join(', ')}`)
    .nullable().optional();

/** The kiosk options as the browser saves them. Its entities become readable, and its toggles switchable. */
const kioskBody = z.object({
    media_players: z.array(z.string().max(255).refine(id => isEntityOf(id, ['media_player']), 'must be a media player'))
        .max(MAX_PLAYERS).optional(),
    toggles: z.array(z.string().max(255).refine(id => isEntityOf(id, TOGGLE_DOMAINS), `must be an entity of ${TOGGLE_DOMAINS.join(', ')}`))
        .max(MAX_TOGGLES).optional(),
    clock: z.enum(CLOCK_FACES).optional(),
    idle_timeout: z.number().min(5).max(3600).optional(),
    pause_timeout: z.number().min(0).max(86400).optional(),
    night_below: z.number().min(0).max(100000).optional(),
    ...Object.fromEntries(Object.entries(KIOSK_ENTITY_FIELDS).map(([key, domains]) => [key, kioskEntity(domains)])),
}).strict();

/**
 * Saves the kiosk mode options: the players that take over the screen, the clock face, the
 * control center's toggles and the entities that tell whether someone is there. They replace
 * the `kiosk` of config.yaml. Kiosk mode itself is turned on per screen
 * with the `kiosk` URL parameter.
 */
router.put('/kiosk', (req, res, next) => {
    try {
        assertEditable(req);
        const parsed = kioskBody.safeParse(req.body);
        if (!parsed.success) {
            const issue = parsed.error.issues[0];
            throw new HttpError(400, `Invalid kiosk options: ${issue.path.join('.')} ${issue.message}`.trim());
        }
        const kiosk = Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== null && value !== undefined));
        writeLayout({ ...readLayout(), kiosk: deepEqual(kiosk, getBaseConfig().kiosk) ? undefined : kiosk });
        logger.info('Saved kiosk options');
        loadConfig();
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

/** Removes the kiosk options saved in the browser, so those of config.yaml apply again. */
router.delete('/kiosk', (req, res, next) => {
    try {
        assertEditable(req);
        writeLayout({ ...readLayout(), kiosk: undefined });
        logger.info('Removed kiosk options');
        loadConfig();
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

/**
 * Lists the Home Assistant entities the kiosk options pick from: media players, switches,
 * sensors and the like, by id and name only. With `?all=1`, every entity, for the entity pickers
 * of cards and header widgets. Only while editing is on, like the options themselves.
 */
router.get('/entities', async (req, res, next) => {
    try {
        assertEditable(req);
        const all = req.query.all === '1';
        const entities = isDemoMode() ? demoKioskEntities({ all }) : await listKioskEntities({ all });
        res.set('Cache-Control', 'no-store').json({ domains: all ? null : LISTED_DOMAINS, entities });
    } catch (err) {
        next(err);
    }
});

/**
 * Whether editing is on, and whether this browser has unlocked it: `{ editable, unlocked }`.
 */
router.get('/edit', (req, res) => {
    res.set('Cache-Control', 'no-store').json(getEditState(req));
});

/**
 * Unlocks editing with `{ password }`, the one in EDIT_PASSWORD.
 * Answers `{ key }`, which the browser sends with each change. JSON only, like every change.
 */
router.post('/edit/unlock', (req, res, next) => {
    try {
        if (!req.is('application/json')) throw new HttpError(415, 'Send the request as JSON');
        res.set('Cache-Control', 'no-store').json({ key: unlockEditing(req, req.body?.password) });
    } catch (err) {
        next(err);
    }
});

/** Removes everything saved from the browser, so the dashboard goes back to config.yaml. */
router.delete('/layout', (req, res, next) => {
    try {
        assertEditable(req);
        if (resetLayout()) {
            logger.info('Reset dashboard layout');
            loadConfig();
        }
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

/** Undoes the last reset, by putting back the layout it removed. */
router.post('/layout/restore', (req, res, next) => {
    try {
        assertEditable(req);
        if (!restoreLayout()) throw new HttpError(404, 'There is no reset to undo');
        logger.info('Restored dashboard layout');
        loadConfig();
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

export default router;
