import { useState } from 'react';
import { Power } from 'lucide-react';
import DialogShell from './DialogShell';
import { useDeviceControls } from './useDeviceControls';
import { useNow } from '../../../hooks/useNow';
import { activityLevel, switchStateText, toSwitch } from './deviceModel';
import './ControlDialog.css';
import './DeviceDialogs.css';

const TIMERS = [
    { name: 'Off', minutes: 0 },
    { name: '15 min', minutes: 15 },
    { name: '30 min', minutes: 30 },
    { name: '1 h', minutes: 60 },
];

const clock = () => Date.now();
const hh = (ms) => String(new Date(ms).getHours()).padStart(2, '0');

/**
 * How long the switch was on in each of the last 24 hours, one box per hour like GitHub's
 * activity graph: the greener, the longer.
 * @param {Object} props
 * @param {number[]} props.hours - Minutes on per hour, oldest first.
 * @param {number} props.start - When the first hour starts, in ms.
 * @returns {JSX.Element} The boxes, with hours below and a legend.
 */
const ActivityRow = ({ hours, start }) => {
    const total = hours.reduce((sum, m) => sum + m, 0);
    const label = `On for ${Math.round((total / 60) * 10) / 10} hours in the last 24 hours`;
    return (
        <div>
            <div className="ctl-activity" role="img" aria-label={label}>
                {hours.map((minutes, i) => {
                    const at = start + i * 3600000;
                    return <i key={at} data-level={activityLevel(minutes)} title={`${hh(at)}:00 · ${minutes > 0 ? `on ${minutes} min` : 'off'}`} />;
                })}
            </div>
            <div className="ctl-activity-foot" aria-hidden="true">
                <div className="ctl-activity-axis">
                    {[0, 6, 12, 18].map(i => <span key={i} style={{ left: `${(i / 24) * 100}%` }}>{hh(start + i * 3600000)}:00</span>)}
                </div>
                <div className="ctl-legend">
                    Less
                    {[0, 1, 2, 3, 4].map(l => <i key={l} data-level={l} />)}
                    More
                </div>
            </div>
        </div>
    );
};

/**
 * Pop-up of a switch on an Entity tile: a big power button, the power and energy sensors of its
 * device when it has them, when it was on during the last 24 hours, and a timer that switches
 * it off after a while (kept by the Glassboard server).
 * @param {Object} props
 * @param {Object} props.entity - Entity config from the card (`entity_id`, `name`, `color`).
 * @param {string|Object} props.icon - Icon of the tile.
 * @param {() => void} props.onClose - Closes the dialog.
 * @param {() => void} [props.onChange] - Called after a change was sent, e.g. to update the tile.
 * @returns {JSX.Element} The dialog.
 */
const SwitchDialog = ({ entity, icon, onClose, onChange }) => {
    const { data, pending, loading, error, show, send } = useDeviceControls(entity, onChange);
    const sw = toSwitch(entity.entity_id, data?.entity, pending, entity.name, data?.switch);
    const now = useNow('second').getTime();
    const [chosen, setChosen] = useState(0);
    const accent = entity.color || 'var(--system-yellow)';
    const disabled = !sw.available;
    const stats = [
        sw.power && { label: 'Power now', ...sw.power },
        sw.energyToday && { label: 'Today', ...sw.energyToday },
    ].filter(Boolean);

    const setOn = (on) => {
        show({ on, ...(on ? {} : { offAt: null }) });
        send({ action: on ? 'turn_on' : 'turn_off', entity_ids: [sw.id] }, { undo: ['on', 'offAt'] });
    };
    const setTimer = async (minutes) => {
        setChosen(minutes);
        show({ offAt: minutes ? clock() + minutes * 60000 : null });
        const result = await send({ action: 'off_timer', minutes }, { undo: ['offAt'] });
        if (result && 'off_at' in result) show({ offAt: result.off_at });
    };

    let body;
    if (loading || error) {
        body = <div className="ctl-message">{loading ? 'Loading…' : `Couldn't load ${sw.name}: ${error}`}</div>;
    } else {
        body = (
            <div className="ctl-detail">
                <div className="ctl-scroll">
                    {stats.length > 0 && (
                        <div className="ctl-stats">
                            {stats.map(s => (
                                <div className="ctl-stat" key={s.label}>
                                    <span className="ctl-stat-label">{s.label}</span>
                                    <span className="ctl-stat-value">{s.value}</span>
                                    <span className="ctl-stat-unit">{s.unit}</span>
                                </div>
                            ))}
                        </div>
                    )}
                    {sw.history && sw.historyStart && (
                        <>
                            <div className="ctl-section-label">Last 24 hours</div>
                            <ActivityRow hours={sw.history} start={sw.historyStart} />
                        </>
                    )}
                    <div className="ctl-section-label">Turn off in</div>
                    <div className="ctl-chips compact" role="group" aria-label="Turn off in">
                        {TIMERS.map(t => (
                            <button
                                key={t.minutes}
                                type="button"
                                className="button-reset ctl-chip"
                                aria-pressed={t.minutes === 0 ? !sw.offAt : Boolean(sw.offAt) && chosen === t.minutes}
                                aria-label={t.minutes === 0 ? 'No timer' : `Turn off in ${t.name}`}
                                disabled={disabled || !sw.on}
                                onClick={() => setTimer(t.minutes)}
                            >
                                <span className="ctl-chip-name">{t.name}</span>
                            </button>
                        ))}
                    </div>
                </div>
                <div className="ctl-primary">
                    <button
                        type="button"
                        className="button-reset ctl-power big"
                        aria-pressed={sw.on}
                        aria-label={`${sw.name}: ${sw.on ? 'On' : 'Off'}`}
                        disabled={disabled}
                        onClick={() => setOn(!sw.on)}
                    >
                        <Power size={34} aria-hidden="true" />
                        <span>{disabled ? 'Unavailable' : sw.on ? 'On' : 'Off'}</span>
                    </button>
                </div>
            </div>
        );
    }

    return (
        <DialogShell
            title={sw.name}
            subtitle={loading ? 'Loading…' : error ? 'Unavailable' : switchStateText(sw, now)}
            icon={icon}
            iconOn={sw.on}
            iconStyle={sw.on && entity.color ? { background: accent } : undefined}
            onClose={onClose}
        >
            <div className="ctl-device" style={/** @type {import('react').CSSProperties} */ ({ '--ctl-accent': accent })}>
                {body}
            </div>
        </DialogShell>
    );
};

export default SwitchDialog;
