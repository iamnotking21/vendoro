import { useSelector } from 'react-redux';
import PresenceDot from './PresenceDot';
import { presenceLabel } from './chatUtils';
import { selectPresence, selectSupportOnline } from '../../reducers/chatReducer';

// Connected presence wrapper. Subscribes to the EXPORTED selectors only:
//   • userId given  → selectPresence(userId) (a specific customer/user)
//   • userId null    → the shared-Support aggregate via selectSupportOnline
// Each instance subscribes independently, so a single presence frame only
// re-renders the dots that actually changed (not the whole list).
const PresenceIndicator = ({ userId = null, size = 'md', showLabel = false, ring = false }) => {
    const presence = useSelector((state) => (userId ? selectPresence(state, userId) : null));
    const supportOnline = useSelector(selectSupportOnline);

    const resolved = userId
        ? presence
        : { state: supportOnline ? 'online' : 'offline', lastSeen: null };

    const state = resolved?.state || 'offline';

    // A11y (WCAG 1.4.1 Use of Color): the dot encodes presence by color alone, so
    // the dot-only variant pairs it with sr-only text — otherwise online/offline is
    // invisible to AT. The showLabel variant already renders the label as real text.
    if (!showLabel) {
        return (
            <span className="inline-flex items-center">
                <PresenceDot state={state} size={size} ring={ring} />
                <span className="sr-only">{presenceLabel(resolved)}</span>
            </span>
        );
    }

    return (
        <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
            <PresenceDot state={state} size={size} ring={ring} />
            <span>{presenceLabel(resolved)}</span>
        </span>
    );
};

export default PresenceIndicator;
