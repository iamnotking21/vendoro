import { useSnackbar } from 'notistack';
import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Slider from 'react-slick';
import { clearErrors, getProductDetails, getSimilarProducts, newReview } from '../../actions/productAction';
import { NextBtn, PreviousBtn } from '../Home/Banner/Banner';
import ProductSlider from '../Home/ProductSlider/ProductSlider';
import Loader from '../Layouts/Loader';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import FlashOnIcon from '@mui/icons-material/FlashOn';
import StarIcon from '@mui/icons-material/Star';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import CachedIcon from '@mui/icons-material/Cached';
import CurrencyRupeeIcon from '@mui/icons-material/CurrencyRupee';
import FavoriteIcon from '@mui/icons-material/Favorite';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Rating from '@mui/material/Rating';
import TextField from '@mui/material/TextField';
import { NEW_REVIEW_RESET } from '../../constants/productConstants';
import { addItemsToCart } from '../../actions/cartAction';
import { getDeliveryDate, getDiscount } from '../../utils/functions';
import { addToWishlist, removeFromWishlist } from '../../actions/wishlistAction';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';

const ProductDetails = () => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();
    const params = useParams();
    const navigate = useNavigate();

    // reviews toggle
    const [open, setOpen] = useState(false);
    const [viewAll, setViewAll] = useState(false);
    const [rating, setRating] = useState(0);
    const [comment, setComment] = useState("");

    const { product, loading, error } = useSelector((state) => state.productDetails);
    const { success, error: reviewError } = useSelector((state) => state.newReview);
    const { cartItems } = useSelector((state) => state.cart);
    const { wishlistItems } = useSelector((state) => state.wishlist);

    const settings = {
        autoplay: true,
        autoplaySpeed: 2000,
        dots: true,
        infinite: true,
        speed: 500,
        slidesToShow: 1,
        slidesToScroll: 1,
        prevArrow: <PreviousBtn />,
        nextArrow: <NextBtn />,
    };

    const productId = params.id;
    const itemInWishlist = wishlistItems.some((i) => i.product === productId);

    const addToWishlistHandler = () => {
        if (itemInWishlist) {
            dispatch(removeFromWishlist(productId));
            enqueueSnackbar("Remove From Wishlist", { variant: "success" });
        } else {
            dispatch(addToWishlist(productId));
            enqueueSnackbar("Added To Wishlist", { variant: "success" });
        }
    }

    const reviewSubmitHandler = () => {
        if (rating === 0 || !comment.trim()) {
            enqueueSnackbar("Empty Review", { variant: "error" });
            return;
        }
        const formData = new FormData();
        formData.set("rating", rating);
        formData.set("comment", comment);
        formData.set("productId", productId);
        dispatch(newReview(formData));
        setOpen(false);
    }

    const addToCartHandler = () => {
        dispatch(addItemsToCart(productId));
        enqueueSnackbar("Product Added To Cart", { variant: "success" });
    }

    const handleDialogClose = () => {
        setOpen(!open);
    }

    const itemInCart = cartItems.some((i) => i.product === productId);

    const goToCart = () => {
        navigate('/cart');
    }

    const buyNow = () => {
        addToCartHandler();
        navigate('/shipping');
    }

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: "error" });
            dispatch(clearErrors());
        }
        if (reviewError) {
            enqueueSnackbar(reviewError, { variant: "error" });
            dispatch(clearErrors());
        }
        if (success) {
            enqueueSnackbar("Review Submitted Successfully", { variant: "success" });
            dispatch({ type: NEW_REVIEW_RESET });
        }
        dispatch(getProductDetails(productId));
        // eslint-disable-next-line
    }, [dispatch, productId, error, reviewError, success, enqueueSnackbar]);

    useEffect(() => {
        dispatch(getSimilarProducts(product?.category));
    }, [dispatch, product.category]);

    return (
        <>
            {loading ? <Loader /> : (
                <>
                    <MetaData title={product.name} />
                    <MinCategory />
                    <main className="mt-12 sm:mt-0 bg-surface-muted pb-8 animate-fade-in">

                        {/* <!-- product image & description container --> */}
                        <div className="w-full flex flex-col sm:flex-row bg-white sm:gap-4 sm:p-4 sm:mx-4 sm:my-4 sm:rounded-xl sm:shadow-card relative">

                            {/* <!-- image wrapper --> */}
                            <div className="w-full sm:w-2/5 sm:sticky top-16 sm:h-screen">
                                {/* <!-- imgbox --> */}
                                <div className="flex flex-col gap-4 m-3">
                                    <div className="w-full h-full pb-8 border border-surface-border rounded-xl bg-white shadow-soft relative overflow-hidden">
                                        <Slider {...settings}>
                                            {product.images && product.images.map((item, i) => (
                                                <img draggable="false" className="w-full h-96 object-contain p-4" src={item.url} alt={product.name} key={i} loading={i === 0 ? "eager" : "lazy"} fetchpriority={i === 0 ? "high" : "low"} decoding="async" />
                                            ))}
                                        </Slider>
                                        <div className="absolute top-4 right-4 shadow-soft bg-white w-10 h-10 border border-surface-border flex items-center justify-center rounded-full transition hover:shadow-card-hover">
                                            <button type="button" onClick={addToWishlistHandler} aria-pressed={itemInWishlist} aria-label={itemInWishlist ? "Remove from wishlist" : "Add to wishlist"} className={`${itemInWishlist ? "text-red-500" : "hover:text-red-500 text-ink-faint"} cursor-pointer transition`}><FavoriteIcon sx={{ fontSize: "18px" }} /></button>
                                        </div>
                                    </div>

                                    <div className="w-full flex gap-3">
                                        {/* <!-- add to cart btn --> */}
                                        {product.stock > 0 && (
                                            <button onClick={itemInCart ? goToCart : addToCartHandler} className="p-4 w-1/2 flex items-center justify-center gap-2 text-white font-medium tracking-wide bg-brand-gradient rounded-md shadow-card hover:shadow-brand-glow transition">
                                                <ShoppingCartIcon />
                                                {itemInCart ? "GO TO CART" : "ADD TO CART"}
                                            </button>
                                        )}
                                        <button onClick={buyNow} disabled={product.stock < 1 ? true : false} className={product.stock < 1 ? "p-4 w-full flex items-center justify-center gap-2 text-white font-medium tracking-wide bg-red-600 cursor-not-allowed rounded-md shadow-card" : "p-4 w-1/2 flex items-center justify-center gap-2 text-white font-medium tracking-wide bg-accent-gradient rounded-md shadow-card hover:shadow-accent-glow transition"}>
                                            <FlashOnIcon />
                                            {product.stock < 1 ? "OUT OF STOCK" : "BUY NOW"}
                                        </button>
                                        {/* <!-- add to cart btn --> */}
                                    </div>

                                </div>
                                {/* <!-- imgbox --> */}
                            </div>
                            {/* <!-- image wrapper --> */}

                            {/* <!-- product desc wrapper --> */}
                            <div className="flex-1 py-2 px-3">

                                {/* <!-- whole product description --> */}
                                <div className="flex flex-col gap-2 mb-4">

                                    <h2 className="text-xl font-display font-semibold text-ink">{product.name}</h2>
                                    {/* <!-- rating badge --> */}
                                    <span className="text-sm text-ink-muted font-medium flex gap-2 items-center">
                                        <span className="text-xs px-2 py-0.5 bg-primary-green rounded-full text-white font-semibold flex items-center gap-0.5 shadow-soft">{product.ratings && product.ratings.toFixed(1)} <StarIcon sx={{ fontSize: "12px" }} /></span>
                                        <span>{product.numOfReviews} Reviews</span>
                                    </span>
                                    {/* <!-- rating badge --> */}

                                    {/* <!-- price desc --> */}
                                    <span className="text-primary-green text-sm font-semibold mt-2">Special Price</span>
                                    <div className="flex items-baseline gap-3 text-3xl font-bold">
                                        <span className="text-ink">₹{product.price?.toLocaleString()}</span>
                                        <span className="text-base font-medium text-ink-faint line-through">₹{product.cuttedPrice?.toLocaleString()}</span>
                                        <span className="text-base font-semibold text-primary-green">{getDiscount(product.price, product.cuttedPrice)}%&nbsp;off</span>
                                    </div>
                                    {product.stock <= 10 && product.stock > 0 && (
                                        <span className="text-red-500 text-sm font-semibold">Hurry, Only {product.stock} left!</span>
                                    )}
                                    {/* <!-- price desc --> */}

                                    {/* <!-- banks offers --> */}
                                    <p className="text-base font-semibold text-ink mt-4">Available offers</p>
                                    {Array(3).fill("").map((el, i) => (
                                        <p className="text-sm flex items-center gap-1 text-ink-soft" key={i}>
                                            <span className="text-primary-lightGreen" aria-hidden="true"><LocalOfferIcon sx={{ fontSize: "20px" }} /></span>
                                            <span className="font-semibold ml-2 text-ink">Bank Offer</span> 15% Instant discount on first Flipkart Pay Later order of 500 and above <Link className="text-brand-500 font-medium hover:text-brand-600" to="/">T&C</Link>
                                        </p>
                                    ))}
                                    {/* <!-- banks offers --> */}

                                    {/* <!-- warranty & brand --> */}
                                    <div className="flex gap-8 mt-4 items-center text-sm text-ink-soft">
                                        <img draggable="false" className="w-20 h-8 p-0.5 border border-surface-border rounded-md object-contain" src={product.brand?.logo.url} alt={product.brand ? `${product.brand.name} logo` : "Brand logo"} />
                                        <span>{product.warranty} Year Warranty <Link className="font-medium text-brand-500 hover:text-brand-600" to="/">Know More</Link></span>
                                    </div>
                                    {/* <!-- warranty & brand --> */}

                                    {/* <!-- delivery details --> */}
                                    <div className="flex gap-16 mt-4 items-center text-sm font-medium">
                                        <p className="text-ink-muted">Delivery</p>
                                        <span className="text-ink-soft">Delivery by {getDeliveryDate()}</span>
                                    </div>
                                    {/* <!-- delivery details --> */}

                                    {/* <!-- highlights & services details --> */}
                                    <div className="flex flex-col sm:flex-row justify-between">
                                        {/* <!-- highlights details --> */}
                                        <div className="flex gap-16 mt-4 items-stretch text-sm">
                                            <p className="text-ink-muted font-medium">Highlights</p>

                                            <ul className="list-disc flex flex-col gap-2 w-64 text-ink-soft marker:text-brand-400">
                                                {product.highlights?.map((highlight, i) => (
                                                    <li key={i}>
                                                        <p>{highlight}</p>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                        {/* <!-- highlights details --> */}

                                        {/* <!-- services details --> */}
                                        <div className="flex gap-16 mt-4 mr-6 items-stretch text-sm">
                                            <p className="text-ink-muted font-medium">Services</p>
                                            <ul className="flex flex-col gap-2 text-ink-soft">
                                                <li>
                                                    <p className="flex items-center gap-3"><span className="text-brand-500" aria-hidden="true"><VerifiedUserIcon sx={{ fontSize: "18px" }} /></span> {product.warranty} Year</p>
                                                </li>
                                                <li>
                                                    <p className="flex items-center gap-3"><span className="text-brand-500" aria-hidden="true"><CachedIcon sx={{ fontSize: "18px" }} /></span> 7 Days Replacement Policy</p>
                                                </li>
                                                <li>
                                                    <p className="flex items-center gap-3"><span className="text-brand-500" aria-hidden="true"><CurrencyRupeeIcon sx={{ fontSize: "18px" }} /></span> Cash on Delivery available</p>
                                                </li>
                                            </ul>
                                        </div>
                                        {/* <!-- services details --> */}
                                    </div>
                                    {/* <!-- highlights & services details --> */}

                                    {/* <!-- seller details --> */}
                                    <div className="flex gap-16 mt-4 items-center text-sm font-medium">
                                        <p className="text-ink-muted">Seller</p>
                                        <Link className="font-medium text-brand-500 hover:text-brand-600 ml-3" to="/">{product.brand && product.brand.name}</Link>
                                    </div>
                                    {/* <!-- seller details --> */}

                                    {/* <!-- flipkart plus banner --> */}
                                    <div className="sm:w-1/2 mt-4 border border-surface-border rounded-xl overflow-hidden shadow-soft">
                                        <img draggable="false" className="w-full h-full object-contain" src="https://rukminim1.flixcart.com/lockin/763/305/images/promotion_banner_v2_active.png" alt="" />
                                    </div>
                                    {/* <!-- flipkart plus banner --> */}

                                    {/* <!-- description details --> */}
                                    <div className="flex flex-col sm:flex-row gap-1 sm:gap-14 mt-4 items-stretch text-sm">
                                        <p className="text-ink-muted font-medium">Description</p>
                                        <span className="text-ink-soft">{product.description}</span>
                                    </div>
                                    {/* <!-- description details --> */}

                                    {/* <!-- border box --> */}
                                    <div className="w-full mt-6 rounded-xl border border-surface-border bg-white shadow-card flex flex-col overflow-hidden">
                                        <h1 className="px-6 py-4 border-b border-surface-border text-2xl font-display font-semibold text-ink">Product Description</h1>
                                        <div className="p-6">
                                            <p className="text-sm text-ink-soft leading-relaxed">{product.description}</p>
                                        </div>
                                    </div>
                                    {/* <!-- border box --> */}

                                    {/* <!-- specifications border box --> */}
                                    <div className="w-full mt-4 pb-4 rounded-xl border border-surface-border bg-white shadow-card flex flex-col overflow-hidden">
                                        <h1 className="px-6 py-4 border-b border-surface-border text-2xl font-display font-semibold text-ink">Specifications</h1>
                                        <h1 className="px-6 py-3 text-lg font-medium text-ink">General</h1>

                                        {/* <!-- specs list --> */}
                                        {product.specifications?.map((spec, i) => (
                                            <div className="px-6 py-2.5 flex items-center text-sm border-t border-surface-border odd:bg-surface-muted" key={i}>
                                                <p className="text-ink-muted w-3/12">{spec.title}</p>
                                                <p className="flex-1 text-ink-soft">{spec.description}</p>
                                            </div>
                                        ))}
                                        {/* <!-- specs list --> */}

                                    </div>
                                    {/* <!-- specifications border box --> */}

                                    {/* <!-- reviews border box --> */}
                                    <div className="w-full mt-4 rounded-xl border border-surface-border bg-white shadow-card flex flex-col overflow-hidden">
                                        <div className="flex justify-between items-center border-b border-surface-border px-6 py-4">
                                            <h1 className="text-2xl font-display font-semibold text-ink">Ratings & Reviews</h1>
                                            <button onClick={handleDialogClose} className="shadow-card bg-accent-gradient text-white font-medium px-4 py-2 rounded-md hover:shadow-accent-glow transition">Rate Product</button>
                                        </div>

                                        <Dialog
                                            aria-labelledby='review-dialog'
                                            open={open}
                                            onClose={handleDialogClose}
                                        >
                                            <DialogTitle className="border-b">Submit Review</DialogTitle>
                                            <DialogContent className="flex flex-col m-1 gap-4">
                                                <Rating
                                                    onChange={(e) => setRating(e.target.value)}
                                                    value={rating}
                                                    size='large'
                                                    precision={0.5}
                                                />
                                                <TextField
                                                    label="Review"
                                                    multiline
                                                    rows={3}
                                                    sx={{ width: 400 }}
                                                    size="small"
                                                    variant="outlined"
                                                    value={comment}
                                                    onChange={(e) => setComment(e.target.value)}
                                                />
                                            </DialogContent>
                                            <DialogActions>
                                                <button onClick={handleDialogClose} className="py-2 px-6 rounded-md shadow-card bg-white border border-red-500 hover:bg-red-100 text-red-600 uppercase transition">Cancel</button>
                                                <button onClick={reviewSubmitHandler} className="py-2 px-6 rounded-md bg-green-600 hover:bg-green-700 text-white shadow-card uppercase transition">Submit</button>
                                            </DialogActions>
                                        </Dialog>

                                        <div className="flex items-center gap-2 border-b border-surface-border">
                                            <h1 className="px-6 py-3 text-3xl font-bold text-ink flex items-center gap-1">{product.ratings && product.ratings.toFixed(1)}<StarIcon className="text-primary-green" /></h1>
                                            <p className="text-lg text-ink-muted">({product.numOfReviews}) Reviews</p>
                                        </div>

                                        {viewAll ?
                                            product.reviews?.map((rev, i) => (
                                                <div className="flex flex-col gap-2 py-4 px-6 border-b border-surface-border" key={i}>
                                                    <Rating name="read-only" value={rev.rating} readOnly size="small" precision={0.5} />
                                                    <p className="text-ink-soft">{rev.comment}</p>
                                                    <span className="text-sm text-ink-muted">by {rev.name}</span>
                                                </div>
                                            )).reverse()
                                            :
                                            product.reviews?.slice(-3).map((rev, i) => (
                                                <div className="flex flex-col gap-2 py-4 px-6 border-b border-surface-border" key={i}>
                                                    <Rating name="read-only" value={rev.rating} readOnly size="small" precision={0.5} />
                                                    <p className="text-ink-soft">{rev.comment}</p>
                                                    <span className="text-sm text-ink-muted">by {rev.name}</span>
                                                </div>
                                            )).reverse()
                                        }
                                        {product.reviews?.length > 3 &&
                                            <button onClick={() => setViewAll(!viewAll)} className="w-1/3 m-2 rounded-md shadow-card hover:shadow-brand-glow py-2 bg-brand-gradient text-white font-medium transition">{viewAll ? "View Less" : "View All"}</button>
                                        }
                                    </div>
                                    {/* <!-- reviews border box --> */}

                                </div>

                            </div>
                            {/* <!-- product desc wrapper --> */}

                        </div>
                        {/* <!-- product image & description container --> */}

                        {/* Sliders */}
                        <div className="flex flex-col gap-3 mt-6">
                            <ProductSlider title={"Similar Products"} tagline={"Based on the category"} />
                        </div>

                    </main>
                </>
            )}
        </>
    );
};

export default ProductDetails;
