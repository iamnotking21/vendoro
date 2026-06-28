import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import Sidebar from './Sidebar';
import Loader from '../Layouts/Loader';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';
import { getAvailableCoupons, clearAvailableCouponsErrors } from '../../actions/couponAction';

const formatDiscount = (c) =>
    c.discountType === 'percentage' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`;

const formatExpiry = (iso) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const MyCoupons = () => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);
    const { coupons, loading, error } = useSelector((state) => state.availableCoupons);

    useEffect(() => {
        if (isAuthenticated === false) {
            navigate('/login');
            return;
        }
        dispatch(getAvailableCoupons());
    }, [dispatch, isAuthenticated, navigate]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearAvailableCouponsErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const copyCode = async (code) => {
        try {
            await navigator.clipboard.writeText(code);
            enqueueSnackbar(`Copied ${code}`, { variant: 'success' });
        } catch (err) {
            enqueueSnackbar('Could not copy code', { variant: 'error' });
        }
    };

    const list = coupons || [];

    return (
        <>
            <MetaData title="My Coupons" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">

                {/* <!-- row --> */}
                <div className="flex gap-3.5 sm:w-11/12 sm:mt-4 m-auto mb-7">

                    <Sidebar activeTab={"coupons"} />

                    {/* <!-- coupons column --> */}
                    <div className="flex-1 overflow-hidden shadow-card bg-white rounded-xl animate-fade-in">

                        <div className="flex flex-col gap-4 m-4 sm:mx-8 sm:my-6">

                            {/* <!-- header --> */}
                            <div className="flex items-center justify-between">
                                <span className="font-display font-semibold text-lg text-ink">My Coupons</span>
                            </div>
                            {/* <!-- header --> */}

                            {/* <!-- coupon list --> */}
                            {loading && list.length === 0 ? (
                                <Loader />
                            ) : list.length === 0 ? (
                                <div className="flex flex-col items-center gap-2 py-16 text-center">
                                    <LocalOfferOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                                    <p className="text-ink-soft font-medium">No coupons available</p>
                                    <p className="text-sm text-ink-muted">Check back later for offers you can use at checkout.</p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {list.map((c) => {
                                        const expiry = formatExpiry(c.expiresAt);
                                        return (
                                            <div
                                                key={c.code}
                                                className="flex flex-col gap-2 border border-surface-border rounded-md p-4 hover:border-brand-300 transition-colors"
                                            >
                                                <div className="flex items-center justify-between gap-3">
                                                    <div className="flex items-center gap-3">
                                                        <span className="font-mono font-semibold text-ink tracking-wide border border-dashed border-brand-300 bg-brand-50 rounded px-2.5 py-1">
                                                            {c.code}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => copyCode(c.code)}
                                                            className="flex items-center gap-1 text-sm text-brand-600 hover:text-brand-700 font-medium"
                                                            aria-label={`Copy coupon code ${c.code}`}
                                                        >
                                                            <ContentCopyOutlinedIcon fontSize="small" /> Copy
                                                        </button>
                                                    </div>
                                                    <span className="text-sm font-semibold text-primary-green whitespace-nowrap">
                                                        {formatDiscount(c)}
                                                    </span>
                                                </div>

                                                {c.description && (
                                                    <p className="text-sm text-ink-soft">{c.description}</p>
                                                )}

                                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
                                                    <span>Min. cart value: ₹{c.minCartValue}</span>
                                                    {c.maxDiscountAmount != null && (
                                                        <span>Up to ₹{c.maxDiscountAmount}</span>
                                                    )}
                                                    {expiry && <span>Expires: {expiry}</span>}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            {/* <!-- coupon list --> */}

                        </div>
                    </div>
                    {/* <!-- coupons column --> */}
                </div>
            </main>
        </>
    );
};

export default MyCoupons;
