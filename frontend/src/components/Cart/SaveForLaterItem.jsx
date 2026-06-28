import { useSnackbar } from 'notistack';
import { useDispatch } from 'react-redux';
import { addItemsToCart } from '../../actions/cartAction';
import { removeFromSaveForLater } from '../../actions/saveForLaterAction';
import { getDiscount } from '../../utils/functions';

const SaveForLaterItem = ({ product, name, seller, price, cuttedPrice, image, stock, quantity }) => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();

    const removeFromSaveForLaterHandler = (id) => {
        dispatch(removeFromSaveForLater(id));
        enqueueSnackbar("Removed From Save For Later", { variant: "success" });
    }

    const moveToCartHandler = (id, quantity) => {
        dispatch(addItemsToCart(id, quantity));
        removeFromSaveForLaterHandler(id);
        enqueueSnackbar("Product Added To Cart", { variant: "success" });
    }

    return (
        <div className="flex flex-col gap-3 py-5 px-2 sm:px-6 border-b border-surface-border transition-colors hover:bg-surface-muted/60" key={product}>

            <div className="flex flex-col sm:flex-row gap-5 items-stretch w-full">
                {/* <!-- product image --> */}
                <div className="w-full sm:w-1/6 h-28 flex-shrink-0 rounded-xl ring-1 ring-surface-border bg-white p-2">
                    <img draggable="false" className="h-full w-full object-contain" src={image} alt={name} />
                </div>
                {/* <!-- product image --> */}

                {/* <!-- description --> */}
                <div className="flex flex-col gap-1 sm:gap-5 w-full p-1 pr-6">
                    {/* <!-- product title --> */}
                    <div className="flex justify-between items-start pr-5">
                        <div className="flex flex-col gap-0.5 w-11/12 sm:w-full">
                            <p className="text-ink font-medium">{name.length > 50 ? `${name.substring(0, 50)}...` : name}</p>
                            <span className="text-sm text-ink-muted">Seller: {seller}</span>
                        </div>
                    </div>
                    {/* <!-- product title --> */}

                    {/* <!-- price desc --> */}
                    <div className="flex items-baseline gap-2 text-xl font-semibold text-ink">
                        <span>₹{(price * quantity).toLocaleString()}</span>
                        <span className="text-sm text-ink-faint line-through font-normal">₹{(cuttedPrice * quantity).toLocaleString()}</span>
                        <span className="text-sm font-medium text-primary-green">{getDiscount(price, cuttedPrice)}%&nbsp;off</span>
                    </div>
                    {/* <!-- price desc --> */}

                </div>
                {/* <!-- description --> */}
            </div>

            {/* <!-- move to cart --> */}
            <div className="flex justify-evenly sm:justify-start sm:gap-6 items-center">
                {/* <!-- quantity --> */}
                <div className="flex gap-2 items-center">
                    <span aria-hidden="true" className="w-8 h-8 text-2xl font-light text-ink-faint bg-surface-muted rounded-md ring-1 ring-surface-border flex items-center justify-center cursor-not-allowed"><p>-</p></span>
                    <input className="w-11 ring-1 ring-surface-border outline-none text-center rounded-md py-1 text-ink font-medium text-sm" value={quantity} aria-label="Quantity" readOnly disabled />
                    <span aria-hidden="true" className="w-8 h-8 text-xl font-light text-ink-faint bg-surface-muted rounded-md ring-1 ring-surface-border flex items-center justify-center cursor-not-allowed">+</span>
                </div>
                {/* <!-- quantity --> */}
                <button onClick={() => moveToCartHandler(product, quantity)} className="sm:ml-4 font-medium text-ink-soft hover:text-brand-500 transition-colors">MOVE TO CART</button>
                <button onClick={() => removeFromSaveForLaterHandler(product)} className="font-medium text-ink-soft hover:text-red-600 transition-colors">REMOVE</button>
            </div>
            {/* <!-- move to cart --> */}

        </div>
    );
};

export default SaveForLaterItem;
