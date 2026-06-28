import { memo } from 'react';
import { Link } from 'react-router-dom';
import { getDiscount } from '../../utils/functions';
import DeleteIcon from '@mui/icons-material/Delete';
import StarIcon from '@mui/icons-material/Star';
import { removeFromWishlist } from '../../actions/wishlistAction';
import { useDispatch } from 'react-redux';

const Product = (props) => {

    const { product, name, price, cuttedPrice, image, ratings, reviews } = props;

    const dispatch = useDispatch();

    const deleteHandler = () => {
        dispatch(removeFromWishlist(product));
    }

    return (
        <div className="flex gap-4 border-b border-surface-border p-4 sm:p-5 w-full group overflow-hidden transition-colors hover:bg-surface-muted">
            <div className="w-1/6 h-28 flex-shrink-0 rounded-lg bg-surface-muted p-2 flex items-center justify-center">
                <img draggable="false" loading="lazy" decoding="async" className="h-full w-full object-contain" src={image} alt={name} />
            </div>

            {/* <!-- description --> */}
            <div className="flex flex-col gap-5 w-full p-1">
                {/* <!-- product title --> */}
                <div className="flex justify-between items-start sm:pr-5">
                    <Link to={`/product/${product}`} className="flex flex-col gap-1">
                        <p className="text-ink group-hover:text-brand-500 transition-colors w-56 sm:w-full truncate">{name.length > 85 ? `${name.substring(0, 85)}...` : name}</p>
                        {/* <!-- rating badge --> */}
                        <span className="text-sm text-ink-muted font-medium flex gap-2 items-center">
                            <span className="text-xs px-1.5 py-0.5 bg-primary-green rounded-full text-white flex items-center gap-0.5">{ratings} <StarIcon sx={{ fontSize: "14px" }} /></span>
                            <span>({reviews.toLocaleString()})</span>
                        </span>
                        {/* <!-- rating badge --> */}
                    </Link>
                    <button onClick={deleteHandler} aria-label="Remove from wishlist" className="text-ink-faint hover:text-red-500 hover:bg-red-50 rounded-full p-1.5 transition-colors"><span><DeleteIcon /></span></button>
                </div>
                {/* <!-- product title --> */}

                {/* <!-- price desc --> */}
                <div className="flex items-center gap-2 text-2xl font-semibold text-ink">
                    <span>₹{price.toLocaleString()}</span>
                    <span className="text-sm text-ink-faint line-through font-normal mt-1">₹{cuttedPrice.toLocaleString()}</span>
                    <span className="text-sm text-primary-green font-medium mt-1">{getDiscount(price, cuttedPrice)}%&nbsp;off</span>
                </div>
                {/* <!-- price desc --> */}

            </div>
            {/* <!-- description --> */}
        </div>
    );
};

export default memo(Product);
