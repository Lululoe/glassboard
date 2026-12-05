import { useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import Icon from '../../../components/Shared/Icon';
import HSlider from './HSlider';
import { useNow } from '../../../hooks/useNow';
import { durationText, isStanding, lengthText } from './deviceModel';

/**
 * Side view of the desk at its height, with a scale and how long it has been up or down.
 * @param {Object} props
 * @param {Object} props.cover - The desk (see toCover).
 * @param {number} props.lo - Height at the bottom of the scale.
 * @param {number} props.hi - Height at the top of the scale.
 * @returns {JSX.Element} The picture.
 */
const DeskPicture = ({ cover, lo, hi }) => {
    const now = useNow('minute').getTime();
    const { desk } = cover;
    const fraction = desk.height !== null
        ? Math.min(1, Math.max(0, (desk.height - lo) / (hi - lo)))
        : (cover.position ?? 0) / 100;
    const bottom = 22 + fraction * 110;
    const ticks = [];
    for (let t = Math.ceil(lo / 20) * 20; t <= hi; t += 20) ticks.push(t);
    const posture = isStanding(cover) ? 'Standing' : 'Sitting';
    const how = cover.moving ? (cover.moving > 0 ? 'Going up…' : 'Going down…')
        : desk.since ? `${posture} for ${durationText(desk.since, now)}` : posture;

    return (
        <div className="ctl-desk">
            {desk.height !== null && (
                <div className="ctl-desk-scale" aria-hidden="true">
                    {ticks.map(t => <span key={t} style={{ bottom: `${((t - lo) / (hi - lo)) * 100}%` }}>{t}</span>)}
                </div>
            )}
            <div aria-hidden="true">
                <div className="ctl-desk-leg" style={{ left: 96, height: bottom - 14 }} />
                <div className="ctl-desk-leg" style={{ right: 146, height: bottom - 14 }} />
                <div className="ctl-desk-foot" style={{ left: 75 }} />
                <div className="ctl-desk-foot" style={{ right: 125 }} />
                <div className="ctl-desk-top" style={{ bottom }} />
            </div>
            <div className="ctl-desk-height">
                <b>{desk.height !== null ? lengthText(desk.height, desk.unit) : `${Math.round(cover.position ?? 0)}%`}</b>
                <span>{how}</span>
            </div>
        </div>
    );
};

/**
 * Controls of a standing desk: its height, the preset buttons found on its device in Home
 * Assistant (Sit, Stand, Preset 1, …), a height slider and up / down buttons that only move the
 * desk while they're held, like the desk's own.
 * @param {Object} props
 * @param {Object} props.cover - The desk (see toCover).
 * @param {boolean} props.disabled - The desk is unavailable.
 * @param {Function} props.send - Sends a request (see useDeviceControls).
 * @param {Function} props.show - Shows a change before it's confirmed.
 * @param {(key: string, actual: number) => number} props.targetOf - The value a slider shows.
 * @param {(key: string, value: number) => void} props.aim - Notes a value set with a slider.
 * @returns {JSX.Element} The controls.
 */
const DeskControls = ({ cover, disabled, send, show, targetOf, aim }) => {
    const { desk } = cover;
    const [held, setHeld] = useState(/** @type {number} */ (0));
    const holding = useRef(0);
    const hasRange = desk.numberId && desk.min !== null && desk.max !== null && desk.max > desk.min;
    const lo = hasRange ? desk.min : 60;
    const hi = hasRange ? desk.max : 130;

    const start = (direction) => {
        if (disabled || holding.current) return;
        holding.current = direction;
        setHeld(direction);
        show({ moving: direction });
        send({ action: direction > 0 ? 'open_cover' : 'close_cover' }, { undo: ['moving'] });
    };
    const stop = () => {
        if (!holding.current) return;
        holding.current = 0;
        setHeld(0);
        show({ moving: 0 });
        send({ action: 'stop_cover' });
    };
    const holdProps = (direction) => ({
        onPointerDown: (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            e.preventDefault();
            try {
                e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
                // Synthetic events have no active pointer to capture
            }
            start(direction);
        },
        onPointerUp: stop,
        onPointerCancel: stop,
        onLostPointerCapture: stop,
        onKeyDown: (e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                e.preventDefault();
                start(direction);
            }
        },
        onKeyUp: (e) => {
            if (e.key === 'Enter' || e.key === ' ') stop();
        },
        onBlur: stop,
        onContextMenu: (e) => e.preventDefault(),
    });

    const height = targetOf('height', desk.height ?? lo);
    const position = targetOf('position', cover.position ?? 0);
    const step = Math.max(1, desk.step);

    return (
        <div className="ctl-detail">
            <div className="ctl-scroll">
                {/* Some room below the lowest height, so the legs still show at the bottom */}
                <DeskPicture cover={cover} lo={lo - (hi - lo) * 0.3} hi={hi + (hi - lo) * 0.05} />
                {desk.presets.length > 0 && (
                    <>
                        <div className="ctl-section-label">Positions</div>
                        <div className="ctl-chips" role="group" aria-label="Positions">
                            {desk.presets.map(p => (
                                <button
                                    key={p.entity_id}
                                    type="button"
                                    className="button-reset ctl-chip"
                                    disabled={disabled}
                                    onClick={() => send({ action: 'press', entity_id: p.entity_id })}
                                >
                                    {p.icon && <Icon icon={p.icon} size={18} />}
                                    <span className="ctl-chip-name">{p.name}</span>
                                </button>
                            ))}
                        </div>
                    </>
                )}
            </div>
            <div className="ctl-primary">
                {hasRange ? (
                    <HSlider
                        label="Height"
                        min={desk.min}
                        max={desk.max}
                        step={step}
                        value={height}
                        valueText={lengthText(height, desk.unit)}
                        background="linear-gradient(90deg, var(--ctl-track-low), var(--ctl-accent))"
                        dim={disabled}
                        onChange={(value, final) => {
                            aim('height', value);
                            if (final) send({ action: 'set_value', entity_id: desk.numberId, value }, { key: 'height' });
                        }}
                    />
                ) : cover.can.position && (
                    <HSlider
                        label="Height"
                        min={0}
                        max={100}
                        value={position}
                        valueText={`${Math.round(position)}%`}
                        background="linear-gradient(90deg, var(--ctl-track-low), var(--ctl-accent))"
                        dim={disabled}
                        onChange={(value, final) => {
                            aim('position', value);
                            if (final) send({ action: 'set_cover_position', position: value }, { key: 'position' });
                        }}
                    />
                )}
                <div className="ctl-hold-row">
                    <button type="button" className={`button-reset ctl-hold${held < 0 ? ' pressed' : ''}`} disabled={disabled || !cover.can.close} {...holdProps(-1)}>
                        <ChevronDown size={22} aria-hidden="true" />
                        Down
                    </button>
                    <button type="button" className={`button-reset ctl-hold${held > 0 ? ' pressed' : ''}`} disabled={disabled || !cover.can.open} {...holdProps(1)}>
                        <ChevronUp size={22} aria-hidden="true" />
                        Up
                    </button>
                </div>
            </div>
        </div>
    );
};

export default DeskControls;
