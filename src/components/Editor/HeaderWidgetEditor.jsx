import { useState } from 'react';
import { ENTITY_ID } from '../../../shared/pageHeader';
import { useWidgetTypes } from '../../features/registry';
import { Field, Group, SegmentedField, TextField, ToggleField } from './EditorFields';
import { EntityPicker } from './EntityPicker';
import { ColorField, HeaderDialog } from './HeaderEditorParts';
import IconPicker from './icons/IconPicker';
import { useHeaderEntities } from '../../context/headerEntities';
import {
    headerFor, isOn, newWidgetId, ownSettingsFor, ownWidgetSettings, widgetForm, widgetFromForm, widgetsOf, widgetsSource,
    withPageWidgets, withWidgets,
} from './headerSettings';

const OPERATOR_OPTIONS = [
    { value: 'above', label: 'Above' },
    { value: 'below', label: 'Below' },
    { value: 'equals', label: 'Is' },
    { value: 'not_equals', label: 'Is Not' },
];

/**
 * Dialog that adds or changes one widget of the page header. Every widget has a kind, an icon,
 * a color and a name; widgets that show a Home Assistant entity also have the entity and a
 * condition on its value that they are only shown under. The kind's own settings, such as a
 * ring's range, come from the plugin that adds it. The widget belongs to the list the page
 * shows: its own, or that of all pages. Saving keeps it in the dashboard's draft; "Done" stores
 * it in layout.yaml.
 * @param {Object} props
 * @param {number|null} props.index - The widget's position in its list; null adds one at the end.
 * @param {string} [props.initialType] - The kind of a new widget, picked before.
 * @param {*} props.pageHeader - The setting of all pages.
 * @param {*} [props.pageOwn] - The current page's own setting.
 * @param {boolean} [props.hasPage] - Whether the current page can have settings of its own.
 * @param {string} props.pageKey - The current page's key, for the preview.
 * @param {(saved: {pageHeader: *, pageOwn: *}) => void} props.onSave - Receives both settings.
 * @param {() => void} props.onCancel - Closes without changes.
 * @returns {JSX.Element} The dialog.
 */
