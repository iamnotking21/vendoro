import { useSnackbar } from 'notistack';
import { useDispatch } from 'react-redux';
import { addItemsToCart, removeItemsFromCart } from '../../actions/cartAction';
import { getDeliveryDate, getDiscount } from '../../utils/functions';
import { saveForLater } from '../../actions/saveForLaterAction';
import { Link } from 'react-router-dom';

const CartItem = ({ product, name, seller, price, cuttedPrice, image, stock, quantity, inCart, index = 0 }) => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();

    const increaseQuantity = (id, quantity, stock) => {
        const newQty = quantity + 1;
        if (quantity >= stock) {
            enqueueSnackbar("Maximum Order Quantity", { variant: "warning" });
            return;
        };
        dispatch(addItemsToCart(id, newQty));
    }

    const decreaseQuantity = (id, quantity) => {
        const newQty = quantity - 1;
        if (quantity <= 1) return;
        dispatch(addItemsToCart(id, newQty));
    }

    const removeCartItem = (id) => {
        dispatch(removeItemsFromCart(id));
        enqueueSnackbar("Product Removed From Cart", { variant: "success" });
    }

    const saveForLaterHandler = (id) => {
        dispatch(saveForLater(id));
        removeCartItem(id);
        enqueueSnackbar("Saved For Later", { variant: "success" });
    }

    return (
        <div className="flex flex-col gap-3 py-5 px-2 sm:px-6 border-b border-surface-border overflow-hidden transition-colors hover:bg-surface-muted/60 animate-slide-up" style={{ animationDelay: `${Math.min(index, 8) * 50}ms` }}>

            <Link to={`/product/${product}`} className="flex flex-col sm:flex-row gap-5 items-stretch w-full group">
                {/* <!-- product image --> */}
                <div className="w-full sm:w-1/6 h-28 flex-shrink-0 rounded-xl ring-1 ring-surface-border bg-white p-2">
                    <img draggable="false" className="h-full w-full object-contain" src={image} alt={name} />
                </div>
                {/* <!-- product image --> */}

                {/* <!-- description --> */}
                <div className="flex flex-col sm:gap-5 w-full pr-6">
                    {/* <!-- product title --> */}
                    <div className="flex flex-col sm:flex-row justify-between items-start pr-5 gap-1 sm:gap-0">
                        <div className="flex flex-col gap-0.5 sm:w-3/5">
                            <p className="text-ink font-medium group-hover:text-brand-500 transition-colors">{name.length > 42 ? `${name.substring(0, 42)}...` : name}</p>
                            <span className="text-sm text-ink-muted">Seller: {seller}</span>
                        </div>

                        <div className="flex flex-col sm:gap-2">
                            <p className="text-sm text-ink-soft">Delivery by {getDeliveryDate()} | <span className="text-primary-green font-medium">Free</span> <span className="line-through text-ink-faint">₹{quantity * 40}</span></p>
                            <span className="text-xs text-ink-muted">7 Days Replacement Policy</span>
                        </div>

                    </div>
                    {/* <!-- product title --> */}

                    {/* <!-- price desc --> */}
                    <div className="flex items-baseline gap-2 text-xl font-semibold text-ink">
                        {/* `key` retriggers the pop each time the quantity (and
                            therefore the line total) changes — instant feedback. */}
                        <span key={quantity} className="animate-pop">₹{(price * quantity).toLocaleString()}</span>
                        <span className="text-sm text-ink-faint line-through font-normal">₹{(cuttedPrice * quantity).toLocaleString()}</span>
                        <span className="text-sm font-medium text-primary-green">{getDiscount(price, cuttedPrice)}%&nbsp;off</span>
                    </div>
                    {/* <!-- price desc --> */}

                </div>
                {/* <!-- description --> */}
            </Link>

            {/* <!-- save for later --> */}
            <div className="flex justify-between pr-4 sm:pr-0 sm:justify-start sm:gap-6 items-center">
                {/* <!-- quantity --> */}
                <div className="flex gap-2 items-center">
                    <button type="button" onClick={() => decreaseQuantity(product, quantity)} aria-label="Decrease quantity" className="w-8 h-8 text-2xl font-light text-ink-soft bg-white rounded-md ring-1 ring-surface-border flex items-center justify-center cursor-pointer transition hover:ring-brand-300 hover:text-brand-500"><p>-</p></button>
                    <input className="w-11 ring-1 ring-surface-border outline-none text-center rounded-md py-1 text-ink font-medium text-sm qtyInput" value={quantity} aria-label="Quantity" readOnly disabled />
                    <button type="button" onClick={() => increaseQuantity(product, quantity, stock)} aria-label="Increase quantity" className="w-8 h-8 text-xl font-light text-ink-soft bg-white rounded-md ring-1 ring-surface-border flex items-center justify-center cursor-pointer transition hover:ring-brand-300 hover:text-brand-500">+</button>
                </div>
                {/* <!-- quantity --> */}
                {inCart && (
                    <>
                    <button onClick={() => saveForLaterHandler(product)} className="sm:ml-4 font-medium text-ink-soft hover:text-brand-500 transition-colors">SAVE FOR LATER</button>
                    <button onClick={() => removeCartItem(product)} className="font-medium text-ink-soft hover:text-red-600 transition-colors">REMOVE</button>
                    </>
                )}
            </div>
            {/* <!-- save for later --> */}

        </div>
    );
};

export default CartItem;
