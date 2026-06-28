import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import Pagination from '@mui/material/Pagination';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Slider from '@mui/material/Slider';
import { useSnackbar } from 'notistack';
import { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useParams } from 'react-router-dom';
import { clearErrors, getProducts } from '../../actions/productAction';
import Loader from '../Layouts/Loader';
import MinCategory from '../Layouts/MinCategory';
import Product from './Product';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import StarIcon from '@mui/icons-material/Star';
import { categories } from '../../utils/constants';
import MetaData from '../Layouts/MetaData';
import { getRandomProducts } from '../../utils/functions';
import { useLocation } from 'react-router-dom';

const Products = () => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();
    const params = useParams();
    const location = useLocation();

    const [price, setPrice] = useState([0, 200000]);
    const [category, setCategory] = useState(location.search ? location.search.split("=")[1] : "");
    const [ratings, setRatings] = useState(0);

    // pagination
    const [currentPage, setCurrentPage] = useState(1);

    // filter toggles
    const [categoryToggle, setCategoryToggle] = useState(true);
    const [ratingsToggle, setRatingsToggle] = useState(true);

    const { products, loading, error, productsCount, resultPerPage, filteredProductsCount } = useSelector((state) => state.products);
    const keyword = params.keyword;

    const priceHandler = (e, newPrice) => {
        setPrice(newPrice);
    }

    const clearFilters = () => {
        setPrice([0, 200000]);
        setCategory("");
        setRatings(0);
    }

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: "error" });
            dispatch(clearErrors());
        }
        dispatch(getProducts(keyword, category, price, ratings, currentPage));
    }, [dispatch, keyword, category, price, ratings, currentPage, error, enqueueSnackbar]);

    return (
        <>
            <MetaData title="All Products | Flipkart" />

            <MinCategory />
            <main className="w-full mt-14 sm:mt-0 bg-surface-muted min-h-screen">

                {/* <!-- row --> */}
                <div className="flex gap-3 mt-2 sm:mt-4 sm:mx-3 m-auto mb-7">

                    {/* <!-- sidebar column  --> */}
                    <div className="hidden sm:flex flex-col w-1/5 px-1">

                        {/* <!-- nav tiles --> */}
                        <div className="flex flex-col bg-white rounded-xl shadow-card sticky top-20">

                            {/* <!-- filters header --> */}
                            <div className="flex items-center justify-between gap-5 px-4 py-3 border-b border-surface-border">
                                <p className="text-base font-semibold font-display text-ink">Filters</p>
                                <button type="button" className="uppercase text-brand-600 text-xs cursor-pointer font-semibold tracking-wide hover:text-brand-700 transition-colors" onClick={() => clearFilters()}>clear all</button>
                            </div>

                            <div className="flex flex-col gap-1 py-3 text-sm overflow-hidden">

                                {/* price slider filter */}
                                <div className="flex flex-col gap-2 border-b border-surface-border px-4 pb-3">
                                    <span className="font-semibold text-xs uppercase tracking-wide text-ink-muted">PRICE</span>

                                    <Slider
                                        value={price}
                                        onChange={priceHandler}
                                        valueLabelDisplay="auto"
                                        getAriaLabel={() => 'Price range slider'}
                                        min={0}
                                        max={200000}
                                        sx={{ color: '#2874f0' }}
                                    />

                                    <div className="flex gap-3 items-center justify-between mb-1 min-w-full">
                                        <span className="flex-1 text-center border border-surface-border px-3 py-1.5 rounded-md text-ink-soft font-medium bg-surface-muted">₹{price[0].toLocaleString()}</span>
                                        <span className="font-medium text-ink-faint text-xs">to</span>
                                        <span className="flex-1 text-center border border-surface-border px-3 py-1.5 rounded-md text-ink-soft font-medium bg-surface-muted">₹{price[1].toLocaleString()}</span>
                                    </div>
                                </div>
                                {/* price slider filter */}

                                {/* category filter */}
                                <div className="flex flex-col border-b border-surface-border px-4">

                                    <button type="button" aria-expanded={categoryToggle} className="flex justify-between cursor-pointer py-3 items-center group" onClick={() => setCategoryToggle(!categoryToggle)}>
                                        <p className="font-semibold text-xs uppercase tracking-wide text-ink-muted group-hover:text-ink-soft transition-colors">Category</p>
                                        {categoryToggle ?
                                            <ExpandLessIcon sx={{ fontSize: "20px", color: '#6b7385' }} /> :
                                            <ExpandMoreIcon sx={{ fontSize: "20px", color: '#6b7385' }} />
                                        }
                                    </button>

                                    {categoryToggle && (
                                        <div className="flex flex-col pb-2 animate-slide-down">
                                            <FormControl>
                                                <RadioGroup
                                                    aria-labelledby="category-radio-buttons-group"
                                                    onChange={(e) => setCategory(e.target.value)}
                                                    name="category-radio-buttons"
                                                    value={category}
                                                >
                                                    {categories.map((el, i) => (
                                                        <FormControlLabel key={i} value={el} control={<Radio size="small" sx={{ color: '#9aa1b1', '&.Mui-checked': { color: '#2874f0' } }} />} label={<span className="text-sm text-ink-soft">{el}</span>} />
                                                    ))}
                                                </RadioGroup>
                                            </FormControl>
                                        </div>
                                    )}

                                </div>
                                {/* category filter */}

                                {/* ratings filter */}
                                <div className="flex flex-col px-4">

                                    <button type="button" aria-expanded={ratingsToggle} className="flex justify-between cursor-pointer py-3 items-center group" onClick={() => setRatingsToggle(!ratingsToggle)}>
                                        <p className="font-semibold text-xs uppercase tracking-wide text-ink-muted group-hover:text-ink-soft transition-colors">ratings</p>
                                        {ratingsToggle ?
                                            <ExpandLessIcon sx={{ fontSize: "20px", color: '#6b7385' }} /> :
                                            <ExpandMoreIcon sx={{ fontSize: "20px", color: '#6b7385' }} />
                                        }
                                    </button>

                                    {ratingsToggle && (
                                        <div className="flex flex-col pb-2 animate-slide-down">
                                            <FormControl>
                                                <RadioGroup
                                                    aria-labelledby="ratings-radio-buttons-group"
                                                    onChange={(e) => setRatings(e.target.value)}
                                                    value={ratings}
                                                    name="ratings-radio-buttons"
                                                >
                                                    {[4, 3, 2, 1].map((el, i) => (
                                                        <FormControlLabel value={el} key={i} control={<Radio size="small" sx={{ color: '#9aa1b1', '&.Mui-checked': { color: '#2874f0' } }} />} label={<span className="flex items-center text-sm text-ink-soft">{el}<StarIcon sx={{ fontSize: "12px", mr: 0.5, color: '#388e3c' }} /> & above</span>} />
                                                    ))}
                                                </RadioGroup>
                                            </FormControl>
                                        </div>
                                    )}

                                </div>
                                {/* ratings filter */}

                            </div>

                        </div>
                        {/* <!-- nav tiles --> */}

                    </div>
                    {/* <!-- sidebar column  --> */}

                    {/* <!-- search column --> */}
                    <div className="flex-1">

                        {!loading && products?.length === 0 && (
                            <div className="flex flex-col items-center justify-center gap-3 bg-white shadow-card rounded-xl p-6 sm:p-16 animate-fade-in">
                                <img draggable="false" className="w-1/2 h-44 object-contain" src="https://static-assets-web.flixcart.com/www/linchpin/fk-cp-zion/img/error-no-search-results_2353c5.png" alt="Search Not Found" />
                                <h1 className="text-2xl font-semibold font-display text-ink">Sorry, no results found!</h1>
                                <p className="text-lg text-center text-ink-muted">Please check the spelling or try searching for something else</p>
                            </div>
                        )}

                        {loading ? <Loader /> : (
                            <div className="flex flex-col gap-2 pb-4 justify-center items-center w-full overflow-hidden bg-white rounded-xl shadow-card animate-fade-in">

                                {products?.length > 0 && (
                                    <div className="flex items-center justify-between w-full px-4 py-3 border-b border-surface-border">
                                        <h2 className="text-base font-semibold font-display text-ink">Showing Products</h2>
                                        <span className="text-xs font-medium text-ink-muted">{filteredProductsCount} results</span>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-1 w-full place-content-start overflow-hidden p-2 pb-4 border-b border-surface-border">
                                    {products?.map((product, i) => (
                                            // Staggered entrance: cap the delay so later cards
                                            // never feel laggy. Compositor-only (transform/opacity).
                                            <div
                                                key={product._id}
                                                className="h-full animate-slide-up"
                                                style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}
                                            >
                                                <Product {...product} />
                                            </div>
                                        ))
                                    }
                                </div>
                                {filteredProductsCount > resultPerPage && (
                                    <Pagination
                                        count={Number(((filteredProductsCount + 6) / resultPerPage).toFixed())}
                                        page={currentPage}
                                        onChange={(e, val) => setCurrentPage(val)}
                                        color="primary"
                                        sx={{ py: 1 }}
                                    />
                                )}
                            </div>
                        )}
                    </div>
                    {/* <!-- search column --> */}
                </div >
                {/* <!-- row --> */}

            </main >
        </>
    );
};

export default Products;
