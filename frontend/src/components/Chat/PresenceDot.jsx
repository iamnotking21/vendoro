// Presentational presence dot — primitive, no store access.
// `state` ∈ 'online' | 'away' | 'offline' | null. `ring` overlays it on an
// avatar/icon with a white halo. Colors are brand tokens (green/amber/neutral).

const STATE_CLASS = {
    online: 'bg-primary-green',
    away: 'bg-amber-400',
    offline: 'bg-gray-300',
};

const SIZE = { sm: 'w-2 h-2', md: 'w-2.5 h-2.5', lg: 'w-3 h-3' };

const PresenceDot = ({ state = 'offline', size = 'md', ring = false }) => (
    <span
        aria-hidden="true"
        className={`inline-block rounded-full shrink-0 ${SIZE[size] || SIZE.md} ${STATE_CLASS[state] || STATE_CLASS.offline} ${ring ? 'ring-2 ring-white' : ''}`}
    />
);

export default PresenceDot;
