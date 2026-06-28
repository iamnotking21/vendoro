import { useDispatch, useSelector } from 'react-redux';
import FolderIcon from '@mui/icons-material/Folder';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import PersonIcon from '@mui/icons-material/Person';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import ChatIcon from '@mui/icons-material/Chat';
import FolderSharedIcon from '@mui/icons-material/FolderShared';
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew';
import { Link, useNavigate } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import { logoutUser } from '../../actions/userAction';

const Sidebar = ({ activeTab }) => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { user } = useSelector(state => state.user);

    const handleLogout = () => {
        dispatch(logoutUser());
        enqueueSnackbar("Logout Successfully", { variant: "success" });
        navigate("/login");
    }

    return (
        <div className="hidden sm:flex flex-col gap-4 w-1/4 px-1">

            {/* <!-- profile card --> */}
            <div className="flex items-center gap-4 p-4 bg-white rounded-xl shadow-card">
                {/* <!-- user icon --> */}
                <div className="w-12 h-12 rounded-full ring-2 ring-brand-100">
                    <img draggable="false" className="h-full w-full object-cover rounded-full" src={user.avatar.url} alt="Avatar" />
                </div>
                {/* <!-- user icon --> */}
                <div className="flex flex-col gap-1">
                    <p className="text-xs text-ink-muted">Hello,</p>
                    <h2 className="font-medium text-ink">{user.name}</h2>
                </div>
            </div>
            {/* <!-- profile card --> */}

            {/* <!-- nav tiles --> */}
            <div className="flex flex-col bg-white rounded-xl shadow-card overflow-hidden">

                {/* <!-- my orders tab --> */}
                <div className="flex items-center gap-5 px-4 py-4 border-b">
                    <span className="text-brand-600" aria-hidden="true"><FolderIcon /></span>
                    <Link className="flex w-full justify-between font-medium text-ink-soft hover:text-brand-600" to="/orders">
                        MY ORDERS
                        <span aria-hidden="true"><ChevronRightIcon /></span>
                    </Link>
                </div>
                {/* <!-- my orders tab --> */}

                {/* <!-- account settings tab --> */}
                <div className="flex items-center gap-5 px-4 py-4">
                    <span className="text-brand-600" aria-hidden="true"><PersonIcon /></span>
                    <p className="flex w-full justify-between font-medium text-ink-soft">ACCOUNT SETTINGS</p>
                </div>
                <div className="flex flex-col pb-3 border-b text-sm">
                    <Link to="/account" className={`${activeTab === "profile" ? "bg-brand-50 text-brand-700 font-medium border-l-4 border-brand-500" : "hover:bg-brand-50 hover:text-brand-600"} p-3 pl-14`}>Profile Information</Link>
                    <Link to="/account/addresses" className={`${activeTab === "addresses" ? "bg-brand-50 text-brand-700 font-medium border-l-4 border-brand-500" : "hover:bg-brand-50 hover:text-brand-600"} p-3 pl-14`}>Manage Addresses</Link>
                    <Link className="p-3 pl-14 hover:bg-brand-50 hover:text-brand-600" to="/account/update">PAN Card Information</Link>
                </div>
                {/* <!-- account settings tab --> */}

                {/* <!-- payments tab --> */}
                <div className="flex items-center gap-5 px-4 py-4">
                    <span className="text-brand-600" aria-hidden="true"><AccountBalanceWalletIcon /></span>
                    <p className="flex w-full justify-between font-medium text-ink-soft">PAYMENTS</p>
                </div>
                <div className="flex flex-col pb-3 border-b text-sm">
                    <Link to="/account/gift-cards" className={`${activeTab === "giftcards" ? "bg-brand-50 text-brand-700 font-medium border-l-4 border-brand-500" : "hover:bg-brand-50 hover:text-brand-600"} p-3 pl-14 flex justify-between pr-6`}>Gift Cards <span className="font-medium text-primary-green">₹0</span></Link>
                    <Link to="/account/upi" className={`${activeTab === "upi" ? "bg-brand-50 text-brand-700 font-medium border-l-4 border-brand-500" : "hover:bg-brand-50 hover:text-brand-600"} p-3 pl-14`}>Saved UPI</Link>
                    <Link to="/account/cards" className={`${activeTab === "cards" ? "bg-brand-50 text-brand-700 font-medium border-l-4 border-brand-500" : "hover:bg-brand-50 hover:text-brand-600"} p-3 pl-14`}>Saved Cards</Link>
                </div>
                {/* <!-- payments tab --> */}

                {/* <!-- my chats tab --> */}
                <div className="flex items-center gap-5 px-4 py-4 border-b">
                    <span className="text-brand-600" aria-hidden="true"><ChatIcon /></span>
                    <Link className="flex w-full justify-between font-medium text-ink-soft hover:text-brand-600" to="/">
                        MY CHATS
                        <span aria-hidden="true"><ChevronRightIcon /></span>
                    </Link>
                </div>
                {/* <!-- my chats tab --> */}

                {/* <!-- my stuff tab --> */}
                <div className="flex items-center gap-5 px-4 py-4">
                    <span className="text-brand-600" aria-hidden="true"><FolderSharedIcon /></span>
                    <p className="flex w-full justify-between font-medium text-ink-soft">MY STUFF</p>
                </div>
                <div className="flex flex-col pb-3 border-b text-sm">
                    <Link to="/account/coupons" className={`${activeTab === "coupons" ? "bg-brand-50 text-brand-700 font-medium border-l-4 border-brand-500" : "hover:bg-brand-50 hover:text-brand-600"} p-3 pl-14`}>My Coupons</Link>
                    <Link to="/account/reviews" className={`${activeTab === "reviews" ? "bg-brand-50 text-brand-700 font-medium border-l-4 border-brand-500" : "hover:bg-brand-50 hover:text-brand-600"} p-3 pl-14`}>My Reviews & Ratings</Link>
                    <Link to="/account/notifications" className={`${activeTab === "notifications" ? "bg-brand-50 text-brand-700 font-medium border-l-4 border-brand-500" : "hover:bg-brand-50 hover:text-brand-600"} p-3 pl-14`}>All Notifications</Link>
                    <Link to="/wishlist" className={`${activeTab === "wishlist" ? "bg-brand-50 text-brand-700 font-medium border-l-4 border-brand-500" : "hover:bg-brand-50 hover:text-brand-600"} p-3 pl-14`}>My Wishlist</Link>
                </div>
                {/* <!-- my stuff tab --> */}

                {/* <!-- logout tab --> */}
                <div className="flex items-center gap-5 px-4 py-4 border-b">
                    <span className="text-brand-600" aria-hidden="true"><PowerSettingsNewIcon /></span>
                    <button type="button" className="flex w-full justify-between font-medium text-ink-soft hover:text-brand-600 cursor-pointer" onClick={handleLogout}>
                        Logout
                        <span aria-hidden="true"><ChevronRightIcon /></span>
                    </button>
                </div>
                {/* <!-- logout tab --> */}

            </div>
            {/* <!-- nav tiles --> */}

            {/* <!-- frequenty visited tab --> */}
            <div className="flex flex-col items-start gap-2 p-4 bg-white rounded-xl shadow-card">
                <span className="text-xs font-medium text-ink">Frequently Visited:</span>
                <div className="flex gap-2.5 text-xs text-ink-muted">
                    <Link to="/password/update">Change Password</Link>
                    <Link to="/orders">Track Order</Link>
                    <Link to="/">Help Center</Link>
                </div>
            </div>
            {/* <!-- frequenty visited tab --> */}
        </div>
    );
};

export default Sidebar;
