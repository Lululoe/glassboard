import { useCardNotice } from '../../context/notices';
import { haControlNotices } from './notices';
import { useState } from 'react';
import { isControllable, useHomeAssistant } from './useHomeAssistant';
import ControlDialog from './controls/ControlDialog';
import MediaDialog from './controls/MediaDialog';
import CoverDialog from './controls/CoverDialog';
import FanDialog from './controls/FanDialog';
import SwitchDialog from './controls/SwitchDialog';
import { isMediaPlayer, mediaIsOn, mediaTileText } from './controls/mediaModel';
import { COVER_COLOR, DESK_COLOR, coverIsOn, coverTileText, fanTileText, looksLikeDesk } from './controls/deviceModel';
import './HAControlCard.css';
import Icon from '../../components/Shared/Icon';

const domainOf = (entity) => String(entity?.entity_id || '').split('.')[0];

/**
 * The control dialog of an entity: covers, fans and single switches have their own; lights,
 * groups and switch groups get the light dialog.
 * @param {Object} entity - Entity config.
 * @param {Object|undefined} state - Its state.
 * @returns {import('react').ComponentType<any>} The dialog component.
 */
function dialogFor(entity, state) {
    const domain = domainOf(entity);
    if (domain === 'cover') return CoverDialog;
    if (domain === 'fan') return FanDialog;
    const isGroup = Array.isArray(state?.attributes?.entity_id);
    if ((domain === 'switch' || domain === 'input_boolean') && !isGroup) return SwitchDialog;
    return ControlDialog;
}

/**
 * A Home Assistant entity as a quarter tile, like a tile in Apple Home: the tile is the card,
 * without a card around it. Tapping a light, group, switch, fan, cover or media player opens its
 * control dialog and tapping its icon switches it (opens or closes a cover); a media player's tile
 * shows its current input, and its dialog picks the input and sets the volume; covers are
 * lavender and standing desks mint unless the card sets a color; other entities switch with their
 * configured actions. The card
 * shows the first entity of `data.entities`; cards with more are split into one card per
 * entity when the dashboard loads (see `splitControlCards`).
 * @param {Object} props
 * @param {Object} props.config - Card configuration containing the entity.
 * @returns {JSX.Element} The rendered HA control card.
 */
