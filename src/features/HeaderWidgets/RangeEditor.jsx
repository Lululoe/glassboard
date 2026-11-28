import { Plus, Trash2 } from 'lucide-react';
import { MAX_GRADIENT_COLORS, headerColorCss } from '../../../shared/pageHeader';
import { Field, Group, NumberField, ToggleField } from '../../components/Editor/EditorFields';
import { ColorField } from '../../components/Editor/HeaderEditorParts';
import './RangeEditor.css';

/** The gradient an open ring starts with: low values green, high ones red. */
const DEFAULT_GRADIENT = ['green', 'yellow', 'red'];

/**
 * The colors of an open ring's gradient, each with its own picker, and a preview of how they run.
 * @param {Object} props
 * @param {Array<string>} props.colors - Two or more header colors, from lowest to highest.
 * @param {(colors: Array<string>) => void} props.onChange - Receives the new colors.
 * @returns {JSX.Element} The fields.
 */
function GradientColors({ colors, onChange }) {
    const css = colors.map(c => headerColorCss(c) ?? 'transparent');
    return (
        <>
            <div className="ph-gradient-preview" aria-hidden="true" style={{ background: `linear-gradient(to right, ${css.join(', ')})` }} />
            {colors.map((color, index) => (
                <div className="ph-gradient-stop" key={index}>
                    <ColorField
                        label={index === 0 ? 'Lowest color' : index === colors.length - 1 ? 'Highest color' : `Color ${index + 1}`}
                        hint={null}
                        value={color}
                        onChange={(value) => onChange(colors.map((c, i) => (i === index ? value : c)))}
                    />
                    {colors.length > 2 && (
                        <button
                            type="button"
                            className="button-reset editor-item-action destructive ph-gradient-remove"
                            aria-label={`Remove color ${index + 1}`}
                            onClick={() => onChange(colors.filter((_, i) => i !== index))}
                        >
                            <Trash2 size={16} aria-hidden="true" />
                        </button>
                    )}
                </div>
            ))}
            {colors.length < MAX_GRADIENT_COLORS && (
                <button type="button" className="button-reset editor-add-button" onClick={() => onChange([...colors, colors.at(-1)])}>
                    <Plus size={16} aria-hidden="true" />
                    Add color
                </button>
            )}
        </>
    );
}

/**
 * A bound that a template in config.yaml gives, shown as its template: it can't be changed here.
 * @param {Object} props
 * @param {string} props.label - The bound's label.
 * @param {string} props.template - The template.
 * @param {number} props.fallback - The bound used while the template gives no number.
 * @returns {JSX.Element} The field.
 */
function TemplateBound({ label, template, fallback }) {
    return (
        <Field label={label} hint={`From a template in config.yaml, which can't be changed here; ${fallback} while it gives no number.`}>
            <code className="header-template">{template}</code>
        </Field>
    );
}

/**
 * The range of a ring: its highest value; an open ring also has a lowest one, can show both
 * under its ends, and can run through a gradient instead of its color. Bounds that config.yaml
 * gives as templates are shown, not edited.
 * @param {Object} props
 * @param {Object} props.widget - The widget.
 * @param {(widget: Object) => void} props.onChange - Receives the changed widget.
 * @returns {JSX.Element} The fields.
 */
export default function RangeEditor({ widget, onChange }) {
    const set = (patch) => {
        const next = { ...widget, ...patch };
        Object.keys(patch).forEach(key => patch[key] === undefined && delete next[key]);
        onChange(next);
    };
    const gauge = widget.type === 'gauge';
    const gradient = Array.isArray(widget.gradient) && widget.gradient.length >= 2 ? widget.gradient : null;
    return (
        <>
            <Group title="Range" description="Entities measured in % always run from 0 to 100.">
                {gauge && widget.min_template && <TemplateBound label="Lowest" template={widget.min_template} fallback={widget.min ?? 0} />}
                {gauge && widget.max_template && <TemplateBound label="Highest" template={widget.max_template} fallback={widget.max ?? 100} />}
                <div className="editor-row">
                    {gauge && !widget.min_template && (
                        <NumberField label="Lowest" value={widget.min ?? 0} onChange={(min) => set({ min: min ?? 0 })} />
                    )}
                    {!(gauge && widget.max_template) && (
                        <NumberField label="Highest" value={widget.max ?? 100} onChange={(max) => set({ max: max ?? 100 })} />
                    )}
                </div>
                {gauge && (
                    <ToggleField
                        label="Show lowest and highest"
                        checked={widget.bounds === true}
                        onChange={(on) => set({ bounds: on ? true : undefined })}
                        hint="Under the ends of the ring."
                    />
                )}
            </Group>
            {gauge && (
                <Group title="Gradient" description="Colors the whole ring from the lowest value to the highest; the dot marks the value. Monochrome headers draw it in one color.">
                    <ToggleField
                        label="Gradient"
                        checked={!!gradient}
                        onChange={(on) => set({ gradient: on ? DEFAULT_GRADIENT : undefined })}
                        hint={gradient ? 'Replaces the color for the ring; the icon keeps it.' : undefined}
                    />
                    {gradient && <GradientColors colors={gradient} onChange={(colors) => set({ gradient: colors })} />}
                </Group>
            )}
        </>
    );
}
