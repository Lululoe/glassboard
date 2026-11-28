import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { normalizeWidgets } from '../../../shared/pageHeader';
import { registerPlugin, unregisterPlugin } from '../../plugins/registry';
import HeaderWidgets from './HeaderWidgets';

const states = {
    'sensor.temp': { state: '21.46', attributes: { unit_of_measurement: '°C', friendly_name: 'Inside' } },
    'sensor.humidity': { state: '48', attributes: { unit_of_measurement: '%' } },
    'sensor.power': { state: '2.4', attributes: { unit_of_measurement: 'kW', friendly_name: 'Power' } },
    'sensor.energy': { state: '12.8', attributes: { unit_of_measurement: 'kWh' } },
};

const widgets = normalizeWidgets([
    { id: 'a', type: 'ring', entity_id: 'sensor.humidity', color: 'blue' },
    { id: 'b', type: 'gauge', entity_id: 'sensor.temp', min: 10, max: 30 },
    { id: 'c', type: 'number', entity_id: 'sensor.temp' },
    { id: 'd', type: 'rectangle', entity_id: 'sensor.power', entity_id2: 'sensor.energy' },
    { id: 'e', type: 'ring', entity_id: 'sensor.humidity', condition: { operator: 'above', value: 60 } },
]);

describe('HeaderWidgets', () => {
    it('shows each kind of widget with its value', () => {
        const { container } = render(<HeaderWidgets widgets={widgets} states={states} locale="en-US" />);
        expect(screen.getByRole('img', { name: 'sensor.humidity: 48 %' })).toHaveClass('ph-type-ring');
        expect(screen.getAllByText('21°')).toHaveLength(2);
        expect(screen.getByRole('img', { name: 'Power: 2.4 kW, 12.8 kWh' })).toHaveClass('ph-r');
        // The second humidity ring is hidden: 48 is not above 60
        expect(container.querySelectorAll('.ph-type-ring')).toHaveLength(1);
    });

    it("shows an open circle's bounds and draws its gradient along the arc", () => {
        const [gauge] = normalizeWidgets([{ type: 'gauge', entity_id: 'sensor.temp', min: -10, max: 1500, bounds: true, gradient: ['blue', 'red'] }]);
        const { container } = render(<HeaderWidgets widgets={[gauge]} states={states} locale="en-US" />);
        expect(container.querySelector('.ph-s-bound-min')).toHaveTextContent('-10');
        expect(container.querySelector('.ph-s-bound-max')).toHaveTextContent('1.5K');
        const gradient = container.querySelector('.ph-gauge-gradient');
        expect(gradient.style.background).toContain('var(--system-blue)');
        // The gradient replaces the colored arcs; only the dot is drawn
        expect(container.querySelectorAll('path')).toHaveLength(0);
        // A percentage always runs from 0 to 100, and monochrome headers leave the gradient out
        const [percent] = normalizeWidgets([{ ...gauge, entity_id: 'sensor.humidity' }]);
        const { container: mono } = render(<HeaderWidgets widgets={[percent]} states={states} monochrome />);
        expect(mono.querySelector('.ph-s-bound-max')).toHaveTextContent('100');
        expect(mono.querySelector('.ph-gauge-gradient')).toBeNull();
    });

    it('leaves out the icon for `icon: false`, moving the bounds in', () => {
        const [gauge] = normalizeWidgets([{ type: 'gauge', entity_id: 'sensor.temp', icon: false, bounds: true }]);
        const { container } = render(<HeaderWidgets widgets={[gauge]} states={states} />);
        expect(container.querySelector('.ph-type-gauge')).toHaveClass('no-icon');
        expect(container.querySelector('.ph-s-gauge-icon')).toBeNull();
    });

    it('draws monochrome widgets in the text color', () => {
        const { container } = render(<HeaderWidgets widgets={widgets.slice(0, 1)} states={states} monochrome />);
        expect([...container.querySelectorAll('circle')].every(c => c.getAttribute('stroke') === 'currentColor')).toBe(true);
    });

    it('opens widgets and adds new ones in edit mode, showing hidden ones dimmed', () => {
        const onEdit = vi.fn();
        render(<HeaderWidgets widgets={widgets} states={states} onEdit={onEdit} />);
        fireEvent.click(screen.getByRole('button', { name: 'Edit widget 2' }));
        fireEvent.click(screen.getByRole('button', { name: 'Add widget' }));
        expect(onEdit.mock.calls).toEqual([[1], [null]]);
        expect(screen.getByRole('button', { name: 'Edit widget 5, hidden by its condition' })).toHaveClass('is-hidden');
    });

    describe('from plugins', () => {
        const pluginWidgets = normalizeWidgets([
            { id: 'p', type: 'test-dots', entity_id: 'sensor.temp', name: 'Dots', dots: 3, color: 'red' },
            { id: 'q', type: 'test-wide', label: 'Hello' },
            { id: 'r', type: 'test-missing' },
            { id: 's', type: 'test-broken' },
        ]);

        const withPlugin = (run) => {
            const error = vi.spyOn(console, 'error').mockImplementation(() => {});
            act(() => registerPlugin({
                id: 'test-header',
                register(api) {
                    api.registerWidget('test-dots', {
                        name: 'Dots',
                        icon: 'lu-Circle',
                        Component: ({ widget, state, color }) => (
                            <span data-testid="dots" data-color={color}>{`${widget.dots} dots, ${state?.state}`}</span>
                        ),
                    });
                    api.registerWidget('test-wide', {
                        name: 'Wide',
                        icon: 'lu-Square',
                        shape: 'wide',
                        entities: false,
                        Component: ({ widget, state }) => <span>{`${widget.label} ${state === undefined}`}</span>,
                    });
                    api.registerWidget('test-broken', {
                        name: 'Broken',
                        icon: 'lu-Bug',
                        Component: () => { throw new Error('Nope'); },
                    });
                },
            }));
            try {
                run();
            } finally {
                act(() => {
                    unregisterPlugin('test-header');
                });
                error.mockRestore();
            }
        };

        it("draws a plugin's widgets in boxes of their shape, with their settings and state", () => {
            withPlugin(() => {
                const { container } = render(<HeaderWidgets widgets={pluginWidgets} states={states} />);
                expect(screen.getByTestId('dots')).toHaveTextContent('3 dots, 21.46');
                expect(screen.getByTestId('dots').dataset.color).toBe('var(--system-red)');
                // A circle draws no name under it
                expect(container.querySelector('.ph-s-label')).toBeNull();
                expect(screen.getByText('Hello true').closest('.ph-box')).toHaveClass('ph-box-wide');
                // The broken one shows that it failed, and the one without a plugin is left out
                expect(screen.getByRole('img', { name: 'Widget failed: Nope' })).toBeInTheDocument();
                expect(container.querySelectorAll('.ph-box')).toHaveLength(3);
                expect(screen.queryByRole('img', { name: /test-missing/ })).toBeNull();
            });
        });

        it('shows widgets without their plugin in edit mode, dimmed, so they can be removed', () => {
            render(<HeaderWidgets widgets={pluginWidgets} states={states} onEdit={vi.fn()} />);
            expect(screen.getByRole('button', { name: "Edit widget 1, its plugin isn't installed" })).toHaveClass('is-hidden');
            expect(screen.getByRole('img', { name: 'Widget "test-dots": its plugin isn\'t installed' })).toHaveClass('ph-missing');
        });
    });
});
