import { useEffect, useState } from 'react';
import { DataGrid } from '@mui/x-data-grid';
import { useDispatch, useSelector } from 'react-redux';
import { useSnackbar } from 'notistack';
import { clearErrors, deleteReview, getAllReviews } from '../../actions/productAction';
import Rating from '@mui/material/Rating';
import Actions from './Actions';
import { DELETE_REVIEW_RESET } from '../../constants/productConstants';
import MetaData from '../Layouts/MetaData';
import BackdropLoader from '../Layouts/BackdropLoader';

const ReviewsTable = () => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();
    const [productId, setProductId] = useState("");

    const { reviews, error } = useSelector((state) => state.reviews);
    const { loading, isDeleted, error: deleteError } = useSelector((state) => state.review);

    useEffect(() => {
        if (productId.length === 24) {
            dispatch(getAllReviews(productId));
        }
        if (error) {
            enqueueSnackbar(error, { variant: "error" });
            dispatch(clearErrors());
        }
        if (deleteError) {
            enqueueSnackbar(deleteError, { variant: "error" });
            dispatch(clearErrors());
        }
        if (isDeleted) {
            enqueueSnackbar("Review Deleted Successfully", { variant: "success" });
            dispatch({ type: DELETE_REVIEW_RESET });
        }
    }, [dispatch, error, deleteError, isDeleted, productId, enqueueSnackbar]);

    const deleteReviewHandler = (id) => {
        dispatch(deleteReview(id, productId));
    }

    const columns = [
        {
            field: "id",
            headerName: "Review ID",
            minWidth: 200,
            flex: 0.5,
        },
        {
            field: "user",
            headerName: "User",
            minWidth: 150,
            flex: 0.5,
        },
        {
            field: "rating",
            headerName: "Rating",
            type: "number",
            minWidth: 200,
            flex: 0.3,
            align: "left",
            headerAlign: "left",
            renderCell: (params) => {
                return <Rating readOnly value={params.row.rating} size="small" precision={0.5} />
            }
        },
        {
            field: "comment",
            headerName: "Comment",
            minWidth: 200,
            flex: 0.5,
        },
        {
            field: "actions",
            headerName: "Actions",
            minWidth: 150,
            flex: 0.3,
            type: "number",
            sortable: false,
            renderCell: (params) => {
                return (
                    <Actions editRoute={"review"} deleteHandler={deleteReviewHandler} id={params.row.id} />
                );
            },
        },
    ];

    const rows = [];

    reviews && reviews.forEach((rev) => {
        rows.push({
            id: rev._id,
            rating: rev.rating,
            comment: rev.comment,
            user: rev.name,
        });
    });

    return (
        <>
            <MetaData title="Admin Reviews | Flipkart" />

            {loading && <BackdropLoader />}
            <div className="flex justify-between items-center gap-3 sm:gap-12">
                <h1 className="text-xl sm:text-2xl font-bold font-display text-ink tracking-tight shrink-0">Reviews</h1>
                <input type="text" placeholder="Search by Product ID" value={productId} onChange={(e) => setProductId(e.target.value)} className="outline-none border border-surface-border rounded-xl p-2.5 w-full bg-surface text-ink shadow-card focus:border-brand-400 focus:ring-2 focus:ring-brand-100 transition" />
            </div>
            <div className="bg-surface border border-surface-border rounded-2xl shadow-soft w-full overflow-hidden" style={{ height: 450 }}>

                <DataGrid
                    rows={rows}
                    columns={columns}
                    pageSize={10}
                    disableSelectIconOnClick
                    sx={{
                        border: 0,
                        boxShadow: 0,
                        '& .MuiDataGrid-columnHeaders': { backgroundColor: '#f6f7f9', borderBottom: '1px solid #e6e9ef' },
                        '& .MuiDataGrid-columnHeaderTitle': { fontWeight: 600, fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.04em', color: '#3c4658' },
                        '& .MuiDataGrid-cell': { borderBottom: '1px solid #eef1f6', color: '#1c2331' },
                        '& .MuiDataGrid-row:hover': { backgroundColor: '#eef5ff' },
                        '& .MuiDataGrid-footerContainer': { borderTop: '1px solid #e6e9ef' },
                        '& .MuiDataGrid-virtualScroller': { backgroundColor: '#ffffff' },
                        '& .MuiDataGrid-columnSeparator': { display: 'none' },
                    }}
                />
            </div>
        </>
    );
};

export default ReviewsTable;