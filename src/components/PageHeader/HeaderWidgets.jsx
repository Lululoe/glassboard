import { Component, Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import { Plus, Pencil, EyeOff, Puzzle, TriangleAlert } from 'lucide-react';
import { headerColorCss } from '../../../shared/pageHeader';
import { getWidgetComponent, getWidgetInfo, useWidgetTypes } from '../../features/registry';
import { widgetShown } from './widgetShown';

/*
 * The page header's widgets, in the style of lock screen widgets. Each widget's type comes from
 * a plugin, built in or not, which draws it inside a box of a fixed size: a circle, or a wide
 * box three circles wide. The header draws everything around it: a circle's label, the
 * condition, and in edit mode the outline, the badge and dragging.
 */

/**
 * Keeps a widget that fails to draw from taking the header down with it.
 * @extends {Component<{type: string, resetKey: *, children: import('react').ReactNode}, {error: Error|null}>}
 */
class WidgetErrorBoundary extends Component {
    /** @type {{error: Error|null}} */
    state = { error: null };

    /**
     * @param {Error} error - The error thrown while drawing.
     * @returns {{error: Error}} New state.
     */
    static getDerivedStateFromError(error) {
        return { error };
    }

    /** @param {Error} error - The error thrown while drawing. */
    componentDidCatch(error) {
        console.error(`Header widget "${this.props.type}" failed to draw:`, error);
    }

    /** @param {Object} prevProps - Previous props. */
    componentDidUpdate(prevProps) {
        if (this.state.error && prevProps.resetKey !== this.props.resetKey) this.setState({ error: null });
    }

    render() {
        if (!this.state.error) return this.props.children;
        return (
            <div className="ph-missing" role="img" aria-label={`Widget failed: ${this.state.error.message}`} title={this.state.error.message}>
                <TriangleAlert size={18} strokeWidth={2.25} aria-hidden="true" />
            </div>
        );
    }
}

/**
 * One widget, drawn by its type's component in a box of its shape. A widget whose type no
 * plugin adds shows as a dashed circle, in edit mode only. A function, not a component, since
 * its type's component is looked up as it draws.
 * @param {Object} props
 * @param {Object} props.widget - The widget, as normalizeWidget returns it.
 * @param {Object<string, Object|null>} props.states - States by entity id.
 * @param {string} [props.locale] - Locale for numbers.
 * @param {boolean} props.monochrome - Draws it in the text color.
 * @returns {JSX.Element} The widget.
 */
function renderWidget({ widget, states, locale, monochrome }) {
    const info = getWidgetInfo(widget.type);
    const Drawn = getWidgetComponent(widget.type);
    if (!info || !Drawn) {
        return (
            <div className="ph-missing" role="img" aria-label={`Widget "${widget.type}": its plugin isn't installed`} title={`"${widget.type}": plugin not installed`}>
                <Puzzle size={18} strokeWidth={2.25} aria-hidden="true" />
            </div>
        );
    }
    const color = monochrome ? 'currentColor' : headerColorCss(widget.color);
    return (
        <div className={`ph-box ph-box-${info.shape}`}>
            <WidgetErrorBoundary type={widget.type} resetKey={widget}>
                <Drawn
                    widget={widget}
                    state={info.entities && widget.entity_id ? states[widget.entity_id] : undefined}
                    state2={info.entities && widget.entity_id2 ? states[widget.entity_id2] : undefined}
                    color={color}
                    monochrome={monochrome}
                    locale={locale}
                />
            </WidgetErrorBoundary>
        </div>
    );
}

/**
 * The places of the widgets as laid out, without the dragged one's own offset.
 * @param {Object} d - The drag.
 * @returns {Array<{index: number, left: number, right: number, top: number, bottom: number}>} The places.
 */
function placesOf(d) {
    d.el.style.transform = 'none';
    return [...d.list.querySelectorAll('[data-widget-index]')].map((/** @type {HTMLElement} */ el) => {
        const r = el.getBoundingClientRect();
        return { index: Number(el.dataset.widgetIndex), left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    });
}

/**
 * Puts the dragged widget under the pointer, from where it is laid out now.
 * @param {Object} d - The drag.
 * @param {ReturnType<typeof placesOf>} [places] - The places, when just measured.
 */
function followPointer(d, places = placesOf(d)) {
    const own = places.find(p => p.index === d.index);
    if (!own) return;
    d.el.style.transform = `translate(${d.x - d.grabX - own.left}px, ${d.y - d.grabY - own.top}px) scale(1.06)`;
}

/** Pixels the pointer moves before a press on a widget becomes a drag. */
const DRAG_THRESHOLD = 5;

/**
 * Lets the widgets be dragged to another place while editing. The list is changed as the dragged
 * widget passes the middle of another one, so the others make room as it goes; the dragged one
 * follows the pointer. A press that doesn't move stays a click and opens the widget's editor.
 * @param {(from: number, to: number, id: string) => void} [onMove] - Moves a widget.
 * @returns {{pressProps: (index: number, id: string) => Object, wasDragged: () => boolean}} Props for
 *   each widget, and whether the click that follows a press ended a drag.
 */
function useWidgetDrag(onMove) {
    const drag = useRef(null);
    const latest = useRef(onMove);
    const suppressClick = useRef(false);

    useEffect(() => {
        latest.current = onMove;
    });

    useEffect(() => {
        /**
         * Moves the dragged widget once the pointer is over another one and past its middle in
         * the direction of the move, so it doesn't flip back when the two differ in width.
         */
        const reorder = (d) => {
            const list = placesOf(d);
            const over = list.find(p => p.index !== d.index
                && d.x >= p.left && d.x <= p.right && d.y >= p.top - 6 && d.y <= p.bottom + 6);
            followPointer(d, list);
            if (!over) return;
            const middle = (over.left + over.right) / 2;
            const ahead = over.index > d.index;
            if (ahead ? d.x < middle : d.x > middle) return;
            latest.current?.(d.index, over.index, d.id);
            d.index = over.index;
        };

        const onMove = (e) => {
            const d = drag.current;
            if (!d || e.pointerId !== d.pointerId) return;
            d.x = e.clientX;
            d.y = e.clientY;
            if (!d.started) {
                if (Math.hypot(d.x - d.startX, d.y - d.startY) < DRAG_THRESHOLD) return;
                d.started = true;
                d.el.classList.add('is-dragging');
            }
            reorder(d);
        };

        const onUp = (e) => {
            const d = drag.current;
            if (!d || e.pointerId !== d.pointerId) return;
            drag.current = null;
            if (!d.started) return;
            suppressClick.current = true;
            d.el.classList.remove('is-dragging');
            const from = d.el.style.transform;
            d.el.style.transform = '';
            const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            if (from && typeof d.el.animate === 'function' && !reduced) {
                d.el.animate([{ transform: from }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
            }
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
    }, []);

    // After the list re-renders in its new order, the dragged widget is put under the pointer again
    useLayoutEffect(() => {
        const d = drag.current;
        if (d?.started) followPointer(d);
    });

    const pressProps = (index, id) => ({
        'data-widget-index': index,
        onPointerDown: (e) => {
            if (!onMove || e.button || drag.current) return;
            const el = /** @type {HTMLElement} */ (e.currentTarget);
            const r = el.getBoundingClientRect();
            suppressClick.current = false;
            drag.current = {
                el, id, index, pointerId: e.pointerId, list: el.parentElement, started: false,
                startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
                grabX: e.clientX - r.left, grabY: e.clientY - r.top,
            };
        },
    });

    const wasDragged = () => {
        const dragged = suppressClick.current;
        suppressClick.current = false;
        return dragged;
    };

    return { pressProps, wasDragged };
}

/**
 * The header's widgets. They are the header's flex items directly, so it can wrap them together.
 * Widgets whose condition isn't met, or whose plugin isn't installed, are left out, except in
 * edit mode, where they are dimmed and can be dragged, or moved with Shift and an arrow key, to
 * another place.
 * @param {Object} props
 * @param {Array<Object>} props.widgets - The widgets, as resolvePageHeader returns them.
 * @param {Object<string, Object|null>} props.states - States by entity id.
 * @param {string} [props.locale] - Locale for numbers.
 * @param {boolean} [props.monochrome] - Draws them in the text color.
 * @param {(index: number|null) => void} [props.onEdit] - Opens a widget's editor, or a new one's
 *   with null; given in edit mode.
 * @param {(from: number, to: number, id: string) => void} [props.onMove] - Moves a widget to
 *   another place; given in edit mode.
 * @returns {JSX.Element} The widgets.
 */
export default function HeaderWidgets({ widgets, states, locale, monochrome = false, onEdit, onMove }) {
    const { pressProps, wasDragged } = useWidgetDrag(onMove);
    // Draws again when a plugin adds or removes widget types
    useWidgetTypes();
    return (
        <>
            {widgets.map((widget, index) => {
                const visible = widgetShown(widget, states);
                if (!onEdit) return visible ? <Fragment key={widget.id}>{renderWidget({ widget, states, locale, monochrome })}</Fragment> : null;
                const wide = getWidgetInfo(widget.type)?.shape === 'wide';
                return (
                    <button
                        key={widget.id}
                        type="button"
                        className={`button-reset ph-widget-button${visible ? '' : ' is-hidden'}${wide ? ' is-wide' : ''}${onMove ? ' is-movable' : ''}`}
                        aria-label={`Edit widget ${index + 1}${visible ? '' : getWidgetInfo(widget.type) ? ', hidden by its condition' : ", its plugin isn't installed"}`}
                        aria-keyshortcuts={onMove ? 'Shift+ArrowLeft Shift+ArrowRight' : undefined}
                        {...pressProps(index, widget.id)}
                        onClick={() => {
                            if (!wasDragged()) onEdit(index);
                        }}
                        onKeyDown={(e) => {
                            const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
                            if (!onMove || !e.shiftKey || !step) return;
                            const target = index + step;
                            if (target < 0 || target >= widgets.length) return;
                            e.preventDefault();
                            const list = e.currentTarget.parentElement;
                            onMove(index, target, widget.id);
                            requestAnimationFrame(() => /** @type {HTMLElement|null} */ (list
                                ?.querySelector(`[data-widget-index="${target}"]`))?.focus());
                        }}
                    >
                        {renderWidget({ widget, states, locale, monochrome })}
                        <span className="grid-icon-badge ph-widget-badge" aria-hidden="true">
                            {visible ? <Pencil size={10} strokeWidth={3} /> : <EyeOff size={10} strokeWidth={3} />}
                        </span>
                    </button>
                );
            })}
            {onEdit && (
                <button type="button" className="button-reset ph-add-widget" aria-label="Add widget" title="Add widget" onClick={() => onEdit(null)}>
                    <Plus size={20} strokeWidth={2.5} aria-hidden="true" />
                </button>
            )}
        </>
    );
}
