import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import HAControlEditor from './HAControlEditor';

const card = (entity) => ({ id: 'c', type: 'hacontrol', data: { entities: [entity] } });

describe('HAControlEditor', () => {
    it('offers power and energy sensors for switches only', () => {
        const { rerender } = render(<HAControlEditor config={card({ entity_id: 'switch.plug' })} onChange={vi.fn()} />);
        expect(screen.getByText('Meters')).toBeInTheDocument();
        expect(screen.getByText('Power')).toBeInTheDocument();
        expect(screen.getByText('Energy')).toBeInTheDocument();
        rerender(<HAControlEditor config={card({ entity_id: 'light.lamp' })} onChange={vi.fn()} />);
        expect(screen.queryByText('Meters')).not.toBeInTheDocument();
    });
});
