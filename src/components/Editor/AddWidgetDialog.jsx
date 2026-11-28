import { useEffect, useRef } from 'react';
import { useWidgetTypes } from '../../features/registry';
import Icon from '../Shared/Icon';
import './CardEditor.css';

/**
 * Modal list of page header widget kinds to add, like the list of cards to add: those built in,
 * then those of plugins, in the order they were registered.
 * @param {Object} props
 * @param {(type: string) => void} props.onPick - Receives the chosen kind.
 * @param {() => void} props.onCancel - Closes without adding.
 * @returns {JSX.Element} The dialog.
 */
const AddWidgetDialog = ({ onPick, onCancel }) => {
    const dialogRef = useRef(null);
    const kinds = Object.entries(useWidgetTypes());

    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog && !dialog.open) dialog.showModal?.();
    }, []);

    return (
        <dialog
            ref={dialogRef}
            className="editor-dialog"
            aria-labelledby="add-widget-title"
            onCancel={(e) => { e.preventDefault(); onCancel(); }}
        >
            <header className="editor-dialog-header">
                <button type="button" className="button-reset editor-dialog-action" onClick={onCancel}>Cancel</button>
                <h2 id="add-widget-title" className="editor-dialog-title">Add Widget</h2>
                <span className="editor-dialog-action" aria-hidden="true" />
            </header>
            <div className="editor-dialog-body">
                <ul className="add-card-list">
                    {kinds.map(([type, kind]) => (
                        <li key={type}>
                            <button type="button" className="button-reset add-card-option" onClick={() => onPick(type)}>
                                <span className="add-card-icon" aria-hidden="true">
                                    <Icon icon={kind.icon} size={22} />
                                </span>
                                <span className="add-card-text">
                                    <span className="add-card-name">{kind.name}</span>
                                    {kind.description && <span className="add-card-description">{kind.description}</span>}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
        </dialog>
    );
};

export default AddWidgetDialog;
