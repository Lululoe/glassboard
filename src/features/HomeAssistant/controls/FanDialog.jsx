import { Power } from 'lucide-react';
import Icon from '../../../components/Shared/Icon';
import DialogShell from './DialogShell';
import HSlider from './HSlider';
import { useDeviceControls } from './useDeviceControls';
import { fanStateText, speedSteps, toFan } from './deviceModel';
import './ControlDialog.css';
import './DeviceDialogs.css';

const FAN_COLOR = 'var(--system-teal)';

/** Icons for common preset modes; others get a fan. @type {Array<[RegExp, string]>} */
const PRESET_ICONS = [
    [/auto|smart/i, 'mdi:fan-auto'],
    [/sleep|night|quiet|silent/i, 'mdi:weather-night'],
    [/breeze|nature|natural/i, 'mdi:leaf'],
    [/eco/i, 'mdi:leaf-circle-outline'],
    [/turbo|boost|max/i, 'mdi:fan-plus'],
    [/baby/i, 'mdi:baby-face-outline'],
];
const presetIcon = (mode) => PRESET_ICONS.find(([re]) => re.test(mode))?.[1] || 'mdi:fan';

/**
 * Pop-up of a fan on an Entity tile, with what Home Assistant says the fan supports: its preset
 * modes, oscillation and direction above, the speed (as a slider and, for fans with up to five
 * speeds, Low … Max buttons) and power at the bottom.
 * @param {Object} props
 * @param {Object} props.entity - Entity config from the card (`entity_id`, `name`, `color`).
 * @param {string|Object} props.icon - Icon of the tile.
 * @param {() => void} props.onClose - Closes the dialog.
 * @param {() => void} [props.onChange] - Called after a change was sent, e.g. to update the tile.
 * @returns {JSX.Element} The dialog.
 */
