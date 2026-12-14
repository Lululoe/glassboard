/**
 * What the Vacuum card reports to the sidebar through `useCardNotice`: a plain function from
 * the data the card already shows to its notices, so the rules can be tested without rendering it.
 * It returns a list, which is empty when there is nothing to tell.
 */
import { consumableLevel, problemText } from './vacuumModel';
import { plural } from '../../lib/format';

/**
 * Vacuum and Multiple Vacuums: robots with a problem (their problem entity, or the error state),
 * parts that need replacing, and robots that are cleaning.
 * @param {Array<Object>} robots - The robots, as the vacuum cards load them.
 * @returns {Array<Object>} The notices.
 */
export function vacuumNotices(robots) {
    const notices = [];
    robots.forEach((robot) => {
        const problem = problemText(robot);
        if (problem !== null) {
            notices.push({ level: 'alert', title: `${robot.name} has a problem${problem ? `: ${problem}` : ''}` });
        }
        const worn = (robot.consumables || []).filter(c => consumableLevel(c).level !== 'ok');
        if (worn.length > 0) {
            notices.push({
                level: 'todo',
                count: worn.length,
                title: worn.length === 1
                    ? `${robot.name}: ${worn[0].name} needs replacing`
                    : `${robot.name}: ${plural(worn.length, 'part')} need replacing`,
            });
        }
        if (robot.state === 'cleaning' || robot.state === 'returning') {
            notices.push({ level: 'activity', title: `${robot.name} is ${robot.state === 'cleaning' ? 'cleaning' : 'returning to its dock'}` });
        }
    });
    return notices;
}
