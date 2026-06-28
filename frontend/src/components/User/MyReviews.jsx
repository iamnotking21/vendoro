import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import Rating from '@mui/material/Rating';
import RateReviewOutlinedIcon from '@mui/icons-material/RateReviewOutlined';
import Sidebar from './Sidebar';
import Loader from '../Layouts/Loader';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';
import { getMyReviews, clearMyReviewsErrors } from '../../actions/myReviewsAction';

const MyReviews = () => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);
    const { reviews, loading, error } = useSelector((state) => state.myReviews);

    useEffect(() => {
        if (isAuthenticated === false) {
            navigate('/login');
            return;
        }
        dispatch(getMyReviews());
    }, [dispatch, isAuthenticated, navigate]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearMyReviewsErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const list = reviews || [];

    return (
        <>
            <MetaData title="My Reviews & Ratings" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">

                {/* <!-- row --> */}
                <div className="flex gap-3.5 sm:w-11/12 sm:mt-4 m-auto mb-7">

                    <Sidebar activeTab={"reviews"} />

                    {/* <!-- reviews column --> */}
                    <div className="flex-1 overflow-hidden shadow-card bg-white rounded-xl animate-fade-in">

                        <div className="flex flex-col gap-4 m-4 sm:mx-8 sm:my-6">

                            {/* <!-- header --> */}
                            <div className="flex items-center justify-between">
                                <span className="font-display font-semibold text-lg text-ink">My Reviews &amp; Ratings</span>
                            </div>
                            {/* <!-- header --> */}

                            {/* <!-- review list --> */}
                            {loading && list.length === 0 ? (
                                <Loader />
                            ) : list.length === 0 ? (
                                <div className="flex flex-col items-center gap-2 py-16 text-center">
                                    <RateReviewOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                                    <p className="text-ink-soft font-medium">No reviews yet</p>
                                    <p className="text-sm text-ink-muted">Reviews you write on your purchases will show up here.</p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {list.map((r) => (
                                        <div
                                            key={r.reviewId}
                                            className="flex gap-4 border border-surface-border rounded-md p-4 hover:border-brand-300 transition-colors"
                                        >
                                            {/* <!-- thumbnail --> */}
                                            <Link
                                                to={`/product/${r.productId}`}
                                                className="shrink-0 w-16 h-16 border border-surface-border rounded-md overflow-hidden bg-surface-muted flex items-center justify-center"
                                            >
                                                {r.productImage ? (
                                                    <img
                                                        draggable="false"
                                                        className="w-full h-full object-contain"
                                                        src={r.productImage}
                                                        alt={r.productName}
                                                    />
                                                ) : (
                                                    <RateReviewOutlinedIcon className="text-brand-300" />
                                                )}
                                            </Link>
                                            {/* <!-- thumbnail --> */}

                                            <div className="flex flex-col gap-1.5 min-w-0">
                                                <Link
                                                    to={`/product/${r.productId}`}
                                                    className="font-medium text-ink hover:text-brand-600 line-clamp-1"
                                                >
                                                    {r.productName}
                                                </Link>
                                                <Rating
                                                    value={Number(r.rating) || 0}
                                                    precision={0.5}
                                                    size="small"
                                                    readOnly
                                                />
                                                {r.comment && (
                                                    <p className="text-sm text-ink-soft">{r.comment}</p>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {/* <!-- review list --> */}

                        </div>
                    </div>
                    {/* <!-- reviews column --> */}
                </div>
            </main>
        </>
    );
};

export default MyReviews;
