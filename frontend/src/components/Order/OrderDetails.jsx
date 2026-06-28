import { useSnackbar } from 'notistack';
import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useParams } from 'react-router-dom';
import { clearErrors, getOrderDetails, cancelOrder, requestReturn } from '../../actions/orderAction';
import { ORDER_STATUS_LIVE_UPDATE } from '../../constants/orderConstants';
import useOrderStatusStream from '../../hooks/useOrderStatusStream';
import Loader from '../Layouts/Loader';
import TrackStepper from './TrackStepper';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';

const OrderDetails = () => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();
    const params = useParams();

    const { order, error, loading } = useSelector((state) => state.orderDetails);

    const [busy, setBusy] = useState(false);
    const [showReturn, setShowReturn] = useState(false);
    const [reason, setReason] = useState('');

    const refresh = () => dispatch(getOrderDetails(params.id));

    const handleCancel = async () => {
        if (!window.confirm('Cancel this order?')) return;
        setBusy(true);
        try {
            await dispatch(cancelOrder(order._id));
            enqueueSnackbar('Order cancelled', { variant: 'success' });
            refresh();
        } catch (err) {
            enqueueSnackbar(err.response?.data?.message || 'Cancellation failed', { variant: 'error' });
        } finally {
            setBusy(false);
        }
    };

    const handleReturn = async (e) => {
        e.preventDefault();
        if (!reason.trim()) return;
        setBusy(true);
        try {
            await dispatch(requestReturn(order._id, reason.trim()));
            enqueueSnackbar('Return requested', { variant: 'success' });
            setShowReturn(false);
            setReason('');
            refresh();
        } catch (err) {
            enqueueSnackbar(err.response?.data?.message || 'Return request failed', { variant: 'error' });
        } finally {
            setBusy(false);
        }
    };

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: "error" });
            dispatch(clearErrors());
        }
        dispatch(getOrderDetails(params.id));
    }, [dispatch, error, params.id, enqueueSnackbar]);

    // Live order-status updates: patch the tracker the instant an admin marks
    // the order Shipped/Delivered, no manual refresh needed.
    const handleLiveStatus = useCallback((payload) => {
        dispatch({ type: ORDER_STATUS_LIVE_UPDATE, payload });
    }, [dispatch]);

    useOrderStatusStream(params.id, handleLiveStatus);

    return (
        <>
            <MetaData title="Order Details | Flipkart" />

            <MinCategory />
            <main className="w-full mt-14 sm:mt-4">
                {loading ? <Loader /> : (
                    <>
                        {order && order.user && order.shippingInfo && (
                            <div className="flex flex-col gap-4 max-w-6xl mx-auto">

                                <div className="flex bg-white shadow-card rounded-xl min-w-full">
                                    <div className="sm:w-1/2 sm:border-r border-surface-border">
                                        <div className="flex flex-col gap-3 my-8 mx-6 sm:mx-10">
                                            <h3 className="font-display font-semibold text-lg text-ink">Delivery Address</h3>
                                            <h4 className="font-medium text-ink">{order.user.name}</h4>
                                            <p className="text-sm text-ink-soft">{`${order.shippingInfo.address}, ${order.shippingInfo.city}, ${order.shippingInfo.state} - ${order.shippingInfo.pincode}`}</p>
                                            <div className="flex gap-2 text-sm">
                                                <p className="font-medium text-ink">Email</p>
                                                <p className="text-ink-muted">{order.user.email}</p>
                                            </div>
                                            <div className="flex gap-2 text-sm">
                                                <p className="font-medium text-ink">Phone Number</p>
                                                <p className="text-ink-muted">{order.shippingInfo.phoneNo}</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {order.orderItems && order.orderItems.map((item) => {

                                    const { _id, image, name, price, quantity } = item;

                                    return (
                                        <div className="flex flex-col sm:flex-row min-w-full shadow-card rounded-xl bg-white p-4 sm:px-6 sm:py-5 gap-4" key={_id}>

                                            <div className="flex flex-col sm:flex-row sm:w-1/2 gap-3">
                                                <div className="w-full sm:w-32 h-20 rounded-lg bg-surface-muted p-2 flex items-center justify-center flex-shrink-0">
                                                    <img draggable="false" className="h-full w-full object-contain" src={image} alt={name} />
                                                </div>
                                                <div className="flex flex-col gap-1 overflow-hidden">
                                                    <p className="text-sm text-ink font-medium">{name.length > 60 ? `${name.substring(0, 60)}...` : name}</p>
                                                    <p className="text-xs text-ink-muted mt-2">Quantity: {quantity}</p>
                                                    <p className="text-xs text-ink-muted">Price: ₹{price.toLocaleString()}</p>
                                                    <span className="font-semibold text-ink">Total: ₹{(quantity * price).toLocaleString()}</span>
                                                </div>
                                            </div>

                                            <div className="flex flex-col w-full sm:w-1/2">
                                                <h3 className="font-display font-semibold text-ink sm:text-center">Order Status</h3>
                                                <TrackStepper
                                                    orderOn={order.createdAt}
                                                    shippedAt={order.shippedAt}
                                                    deliveredAt={order.deliveredAt}
                                                    activeStep={
                                                        order.orderStatus === "Delivered" ? 2 : order.orderStatus === "Shipped" ? 1 : 0
                                                    }
                                                />
                                            </div>

                                        </div>
                                    )
                                })
                                }

                                {/* Cancellation / Return actions */}
                                <div className="flex flex-col gap-3 min-w-full shadow-card rounded-xl bg-white p-4 sm:px-6 sm:py-5">
                                    <div className="flex items-center justify-between">
                                        <h3 className="font-display font-semibold text-ink">Need help with this order?</h3>
                                        <span className="text-sm font-medium text-ink-muted">Status: {order.orderStatus}</span>
                                    </div>

                                    {order.orderStatus === 'Processing' && (
                                        <button
                                            onClick={handleCancel}
                                            disabled={busy}
                                            className="self-start px-5 py-2.5 text-sm font-medium text-white bg-red-500 rounded-md disabled:opacity-50 hover:bg-red-600 transition"
                                        >
                                            Cancel Order
                                        </button>
                                    )}

                                    {order.orderStatus === 'Delivered' && !showReturn && (
                                        <button
                                            onClick={() => setShowReturn(true)}
                                            className="self-start px-5 py-2.5 text-sm font-medium text-primary-blue border border-primary-blue rounded-md hover:bg-blue-50 transition"
                                        >
                                            Request Return
                                        </button>
                                    )}

                                    {order.orderStatus === 'Delivered' && showReturn && (
                                        <form onSubmit={handleReturn} className="flex flex-col gap-2">
                                            <textarea
                                                value={reason}
                                                onChange={(e) => setReason(e.target.value)}
                                                placeholder="Reason for return"
                                                rows={3}
                                                className="border rounded-md px-3 py-2 text-sm outline-none focus:border-primary-blue"
                                                required
                                            />
                                            <div className="flex gap-2">
                                                <button type="submit" disabled={busy} className="px-5 py-2.5 text-sm font-medium text-white bg-accent-gradient rounded-md disabled:opacity-50">Submit Return</button>
                                                <button type="button" onClick={() => setShowReturn(false)} className="px-5 py-2.5 text-sm font-medium text-ink-muted">Cancel</button>
                                            </div>
                                        </form>
                                    )}

                                    {['Return-Requested', 'Returned', 'Cancelled'].includes(order.orderStatus) && (
                                        <p className="text-sm text-ink-soft">
                                            {order.orderStatus === 'Return-Requested' && 'Your return request is being reviewed.'}
                                            {order.orderStatus === 'Returned' && 'This order was returned.'}
                                            {order.orderStatus === 'Cancelled' && 'This order was cancelled.'}
                                            {order.refund && order.refund.status !== 'None' && ` Refund: ${order.refund.status} (₹${(order.refund.amount || 0).toLocaleString()}).`}
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}
                    </>
                )}
            </main>
        </>
    );
};

export default OrderDetails;
