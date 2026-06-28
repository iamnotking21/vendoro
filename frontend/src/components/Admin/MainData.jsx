import { useCallback, useEffect, useRef } from 'react';
import Chart from 'chart.js/auto'
import { Doughnut, Line, Pie, Bar } from 'react-chartjs-2';
import { getAdminProducts } from '../../actions/productAction';
import { useSelector, useDispatch } from 'react-redux';
import { getAllOrders } from '../../actions/orderAction';
import { getAllUsers } from '../../actions/userAction';
import { categories } from '../../utils/constants';
import useAdminOrdersStream from '../../hooks/useAdminOrdersStream';
import MetaData from '../Layouts/MetaData';
import Reveal from '../Layouts/Reveal';
import CurrencyRupeeIcon from '@mui/icons-material/CurrencyRupee';
import ShoppingBagIcon from '@mui/icons-material/ShoppingBag';
import InventoryIcon from '@mui/icons-material/Inventory';
import GroupIcon from '@mui/icons-material/Group';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';

// Presentational trend pill: green/up when a metric grew vs the comparison
// period, red/down when it shrank. Renders nothing when no comparison exists.
const TrendChip = ({ delta }) => {
    if (delta === null || delta === undefined || isNaN(delta)) return null;
    const up = delta >= 0;
    return (
        <span className={`inline-flex items-center gap-0.5 text-xs font-semibold px-2 py-0.5 rounded-full ${up ? 'text-green-700 bg-green-50' : 'text-red-700 bg-red-50'}`}>
            {up ? <ArrowUpwardIcon sx={{ fontSize: 13 }} /> : <ArrowDownwardIcon sx={{ fontSize: 13 }} />}
            {Math.abs(delta)}%
        </span>
    );
};

