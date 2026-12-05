import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { callService } from '../../../lib/api';
import { usePolling } from '../../../hooks/usePolling';

const POLL_INTERVAL = 1000;
const SEND_INTERVAL = 300;
const REFRESH_DELAY = 700;
// An optimistic value outlives polls that were already on their way when it was set
const OVERRIDE_GRACE = 2500;

/**
 * Loads an entity of an Entity tile for the cover, desk, fan or switch pop-up and sends its
 * changes. A change shows at once (`show`) and is replaced by Home Assistant's state once that
 * arrives; a failed change is dropped again. Requests with the same key are throttled while a
 * slider is dragged, and the last value is always sent.
 * @param {Object} entity - The entity config from the card (`entity_id`, `name`).
 * @param {() => void} [onChange] - Called after a change was sent and confirmed.
 * @returns {{data: Object|null, pending: Object, loading: boolean, error: string|null, show: (change: Object) => void, send: (params: Object, options?: {key?: string, final?: boolean, undo?: string[]}) => Promise<*>}}
 *   The details from the server, the changes not confirmed yet, load state and the senders.
 */
export function useDeviceControls(entity, onChange) {
    const id = entity.entity_id;
    const { data, loading, error, updatedAt, refresh } = usePolling(
        () => callService('homeassistant', { endpoint: 'details', entity_id: id }),
        { interval: POLL_INTERVAL, enabled: Boolean(id), key: id || '' },
    );
    const [pending, setPending] = useState(/** @type {Object} */ ({}));
    const queue = useRef(new Map());
    const refreshTimer = useRef(/** @type {ReturnType<typeof setTimeout>|undefined} */ (undefined));
    const changed = useRef(onChange);
    useLayoutEffect(() => { changed.current = onChange; });
    useEffect(() => () => {
        clearTimeout(refreshTimer.current);
        queue.current.forEach(q => clearTimeout(q.timer));
    }, []);

    const show = useCallback((change) => {
        setPending(prev => ({ ...(prev.until > Date.now() ? prev : {}), ...change, until: Date.now() + OVERRIDE_GRACE }));
    }, []);

    const post = useCallback((params, undo) => callService('homeassistant', { endpoint: 'control', entity_id: id, ...params })
        .then((result) => {
            clearTimeout(refreshTimer.current);
            refreshTimer.current = setTimeout(() => {
                refresh();
                changed.current?.();
            }, REFRESH_DELAY);
            return result;
        })
        .catch(err => {
            console.error(`Control ${params.action}:`, err);
            setPending(prev => {
                const next = { ...prev };
                undo.forEach(key => { delete next[key]; });
                return next;
            });
            return null;
        }), [id, refresh]);

    /**
     * Sends a control request; with a `key`, at most every SEND_INTERVAL unless `final`.
     * @param {Object} params - The request, e.g. `{ action: 'set_percentage', percentage: 50 }`.
     * @param {{key?: string, final?: boolean, undo?: string[]}} [options] - Throttling key, whether
     *   this is the last value, and the pending values to drop if it fails.
     * @returns {Promise<*>} The server's answer (null when it failed or was throttled).
     */
    const send = useCallback((params, /** @type {{key?: string, final?: boolean, undo?: string[]}} */ options = {}) => {
        const { key, final = true, undo = [] } = options;
        if (!key) return post(params, undo);
        const q = queue.current.get(key) || { last: 0, timer: undefined, params: null };
        q.params = params;
        queue.current.set(key, q);
        const fire = () => {
            q.timer = undefined;
            q.last = Date.now();
            return post(q.params, undo);
        };
        const wait = SEND_INTERVAL - (Date.now() - q.last);
        if (final || wait <= 0) {
            clearTimeout(q.timer);
            return fire();
        }
        if (!q.timer) q.timer = setTimeout(fire, wait);
        return Promise.resolve(null);
    }, [post]);

    return {
        data: data || null,
        pending: pending.until > updatedAt ? pending : {},
        loading: loading && !data,
        error: data ? null : error,
        show,
        send,
    };
}
