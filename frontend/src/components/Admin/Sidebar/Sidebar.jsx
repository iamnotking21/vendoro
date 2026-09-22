import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import EqualizerIcon from '@mui/icons-material/Equalizer';
import ShoppingBagIcon from '@mui/icons-material/ShoppingBag';
import InventoryIcon from '@mui/icons-material/Inventory';
import GroupIcon from '@mui/icons-material/Group';
import ReviewsIcon from '@mui/icons-material/Reviews';
import SupportAgentIcon from '@mui/icons-material/SupportAgent';
import ForumIcon from '@mui/icons-material/Forum';
import AddBoxIcon from '@mui/icons-material/AddBox';
import LogoutIcon from '@mui/icons-material/Logout';
import AccountBoxIcon from '@mui/icons-material/AccountBox';
import CloseIcon from '@mui/icons-material/Close';
import Avatar from '@mui/material/Avatar';
import { useDispatch, useSelector } from 'react-redux';
import './Sidebar.css';
import { useSnackbar } from 'notistack';
import { logoutUser } from '../../../actions/userAction';

const navMenu = [
    {
        icon: <EqualizerIcon />,
        label: "Dashboard",
        ref: "/admin/dashboard",
    },
    {
        icon: <ShoppingBagIcon />,
        label: "Orders",
        ref: "/admin/orders",
    },
    {
        icon: <InventoryIcon />,
        label: "Products",
        ref: "/admin/products",
    },
    {
        icon: <AddBoxIcon />,
        label: "Add Product",
        ref: "/admin/new_product",
    },
    {
        icon: <GroupIcon />,
        label: "Users",
        ref: "/admin/users",
    },
    {
        icon: <ReviewsIcon />,
        label: "Reviews",
        ref: "/admin/reviews",
    },
    {
        icon: <SupportAgentIcon />,
        label: "Support",
        ref: "/admin/support",
    },
    {
        // F9 real-time live chat — index 7; matches <Dashboard activeTab={7}> on
        // the /admin/chat route. The functional replacement for the dead "MyChat".
        icon: <ForumIcon />,
        label: "Live Chat",
        ref: "/admin/chat",
    },
    {
        icon: <AccountBoxIcon />,
        label: "My Profile",
        ref: "/account",
    },
    {
        icon: <LogoutIcon />,
        label: "Logout",
    },
];

const Sidebar = ({ activeTab, setToggleSidebar }) => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { user } = useSelector((state) => state.user);

    const handleLogout = () => {
        dispatch(logoutUser());
        enqueueSnackbar("Logout Successfully", { variant: "success" });
        navigate("/login");
    }

    return (
        <aside className="sidebar z-40 sm:z-0 block min-h-screen fixed left-0 pb-14 max-h-screen w-3/4 sm:w-72 bg-dark-gradient text-white overflow-y-auto overflow-x-hidden border-r border-white/5 shadow-soft-lg sm:shadow-none animate-slide-down sm:animate-none">
            <div className="flex items-center gap-3 bg-white/5 border border-white/10 p-3 rounded-2xl shadow-soft my-4 mx-3.5 backdrop-blur-sm">
                <Avatar
                    alt="Avatar"
                    src={user.avatar.url}
                    sx={{ width: 44, height: 44, border: '2px solid rgba(255,255,255,0.18)' }}
                />
                <div className="flex flex-col gap-0 min-w-0">
                    <span className="font-semibold text-base truncate">{user.name}</span>
                    <span className="text-gray-400 text-xs truncate">{user.email}</span>
                </div>
                <button onClick={()=>setToggleSidebar(false)} aria-label="Close menu" className="sm:hidden bg-white/10 hover:bg-white/20 transition-colors ml-auto rounded-full w-10 h-10 flex items-center justify-center shrink-0">
                    <CloseIcon/>
                </button>
            </div>

            <span className="block px-5 mt-6 mb-2 text-xxs font-semibold uppercase tracking-widest text-gray-500">Menu</span>
            <nav className="flex flex-col w-full gap-1 px-2.5 mb-8" aria-label="Admin navigation">
                {navMenu.map((item, index) => {
                    const { icon, label, ref } = item;
                    return (
                        <React.Fragment key={index}>
                            {label === "Logout" ? (
                                <button onClick={handleLogout} className="group flex gap-3 items-center py-2.5 px-4 rounded-xl font-medium text-gray-300 hover:bg-red-500/15 hover:text-red-300 transition-colors duration-200 w-full text-left">
                                    <span aria-hidden="true" className="text-gray-400 group-hover:text-red-300 transition-colors">{icon}</span>
                                    <span>{label}</span>
                                </button>
                            ) : (
                                <Link to={ref} className={`${activeTab === index ? "bg-white/10 text-white shadow-inner" : "text-gray-300 hover:bg-white/5 hover:text-white"} group relative flex gap-3 items-center py-2.5 px-4 rounded-xl font-medium transition-colors duration-200`}>
                                    {activeTab === index && <span aria-hidden="true" className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-full bg-brand-400" />}
                                    <span aria-hidden="true" className={`${activeTab === index ? "text-brand-300" : "text-gray-400 group-hover:text-white"} transition-colors`}>{icon}</span>
                                    <span>{label}</span>
                                </Link>
                            )}
                        </React.Fragment>
                    )
                }
                )}
            </nav>

            <div className="flex flex-col gap-1 bg-white/5 border border-white/10 p-4 rounded-2xl shadow-soft mb-6 mt-20 mx-3.5 overflow-hidden">
                <h5 className="text-xs text-gray-400">Developed with ❤️ by:</h5>
                <div className="flex flex-col gap-0">
                    <a href="https://www.linkedin.com/in/jigar-sable" target="_blank" rel="noreferrer" className="font-semibold text-base hover:text-brand-300 transition-colors">Jigar Sable</a>
                    <a href="mailto:jigarsable21@gmail.com" className="text-gray-400 text-xs hover:text-brand-300 transition-colors break-all">jigarsable21@gmail.com</a>
                </div>
            </div>
        </aside>
    )
};

export default Sidebar;
