import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import TextField from '@mui/material/TextField';
import CardGiftcardOutlinedIcon from '@mui/icons-material/CardGiftcardOutlined';
import Sidebar from './Sidebar';
import Loader from '../Layouts/Loader';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';
import { getGiftCards, redeemGiftCard, clearGiftCardErrors } from '../../actions/giftCardAction';

const formatExpiry = (iso) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

// Status enum from the model: 'unclaimed' | 'active' | 'redeemed' | 'expired'.
const statusStyles = {
    unclaimed: 'text-brand-700 bg-brand-50 border-brand-200',
    active: 'text-primary-green bg-green-50 border-green-200',
    redeemed: 'text-ink-muted bg-surface-muted border-surface-border',
    expired: 'text-red-500 bg-red-50 border-red-200',
};

const GiftCards = () => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);
    const { giftCards, totalBalance, loading, error } = useSelector((state) => state.giftCards);

    const [code, setCode] = useState('');
    const [redeeming, setRedeeming] = useState(false);

    useEffect(() => {
        if (isAuthenticated === false) {
            navigate('/login');
            return;
        }
        dispatch(getGiftCards());
    }, [dispatch, isAuthenticated, navigate]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearGiftCardErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const submit = async (e) => {
        e.preventDefault();

        const trimmed = code.trim();
        if (!trimmed) {
            enqueueSnackbar('Please enter a gift card code', { variant: 'error' });
            return;
        }

        setRedeeming(true);
        try {
            await dispatch(redeemGiftCard(trimmed));
            enqueueSnackbar('Gift card redeemed', { variant: 'success' });
            setCode('');
        } catch (err) {
            // error surfaced via the `error` effect above
        } finally {
            setRedeeming(false);
        }
    };

    const list = giftCards || [];

    return (
        <>
            <MetaData title="Gift Cards" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">

                {/* <!-- row --> */}
                <div className="flex gap-3.5 sm:w-11/12 sm:mt-4 m-auto mb-7">

                    <Sidebar activeTab={"giftcards"} />

                    {/* <!-- gift cards column --> */}
                    <div className="flex-1 overflow-hidden shadow-card bg-white rounded-xl animate-fade-in">

                        <div className="flex flex-col gap-4 m-4 sm:mx-8 sm:my-6">

                            {/* <!-- header --> */}
                            <div className="flex items-center justify-between">
                                <span className="font-display font-semibold text-lg text-ink">Gift Cards</span>
                            </div>
                            {/* <!-- header --> */}

                            {/* <!-- total balance --> */}
                            <div className="flex items-center justify-between rounded-md p-4 bg-accent-gradient text-white shadow-soft">
                                <div className="flex flex-col gap-1">
                                    <span className="text-xs uppercase tracking-wide opacity-90">Total Balance</span>
                                    <span className="font-display font-semibold text-2xl">₹{totalBalance || 0}</span>
                                </div>
                                <CardGiftcardOutlinedIcon style={{ fontSize: 40 }} className="opacity-90" />
                            </div>
                            {/* <!-- total balance --> */}

                            {/* <!-- redeem form --> */}
                            <form
                                onSubmit={submit}
                                autoComplete="off"
                                className="flex flex-col sm:flex-row gap-3 border border-surface-border rounded-md p-4 bg-surface-muted"
                            >
                                <TextField
                                    value={code}
                                    onChange={(e) => setCode(e.target.value)}
                                    fullWidth
                                    size="small"
                                    label="Gift card code"
                                    placeholder="FLIP-XXXX-XXXX"
                                    variant="outlined"
                                    required
                                />
                                <button
                                    type="submit"
                                    disabled={redeeming}
                                    className="bg-accent-gradient px-8 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase outline-none transition-shadow disabled:opacity-60 whitespace-nowrap"
                                >
                                    {redeeming ? 'Redeeming...' : 'Redeem'}
                                </button>
                            </form>
                            {/* <!-- redeem form --> */}

                            {/* <!-- gift card list --> */}
                            {loading && list.length === 0 ? (
                                <Loader />
                            ) : list.length === 0 ? (
                                <div className="flex flex-col items-center gap-2 py-16 text-center">
                                    <CardGiftcardOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                                    <p className="text-ink-soft font-medium">No gift cards yet</p>
                                    <p className="text-sm text-ink-muted">Redeem a code above to add balance to your account.</p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {list.map((g) => {
                                        const expiry = formatExpiry(g.expiresAt);
                                        const badge = statusStyles[g.status] || 'text-ink-muted bg-surface-muted border-surface-border';
                                        return (
                                            <div
                                                key={g.id}
                                                className="flex flex-col gap-2 border border-surface-border rounded-md p-4 hover:border-brand-300 transition-colors"
                                            >
                                                <div className="flex items-center justify-between gap-3">
                                                    <span className="font-mono font-semibold text-ink tracking-wide border border-dashed border-brand-300 bg-brand-50 rounded px-2.5 py-1">
                                                        {g.code}
                                                    </span>
                                                    <span className="font-semibold text-ink whitespace-nowrap">₹{g.balance}</span>
                                                </div>

                                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
                                                    <span className={`text-[10px] font-semibold tracking-wide border rounded px-2 py-0.5 uppercase ${badge}`}>
                                                        {g.status}
                                                    </span>
                                                    {expiry && <span>Expires: {expiry}</span>}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            {/* <!-- gift card list --> */}

                        </div>
                    </div>
                    {/* <!-- gift cards column --> */}
                </div>
            </main>
        </>
    );
};

export default GiftCards;