const MainData = () => {

    const dispatch = useDispatch();

    const { products } = useSelector((state) => state.products);
    const { orders } = useSelector((state) => state.allOrders);
    const { users } = useSelector((state) => state.users);

    let outOfStock = 0;

    products?.forEach((item) => {
        if (item.stock === 0) {
            outOfStock += 1;
        }
    });

    useEffect(() => {
        dispatch(getAdminProducts());
        dispatch(getAllOrders());
        dispatch(getAllUsers());
    }, [dispatch]);

    // Live dashboard: when an order is placed, updated, or deleted, refetch the
    // authoritative order set (and products, since shipping decrements stock).
    // Debounced so a burst of events triggers a single refresh.
    const refreshTimer = useRef(null);
    const handleOrdersEvent = useCallback(() => {
        if (refreshTimer.current) return; // a refresh is already scheduled
        refreshTimer.current = setTimeout(() => {
            refreshTimer.current = null;
            dispatch(getAllOrders());
            dispatch(getAdminProducts());
        }, 800);
    }, [dispatch]);

    useEffect(() => () => clearTimeout(refreshTimer.current), []);

    useAdminOrdersStream(handleOrdersEvent);

    let totalAmount = orders?.reduce((total, order) => total + order.totalPrice, 0);

    // ---- Read-only derived metrics for the stat-card trend pills ----
    // Purely presentational aggregates (same spirit as `outOfStock` above);
    // null-guarded so they never throw if data is still loading.
    const _now = new Date();
    const _yr = _now.getFullYear();
    const _mo = _now.getMonth();
    const _prevMo = _mo === 0 ? 11 : _mo - 1;
    const _prevMoYr = _mo === 0 ? _yr - 1 : _yr;
    const _ordersArr = orders || [];
    const _usersArr = users || [];
    const _inMonth = (d, y, m) => d.getFullYear() === y && d.getMonth() === m;

    const salesThisYear = _ordersArr.filter((o) => new Date(o.createdAt).getFullYear() === _yr).reduce((t, o) => t + o.totalPrice, 0);
    const salesLastYear = _ordersArr.filter((o) => new Date(o.createdAt).getFullYear() === _yr - 1).reduce((t, o) => t + o.totalPrice, 0);
    const salesDelta = salesLastYear > 0 ? Math.round(((salesThisYear - salesLastYear) / salesLastYear) * 100) : null;

    const ordersThisMonth = _ordersArr.filter((o) => _inMonth(new Date(o.createdAt), _yr, _mo)).length;
    const ordersPrevMonth = _ordersArr.filter((o) => _inMonth(new Date(o.createdAt), _prevMoYr, _prevMo)).length;
    const ordersDelta = ordersPrevMonth > 0 ? Math.round(((ordersThisMonth - ordersPrevMonth) / ordersPrevMonth) * 100) : null;

    const newUsersThisMonth = _usersArr.filter((u) => _inMonth(new Date(u.createdAt), _yr, _mo)).length;

    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
    const date = new Date();
    const lineState = {
        labels: months,
        datasets: [
            {
                label: `Sales in ${date.getFullYear() - 2}`,
                borderColor: '#8A39E1',
                backgroundColor: '#8A39E1',
                data: months.map((m, i) => orders?.filter((od) => new Date(od.createdAt).getMonth() === i && new Date(od.createdAt).getFullYear() === date.getFullYear() - 2).reduce((total, od) => total + od.totalPrice, 0)),
            },
            {
                label: `Sales in ${date.getFullYear() - 1}`,
                borderColor: 'orange',
                backgroundColor: 'orange',
                data: months.map((m, i) => orders?.filter((od) => new Date(od.createdAt).getMonth() === i && new Date(od.createdAt).getFullYear() === date.getFullYear() - 1).reduce((total, od) => total + od.totalPrice, 0)),
            },
            {
                label: `Sales in ${date.getFullYear()}`,
                borderColor: '#4ade80',
                backgroundColor: '#4ade80',
                data: months.map((m, i) => orders?.filter((od) => new Date(od.createdAt).getMonth() === i && new Date(od.createdAt).getFullYear() === date.getFullYear()).reduce((total, od) => total + od.totalPrice, 0)),
            },
        ],
    };

    const statuses = ['Processing', 'Shipped', 'Delivered'];

    const pieState = {
        labels: statuses,
        datasets: [
            {
                backgroundColor: ['#9333ea', '#facc15', '#4ade80'],
                hoverBackgroundColor: ['#a855f7', '#fde047', '#86efac'],
                data: statuses.map((status) => orders?.filter((item) => item.orderStatus === status).length),
            },
        ],
    };

    const doughnutState = {
        labels: ['Out of Stock', 'In Stock'],
        datasets: [
            {
                backgroundColor: ['#ef4444', '#22c55e'],
                hoverBackgroundColor: ['#dc2626', '#16a34a'],
                data: [outOfStock, products.length - outOfStock],
            },
        ],
    };

    const barState = {
        labels: categories,
        datasets: [
            {
                label: "Products",
                borderColor: '#9333ea',
                backgroundColor: '#9333ea',
                hoverBackgroundColor: '#6b21a8',
                data: categories.map((cat) => products?.filter((item) => item.category === cat).length),
            },
        ],
    };

    return (
        <>
            <MetaData title="Admin Dashboard | Flipkart" />

            <div className="flex flex-col gap-1">
                <h1 className="text-2xl sm:text-3xl font-bold font-display text-ink tracking-tight">Dashboard</h1>
                <p className="text-sm text-ink-muted">Welcome back — here's what's happening across your store.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-5">
                {/* Total Sales */}
                <div className="relative card-lift bg-surface border border-surface-border rounded-2xl shadow-soft p-5 pl-6 flex flex-col gap-4 overflow-hidden animate-slide-up" style={{ animationDelay: '0ms' }}>
                    <span aria-hidden="true" className="absolute left-0 top-0 h-full w-1.5 bg-brand-400" />
                    <div className="flex items-start justify-between gap-2">
                        <span className="flex items-center justify-center w-11 h-11 rounded-xl bg-brand-50 text-brand-600 shrink-0">
                            <CurrencyRupeeIcon />
                        </span>
                        <TrendChip delta={salesDelta} />
                    </div>
                    <div className="flex flex-col gap-0.5">
                        <span className="text-ink-muted text-sm font-medium">Total Sales</span>
                        <span className="text-xl sm:text-2xl font-bold font-display text-ink tracking-tight leading-tight">₹{totalAmount?.toLocaleString()}</span>
                        <span className="text-xs text-ink-faint mt-0.5">All-time revenue</span>
                    </div>
                </div>
                {/* Total Orders */}
                <div className="relative card-lift bg-surface border border-surface-border rounded-2xl shadow-soft p-5 pl-6 flex flex-col gap-4 overflow-hidden animate-slide-up" style={{ animationDelay: '70ms' }}>
                    <span aria-hidden="true" className="absolute left-0 top-0 h-full w-1.5 bg-indigo-400" />
                    <div className="flex items-start justify-between gap-2">
                        <span className="flex items-center justify-center w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 shrink-0">
                            <ShoppingBagIcon />
                        </span>
                        <TrendChip delta={ordersDelta} />
                    </div>
                    <div className="flex flex-col gap-0.5">
                        <span className="text-ink-muted text-sm font-medium">Total Orders</span>
                        <span className="text-xl sm:text-2xl font-bold font-display text-ink tracking-tight leading-tight">{orders?.length}</span>
                        <span className="text-xs text-ink-faint mt-0.5">{ordersThisMonth} this month</span>
                    </div>
                </div>
                {/* Total Products */}
                <div className="relative card-lift bg-surface border border-surface-border rounded-2xl shadow-soft p-5 pl-6 flex flex-col gap-4 overflow-hidden animate-slide-up" style={{ animationDelay: '140ms' }}>
                    <span aria-hidden="true" className="absolute left-0 top-0 h-full w-1.5 bg-purple-400" />
                    <div className="flex items-start justify-between gap-2">
                        <span className="flex items-center justify-center w-11 h-11 rounded-xl bg-purple-50 text-purple-600 shrink-0">
                            <InventoryIcon />
                        </span>
                        {outOfStock > 0
                            ? <span className="inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-full text-yellow-800 bg-yellow-100">{outOfStock} low</span>
                            : <span className="inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-full text-green-700 bg-green-50">All stocked</span>}
                    </div>
                    <div className="flex flex-col gap-0.5">
                        <span className="text-ink-muted text-sm font-medium">Total Products</span>
                        <span className="text-xl sm:text-2xl font-bold font-display text-ink tracking-tight leading-tight">{products?.length}</span>
                        <span className="text-xs text-ink-faint mt-0.5">{outOfStock} out of stock</span>
                    </div>
                </div>
                {/* Total Users */}
                <div className="relative card-lift bg-surface border border-surface-border rounded-2xl shadow-soft p-5 pl-6 flex flex-col gap-4 overflow-hidden animate-slide-up" style={{ animationDelay: '210ms' }}>
                    <span aria-hidden="true" className="absolute left-0 top-0 h-full w-1.5 bg-pink-400" />
                    <div className="flex items-start justify-between gap-2">
                        <span className="flex items-center justify-center w-11 h-11 rounded-xl bg-pink-50 text-pink-600 shrink-0">
                            <GroupIcon />
                        </span>
                        {newUsersThisMonth > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-xs font-semibold px-2 py-0.5 rounded-full text-green-700 bg-green-50">
                                <ArrowUpwardIcon sx={{ fontSize: 13 }} />{newUsersThisMonth} new
                            </span>
                        )}
                    </div>
                    <div className="flex flex-col gap-0.5">
                        <span className="text-ink-muted text-sm font-medium">Total Users</span>
                        <span className="text-xl sm:text-2xl font-bold font-display text-ink tracking-tight leading-tight">{users?.length}</span>
                        <span className="text-xs text-ink-faint mt-0.5">Registered customers</span>
                    </div>
                </div>
            </div>

            <Reveal as="div" className="flex flex-col lg:flex-row justify-between gap-4 lg:gap-6 min-w-full">
                <div className="bg-surface border border-surface-border rounded-2xl h-auto w-full min-w-0 shadow-soft p-4 sm:p-5">
                    <div className="flex flex-col mb-4 pb-3 border-b border-surface-subtle">
                        <h3 className="text-sm font-semibold text-ink tracking-wide">Sales Overview</h3>
                        <span className="text-xs text-ink-muted">Monthly revenue across recent years</span>
                    </div>
                    <Line data={lineState} />
                </div>

                <div className="bg-surface border border-surface-border rounded-2xl shadow-soft p-4 sm:p-5 w-full lg:w-80 shrink-0 flex flex-col">
                    <div className="flex flex-col mb-4 pb-3 border-b border-surface-subtle">
                        <h3 className="text-sm font-semibold text-ink tracking-wide">Order Status</h3>
                        <span className="text-xs text-ink-muted">Distribution by stage</span>
                    </div>
                    <div className="flex-1 flex items-center justify-center min-h-0">
                        <Pie data={pieState} />
                    </div>
                </div>
            </Reveal>

            <Reveal as="div" className="flex flex-col lg:flex-row justify-between gap-4 lg:gap-6 min-w-full mb-6">
                <div className="bg-surface border border-surface-border rounded-2xl h-auto w-full min-w-0 shadow-soft p-4 sm:p-5">
                    <div className="flex flex-col mb-4 pb-3 border-b border-surface-subtle">
                        <h3 className="text-sm font-semibold text-ink tracking-wide">Products by Category</h3>
                        <span className="text-xs text-ink-muted">Catalogue spread across categories</span>
                    </div>
                    <Bar data={barState} />
                </div>

                <div className="bg-surface border border-surface-border rounded-2xl shadow-soft p-4 sm:p-5 w-full lg:w-80 shrink-0 flex flex-col">
                    <div className="flex flex-col mb-4 pb-3 border-b border-surface-subtle">
                        <h3 className="text-sm font-semibold text-ink tracking-wide">Stock Status</h3>
                        <span className="text-xs text-ink-muted">In-stock vs out-of-stock</span>
                    </div>
                    <div className="flex-1 flex items-center justify-center min-h-0">
                        <Doughnut data={doughnutState} />
                    </div>
                </div>
            </Reveal>
        </>
    );
};

export default MainData;
