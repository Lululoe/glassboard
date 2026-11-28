/*
 * The rings of the page header's widgets, in the style of lock screen widgets. Plugins draw
 * theirs with the same parts through `@glassboard/sdk`, so every widget looks alike.
 */

/** Height of every widget in px: circles are this wide, wide widgets this tall. */
export const WIDGET_SIZE = 46;
/** Width of the rings and gauge arcs: thick, as on the lock screen. */
const STROKE = 6;

/**
 * A closed ring filled to the value.
 * @param {Object} props
 * @param {number} props.fraction - Fill from 0 to 1.
 * @param {string} props.color - CSS color.
 * @returns {JSX.Element} The ring, as large as its widget.
 */
export function WidgetRing({ fraction, color }) {
    const c = WIDGET_SIZE / 2;
    const r = (WIDGET_SIZE - STROKE) / 2;
    return (
        <svg className="ph-ring" width={WIDGET_SIZE} height={WIDGET_SIZE} viewBox={`0 0 ${WIDGET_SIZE} ${WIDGET_SIZE}`} aria-hidden="true">
            <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeOpacity="0.3" strokeWidth={STROKE} />
            {fraction > 0 && (
                <circle
                    cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={STROKE}
                    strokeLinecap="round" pathLength="100" strokeDasharray={`${fraction * 100} 100`}
                    transform={`rotate(-90 ${c} ${c})`}
                />
            )}
        </svg>
    );
}

const GAUGE_START = 135; // degrees, clockwise from +x
const GAUGE_SWEEP = 270;

/**
 * A point on the gauge's arc.
 * @param {number} deg - Degrees, clockwise from +x.
 * @returns {[number, number]} The point.
 */
function gaugePoint(deg) {
    const c = WIDGET_SIZE / 2;
    const r = (WIDGET_SIZE - STROKE) / 2;
    return [c + r * Math.cos((deg * Math.PI) / 180), c + r * Math.sin((deg * Math.PI) / 180)];
}

/**
 * The path of the gauge's arc from its start to the given angle.
 * @param {number} to - Degrees, clockwise from +x.
 * @returns {string} The path.
 */
function gaugeArc(to) {
    const r = (WIDGET_SIZE - STROKE) / 2;
    const [x1, y1] = gaugePoint(GAUGE_START);
    const [x, y] = gaugePoint(to);
    return `M ${x1} ${y1} A ${r} ${r} 0 ${to - GAUGE_START > 180 ? 1 : 0} 1 ${x} ${y}`;
}

/** The whole arc as a mask, for drawing a gradient in its shape. */
const GAUGE_MASK = `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDGET_SIZE} ${WIDGET_SIZE}">`
    + `<path d="${gaugeArc(GAUGE_START + GAUGE_SWEEP)}" fill="none" stroke="#000" stroke-width="${STROKE}" stroke-linecap="round"/></svg>`,
)}")`;

/**
 * A conic gradient that runs along the gauge's arc: the colors spread evenly from its start to
 * its end. In the gap at the bottom, the last color meets the first, so each round end keeps the
 * color next to it.
 * @param {Array<string>} colors - CSS colors, from the lowest value to the highest.
 * @returns {string} The gradient.
 */
function gaugeGradient(colors) {
    // CSS conic angles start at the top; the arc starts at GAUGE_START from +x
    const from = GAUGE_START + 90;
    const step = GAUGE_SWEEP / (colors.length - 1);
    const stops = colors.map((color, i) => `${color} ${i * step}deg`);
    const gapMiddle = GAUGE_SWEEP + (360 - GAUGE_SWEEP) / 2;
    return `conic-gradient(from ${from}deg, ${stops.join(', ')}, ${colors.at(-1)} ${gapMiddle}deg, ${colors[0]} ${gapMiddle}deg)`;
}

/**
 * An open ring with a gap at the bottom, filled up to a dot at the value. With a gradient, the
 * whole arc shows it, and the dot alone marks the value.
 * @param {Object} props
 * @param {number} props.fraction - Position from 0 to 1.
 * @param {string} props.color - CSS color.
 * @param {Array<string>} [props.gradient] - Two or more CSS colors along the arc, from lowest to
 *   highest; replaces `color`.
 * @returns {JSX.Element} The gauge, as large as its widget.
 */
export function WidgetGauge({ fraction, color, gradient }) {
    const end = GAUGE_START + GAUGE_SWEEP * fraction;
    const [mx, my] = gaugePoint(end);
    const graded = Array.isArray(gradient) && gradient.length >= 2;
    const svg = (
        <svg className="ph-ring" width={WIDGET_SIZE} height={WIDGET_SIZE} viewBox={`0 0 ${WIDGET_SIZE} ${WIDGET_SIZE}`} aria-hidden="true">
            {!graded && (
                <>
                    <path d={gaugeArc(GAUGE_START + GAUGE_SWEEP)} fill="none" stroke={color} strokeOpacity="0.3" strokeWidth={STROKE} strokeLinecap="round" />
                    {fraction > 0 && (
                        <path d={gaugeArc(end)} fill="none" stroke={color} strokeWidth={STROKE} strokeLinecap="round" />
                    )}
                </>
            )}
            <circle cx={mx} cy={my} r={STROKE / 2 + 0.5} fill="#fff" stroke="rgba(0,0,0,0.35)" strokeWidth="1.5" />
        </svg>
    );
    if (!graded) return svg;
    return (
        <>
            <span
                className="ph-gauge-gradient"
                aria-hidden="true"
                style={{ background: gaugeGradient(gradient), maskImage: GAUGE_MASK, WebkitMaskImage: GAUGE_MASK }}
            />
            {svg}
        </>
    );
}