const HAControlCard = ({ config }) => {
    const displayEntities = (config.data?.entities || []).slice(0, 1).filter(e => e?.entity_id);

    const { entityStates, loading, error, toggleEntity, refresh } = useHomeAssistant(displayEntities);
    useCardNotice(haControlNotices(displayEntities, entityStates, !loading && !error));
    const [openId, setOpenId] = useState(/** @type {string|null} */ (null));
    const openEntity = displayEntities.find(e => e.entity_id === openId);

    const getIcon = (iconName, entityId = '') => {
        // Objects and prefixed names (mdi:, lu-, sh-, local-, URLs) go to the Icon component as they are
        if (iconName && typeof iconName === 'object') return iconName;
        if (typeof iconName === 'string' && /^(mdi[:-]|lu-|sh-|local-|https?:\/\/)/.test(iconName)) return iconName;
        if (!iconName) {
            // Defaults for entities that open a control dialog
            const domain = String(entityId).split('.')[0];
            if (domain === 'light' || domain === 'group') return 'lu-Lightbulb';
            if (domain === 'fan') return 'lu-Fan';
            if (domain === 'switch' || domain === 'input_boolean') return 'lu-Power';
            if (domain === 'media_player') return 'lu-Tv';
            if (domain === 'cover') return 'lu-Blinds';
            return 'lu-HelpCircle';
        }

        // Check for specific mappings first
        if (iconName === 'lamp') return 'lu-Lightbulb';
        if (iconName === 'switch') return 'lu-Power';
        if (iconName === 'temp') return 'lu-Thermometer';
        if (iconName === 'speaker') return 'lu-Volume2';

        // Pass through PascalCase (e.g. "AlignJustify" -> "lu-AlignJustify")
        return `lu-${iconName}`;
    };

    // Format attribute value for display
    const formatAttributeValue = (liveState, attributeName) => {
        if (attributeName === 'state') {
            return liveState?.state || 'unknown';
        }

        if (attributeName === 'brightness' && liveState?.attributes?.brightness !== undefined) {
            return `${Math.round((liveState.attributes.brightness / 255) * 100)}%`;
        }

        // Generic attribute access
        if (liveState?.attributes?.[attributeName] !== undefined) {
            return String(liveState.attributes[attributeName]);
        }

        return null;
    };

    // Get display state based on configured attributes
    const getDisplayState = (entity, liveState) => {
        // A media player shows its input (or what's playing) unless the card picks attributes
        if (isMediaPlayer(entity.entity_id) && !entity.attributes) return mediaTileText(liveState, entity.sources);
        // Covers and fans show their position or speed unless the card picks attributes
        if (domainOf(entity) === 'cover' && !entity.attributes && liveState) return coverTileText(liveState);
        if (domainOf(entity) === 'fan' && !entity.attributes && liveState) return fanTileText(liveState);
        const attributes = entity.attributes || ['state'];

        const values = attributes
            .map(attr => formatAttributeValue(liveState, attr))
            .filter(val => val !== null);

        return values.length > 0 ? values.join(' • ') : 'unknown';
    };

    return (
        <div className="ha-control-card">
            {displayEntities.length === 0 && (
                <div className="ha-tile off ha-tile-empty">
                    <div className="ha-icon-circle off" aria-hidden="true">
                        <Icon icon="lu-Lightbulb" size={20} />
                    </div>
                    <div className="ha-tile-content">
                        <div className="ha-tile-name">No entity</div>
                        <div className="ha-tile-state">Choose one in edit mode</div>
                    </div>
                </div>
            )}
            {displayEntities.map((entity, idx) => {
                // Get live state from HA, fallback to config
                const liveState = entityStates[entity.entity_id];
                const currentState = liveState?.state || entity.state || 'unknown';
                // The card's icon, else the one Home Assistant shows for the entity
                const iconString = getIcon(entity.icon || liveState?.icon, entity.entity_id);

                // Determine if "on"
                let isOn = false;
                if (isMediaPlayer(entity.entity_id) && !entity.on_state && !entity.off_state) isOn = mediaIsOn(currentState);
                else if (domainOf(entity) === 'cover' && !entity.on_state && !entity.off_state) isOn = coverIsOn(currentState);
                else if (entity.on_state) isOn = currentState === entity.on_state;
                else if (entity.off_state) isOn = currentState !== entity.off_state;
                else isOn = currentState !== 'off' && currentState !== 'unavailable' && currentState !== 'unknown';

                // Check if entity has actions (for hover effect)
                const hasActions = entity.on_action && entity.off_action;
                const hasDialog = isControllable(entity) && entity.dialog !== false;

                const tileClass = `ha-tile ${isOn ? 'on' : 'off'}${hasDialog ? ' has-dialog' : ''}`;
                const circleClass = isOn ? 'ha-icon-circle on' : 'ha-icon-circle off';

                // Dynamic color override if on
                const circleStyle = {};
                // The tile's own color, which a style can use for the whole tile (Neon does)
                const tileStyle = {};
                if (isOn && entity.color) {
                    circleStyle.backgroundColor = entity.color;
                    tileStyle['--tile-color'] = entity.color;
                } else if (isOn && isMediaPlayer(entity.entity_id)) {
                    circleStyle.backgroundColor = 'var(--system-blue)';
                } else if (isOn && domainOf(entity) === 'cover') {
                    const color = looksLikeDesk(liveState) ? DESK_COLOR : COVER_COLOR;
                    circleStyle.backgroundColor = color;
                    tileStyle['--tile-color'] = color;
                }

                // Get display state from configured attributes
                const displayState = getDisplayState(entity, liveState);
                const content = (
                    <div className="ha-tile-content">
                        <div className="ha-tile-name" title={entity.name}>{entity.name}</div>
                        <div className="ha-tile-state">{loading ? 'Loading…' : displayState}</div>
                    </div>
                );

                if (hasDialog) {
                    // Two sibling buttons: the tile opens the controls, the icon switches
                    return (
                        <div key={entity.entity_id ?? idx} className={tileClass} style={/** @type {import('react').CSSProperties} */ (tileStyle)}>
                            <button
                                type="button"
                                className="button-reset ha-tile-open"
                                aria-haspopup="dialog"
                                aria-label={`${entity.name}, ${loading ? 'loading' : displayState}. Show controls`}
                                onClick={() => setOpenId(entity.entity_id)}
                            />
                            <button
                                type="button"
                                className={`button-reset ${circleClass}`}
                                style={circleStyle}
                                aria-pressed={isOn}
                                aria-label={`${entity.name}: ${isOn ? 'On' : 'Off'}`}
                                onClick={() => toggleEntity(entity, isOn)}
                            >
                                <Icon icon={iconString} size={20} />
                            </button>
                            {content}
                        </div>
                    );
                }

                // Tiles that can be toggled are buttons, so they work with keyboard and screen readers
                const Tile = hasActions ? 'button' : 'div';
                return (
                    <Tile
                        key={entity.entity_id ?? idx}
                        className={hasActions ? `button-reset ${tileClass}` : tileClass}
                        style={/** @type {import('react').CSSProperties} */ (tileStyle)}
                        {...(hasActions && {
                            type: 'button',
                            'aria-pressed': isOn,
                            onClick: () => toggleEntity(entity, isOn),
                        })}
                    >
                        <div className={circleClass} style={circleStyle} aria-hidden="true">
                            <Icon icon={iconString} size={20} />
                        </div>
                        {content}
                    </Tile>
                );
            })}
            {openEntity && isMediaPlayer(openEntity.entity_id) && (
                <MediaDialog
                    entity={openEntity}
                    icon={getIcon(openEntity.icon || entityStates[openEntity.entity_id]?.icon, openEntity.entity_id)}
                    onChange={refresh}
                    onClose={() => { setOpenId(null); refresh(); }}
                />
            )}
            {openEntity && !isMediaPlayer(openEntity.entity_id) && (() => {
                const Dialog = dialogFor(openEntity, entityStates[openEntity.entity_id]);
                return (
                    <Dialog
                        entity={openEntity}
                        icon={getIcon(openEntity.icon || entityStates[openEntity.entity_id]?.icon, openEntity.entity_id)}
                        onChange={refresh}
                        onClose={() => { setOpenId(null); refresh(); }}
                    />
                );
            })()}
        </div>
    );
};

export default HAControlCard;