const FanDialog = ({ entity, icon, onClose, onChange }) => {
    const { data, pending, loading, error, show, send } = useDeviceControls(entity, onChange);
    const fan = toFan(entity.entity_id, data?.entity, pending, entity.name);
    const accent = entity.color || FAN_COLOR;
    const disabled = !fan.available;
    const steps = fan.can.speed ? speedSteps(fan) : [];
    const hasOptions = fan.can.oscillate || fan.can.direction;

    const setPercentage = (percentage, final = true) => {
        show({ percentage, on: percentage > 0, preset: null });
        send({ action: 'set_percentage', percentage: Math.round(percentage) }, { key: 'speed', final, undo: ['percentage', 'on', 'preset'] });
    };
    const setPreset = (mode) => {
        show({ preset: mode, on: true });
        send({ action: 'set_preset_mode', preset_mode: mode }, { undo: ['preset', 'on'] });
    };
    const setOn = (on) => {
        show({ on, ...(on ? {} : { preset: null }) });
        send({ action: on ? 'turn_on' : 'turn_off', entity_ids: [fan.id] }, { undo: ['on', 'preset'] });
    };

    let body;
    if (loading || error) {
        body = <div className="ctl-message">{loading ? 'Loading…' : `Couldn't load ${fan.name}: ${error}`}</div>;
    } else {
        body = (
            <div className="ctl-detail">
                {fan.can.preset || hasOptions ? (
                    <div className="ctl-scroll">
                        {fan.can.preset && (
                            <>
                                <div className="ctl-section-label">Mode</div>
                                <div className="ctl-chips" role="group" aria-label="Mode">
                                    {fan.presetModes.map(mode => (
                                        <button
                                            key={mode}
                                            type="button"
                                            className="button-reset ctl-chip"
                                            aria-pressed={fan.on && fan.preset === mode}
                                            disabled={disabled}
                                            onClick={() => setPreset(mode)}
                                        >
                                            <Icon icon={presetIcon(mode)} size={18} />
                                            <span className="ctl-chip-name">{mode}</span>
                                        </button>
                                    ))}
                                </div>
                            </>
                        )}
                        {hasOptions && (
                            <>
                                <div className="ctl-section-label">Options</div>
                                <div className="ctl-options">
                                    {fan.can.oscillate && (
                                        <div className="ctl-option">
                                            <div className="ctl-option-meta">
                                                <div className="ctl-master-name" id="ctl-fan-osc">Oscillate</div>
                                                <div className="ctl-option-sub">Swing from side to side</div>
                                            </div>
                                            <button
                                                type="button"
                                                role="switch"
                                                className="button-reset ctl-switch-hit"
                                                aria-checked={fan.oscillating}
                                                aria-labelledby="ctl-fan-osc"
                                                disabled={disabled}
                                                onClick={() => {
                                                    show({ oscillating: !fan.oscillating });
                                                    send({ action: 'oscillate', oscillating: !fan.oscillating }, { undo: ['oscillating'] });
                                                }}
                                            >
                                                <span className="ctl-switch" />
                                            </button>
                                        </div>
                                    )}
                                    {fan.can.direction && (
                                        <div className="ctl-option">
                                            <div className="ctl-option-meta">
                                                <div className="ctl-master-name" id="ctl-fan-dir">Direction</div>
                                                <div className="ctl-option-sub">Reverse pulls warm air down</div>
                                            </div>
                                            <div className="ctl-dir" role="group" aria-labelledby="ctl-fan-dir">
                                                {['forward', 'reverse'].map(direction => (
                                                    <button
                                                        key={direction}
                                                        type="button"
                                                        className="button-reset"
                                                        aria-pressed={fan.direction === direction}
                                                        disabled={disabled}
                                                        onClick={() => {
                                                            show({ direction });
                                                            send({ action: 'set_direction', direction }, { undo: ['direction'] });
                                                        }}
                                                    >
                                                        {direction === 'forward' ? 'Forward' : 'Reverse'}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                ) : <div className="ctl-spacer" />}
                <div className="ctl-primary">
                    {fan.can.speed && (
                        <HSlider
                            label="Speed"
                            min={fan.step}
                            max={100}
                            step={fan.step}
                            value={fan.on ? Math.max(fan.step, fan.percentage) : fan.step}
                            valueText={!fan.on ? 'Off' : fan.preset ? fan.preset : `${Math.round(fan.percentage)}%`}
                            background={`linear-gradient(90deg, var(--ctl-track-low), ${accent})`}
                            dim={!fan.on || Boolean(fan.preset)}
                            onChange={setPercentage}
                        />
                    )}
                    {steps.length > 0 && (
                        <div className="ctl-steps" role="group" aria-label="Speed">
                            {steps.map(s => (
                                <button
                                    key={s.percentage}
                                    type="button"
                                    className="button-reset"
                                    aria-pressed={fan.on && !fan.preset && Math.abs(fan.percentage - s.percentage) < fan.step / 2}
                                    disabled={disabled}
                                    onClick={() => setPercentage(s.percentage)}
                                >
                                    {s.name}
                                </button>
                            ))}
                        </div>
                    )}
                    <button
                        type="button"
                        className={`button-reset ctl-power${fan.can.speed || fan.can.preset ? '' : ' big'}`}
                        aria-pressed={fan.on}
                        aria-label={`${fan.name}: ${fan.on ? 'On' : 'Off'}`}
                        disabled={disabled}
                        onClick={() => setOn(!fan.on)}
                    >
                        <Power size={fan.can.speed || fan.can.preset ? 20 : 34} aria-hidden="true" />
                        <span>{disabled ? 'Unavailable' : fan.on ? 'On' : 'Off'}</span>
                    </button>
                </div>
            </div>
        );
    }

    return (
        <DialogShell
            title={fan.name}
            subtitle={loading ? 'Loading…' : error ? 'Unavailable' : fanStateText(fan)}
            icon={icon}
            iconOn={fan.on}
            iconStyle={fan.on ? { background: accent } : undefined}
            onClose={onClose}
        >
            <div className="ctl-device" style={/** @type {import('react').CSSProperties} */ ({ '--ctl-accent': accent })}>
                {body}
            </div>
        </DialogShell>
    );
};

export default FanDialog;
