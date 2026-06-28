import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import CircleIcon from '@mui/icons-material/Circle';
import { Link } from 'react-router-dom';
import { formatDate } from '../../utils/functions';

const OrderItem = (props) => {

    const { orderId, name, image, price, quantity, createdAt, deliveredAt, orderStatus } = props;

    return (
        <Link to={`/order_details/${orderId}`} className="flex p-4 items-start bg-white border border-surface-border rounded-xl shadow-card gap-3 sm:gap-0 card-lift">
            {/* <!-- image container --> */}
            <div className="w-full sm:w-32 h-20 rounded-lg bg-surface-muted p-2 flex items-center justify-center flex-shrink-0">
                <img draggable="false" className="h-full w-full object-contain" src={image} alt={name} />
            </div>
            {/* <!-- image container --> */}

            {/* <!-- order desc container --> */}
            <div className="flex flex-col sm:flex-row justify-between w-full sm:pl-4">

                <div className="flex flex-col gap-1 overflow-hidden">
                    <p className="text-sm text-ink font-medium">{name.length > 40 ? `${name.substring(0, 40)}...` : name}</p>
                    <p className="text-xs text-ink-muted mt-2">Quantity: {quantity}</p>
                    <p className="text-xs text-ink-muted">Total: ₹{(quantity * price).toLocaleString()}</p>
                </div>

                <div className="flex flex-col sm:flex-row mt-1 sm:mt-0 gap-2 sm:gap-20 sm:w-1/2">
                    <p className="text-sm font-medium text-ink">₹{price.toLocaleString()}</p>

                    <div className="flex flex-col gap-1.5">
                        <p className="text-sm font-medium flex items-center gap-1">
                            {orderStatus === "Shipped" ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-brand-50 text-brand-700">
                                    <span className="pb-0.5">
                                        <CircleIcon sx={{ fontSize: "14px" }} />
                                    </span>
                                    Shipped
                                </span>
                            ) : orderStatus === "Delivered" ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-green-50 text-primary-green">
                                    <span className="pb-0.5">
                                        <CircleIcon sx={{ fontSize: "14px" }} />
                                    </span>
                                    Delivered on {formatDate(deliveredAt)}
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-accent-100 text-accent-700">
                                    <span className="pb-0.5">
                                        <RadioButtonUncheckedIcon sx={{ fontSize: "14px" }} />
                                    </span>
                                    Ordered on {formatDate(createdAt)}
                                </span>
                            )}
                        </p>
                        {orderStatus === "Delivered" ?
                            <p className="text-xs ml-1 text-ink-muted">Your item has been {orderStatus}</p>
                            : orderStatus === "Shipped" ?
                                <p className="text-xs ml-1 text-ink-muted">Your item has been {orderStatus}</p> :
                                <p className="text-xs ml-1 text-ink-muted">Seller has processed your order</p>
                        }
                    </div>
                </div>

            </div>
            {/* <!-- order desc container --> */}

        </Link>
    );
};

export default OrderItem;
