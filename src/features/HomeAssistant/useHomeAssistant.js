import { useCallback, useEffect, useMemo, useState } from 'react';
import { callService } from '../../lib/api';
import { BACKGROUND_FAST, usePolling } from '../../hooks/usePolling';
import { rememberColor } from './controls/lastColors';

const CONFIRM_DELAY = 500;
// Domains the control endpoint can switch when the card configures no actions
const CONTROL_DOMAINS = ['light', 'group', 'switch', 'input_boolean', 'fan', 'media_player', 'cover'];

/**
 * Whether an entity can be switched and opened in a control dialog.
 * @param {Object} entity - Entity config.
 * @returns {boolean} True for lights, groups, switches, input booleans, fans, media players and covers.
 */
export const isControllable = (entity) => CONTROL_DOMAINS.includes(String(entity.entity_id).split('.')[0]);

/**
 * Polls the states of Home Assistant entities in a single request and toggles them with
 * optimistic updates. An optimistic state is shown until newer data arrives from the
 * server, and is dropped if the action fails.
 * @param {Array<Object>} entities - Entity configs (entity_id, on_action, off_action, on_state, off_state).
 * @param {number} [interval=2000] - Polling interval in ms.
 * @returns {{entityStates: Object<string, Object>, loading: boolean, error: string|null, toggleEntity: (entity: Object, isOn: boolean) => Promise<void>, refresh: () => void}}
 */
export const useHomeAssistant = (entities, interval = 2000) => {
    const ids = entities.map(e => e.entity_id).filter(Boolean);
    const { data, loading, error, updatedAt, refresh } = usePolling(
        // With the icon Home Assistant shows for each entity, used unless the card sets one
        () => callService('homeassistant', { endpoint: 'states', entity_ids: ids, icons: true }),
        { interval, backgroundInterval: BACKGROUND_FAST, enabled: ids.length > 0, key: ids.join(',') }
    );
    const [overrides, setOverrides] = useState(/** @type {Object<string, {state: string, at: number}>} */ ({}));

    // The control dialog shows these colors while a light is off
    useEffect(() => {
        Object.entries(data || {}).forEach(([id, state]) => rememberColor(id, state));
    }, [data]);

    const entityStates = useMemo(() => {
        const states = { ...data };
        Object.entries(overrides).forEach(([id, override]) => {
            if (override.at > updatedAt) states[id] = { ...states[id], state: override.state };
        });
        return states;
    }, [data, overrides, updatedAt]);

    const toggleEntity = useCallback(async (entity, isOn) => {
        const action = isOn ? entity.off_action : entity.on_action;
        if (!action?.service && !isControllable(entity)) return;

        const id = String(entity.entity_id);
        const optimisticState = isOn ? (entity.off_state || 'off') : (entity.on_state || 'on');
        setOverrides(prev => ({ ...prev, [id]: { state: optimisticState, at: Date.now() } }));

        try {
            if (action?.service) {
                await callService('homeassistant', { endpoint: 'services', entity_id: id, action: action.service });
            } else {
                await callService('homeassistant', { endpoint: 'control', entity_ids: [id], action: isOn ? 'turn_off' : 'turn_on' });
            }
            setTimeout(refresh, CONFIRM_DELAY);
        } catch (err) {
            console.error(`Failed to toggle ${id}:`, err);
            setOverrides(prev => {
                const { [id]: _removed, ...rest } = prev;
                return rest;
            });
        }
    }, [refresh]);

    return { entityStates, loading, error, toggleEntity, refresh };
};
