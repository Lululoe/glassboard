import { formatStateValue, headerColorCss, isPercent, widgetFraction, widgetIcon } from '../../../shared/pageHeader';
import Icon from '../../components/Shared/Icon';
import { WidgetGauge, WidgetRing } from './WidgetRings';

/*
 * The widgets that come with Glassboard: a closed ring, an open ring with a dot, a number, and
 * a rectangle with one or two values. They show a Home Assistant entity, whose state the header
 * fetches for them.
 */

/** Units shown as a small degree sign in the circles, as on the lock screen. */
const DEGREES = new Set(['°C', '°F', '°']);

/**
 * The value for the circles: the number, with a degree sign for temperatures.
 * @param {Object|null|undefined} state - The entity's state.
 * @param {string} [locale] - Locale for the number.
 * @returns {string} The value.
 */
function shortValue(state, locale) {
    const value = formatStateValue(state, locale, { whole: true });
    return value !== '–' && DEGREES.has(state?.attributes?.unit_of_measurement) ? `${value}°` : value;
}

/**
 * What a screen reader says for a widget: its name and value with the unit.
 * @param {Object} widget - The widget.
 * @param {Object|null|undefined} state - Its entity's state.
 * @param {string} [locale] - Locale for the number.
 * @returns {{name: string, value: string, unit: string|undefined, label: string}} The parts and the label.
 */
function describe(widget, state, locale) {
    const name = widget.name || state?.attributes?.friendly_name || widget.entity_id;
    const unit = state?.attributes?.unit_of_measurement;
    const value = formatStateValue(state, locale);
    return { name, value, unit, label: `${name}: ${value}${unit && value !== '–' ? ` ${unit}` : ''}` };
}

/**
 * A bound of an open ring, short enough for under its arc: 1000 and more as 1K.
 * @param {number} n - The value.
 * @param {string} [locale] - Locale for the number.
 * @returns {string} The bound.
 */
function shortBound(n, locale) {
    /** @type {Intl.NumberFormatOptions} */
    const options = { notation: 'compact', maximumFractionDigits: 1 };
    try {
        return new Intl.NumberFormat(locale, options).format(n);
    } catch {
        return new Intl.NumberFormat(undefined, options).format(n);
    }
}

/**
 * The colors of an open ring's gradient, or undefined without one. Monochrome headers draw it
 * in one color.
 * @param {Object} widget - The widget.
 * @param {boolean} [monochrome] - Whether the header is monochrome.
 * @returns {Array<string>|undefined} CSS colors.
 */
function gradientOf(widget, monochrome) {
    if (monochrome || !Array.isArray(widget.gradient)) return undefined;
    const colors = widget.gradient.map(headerColorCss).filter(Boolean);
    return colors.length >= 2 ? colors : undefined;
}

/**
 * A round widget: `ring`, `gauge` or `number`.
 * @param {import('../../plugins/registry').WidgetProps} props
 * @returns {JSX.Element} The widget.
 */
export function CircleWidget({ widget, state, color, monochrome, locale }) {
    const icon = widgetIcon(widget, state);
    const { name, label } = describe(widget, state, locale);
    // A ring runs from 0 to its highest value; only the open ring has a lowest one
    const fraction = widgetFraction(widget.type === 'gauge' ? widget : { ...widget, min: 0 }, state);
    const short = shortValue(state, locale);
    const small = short.length > 4 ? ' is-long' : '';
    return (
        <div className={`ph-s ph-type-${widget.type}${icon ? '' : ' no-icon'}`} role="img" aria-label={label} title={name}>
            {widget.type === 'ring' && <WidgetRing fraction={fraction} color={color} />}
            {widget.type === 'gauge' && <WidgetGauge fraction={fraction} color={color} gradient={gradientOf(widget, monochrome)} />}
            {widget.type === 'gauge' && widget.bounds && (
                <>
                    <span className="ph-s-bound ph-s-bound-min" aria-hidden="true">{shortBound(isPercent(state) ? 0 : widget.min, locale)}</span>
                    <span className="ph-s-bound ph-s-bound-max" aria-hidden="true">{shortBound(isPercent(state) ? 100 : widget.max, locale)}</span>
                </>
            )}
            {widget.type === 'gauge' ? (
                <>
                    <span className={`ph-s-gauge-value${small}`}>{short}</span>
                    {icon && <Icon className="ph-s-gauge-icon" icon={icon} size={10} color={color} strokeWidth={2.75} />}
                </>
            ) : (
                <div className="ph-s-inner">
                    {icon && <Icon icon={icon} size={widget.type === 'number' ? 16 : 11} color={color} strokeWidth={2.75} />}
                    <span className={`ph-s-value${small}`}>{short}</span>
                </div>
            )}
        </div>
    );
}

/**
 * A wide widget with one or two values: `rectangle`. Without a second entity, its name shows
 * under the value.
 * @param {import('../../plugins/registry').WidgetProps} props
 * @returns {JSX.Element} The widget.
 */
export function RectangleWidget({ widget, state, state2, color, locale }) {
    const icon = widgetIcon(widget, state);
    const { name, value, unit, label } = describe(widget, state, locale);
    const secondValue = widget.entity_id2 && state2 !== undefined ? formatStateValue(state2, locale) : null;
    const secondUnit = state2?.attributes?.unit_of_measurement;
    return (
        <div className="ph-r" role="img" aria-label={secondValue ? `${label}, ${secondValue} ${secondUnit ?? ''}`.trim() : label} title={name}>
            {icon && <Icon className="ph-r-icon" icon={icon} size={22} color={color} strokeWidth={2.25} />}
            <div className="ph-r-text">
                <span className="ph-r-primary">{value}{unit && value !== '–' && <small> {unit}</small>}</span>
                <span className="ph-r-secondary">
                    {secondValue !== null ? `${secondValue}${secondUnit && secondValue !== '–' ? ` ${secondUnit}` : ''}` : name}
                </span>
            </div>
        </div>
    );
}
