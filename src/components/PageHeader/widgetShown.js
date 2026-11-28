import { widgetVisible } from '../../../shared/pageHeader';
import { getWidgetInfo } from '../../features/registry';

/**
 * Whether a widget is shown: its type must be known, unless the dashboard is being edited, its
 * condition must match, and its condition template (from config.yaml) must have rendered true.
 * @param {Object} widget - The widget.
 * @param {Object<string, Object|null>} states - States by entity id.
 * @param {boolean} [editing] - Edit mode shows every widget.
 * @returns {boolean} Whether it is shown.
 */
export function widgetShown(widget, states, editing = false) {
    if (editing) return true;
    if (widget.condition_template && widget.templateShown !== true) return false;
    return Boolean(getWidgetInfo(widget.type)) && widgetVisible(widget, widget.entity_id ? states[widget.entity_id] : undefined);
}
