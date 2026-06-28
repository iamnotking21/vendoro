import { useEffect, useState, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import TextField from '@mui/material/TextField';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import Sidebar from './Sidebar';
import Loader from '../Layouts/Loader';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';
import {
    getUpis,
    addUpi,
    updateUpi,
    deleteUpi,
    setDefaultUpi,
    clearUpiErrors,
} from '../../actions/upiAction';

// handle@psp — kept loose on the client; the server runs the authoritative check.
const VPA_RE = /^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/;
const emptyForm = { vpa: '' };

const SavedUpi = () => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);
    const { upis, loading, error } = useSelector((state) => state.savedUpi);

    // null = form hidden, "new" = add form, <id> = editing that UPI
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (isAuthenticated === false) {
            navigate('/login');
            return;
        }
        dispatch(getUpis());
    }, [dispatch, isAuthenticated, navigate]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearUpiErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const openAdd = () => {
        setForm(emptyForm);
        setEditing('new');
    };

    const openEdit = (u) => {
        setForm({ vpa: u.vpa });
        setEditing(u.id);
    };

    const closeForm = useCallback(() => {
        setEditing(null);
        setForm(emptyForm);
    }, []);

    const submit = async (e) => {
        e.preventDefault();

        const vpa = form.vpa.trim();
        if (!VPA_RE.test(vpa)) {
            enqueueSnackbar('Please provide a valid UPI ID (e.g. name@bank)', { variant: 'error' });
            return;
        }

        setSaving(true);
        try {
            if (editing === 'new') {
                await dispatch(addUpi({ vpa }));
                enqueueSnackbar('UPI ID added', { variant: 'success' });
            } else {
                await dispatch(updateUpi(editing, { vpa }));
                enqueueSnackbar('UPI ID updated', { variant: 'success' });
            }
            closeForm();
        } catch (err) {
            // error surfaced via the `error` effect above
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        try {
            await dispatch(deleteUpi(id));
            enqueueSnackbar('UPI ID removed', { variant: 'success' });
            if (editing === id) closeForm();
        } catch (err) { /* handled via error effect */ }
    };

    const handleSetDefault = async (id) => {
        try {
            await dispatch(setDefaultUpi(id));
            enqueueSnackbar('Default UPI ID updated', { variant: 'success' });
        } catch (err) { /* handled via error effect */ }
    };

    const list = upis || [];

    return (
        <>
            <MetaData title="Saved UPI" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">

                {/* <!-- row --> */}
                <div className="flex gap-3.5 sm:w-11/12 sm:mt-4 m-auto mb-7">

                    <Sidebar activeTab={"upi"} />

                    {/* <!-- upi column --> */}
                    <div className="flex-1 overflow-hidden shadow-card bg-white rounded-xl animate-fade-in">

                        <div className="flex flex-col gap-4 m-4 sm:mx-8 sm:my-6">

                            {/* <!-- header --> */}
                            <div className="flex items-center justify-between">
                                <span className="font-display font-semibold text-lg text-ink">Saved UPI</span>
                                {editing === null && (
                                    <button
                                        type="button"
                                        onClick={openAdd}
                                        className="flex items-center gap-2 text-sm text-brand-600 hover:text-brand-700 font-medium"
                                    >
                                        <AccountBalanceWalletOutlinedIcon fontSize="small" /> Add a new UPI ID
                                    </button>
                                )}
                            </div>
                            {/* <!-- header --> */}

                            {/* <!-- add / edit form --> */}
                            {editing !== null && (
                                <form
                                    onSubmit={submit}
                                    autoComplete="off"
                                    className="flex flex-col gap-3 border border-surface-border rounded-md p-4 bg-surface-muted"
                                >
                                    <span className="text-sm font-medium text-brand-700 uppercase">
                                        {editing === 'new' ? 'Add a new UPI ID' : 'Edit UPI ID'}
                                    </span>

                                    <TextField
                                        value={form.vpa}
                                        onChange={setField('vpa')}
                                        fullWidth
                                        size="small"
                                        label="UPI ID"
                                        placeholder="name@bank"
                                        variant="outlined"
                                        required
                                    />

                                    <div className="flex items-center gap-3 mt-1">
                                        <button
                                            type="submit"
                                            disabled={saving}
                                            className="bg-accent-gradient px-8 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase outline-none transition-shadow disabled:opacity-60"
                                        >
                                            {saving ? 'Saving...' : 'Save'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={closeForm}
                                            className="px-6 py-2.5 text-sm font-medium text-ink-soft hover:text-brand-600"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                </form>
                            )}
                            {/* <!-- add / edit form --> */}

                            {/* <!-- upi list --> */}
                            {loading && list.length === 0 ? (
                                <Loader />
                            ) : list.length === 0 && editing === null ? (
                                <div className="flex flex-col items-center gap-2 py-16 text-center">
                                    <AccountBalanceWalletOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                                    <p className="text-ink-soft font-medium">No saved UPI IDs yet</p>
                                    <p className="text-sm text-ink-muted">Add a UPI ID to pay faster at checkout.</p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {list.map((u) => (
                                        <div
                                            key={u.id}
                                            className="flex flex-col gap-2 border border-surface-border rounded-md p-4 hover:border-brand-300 transition-colors"
                                        >
                                            <div className="flex items-center gap-3">
                                                <span className="font-medium text-ink">{u.vpa}</span>
                                                {u.isDefault && (
                                                    <span className="text-[10px] font-semibold tracking-wide text-brand-700 bg-brand-50 border border-brand-200 rounded px-2 py-0.5 uppercase">Default</span>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-4 mt-1 text-sm">
                                                {!u.isDefault && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSetDefault(u.id)}
                                                        className="text-brand-600 hover:text-brand-700 font-medium"
                                                    >
                                                        Set as default
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => openEdit(u)}
                                                    className="text-brand-600 hover:text-brand-700 font-medium"
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(u.id)}
                                                    className="text-red-500 hover:text-red-600 font-medium"
                                                >
                                                    Delete
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {/* <!-- upi list --> */}

                        </div>
                    </div>
                    {/* <!-- upi column --> */}
                </div>
            </main>
        </>
    );
};

export default SavedUpi;
