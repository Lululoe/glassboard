import { createElement, useState } from 'react';
import { ChevronDown, ChevronsLeftRight, ChevronsRightLeft, ChevronUp, Square } from 'lucide-react';
import DialogShell from './DialogShell';
import HSlider from './HSlider';
import DeskControls from './DeskControls';
import { useDeviceControls } from './useDeviceControls';
import { useNow } from '../../../hooks/useNow';
import { COVER_COLOR, DESK_COLOR, coverStateText, positionName, toCover } from './deviceModel';
import './ControlDialog.css';
import './DeviceDialogs.css';

// A position set in the dialog is shown on its slider until the cover stops moving
const TARGET_GRACE = 2500;
const clock = () => Date.now();

/**
 * A window with curtains or a shade at the cover's position.
 * @param {Object} props
 * @param {Object} props.cover - See toCover.
 * @returns {JSX.Element} The picture.
 */
const CoverPicture = ({ cover }) => {
    const open = cover.position ?? 0;
    return (
        <div className="ctl-window" aria-hidden="true">
            {cover.kind === 'curtain' ? (
                <>
                    <div className="ctl-rod" />
                    {/* Each side covers half the window when closed and a sliver when open */}
                    <div className="ctl-drape left" style={{ width: `${6 + ((100 - open) / 100) * 44}%` }} />
                    <div className="ctl-drape right" style={{ width: `${6 + ((100 - open) / 100) * 44}%` }} />
                </>
            ) : (
                <div className="ctl-shade" style={{ height: `calc(${100 - open} * (100% - 6px) / 100)` }} />
            )}
            <div className={`ctl-readout${cover.moving ? ' moving' : ''}`}>{coverStateText(cover)}</div>
        </div>
    );
};

/**
 * Pop-up of a cover on an Entity tile. Curtains and shades show a picture of the window,
 * Home Assistant's favorite positions, a position slider and open / stop / close; covers that
 * can't be positioned only get the buttons. A standing desk gets its height and presets
 * instead (see DeskControls).
 * @param {Object} props
 * @param {Object} props.entity - Entity config from the card (`entity_id`, `name`, `color`).
 * @param {string|Object} props.icon - Icon of the tile.
 * @param {() => void} props.onClose - Closes the dialog.
 * @param {() => void} [props.onChange] - Called after a change was sent, e.g. to update the tile.
 * @returns {JSX.Element} The dialog.
 */
