import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiError, callService, getPreviewCards, setPreviewCards } from './api';
import { setEditKey } from './editAccess';

describe('callService', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: 1 }) })));
    });

    it('posts the service and params to /api', async () => {
        await callService('media', { start: '2026-01-01' });
        expect(fetch).toHaveBeenCalledWith('/api', expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ start: '2026-01-01', service: 'media' }),
        }));
    });

    it('shares identical concurrent requests', async () => {
        await Promise.all([callService('proxmox'), callService('proxmox'), callService('git', { cardId: 'a' })]);
        expect(fetch).toHaveBeenCalledTimes(2);

        await callService('proxmox');
        expect(fetch).toHaveBeenCalledTimes(3);
    });

    it('throws ApiError with the server message and status', async () => {
        fetch.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({ error: 'Entity not authorized' }) });
        const error = await callService('homeassistant').catch(e => e);
        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject({ message: 'Entity not authorized', status: 403 });
    });

    describe('previewing unsaved cards', () => {
        beforeEach(() => {
            setPreviewCards('draft', null);
            setPreviewCards('editor', null);
            setEditKey(null);
        });

        it('sends nothing extra when no cards are previewed', async () => {
            await callService('graph', { card_id: 'a' });
            const [, init] = fetch.mock.calls[0];
            expect(JSON.parse(init.body)).toEqual({ card_id: 'a', service: 'graph' });
            expect(init.headers).not.toHaveProperty('X-Glassboard-Edit');
        });

        it('sends the previewed cards with the edit key', async () => {
            setEditKey('key-1');
            setPreviewCards('draft', [{ id: 'a', type: 'graph' }]);
            await callService('graph', { card_id: 'a' });
            const [, init] = fetch.mock.calls[0];
            expect(JSON.parse(init.body).preview_cards).toEqual([{ id: 'a', type: 'graph' }]);
            expect(init.headers).toMatchObject({ 'X-Glassboard-Edit': 'key-1' });
        });

        it('lets the card editor win over the draft for the same card', () => {
            setPreviewCards('draft', [{ id: 'a', type: 'graph', v: 1 }, { id: 'b', type: 'clock' }]);
            setPreviewCards('editor', [{ id: 'a', type: 'graph', v: 2 }]);
            expect(getPreviewCards()).toEqual([{ id: 'b', type: 'clock' }, { id: 'a', type: 'graph', v: 2 }]);

            setPreviewCards('editor', null);
            setPreviewCards('draft', []);
            expect(getPreviewCards()).toBeNull();
        });
    });
});
