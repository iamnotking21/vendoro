import React, { forwardRef } from 'react';
import AccountCircleIcon from '@mui/icons-material/AccountCircle';
import OfflineBoltIcon from '@mui/icons-material/OfflineBolt';
import AddCircleIcon from '@mui/icons-material/AddCircle';
import ShoppingBagIcon from '@mui/icons-material/ShoppingBag';
import FavoriteIcon from '@mui/icons-material/Favorite';
import ChatIcon from '@mui/icons-material/Chat';
import ConfirmationNumberIcon from '@mui/icons-material/ConfirmationNumber';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import NotificationsIcon from '@mui/icons-material/Notifications';
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew';
import DashboardIcon from '@mui/icons-material/Dashboard';
import { Link, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useSnackbar } from 'notistack';
import { logoutUser } from '../../../actions/userAction';

const PrimaryDropDownMenu = forwardRef(({ setTogglePrimaryDropDown, user }, ref) => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { wishlistItems } = useSelector((state) => state.wishlist);

    const closeMenu = () => setTogglePrimaryDropDown(false);

    const handleLogout = () => {
        dispatch(logoutUser());
        navigate("/login");
        enqueueSnackbar("Logout Successfully", { variant: "success" });
        setTogglePrimaryDropDown(false);
    }

    const navs = [
        {
            title: "Supercoin Zone",
            icon: <OfflineBoltIcon sx={{ fontSize: "18px" }} />,
            redirect: "/",
        },
        {
            title: "Flipkart Plus Zone",
            icon: <AddCircleIcon sx={{ fontSize: "18px" }} />,
            redirect: "/",
        },
        {
            title: "Orders",
            icon: <ShoppingBagIcon sx={{ fontSize: "18px" }} />,
            redirect: "/orders",
        },
        {
            title: "Wishlist",
            icon: <FavoriteIcon sx={{ fontSize: "18px" }} />,
            redirect: "/wishlist",
        },
        {
            title: "My Chats",
            icon: <ChatIcon sx={{ fontSize: "18px" }} />,
            redirect: "/",
        },
        {
            title: "Coupons",
            icon: <ConfirmationNumberIcon sx={{ fontSize: "18px" }} />,
            redirect: "/",
        },
        {
            title: "Gift Cards",
            icon: <AccountBalanceWalletIcon sx={{ fontSize: "18px" }} />,
            redirect: "/",
        },
        {
            title: "Notifications",
            icon: <NotificationsIcon sx={{ fontSize: "18px" }} />,
            redirect: "/",
        },
    ]

    return (
        <div ref={ref} className="absolute w-64 -left-24 ml-2 top-10 bg-white shadow-soft-lg ring-1 ring-surface-border rounded-xl flex-col text-sm overflow-hidden animate-slide-down z-50">

            {user.role === "admin" &&
                <Link onClick={closeMenu} className="px-4 py-3 border-b border-surface-border flex gap-3 items-center text-ink-soft hover:bg-brand-50 hover:text-brand-700 transition-colors" to="/admin/dashboard">
                    <span className="text-brand-500" aria-hidden="true"><DashboardIcon sx={{ fontSize: "18px" }} /></span>
                    Admin Dashboard
                </Link>
            }

            <Link onClick={closeMenu} className="px-4 py-3 border-b border-surface-border flex gap-3 items-center text-ink-soft hover:bg-brand-50 hover:text-brand-700 transition-colors" to="/account">
                <span className="text-brand-500" aria-hidden="true"><AccountCircleIcon sx={{ fontSize: "18px" }} /></span>
                My Profile
            </Link>

            {navs.map((item, i) => {
                const { title, icon, redirect } = item;

                return (
                    <React.Fragment key={i}>
                        {title === "Wishlist" ? (
                            <Link onClick={closeMenu} className="px-4 py-3 border-b border-surface-border flex gap-3 items-center text-ink-soft hover:bg-brand-50 hover:text-brand-700 transition-colors" to={redirect}>
                                <span className="text-brand-500" aria-hidden="true">{icon}</span>
                                {title}
                                <span className="ml-auto bg-brand-50 px-2 py-0.5 text-brand-700 font-semibold rounded-full text-xs">
                                    {wishlistItems.length}
                                </span>
                            </Link>
                        ) : (
                            <Link onClick={closeMenu} className="px-4 py-3 border-b border-surface-border flex gap-3 items-center text-ink-soft hover:bg-brand-50 hover:text-brand-700 transition-colors" to={redirect}>
                                <span className="text-brand-500" aria-hidden="true">{icon}</span>
                                {title}
                            </Link>
                        )}
                    </React.Fragment>
                )
            })}

            <button type="button" className="w-full text-left px-4 py-3 flex gap-3 items-center text-ink-soft hover:bg-accent-50 hover:text-accent-700 transition-colors cursor-pointer" onClick={handleLogout} >
                <span className="text-accent-500" aria-hidden="true"><PowerSettingsNewIcon sx={{ fontSize: "18px" }} /></span>
                Logout
            </button>

            <div className="absolute right-1/2 -top-2.5">
                <div className="arrow_down"></div>
            </div>
        </div>
    );
});

PrimaryDropDownMenu.displayName = 'PrimaryDropDownMenu';

export default PrimaryDropDownMenu;
