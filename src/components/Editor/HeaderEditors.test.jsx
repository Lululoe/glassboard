import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerPlugin, unregisterPlugin } from '../../plugins/registry';
import { NumberField } from './EditorFields';
import HeaderLayoutEditor from './HeaderLayoutEditor';
import HeaderLineEditor from './HeaderLineEditor';
import HeaderWidgetEditor from './HeaderWidgetEditor';
import AddWidgetDialog from './AddWidgetDialog';
import { pickEntity } from './entityTestUtils';

vi.mock('../../lib/api', () => ({ callService: vi.fn(() => new Promise(() => {})), listEntities: vi.fn(async () => []) }));

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
});

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

describe('HeaderLineEditor', () => {
    it('changes the title of all pages', () => {
        const onSave = vi.fn();
        render(<HeaderLineEditor line="title" pageHeader={true} pageName="Home" pageKey="home" onSave={onSave} onCancel={() => {}} />);
        fireEvent.click(screen.getByRole('radio', { name: 'Greeting' }));
        fireEvent.click(screen.getByRole('radio', { name: 'Teal' }));
        save();
        expect(onSave).toHaveBeenCalledWith({ pageHeader: { title: { type: 'greeting', color: 'teal' } }, pageOwn: undefined });
    });

    it("hides the subtitle on this page only, leaving all pages' as it is", () => {
        const onSave = vi.fn();
        render(<HeaderLineEditor line="subtitle" pageHeader={true} pageName="Home" pageKey="home" onSave={onSave} onCancel={() => {}} />);
        fireEvent.click(screen.getByRole('tab', { name: 'This page: Home' }));
        fireEvent.click(screen.getByRole('radio', { name: 'Own' }));
        fireEvent.click(screen.getByRole('switch', { name: 'Show subtitle' }));
        save();
        expect(onSave).toHaveBeenCalledWith({ pageHeader: true, pageOwn: { subtitle: false } });
    });

    it('writes a custom clock format', () => {
        const onSave = vi.fn();
        render(<HeaderLineEditor line="title" pageHeader={true} pageKey="home" onSave={onSave} onCancel={() => {}} />);
        expect(screen.queryByRole('tab')).toBeNull();
        fireEvent.click(screen.getByRole('radio', { name: 'Custom' }));
        fireEvent.change(screen.getByLabelText('Custom format'), { target: { value: 'H [Uhr] mm' } });
        save();
        expect(onSave.mock.calls[0][0].pageHeader.title).toMatchObject({ type: 'clock', format: 'H [Uhr] mm' });
    });

    it('shows a template from config.yaml without letting it be changed', () => {
        render(<HeaderLineEditor
            line="title"
            pageHeader={{ title: { type: 'template', template: "{{ states('sensor.x') }}" } }}
            pageKey="home"
            onSave={() => {}}
            onCancel={() => {}}
        />);
        expect(screen.getByRole('radio', { name: 'Template' })).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByText("{{ states('sensor.x') }}").tagName).toBe('CODE');
        expect(screen.queryByRole('textbox', { name: /template/i })).toBeNull();
    });

    it("doesn't offer templates for lines config.yaml has none for", () => {
        render(<HeaderLineEditor line="subtitle" pageHeader={true} pageKey="home" onSave={() => {}} onCancel={() => {}} />);
        expect(screen.queryByRole('radio', { name: 'Template' })).toBeNull();
    });
});