export default function HeaderWidgetEditor({ index, initialType, pageHeader, pageOwn, hasPage = false, pageKey, onSave, onCancel }) {
    const widgetTypes = useWidgetTypes();
    const source = hasPage ? widgetsSource(pageOwn) : 'all';
    const list = widgetsOf(source === 'page' ? pageOwn : pageHeader);
    const adding = index === null || index === undefined || !list[index];
    const [form, setForm] = useState(() => {
        if (!adding) return widgetForm(list[index], newWidgetId(list));
        const type = initialType ?? 'ring';
        return { ...widgetForm(undefined, newWidgetId(list), widgetTypes[type]?.defaults), type };
    });
    const [confirmRemove, setConfirmRemove] = useState(false);
    // The icon picked last, kept while switching to the entity's icon and back
    const [lastIcon, setLastIcon] = useState(form.icon);
    const saved = useHeaderEntities();
    const set = (patch) => setForm(prev => ({ ...prev, ...patch }));

    /**
     * Both settings with the widget list changed.
     * @param {Array<Object>} widgets - The new list.
     * @returns {{pageHeader: *, pageOwn: *}} The settings.
     */
    const withList = (widgets) => (source === 'page'
        ? { pageHeader, pageOwn: withPageWidgets(pageOwn, widgets, isOn(pageHeader)) }
        : { pageHeader: withWidgets(pageHeader, widgets), pageOwn });

    const info = widgetTypes[form.type];
    const entities = info?.entities !== false;
    // A condition template comes from config.yaml; it is shown, never edited
    const conditionTemplate = typeof form.own?.condition_template === 'string' ? form.own.condition_template : undefined;
    // Kinds from the same plugin can be switched between; another plugin's are added as new widgets
    const kinds = Object.entries(widgetTypes)
        .filter(([, kind]) => info && kind.plugin === info.plugin)
        .map(([value, kind]) => ({ value, label: kind.name }));
    const changeType = (type) => set({ type, own: ownSettingsFor(form.own, widgetTypes[type]?.defaults) });

    const valid = Boolean(info)
        && (!entities || ENTITY_ID.test(form.entity_id.trim()))
        && (!info.secondEntity || !form.entity_id2.trim() || ENTITY_ID.test(form.entity_id2.trim()));
    const widget = widgetFromForm(form, info);
    const next = withList(adding ? [...list, widget] : list.map((w, i) => (i === index ? widget : w)));
    const preview = headerFor(next.pageHeader, next.pageOwn) ?? headerFor({ ...next.pageHeader, enabled: true });
    const OwnEditor = info?.Editor;
    const wide = info?.shape === 'wide';

    return (
        <HeaderDialog
            title={adding ? 'New Widget' : 'Widget'}
            preview={valid ? preview : headerFor(pageHeader, pageOwn)}
            pageKey={pageKey}
            onSave={() => valid && onSave(next)}
            onCancel={onCancel}
            saveLabel={adding ? 'Add' : 'Save'}
            saveDisabled={!valid}
        >
            {!info && (
                <Group title="Widget">
                    <p className="editor-group-description">
                        Its kind, &ldquo;{form.type}&rdquo;, comes from a plugin that isn&apos;t installed. Install the plugin again to change it, or remove it.
                    </p>
                </Group>
            )}

            {info && (
                <Group
                    title="Widget"
                    description={source === 'page' ? 'Shown on this page only.' : 'Shown on every page that has no widgets of its own.'}
                >
                    {kinds.length > 1 && (
                        <SegmentedField label="Kind" value={form.type} options={kinds} onChange={changeType} hint={info.description} />
                    )}
                    {entities && (
                        <EntityPicker
                            label="Entity"
                            value={form.entity_id || undefined}
                            onChange={(v) => set({ entity_id: (v ?? '').trim().toLowerCase() })}
                            placeholder="sensor.outside_temperature"
                            clearable={false}
                            hint={form.entity_id && !ENTITY_ID.test(form.entity_id)
                                ? 'An entity id from Home Assistant, such as sensor.outside_temperature.'
                                : saved && form.entity_id && !saved.has(form.entity_id)
                                    ? 'Its value shows once the dashboard is saved with Done.'
                                    : undefined}
                        />
                    )}
                    {entities && info.secondEntity && (
                        <EntityPicker
                            label="Second entity (optional)"
                            value={form.entity_id2 || undefined}
                            onChange={(v) => set({ entity_id2: (v ?? '').trim().toLowerCase() })}
                            placeholder="sensor.energy_today"
                            hint="Shown under the first value. Without one, the text below is shown there."
                        />
                    )}
                    {!(info.secondEntity && form.entity_id2) && (
                        <TextField
                            label={wide ? 'Text (optional)' : 'Name (optional)'}
                            value={form.name}
                            onChange={(v) => set({ name: v ?? '' })}
                            placeholder={wide ? "The entity's name" : 'e.g. Living Room'}
                            hint={wide ? 'Shown under the value.' : 'Shown when pointing at the circle, and read out by screen readers.'}
                        />
                    )}
                </Group>
            )}

            {OwnEditor && (
                <OwnEditor widget={widget} onChange={(changed) => set({ own: ownWidgetSettings(changed) })} />
            )}

            {info && (
                <Group title="Appearance">
                    <SegmentedField
                        label="Icon shown"
                        value={form.icon === false ? 'none' : form.icon ? 'own' : 'entity'}
                        options={[
                            { value: 'entity', label: entities ? 'From Entity' : 'Default' },
                            { value: 'own', label: 'Choose' },
                            { value: 'none', label: 'None' },
                        ]}
                        onChange={(choice) => set({ icon: choice === 'own' ? (form.icon || lastIcon || 'mdi:gauge') : choice === 'none' ? false : '' })}
                        hint={form.icon === false
                            ? 'No icon, just the value.'
                            : form.icon
                                ? 'Search the icons below, or paste an image address.'
                                : entities ? 'The icon Home Assistant shows for the entity.' : 'The icon the widget shows by itself.'}
                    />
                    {form.icon && (
                        <IconPicker
                            value={form.icon}
                            onChange={(icon) => {
                                setLastIcon(icon);
                                set({ icon });
                            }}
                        />
                    )}
                    <ColorField value={form.color} onChange={(color) => set({ color })} />
                </Group>
            )}

            {info && (entities || conditionTemplate) && (
                <Group
                    title="Condition"
                    description={entities
                        ? `Shows the widget only while its entity's value matches${conditionTemplate ? ' and the template is true' : ''}.`
                        : 'Shows the widget only while the template is true.'}
                >
                    {conditionTemplate && (
                        <Field label="Template" hint="Written in config.yaml and can't be changed here.">
                            <code className="header-template">{conditionTemplate}</code>
                        </Field>
                    )}
                    {entities && <ToggleField label="Only show when…" checked={form.conditional} onChange={(conditional) => set({ conditional })} />}
                    {entities && form.conditional && (
                        <>
                            <SegmentedField label="The value is" value={form.operator} options={OPERATOR_OPTIONS} onChange={(operator) => set({ operator })} />
                            <TextField
                                label={form.operator === 'above' || form.operator === 'below' ? 'Number' : 'Value'}
                                value={form.value}
                                onChange={(value) => set({ value: value ?? '' })}
                                placeholder={form.operator === 'above' || form.operator === 'below' ? 'e.g. 25' : 'e.g. on'}
                            />
                        </>
                    )}
                </Group>
            )}

            {!adding && (
                <div className="editor-remove page-dialog-delete">
                    {confirmRemove ? (
                        <>
                            <span>Remove this widget?</span>
                            <button type="button" className="button-reset editor-dialog-action" onClick={() => setConfirmRemove(false)}>Keep</button>
                            <button
                                type="button"
                                className="button-reset editor-dialog-action destructive"
                                onClick={() => onSave(withList(list.filter((_, i) => i !== index)))}
                            >
                                Remove
                            </button>
                        </>
                    ) : (
                        <button type="button" className="button-reset editor-dialog-action destructive" onClick={() => setConfirmRemove(true)}>
                            Remove widget
                        </button>
                    )}
                </div>
            )}
        </HeaderDialog>
    );
}
