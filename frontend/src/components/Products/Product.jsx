import { memo } from 'react';
import StarIcon from '@mui/icons-material/Star';
import FavoriteIcon from '@mui/icons-material/Favorite';
import { Link } from 'react-router-dom';
import { getDiscount } from '../../utils/functions';
import { useDispatch, useSelector } from 'react-redux';
import { addToWishlist, removeFromWishlist } from '../../actions/wishlistAction';
import { useSnackbar } from 'notistack';

const Product = ({ _id, name, images, ratings, numOfReviews, price, cuttedPrice }) => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();

    const { wishlistItems } = useSelector((state) => state.wishlist);

    const itemInWishlist = wishlistItems.some((i) => i.product === _id);

    const addToWishlistHandler = () => {
        if (itemInWishlist) {
            dispatch(removeFromWishlist(_id));
            enqueueSnackbar("Remove From Wishlist", { variant: "success" });
        } else {
            dispatch(addToWishlist(_id));
            enqueueSnackbar("Added To Wishlist", { variant: "success" });
        }
    }

    return (
        <div className="flex flex-col items-start gap-2 px-4 py-6 relative bg-white rounded-xl border border-transparent card-lift hover:border-surface-border h-full">
            {/* <!-- image & product title --> */}
            <Link to={`/product/${_id}`} className="flex flex-col items-center text-center group w-full">
                <div className="w-44 h-48 relative">
                    <img draggable="false" loading="lazy" decoding="async" width="176" height="192" className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-105" src={images && images[0].url} alt={name} />
                    {/* discount ribbon */}
                    <span className="absolute top-0 left-0 text-[10px] font-bold px-2 py-1 bg-accent-gradient text-white rounded-md shadow-sm">{getDiscount(price, cuttedPrice)}% OFF</span>
                </div>
                <h2 className="text-sm mt-4 text-ink-soft group-hover:text-brand-600 transition-colors text-left line-clamp-2">{name.length > 85 ? `${name.substring(0, 85)}...` : name}</h2>
            </Link>
            {/* <!-- image & product title --> */}

            {/* <!-- product description --> */}
            <div className="flex flex-col gap-2 items-start">
                {/* <!-- rating badge --> */}
                <span className="text-sm text-ink-muted font-medium flex gap-2 items-center">
                    <span className="text-xs px-1.5 py-0.5 bg-primary-green rounded-md text-white flex items-center gap-0.5 font-semibold">{ratings.toFixed(1)} <StarIcon sx={{ fontSize: "14px" }} /></span>
                    <span>({numOfReviews})</span>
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
            <button type="button" onClick={addToWishlistHandler} aria-pressed={itemInWishlist} aria-label={itemInWishlist ? "Remove from wishlist" : "Add to wishlist"} className={`${itemInWishlist ? "text-red-500 bg-red-50" : "hover:text-red-500 text-ink-faint bg-white"} absolute top-4 right-4 cursor-pointer w-9 h-9 flex items-center justify-center rounded-full shadow-sm ring-1 ring-surface-border transition-all hover:scale-110 active:scale-90`}>{/* `key` re-fires the pop each time the wishlist state flips */}<FavoriteIcon key={itemInWishlist} className={itemInWishlist ? "animate-pop" : ""} sx={{ fontSize: "18px" }} /></button>
            {/* <!-- wishlist badge --> */}

        </div>
    );
};

export default memo(Product);