describe('HeaderLayoutEditor', () => {
    it('turns the header on and arranges it for all pages', () => {
        const onSave = vi.fn();
        render(<HeaderLayoutEditor pageHeader={undefined} pageKey="home" onSave={onSave} onCancel={() => {}} />);
        expect(screen.getByText('No header')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('switch', { name: 'Show header' }));
        fireEvent.click(screen.getByRole('radio', { name: 'Center' }));
        fireEvent.click(screen.getByRole('radio', { name: 'Stacked' }));
        save();
        expect(onSave).toHaveBeenCalledWith({ pageHeader: { align: 'center', layout: 'stacked' }, pageOwn: undefined });
    });

    it('turns the header off on this page only', () => {
        const onSave = vi.fn();
        render(<HeaderLayoutEditor pageHeader={true} pageName="Home" pageKey="home" onSave={onSave} onCancel={() => {}} />);
        fireEvent.click(screen.getByRole('tab', { name: 'This page: Home' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('switch', { name: 'Show header' }));
        save();
        expect(onSave).toHaveBeenCalledWith({ pageHeader: true, pageOwn: false });
    });

    it('gives this page its own arrangement', () => {
        const onSave = vi.fn();
        render(<HeaderLayoutEditor pageHeader={{ align: 'center' }} pageName="Home" pageKey="home" onSave={onSave} onCancel={() => {}} />);
        fireEvent.click(screen.getByRole('tab', { name: 'This page: Home' }));
        fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Use' })).getByRole('radio', { name: 'Own' }));
        fireEvent.click(screen.getByRole('radio', { name: 'Right' }));
        save();
        expect(onSave).toHaveBeenCalledWith({ pageHeader: { align: 'center' }, pageOwn: { align: 'right', layout: 'auto', scroll: false, style: 'colored' } });
    });

    it('switches the header to monochrome, which leaves line colors out of the line editors', () => {
        const onSave = vi.fn();
        render(<HeaderLayoutEditor pageHeader={true} pageKey="home" onSave={onSave} onCancel={() => {}} />);
        fireEvent.click(screen.getByRole('radio', { name: 'Monochrome' }));
        save();
        expect(onSave).toHaveBeenCalledWith({ pageHeader: { style: 'monochrome' }, pageOwn: undefined });

        render(<HeaderLineEditor line="title" pageHeader={{ style: 'monochrome' }} pageKey="home" onSave={() => {}} onCancel={() => {}} />);
        expect(screen.queryByRole('radiogroup', { name: 'Color' })).toBeNull();
        expect(screen.getByText(/The header is monochrome/)).toBeInTheDocument();
    });
});

describe('HeaderWidgetEditor', () => {
    const editor = (props) => render(<HeaderWidgetEditor pageHeader={true} pageKey="home" onSave={() => {}} onCancel={() => {}} index={null} {...props} />);

    it('adds a widget once it has an entity', () => {
        const onSave = vi.fn();
        editor({ onSave });
        expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
        fireEvent.click(screen.getByRole('radio', { name: 'Open Circle' }));
        pickEntity('Entity', 'sensor.Outside');
        fireEvent.change(screen.getByLabelText('Lowest'), { target: { value: '-10' } });
        fireEvent.change(screen.getByLabelText('Highest'), { target: { value: '35' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        const { pageHeader } = onSave.mock.calls[0][0];
        expect(pageHeader.widgets).toEqual([
            expect.objectContaining({ type: 'gauge', entity_id: 'sensor.outside', min: -10, max: 35, color: 'text' }),
        ]);
    });

    it("gives an open circle its bounds and a gradient of up to five colors", () => {
        const onSave = vi.fn();
        editor({ onSave, index: 0, pageHeader: { widgets: [{ id: 'a', type: 'gauge', entity_id: 'sensor.a' }] } });
        fireEvent.click(screen.getByRole('switch', { name: 'Show lowest and highest' }));
        fireEvent.click(screen.getByRole('switch', { name: 'Gradient' }));
        expect(screen.getByRole('radiogroup', { name: 'Lowest color' })).toBeInTheDocument();
        fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Highest color' })).getByRole('radio', { name: 'Purple' }));
        fireEvent.click(screen.getByRole('button', { name: 'Remove color 2' }));
        expect(screen.queryByRole('button', { name: /Remove color/ })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(onSave.mock.calls[0][0].pageHeader.widgets[0]).toMatchObject({ type: 'gauge', bounds: true, gradient: ['green', 'purple'] });
    });

    it('shows no icon when asked, and shows bounds from config.yaml templates without changing them', () => {
        const onSave = vi.fn();
        const widget = { id: 'a', type: 'gauge', entity_id: 'sensor.a', min_template: '{{ low }}' };
        editor({ onSave, index: 0, pageHeader: { widgets: [widget] } });
        expect(screen.getByText('{{ low }}')).toBeInTheDocument();
        expect(screen.queryByLabelText('Lowest')).toBeNull();
        expect(screen.getByLabelText('Highest')).toBeInTheDocument();
        fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Icon shown' })).getByRole('radio', { name: 'None' }));
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(onSave.mock.calls[0][0].pageHeader.widgets[0]).toMatchObject({ icon: false, min_template: '{{ low }}' });
    });

    it("shows a condition template from config.yaml and keeps it when the kind changes", () => {
        const onSave = vi.fn();
        editor({ onSave, index: 0, pageHeader: { widgets: [{ id: 'a', type: 'ring', entity_id: 'sensor.a', condition_template: '{{ c }}' }] } });
        expect(screen.getByText('{{ c }}')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('radio', { name: 'Number' }));
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(onSave.mock.calls[0][0].pageHeader.widgets[0]).toMatchObject({ type: 'number', condition_template: '{{ c }}' });
    });

    it('saves a condition and changes an existing widget in its list', () => {
        const onSave = vi.fn();
        const widgets = [{ id: 'a', type: 'ring', entity_id: 'sensor.a' }, { id: 'b', type: 'number', entity_id: 'sensor.b' }];
        editor({ onSave, index: 1, pageHeader: { widgets } });
        fireEvent.click(screen.getByRole('switch', { name: 'Only show when…' }));
        fireEvent.click(screen.getByRole('radio', { name: 'Below' }));
        fireEvent.change(screen.getByLabelText('Number'), { target: { value: '5' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(onSave.mock.calls[0][0].pageHeader.widgets[1]).toEqual({
            id: 'b', type: 'number', entity_id: 'sensor.b', color: 'text', condition: { operator: 'below', value: 5 },
        });
    });

    it("edits a page's own widgets and removes them there", () => {
        const onSave = vi.fn();
        editor({ onSave, index: 0, hasPage: true, pageHeader: { widgets: [{ id: 'g', entity_id: 'sensor.g' }] }, pageOwn: { widgets: [{ id: 'p', entity_id: 'sensor.p' }] } });
        expect(screen.getByText('Shown on this page only.')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Remove widget' }));
        fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
        expect(onSave).toHaveBeenCalledWith({ pageHeader: { widgets: [{ id: 'g', entity_id: 'sensor.g' }] }, pageOwn: { widgets: [] } });
    });
});

describe('AddWidgetDialog', () => {
    it('lists the widget kinds like the card list, and picks one', () => {
        const onPick = vi.fn();
        render(<AddWidgetDialog onPick={onPick} onCancel={() => {}} />);
        expect(screen.getByRole('heading', { name: 'Add Widget' })).toBeInTheDocument();
        expect(screen.getAllByRole('button').map(b => b.querySelector('.add-card-name')?.textContent).filter(Boolean))
            .toEqual(['Circle', 'Open Circle', 'Number', 'Rectangle']);
        fireEvent.click(screen.getByRole('button', { name: /Open Circle/ }));
        expect(onPick).toHaveBeenCalledWith('gauge');
    });

    it('opens the new widget in the picked kind', () => {
        render(<HeaderWidgetEditor index={null} initialType="rectangle" pageHeader={true} pageKey="home" onSave={() => {}} onCancel={() => {}} />);
        expect(screen.getByRole('radio', { name: 'Rectangle' })).toHaveAttribute('aria-checked', 'true');
    });
});

describe('widgets from plugins', () => {
    beforeAll(() => {
        registerPlugin({
            id: 'test-editor-widgets',
            register(api) {
                api.registerWidget('test-steps', {
                    name: 'Steps',
                    description: 'Steps walked today.',
                    icon: 'lu-Footprints',
                    entities: false,
                    shape: 'wide',
                    defaults: { goal: 8000 },
                    Component: () => null,
                    Editor: ({ widget, onChange }) => (
                        <NumberField label="Goal" value={widget.goal} onChange={(goal) => onChange({ ...widget, goal })} />
                    ),
                });
            },
        });
    });
    afterAll(() => unregisterPlugin('test-editor-widgets'));

    it("lists a plugin's widgets after the built-in ones", () => {
        render(<AddWidgetDialog onPick={() => {}} onCancel={() => {}} />);
        expect(screen.getAllByRole('button').map(b => b.querySelector('.add-card-name')?.textContent).filter(Boolean))
            .toEqual(['Circle', 'Open Circle', 'Number', 'Rectangle', 'Steps']);
    });

    it("adds a plugin's widget with its own settings, and without an entity when it fetches its own data", () => {
        const onSave = vi.fn();
        render(<HeaderWidgetEditor index={null} initialType="test-steps" pageHeader={true} pageKey="home" onSave={onSave} onCancel={() => {}} />);
        // Its plugin has one kind, and it shows no entity, so there is neither a kind nor an entity nor a condition
        expect(screen.queryByRole('radio', { name: 'Circle' })).toBeNull();
        expect(screen.queryByText('Entity')).toBeNull();
        expect(screen.queryByRole('switch', { name: 'Only show when…' })).toBeNull();
        fireEvent.change(screen.getByLabelText('Goal'), { target: { value: '10000' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        expect(onSave.mock.calls[0][0].pageHeader.widgets).toEqual([
            { id: expect.any(String), type: 'test-steps', goal: 10000, color: 'text' },
        ]);
    });

    it('keeps a widget whose plugin is missing as it is, and lets it be removed', () => {
        const onSave = vi.fn();
        const widgets = [{ id: 'm', type: 'test-gone', speed: 3 }];
        render(<HeaderWidgetEditor index={0} pageHeader={{ widgets }} pageKey="home" onSave={onSave} onCancel={() => {}} />);
        expect(screen.getByText(/comes from a plugin that isn't installed/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Remove widget' }));
        fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
        expect(onSave).toHaveBeenCalledWith({ pageHeader: { widgets: [] }, pageOwn: undefined });
    });
});