const CoverDialog = ({ entity, icon, onClose, onChange }) => {
    const { data, pending, loading, error, show, send } = useDeviceControls(entity, onChange);
    const cover = toCover(entity.entity_id, data?.entity, pending, entity.name, data?.cover);
    const now = useNow('second').getTime();
    const [target, setTarget] = useState(/** @type {{value: number, at: number, key: string}|null} */ (null));
    const accent = entity.color || (cover.kind === 'desk' ? DESK_COLOR : COVER_COLOR);
    const disabled = !cover.available;
    const isOpen = cover.available && (cover.moving !== 0 || (cover.position ?? 0) > 0);

    /** The value a slider shows: the one just set, while the cover gets there. */
    const targetOf = (key, actual) => (target?.key === key && (cover.moving || now - target.at < TARGET_GRACE) ? target.value : actual);
    const aim = (key, value) => setTarget({ key, value, at: clock() });

    const move = (action) => {
        if (action === 'stop_cover') setTarget(null);
        else aim('position', action === 'open_cover' ? 100 : 0);
        show({ moving: action === 'open_cover' ? 1 : action === 'close_cover' ? -1 : 0 });
        send({ action }, { undo: ['moving'] });
    };
    const setPosition = (position, final = true) => {
        aim('position', position);
        if (final) send({ action: 'set_cover_position', position }, { key: 'position' });
    };
    const setTilt = (tilt, final = true) => {
        aim('tilt', tilt);
        show({ tilt });
        if (final) send({ action: 'set_cover_tilt_position', tilt_position: tilt }, { key: 'tilt', undo: ['tilt'] });
    };

    const shownPosition = targetOf('position', cover.position ?? 0);
    const isShade = cover.kind === 'shade';
    const buttons = [
        { action: 'close_cover', label: isShade ? 'Down' : 'Close', Icon: isShade ? ChevronDown : ChevronsRightLeft, can: cover.can.close, on: cover.moving < 0 },
        { action: 'stop_cover', label: 'Stop', Icon: Square, can: cover.can.stop, on: false },
        { action: 'open_cover', label: isShade ? 'Up' : 'Open', Icon: isShade ? ChevronUp : ChevronsLeftRight, can: cover.can.open, on: cover.moving > 0 },
    ].filter(b => b.can);

    let body;
    if (loading || error) {
        body = <div className="ctl-message">{loading ? 'Loading…' : `Couldn't load ${cover.name}: ${error}`}</div>;
    } else if (cover.kind === 'desk') {
        body = <DeskControls cover={cover} disabled={disabled} send={send} show={show} targetOf={targetOf} aim={aim} />;
    } else {
        const favorites = cover.can.position ? cover.positions : [];
        const tiltFavorites = cover.can.tilt ? cover.tiltPositions : [];
        const hasScroll = cover.kind !== 'cover' || favorites.length > 0 || cover.can.tilt;
        body = (
            <div className="ctl-detail">
                {hasScroll ? (
                    <div className="ctl-scroll">
                        {cover.kind !== 'cover' && cover.position !== null && <CoverPicture cover={cover} />}
                        {favorites.length > 0 && (
                            <>
                                <div className="ctl-section-label">Favorites</div>
                                <div className="ctl-chips" role="group" aria-label="Favorite positions">
                                    {favorites.map(p => (
                                        <button
                                            key={p}
                                            type="button"
                                            className="button-reset ctl-chip"
                                            aria-pressed={Math.round(shownPosition) === p && !cover.moving}
                                            disabled={disabled}
                                            onClick={() => setPosition(p)}
                                        >
                                            <span className="ctl-chip-name">{positionName(p)}</span>
                                            {p > 0 && p < 100 && <span className="ctl-chip-sub">open</span>}
                                        </button>
                                    ))}
                                </div>
                            </>
                        )}
                        {cover.can.tilt && (
                            <>
                                <div className="ctl-section-label">Tilt</div>
                                <div className="ctl-stack">
                                    <HSlider
                                        label="Angle"
                                        min={0}
                                        max={100}
                                        value={targetOf('tilt', cover.tilt ?? 0)}
                                        valueText={cover.tilt === null ? '–' : `${Math.round(targetOf('tilt', cover.tilt))}%`}
                                        background={`linear-gradient(90deg, var(--ctl-track-low), ${accent})`}
                                        onChange={setTilt}
                                    />
                                    {tiltFavorites.length > 0 && (
                                        <div className="ctl-chips compact" role="group" aria-label="Favorite tilt positions">
                                            {tiltFavorites.map(p => (
                                                <button
                                                    key={p}
                                                    type="button"
                                                    className="button-reset ctl-chip"
                                                    aria-pressed={Math.round(cover.tilt ?? -1) === p}
                                                    aria-label={`Tilt ${p}%`}
                                                    disabled={disabled}
                                                    onClick={() => setTilt(p)}
                                                >
                                                    <span className="ctl-chip-name">{p}%</span>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                ) : <div className="ctl-spacer" />}
                <div className="ctl-primary">
                    {cover.can.position && (
                        <HSlider
                            label="Position"
                            min={0}
                            max={100}
                            value={shownPosition}
                            valueText={shownPosition <= 0 ? 'Closed' : `${Math.round(shownPosition)}% open`}
                            background={`linear-gradient(90deg, var(--ctl-track-low), ${accent})`}
                            dim={disabled}
                            onChange={setPosition}
                        />
                    )}
                    {buttons.length > 0 && (
                        <div className={`ctl-seg${cover.can.position ? '' : ' big'}`}>
                            {buttons.map(({ action, label, Icon: glyph, on }) => (
                                <button
                                    key={action}
                                    type="button"
                                    className="button-reset"
                                    aria-pressed={on}
                                    disabled={disabled || (action === 'stop_cover' && !cover.moving && cover.position !== null)}
                                    onClick={() => move(action)}
                                >
                                    {createElement(glyph, { size: cover.can.position ? 20 : 28, 'aria-hidden': true })}
                                    {label}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        );
    }

    return (
        <DialogShell
            title={cover.name}
            subtitle={loading ? 'Loading…' : error ? 'Unavailable' : coverStateText(cover)}
            icon={icon}
            iconOn={isOpen}
            iconStyle={isOpen ? { background: accent } : undefined}
            onClose={onClose}
        >
            <div className="ctl-device" style={/** @type {import('react').CSSProperties} */ ({ '--ctl-accent': accent })}>
                {body}
            </div>
        </DialogShell>
    );
};

export default CoverDialog;
