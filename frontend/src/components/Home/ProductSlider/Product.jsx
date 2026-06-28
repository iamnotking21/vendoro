import { memo } from 'react';
import { getDiscount } from '../../../utils/functions';
import StarIcon from '@mui/icons-material/Star';
import FavoriteIcon from '@mui/icons-material/Favorite';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { addToWishlist, removeFromWishlist } from '../../../actions/wishlistAction';
import { useSnackbar } from 'notistack';

const Product = (props) => {

    const { _id, name, images, ratings, numOfReviews, price, cuttedPrice } = props;

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();

    const { wishlistItems } = useSelector((state) => state.wishlist);

    const itemInWishlist = wishlistItems.some((i) => i.product === _id);

    const addToWishlistHandler = () => {
        if(itemInWishlist) {
            dispatch(removeFromWishlist(_id));
            enqueueSnackbar("Remove From Wishlist", { variant: "success" });
        } else {
            dispatch(addToWishlist(_id));
            enqueueSnackbar("Added To Wishlist", { variant: "success" });
        }
    }

    return (
        <div className="flex flex-col items-center gap-2 px-3 py-6 relative rounded-xl border border-transparent transition-all duration-300 hover:border-surface-border hover:shadow-card group/card">
            {/* <!-- image & product title --> */}
            <Link to={`/product/${_id}`} className="flex flex-col items-center text-center group">
                <div className="w-36 h-36">
                    <img draggable="false" loading="lazy" decoding="async" width="144" height="144" className="w-full h-full object-contain transition-transform duration-300 group-hover/card:scale-105" src={images[0].url} alt={name} />
                </div>
                <h2 className="text-sm mt-4 text-ink-soft group-hover:text-brand-600 transition-colors">{name.length > 50 ? `${name.substring(0, 50)}...` : name}</h2>
            </Link>
            {/* <!-- image & product title --> */}

            {/* <!-- product description --> */}
            <div className="flex flex-col gap-2 items-center">
                {/* <!-- rating badge --> */}
                <span className="text-sm text-ink-muted font-medium flex gap-2 items-center">
                    <span className="text-xs px-1.5 py-0.5 bg-primary-green rounded-md text-white flex items-center gap-0.5 font-semibold">{ratings.toFixed(1)} <StarIcon sx={{ fontSize: "14px" }} /></span>
                    <span>({numOfReviews.toLocaleString()})</span>
                </span>
                {/* <!-- rating badge --> */}

                {/* <!-- price container --> */}
                <div className="flex items-center gap-1.5 text-md">
                    <span className="font-bold text-ink">₹{price.toLocaleString()}</span>
                    <span className="text-ink-faint line-through text-xs">₹{cuttedPrice.toLocaleString()}</span>
                    <span className="text-xs font-semibold text-primary-green">{getDiscount(price, cuttedPrice)}%&nbsp;off</span>
                </div>
                {/* <!-- price container --> */}
            </div>
            {/* <!-- product description --> */}

            {/* <!-- wishlist badge --> */}
            <button type="button" onClick={addToWishlistHandler} aria-pressed={itemInWishlist} aria-label={itemInWishlist ? "Remove from wishlist" : "Add to wishlist"} className={`${itemInWishlist ? "text-red-500 bg-red-50" : "hover:text-red-500 text-ink-faint bg-white"} absolute top-4 right-3 cursor-pointer w-8 h-8 flex items-center justify-center rounded-full shadow-sm ring-1 ring-surface-border transition-all hover:scale-110`}><FavoriteIcon sx={{ fontSize: "16px" }} /></button>
            {/* <!-- wishlist badge --> */}

        </div>
    );
};

export default memo(Product);
