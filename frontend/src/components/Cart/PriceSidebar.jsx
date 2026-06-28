import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useSnackbar } from 'notistack';
import { applyCoupon, removeCoupon, clearCouponErrors } from '../../actions/couponAction';

const PriceSidebar = ({ cartItems }) => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();
    const { isAuthenticated } = useSelector((state) => state.user);
    const { coupon, loading, error } = useSelector((state) => state.coupon);

    const [code, setCode] = useState('');

    const totalMRP = cartItems.reduce((sum, item) => sum + (item.cuttedPrice * item.quantity), 0);
    const productDiscount = cartItems.reduce((sum, item) => sum + ((item.cuttedPrice - item.price) * item.quantity), 0);
    const subtotal = cartItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    const couponDiscount = coupon ? coupon.discountAmount : 0;
    const total = Math.max(0, subtotal - couponDiscount);

    const handleApply = (e) => {
        e.preventDefault();
        if (!code.trim()) return;
        dispatch(applyCoupon(code.trim()));
    };

    // Surface a failed apply, then clear the error so it fires once.
    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearCouponErrors());
        }
    }, [error, dispatch, enqueueSnackbar]);

    const handleRemove = () => {
        dispatch(removeCoupon());
        setCode('');
    };

    return (
        <div className="flex sticky top-20 sm:h-screen flex-col sm:w-4/12 sm:px-1">

            {/* <!-- nav tiles --> */}
            <div className="flex flex-col bg-white rounded-xl shadow-card">
                <h1 className="px-6 py-4 border-b border-surface-border font-display font-semibold tracking-wide text-ink-muted">PRICE DETAILS</h1>

                <div className="flex flex-col gap-4 p-6 pb-3 text-ink-soft">
                    <p className="flex justify-between">Price ({cartItems.length} item) <span className="text-ink">₹{totalMRP.toLocaleString()}</span></p>
                    <p className="flex justify-between">Discount <span className="text-primary-green font-medium">- ₹{productDiscount.toLocaleString()}</span></p>
                    <p className="flex justify-between">Delivery Charges <span className="text-primary-green font-medium">FREE</span></p>

                    {coupon && (
                        <p className="flex justify-between">
                            Coupon ({coupon.code}) <span className="text-primary-green font-medium">- ₹{couponDiscount.toLocaleString()}</span>
                        </p>
                    )}

                    {/* Coupon apply / remove (logged-in users only) */}
                    {isAuthenticated && (
                        <div className="border-t border-dashed border-surface-border pt-3">
                            {coupon ? (
                                <div className="flex items-center justify-between text-sm">
                                    <span className="text-primary-green font-medium">"{coupon.code}" applied</span>
                                    <button type="button" onClick={handleRemove} className="text-primary-blue font-medium">Remove</button>
                                </div>
                            ) : (
                                <form onSubmit={handleApply} className="flex gap-2">
                                    <input
                                        type="text"
                                        value={code}
                                        onChange={(e) => setCode(e.target.value.toUpperCase())}
                                        placeholder="Coupon code"
                                        className="flex-1 border rounded-md px-3 py-2 text-sm uppercase outline-none focus:border-primary-blue"
                                    />
                                    <button
                                        type="submit"
                                        disabled={loading}
                                        className="px-4 py-2 text-sm font-medium text-primary-blue border border-primary-blue rounded-md disabled:opacity-50"
                                    >
                                        {loading ? '...' : 'Apply'}
                                    </button>
                                </form>
                            )}
                        </div>
                    )}

                    <div className="border-t border-dashed border-surface-border"></div>
                    <p className="flex justify-between text-lg font-semibold text-ink">Total Amount <span>₹{total.toLocaleString()}</span></p>
                    <div className="border-t border-dashed border-surface-border"></div>

                    <p className="font-medium text-primary-green">You will save ₹{(productDiscount + couponDiscount).toLocaleString()} on this order</p>

                    <p className="flex items-center gap-2 text-xs text-ink-muted border-t border-surface-border pt-3 mt-1">
                        <span className="h-2 w-2 rounded-full bg-primary-green"></span>
                        Safe and Secure Payments. Easy returns. 100% Authentic products.
                    </p>

                </div>

            </div>
            {/* <!-- nav tiles --> */}

        </div>
    );
};

export default PriceSidebar;
