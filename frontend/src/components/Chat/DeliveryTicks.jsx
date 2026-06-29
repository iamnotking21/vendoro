import CheckIcon from '@mui/icons-material/Check';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import AccessTimeIcon from '@mui/icons-material/AccessTime';

// Delivery tick for the viewer's OWN outgoing messages, driven by message.status
// (the slice keeps it monotonic: sent → delivered → read).
//   pending (optimistic, in flight) → clock
//   sent                            → single check
//   delivered                       → double check (muted)
//   read                            → double check (brand-tinted)
// Rendered inline white-on-brand inside the sender's bubble meta row, so colors
// are tuned for that context.
//
// A11y (WCAG 1.4.1 Use of Color, 4.1.2 Name/Role/Value): status is conveyed by
// icon shape + color ONLY, which fails 1.4.1 on its own. MUI's SvgIcon defaults to
// aria-hidden="true" and only exposes a name via `titleAccess`, so a bare aria-label
// on the icon is dropped by AT. We therefore mark the glyph aria-hidden (its default)
// and pair it with sr-only text so the delivery state is always announced.
const DeliveryTicks = ({ status, pending = false, onBrand = true }) => {
    const base = onBrand ? 'text-white/70' : 'text-ink-muted';
    const readColor = onBrand ? 'text-sky-200' : 'text-brand-500';

    let Icon = CheckIcon;
    let size = 14;
    let colorClass = base;
    let label = 'Sent';

    if (pending) {
        Icon = AccessTimeIcon;
        size = 13;
        label = 'Sending';
    } else if (status === 'read') {
        Icon = DoneAllIcon;
        colorClass = readColor;
        label = 'Read';
    } else if (status === 'delivered') {
        Icon = DoneAllIcon;
        label = 'Delivered';
    }

    return (
        <span className="inline-flex items-center">
            <Icon aria-hidden="true" sx={{ fontSize: size }} className={colorClass} />
            <span className="sr-only">{label}</span>
        </span>
    );
};

export default DeliveryTicks;
