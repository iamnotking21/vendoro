import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import NotificationsIcon from '@mui/icons-material/Notifications';
import BusinessCenterIcon from '@mui/icons-material/BusinessCenter';
import LiveHelpIcon from '@mui/icons-material/LiveHelp';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import DownloadIcon from '@mui/icons-material/Download';

const SecondaryDropDownMenu = forwardRef(({ setToggleSecondaryDropDown }, ref) => {

    const closeMenu = () => {
        if (setToggleSecondaryDropDown) setToggleSecondaryDropDown(false);
    };

    // `to` => internal react-router page (our own version — no external Flipkart
    // URLs). Items without `to` are not yet built (Notification Preferences lands
    // with the notifications wave) and stay inert rather than linking off-site.
    const navs = [
        {
            title: "Notification Preferences",
            icon: <NotificationsIcon sx={{ fontSize: "18px" }} />,
            to: "/account/notifications/preferences",
        },
        {
            title: "Sell on Flipkart",
            icon: <BusinessCenterIcon sx={{ fontSize: "18px" }} />,
            to: "/sell",
        },
        {
            title: "24x7 Customer Care",
            icon: <LiveHelpIcon sx={{ fontSize: "18px" }} />,
            to: "/support",
        },
        {
            title: "Advertise",
            icon: <TrendingUpIcon sx={{ fontSize: "18px" }} />,
            to: "/advertise",
        },
        {
            title: "Download App",
            icon: <DownloadIcon sx={{ fontSize: "18px" }} />,
        },
    ];

    const itemClass = "px-4 py-3 border-b border-surface-border last:border-0 flex gap-3 items-center text-ink-soft hover:bg-brand-50 hover:text-brand-700 transition-colors";

    return (
        <div ref={ref} className="absolute w-64 -right-2 top-10 bg-white shadow-soft-lg ring-1 ring-surface-border rounded-xl flex-col text-sm overflow-hidden animate-slide-down z-50">

            {navs.map((item) => {

                const { title, icon, to } = item;

                if (to) {
                    return (
                        <Link className={itemClass} to={to} onClick={closeMenu} key={title}>
                            <span className="text-brand-500" aria-hidden="true">{icon}</span>
                            {title}
                        </Link>
                    );
                }

                // Not-yet-built item: inert, never navigates off-site.
                return (
                    <a className={itemClass} href="#" onClick={(e) => { e.preventDefault(); closeMenu(); }} key={title}>
                        <span className="text-brand-500" aria-hidden="true">{icon}</span>
                        {title}
                    </a>
                );
            })}

            <div className="absolute right-1/2 -top-2.5">
                <div className="arrow_down"></div>
            </div>
        </div>
    );
});

SecondaryDropDownMenu.displayName = 'SecondaryDropDownMenu';

export default SecondaryDropDownMenu;
