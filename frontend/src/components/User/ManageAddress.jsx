import { useEffect, useState, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import AddLocationAltOutlinedIcon from '@mui/icons-material/AddLocationAltOutlined';
import Sidebar from './Sidebar';
import Loader from '../Layouts/Loader';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';
import {
    getAddresses,
    addAddress,
    updateAddress,
    deleteAddress,
    setDefaultAddress,
    clearAddressErrors,
} from '../../actions/addressAction';
import states from '../../utils/states';

const emptyForm = { address: '', city: '', state: '', pincode: '', phoneNo: '' };

const ManageAddress = () => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);
    const { addresses, loading, error } = useSelector((state) => state.address);

    // null = form hidden, "new" = add form, <id> = editing that address
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (isAuthenticated === false) {
            navigate('/login');
            return;
        }
        dispatch(getAddresses());
    }, [dispatch, isAuthenticated, navigate]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearAddressErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const openAdd = () => {
        setForm(emptyForm);
        setEditing('new');
    };

    const openEdit = (a) => {
        setForm({
            address: a.address,
            city: a.city,
            state: a.state,
            pincode: String(a.pincode),
            phoneNo: String(a.phoneNo),
        });
        setEditing(a.id);
    };

    const closeForm = useCallback(() => {
        setEditing(null);
        setForm(emptyForm);
    }, []);

    const submit = async (e) => {
        e.preventDefault();

        if (!/^\d{6}$/.test(String(form.pincode))) {
            enqueueSnackbar('Pincode must be 6 digits', { variant: 'error' });
            return;
        }
        if (!/^\d{10}$/.test(String(form.phoneNo))) {
            enqueueSnackbar('Phone number must be 10 digits', { variant: 'error' });
            return;
        }

        const payload = { ...form, country: 'India' };

        setSaving(true);
        try {
            if (editing === 'new') {
                await dispatch(addAddress(payload));
                enqueueSnackbar('Address added', { variant: 'success' });
            } else {
                await dispatch(updateAddress(editing, payload));
                enqueueSnackbar('Address updated', { variant: 'success' });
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
            await dispatch(deleteAddress(id));
            enqueueSnackbar('Address removed', { variant: 'success' });
            if (editing === id) closeForm();
        } catch (err) { /* handled via error effect */ }
    };

    const handleSetDefault = async (id) => {
        try {
            await dispatch(setDefaultAddress(id));
            enqueueSnackbar('Default address updated', { variant: 'success' });
        } catch (err) { /* handled via error effect */ }
    };

    const list = addresses || [];

    return (
        <>
            <MetaData title="Manage Addresses" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">

                {/* <!-- row --> */}
                <div className="flex gap-3.5 sm:w-11/12 sm:mt-4 m-auto mb-7">

                    <Sidebar activeTab={"addresses"} />

                    {/* <!-- addresses column --> */}
                    <div className="flex-1 overflow-hidden shadow-card bg-white rounded-xl animate-fade-in">

                        <div className="flex flex-col gap-4 m-4 sm:mx-8 sm:my-6">

                            {/* <!-- header --> */}
                            <div className="flex items-center justify-between">
                                <span className="font-display font-semibold text-lg text-ink">Manage Addresses</span>
                                {editing === null && (
                                    <button
                                        type="button"
                                        onClick={openAdd}
                                        className="flex items-center gap-2 text-sm text-brand-600 hover:text-brand-700 font-medium"
                                    >
                                        <AddLocationAltOutlinedIcon fontSize="small" /> Add a new address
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
                                        {editing === 'new' ? 'Add a new address' : 'Edit address'}
                                    </span>

                                    <TextField
                                        value={form.address}
                                        onChange={setField('address')}
                                        fullWidth
                                        size="small"
                                        label="Address"
                                        variant="outlined"
                                        required
                                    />

                                    <div className="flex flex-col sm:flex-row gap-3">
                                        <TextField
                                            value={form.pincode}
                                            onChange={setField('pincode')}
                                            type="number"
                                            size="small"
                                            label="Pincode"
                                            fullWidth
                                            variant="outlined"
                                            required
                                        />
                                        <TextField
                                            value={form.phoneNo}
                                            onChange={setField('phoneNo')}
                                            type="number"
                                            size="small"
                                            label="Phone No"
                                            fullWidth
                                            variant="outlined"
                                            required
                                        />
                                    </div>

                                    <div className="flex flex-col sm:flex-row gap-3">
                                        <TextField
                                            value={form.city}
                                            onChange={setField('city')}
                                            size="small"
                                            label="City"
                                            fullWidth
                                            variant="outlined"
                                            required
                                        />
                                        <FormControl fullWidth size="small">
                                            <InputLabel id="state-select">State</InputLabel>
                                            <Select
                                                labelId="state-select"
                                                value={form.state}
                                                label="State"
                                                onChange={setField('state')}
                                                required
                                            >
                                                {states.map((item) => (
                                                    <MenuItem key={item.code} value={item.code}>{item.name}</MenuItem>
                                                ))}
                                            </Select>
                                        </FormControl>
                                    </div>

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

                            {/* <!-- address list --> */}
                            {loading && list.length === 0 ? (
                                <Loader />
                            ) : list.length === 0 && editing === null ? (
                                <div className="flex flex-col items-center gap-2 py-16 text-center">
                                    <AddLocationAltOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                                    <p className="text-ink-soft font-medium">No saved addresses yet</p>
                                    <p className="text-sm text-ink-muted">Add an address to check out faster next time.</p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {list.map((a) => (
                                        <div
                                            key={a.id}
                                            className="flex flex-col gap-2 border border-surface-border rounded-md p-4 hover:border-brand-300 transition-colors"
                                        >
                                            <div className="flex items-center gap-3">
                                                <span className="font-medium text-ink">{a.address}</span>
                                                {a.isDefault && (
                                                    <span className="text-[10px] font-semibold tracking-wide text-brand-700 bg-brand-50 border border-brand-200 rounded px-2 py-0.5 uppercase">Default</span>
                                                )}
                                            </div>
                                            <span className="text-sm text-ink-soft">
                                                {a.city}, {a.state} - {a.pincode}
                                            </span>
                                            <span className="text-sm text-ink-muted">Phone: {a.phoneNo}</span>

                                            <div className="flex items-center gap-4 mt-1 text-sm">
                                                {!a.isDefault && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSetDefault(a.id)}
                                                        className="text-brand-600 hover:text-brand-700 font-medium"
                                                    >
                                                        Set as default
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => openEdit(a)}
                                                    className="text-brand-600 hover:text-brand-700 font-medium"
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(a.id)}
                                                    className="text-red-500 hover:text-red-600 font-medium"
                                                >
                                                    Delete
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {/* <!-- address list --> */}

                        </div>
                    </div>
                    {/* <!-- addresses column --> */}
                </div>
            </main>
        </>
    );
};

export default ManageAddress;
