import { useEffect, useState } from 'react';
import { DataGrid } from '@mui/x-data-grid';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useSnackbar } from 'notistack';
import VisibilityIcon from '@mui/icons-material/Visibility';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import { getAllTickets, clearAdminSupportErrors } from '../../actions/supportAction';
import MetaData from '../Layouts/MetaData';
import BackdropLoader from '../Layouts/BackdropLoader';

// Status → chip classes (mirrors CustomerCare's palette).
const statusClass = {
    open: 'text-brand-700 bg-brand-50 border border-brand-200',
    in_progress: 'text-amber-700 bg-amber-50 border border-amber-200',
    resolved: 'text-primary-green bg-green-50 border border-green-200',
    closed: 'text-ink-muted bg-surface-muted border border-surface-border',
};

const formatDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const SupportTickets = () => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();
    const [statusFilter, setStatusFilter] = useState('');

    const { tickets, loading, error } = useSelector((state) => state.adminSupport);

    useEffect(() => {
        dispatch(getAllTickets(statusFilter));
    }, [dispatch, statusFilter]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearAdminSupportErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const columns = [
        {
            field: 'subject',
            headerName: 'Subject',
            minWidth: 220,
            flex: 1,
            renderCell: (params) => (
                <Link to={`/admin/support/${params.row.id}`} className="text-brand-600 font-medium hover:underline truncate">
                    {params.row.subject}
                </Link>
            ),
        },
        {
            field: 'user',
            headerName: 'Raised By',
            minWidth: 180,
            flex: 0.7,
        },
        {
            field: 'category',
            headerName: 'Category',
            minWidth: 110,
            flex: 0.4,
        },
        {
            field: 'status',
            headerName: 'Status',
            minWidth: 130,
            flex: 0.5,
            renderCell: (params) => (
                <span className={`text-[10px] font-semibold tracking-wide rounded px-2 py-0.5 uppercase ${statusClass[params.row.status] || statusClass.open}`}>
                    {params.row.status}
                </span>
            ),
        },
        {
            field: 'messageCount',
            headerName: 'Msgs',
            type: 'number',
            minWidth: 80,
            flex: 0.3,
        },
        {
            field: 'updatedAt',
            headerName: 'Last Activity',
            minWidth: 140,
            flex: 0.5,
        },
        {
            field: 'actions',
            headerName: 'View',
            minWidth: 90,
            flex: 0.3,
            sortable: false,
            type: 'number',
            renderCell: (params) => (
                <Link to={`/admin/support/${params.row.id}`} aria-label="View ticket" className="text-brand-600 hover:text-brand-800 transition-colors">
                    <VisibilityIcon />
                </Link>
            ),
        },
    ];

    const rows = [];
    (tickets || []).forEach((t) => {
        rows.push({
            id: t.id,
            subject: t.subject,
            user: t.user?.name || t.user?.email || '—',
            category: t.category,
            status: t.status,
            messageCount: t.messageCount,
            updatedAt: formatDate(t.updatedAt),
        });
    });

    return (
        <>
            <MetaData title="Admin Support | Flipkart" />

            {loading && <BackdropLoader />}
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                <h1 className="text-xl sm:text-2xl font-bold font-display text-ink tracking-tight shrink-0">Support Tickets</h1>
                <FormControl size="small" sx={{ minWidth: 180 }}>
                    <InputLabel id="ticket-status-filter">Filter by status</InputLabel>
                    <Select
                        labelId="ticket-status-filter"
                        value={statusFilter}
                        label="Filter by status"
                        onChange={(e) => setStatusFilter(e.target.value)}
                    >
                        <MenuItem value="">All</MenuItem>
                        <MenuItem value="open">Open</MenuItem>
                        <MenuItem value="in_progress">In Progress</MenuItem>
                        <MenuItem value="resolved">Resolved</MenuItem>
                        <MenuItem value="closed">Closed</MenuItem>
                    </Select>
                </FormControl>
            </div>

            <div className="bg-surface border border-surface-border rounded-2xl shadow-soft w-full overflow-hidden" style={{ height: 470 }}>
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

export default SupportTickets;
