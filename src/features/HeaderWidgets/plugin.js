import { CircleWidget, RectangleWidget } from './BuiltInWidgets';
import RangeEditor from './RangeEditor';

/**
 * The page header widgets that come with Glassboard, registered the way a plugin's widgets are.
 * @type {import('../../plugins/registry').GlassboardPlugin}
 */
const plugin = {
    id: 'header-widgets',
    name: 'Header Widgets',
    register(api) {
        api.registerWidget('ring', {
            Component: CircleWidget,
            name: 'Circle',
            description: 'A ring filled up to the value, like a battery or humidity.',
            icon: 'lu-CircleGauge',
            defaults: { max: 100 },
            Editor: RangeEditor,
        });
        api.registerWidget('gauge', {
            Component: CircleWidget,
            name: 'Open Circle',
            description: 'An open ring with a dot at the value, between a lowest and a highest value.',
            icon: 'lu-Gauge',
            defaults: { min: 0, max: 100 },
            Editor: RangeEditor,
        });
        api.registerWidget('number', {
            Component: CircleWidget,
            name: 'Number',
            description: 'The icon and the value, without a ring.',
            icon: 'lu-Hash',
        });
        api.registerWidget('rectangle', {
            Component: RectangleWidget,
            name: 'Rectangle',
            description: 'One or two values with their units, one under the other, three circles wide.',
            icon: 'lu-RectangleHorizontal',
            shape: 'wide',
            secondEntity: true,
        });
    },
};

export default plugin;
