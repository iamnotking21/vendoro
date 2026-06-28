import { useEffect, useState, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import TextField from '@mui/material/TextField';
import CreditCardOutlinedIcon from '@mui/icons-material/CreditCardOutlined';
import Sidebar from './Sidebar';
import Loader from '../Layouts/Loader';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';
import {
    getCards,
    addCard,
    deleteCard,
    setDefaultCard,
    clearCardErrors,
} from '../../actions/cardAction';

const emptyForm = { number: '', holderName: '', expiryMonth: '', expiryYear: '', cvv: '' };

// Brand is derived locally from the IIN (issuer prefix) so the server only ever
// receives the brand string, never the PAN it was derived from.
const deriveBrand = (digits) => {
    if (/^4/.test(digits)) return 'visa';
    if (/^(5[1-5]|2[2-7])/.test(digits)) return 'mastercard';
    if (/^3[47]/.test(digits)) return 'amex';
    if (/^6/.test(digits)) return 'rupay';
    return '';
};

const pad2 = (n) => String(n).padStart(2, '0');

const SavedCards = () => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);
    const { cards, loading, error } = useSelector((state) => state.savedCards);

    // null = form hidden, "new" = add form. Cards have no edit (delete + re-add).
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (isAuthenticated === false) {
            navigate('/login');
            return;
        }
        dispatch(getCards());
    }, [dispatch, isAuthenticated, navigate]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearCardErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const openAdd = () => {
        setForm(emptyForm);
        setEditing('new');
    };

    const closeForm = useCallback(() => {
        setEditing(null);
        setForm(emptyForm);
    }, []);

    const submit = async (e) => {
        e.preventDefault();

        const digits = form.number.replace(/\D/g, '');
        const month = Number(form.expiryMonth);
        const year = Number(form.expiryYear);
        const holderName = form.holderName.trim();
        const now = new Date();

        if (!/^\d{12,19}$/.test(digits)) {
            enqueueSnackbar('Please enter a valid card number', { variant: 'error' });
            return;
        }
        const brand = deriveBrand(digits);
        if (!brand) {
            enqueueSnackbar('Unsupported card network', { variant: 'error' });
            return;
        }
        if (!holderName) {
            enqueueSnackbar('Please enter the cardholder name', { variant: 'error' });
            return;
        }
        if (!(Number.isInteger(month) && month >= 1 && month <= 12)) {
            enqueueSnackbar('Expiry month must be between 1 and 12', { variant: 'error' });
            return;
        }
        if (!/^\d{4}$/.test(String(form.expiryYear))) {
            enqueueSnackbar('Expiry year must be 4 digits (e.g. 2028)', { variant: 'error' });
            return;
        }
        if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) {
            enqueueSnackbar('This card has already expired', { variant: 'error' });
            return;
        }
        if (!/^\d{3,4}$/.test(form.cvv)) {
            enqueueSnackbar('Please enter a valid CVV', { variant: 'error' });
            return;
        }

        // ---------------------------------------------------------------------
        // SECURITY-CRITICAL: the full card number (PAN) and the CVV must NEVER
        // reach the server. We derive the only non-sensitive display tokens the
        // backend stores — last4 + brand — entirely here in the browser and POST
        // ONLY { last4, brand, expiryMonth, expiryYear, holderName }. The PAN/CVV
        // are not in the request body, query, or any header. The backend hard-
        // rejects a body that even mentions number/cardNumber/cvv/pan, so a leak
        // would fail loudly rather than silently persist.
        // ---------------------------------------------------------------------
        const last4 = digits.slice(-4);
        const payload = { last4, brand, expiryMonth: month, expiryYear: year, holderName };

        // Wipe the PAN + CVV from component state immediately after deriving,
        // so they live no longer than the synchronous derivation above.
        setForm((f) => ({ ...f, number: '', cvv: '' }));

        setSaving(true);
        try {
            await dispatch(addCard(payload));
            enqueueSnackbar('Card saved', { variant: 'success' });
            closeForm();
        } catch (err) {
            // error surfaced via the `error` effect above
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        try {
            await dispatch(deleteCard(id));
            enqueueSnackbar('Card removed', { variant: 'success' });
        } catch (err) { /* handled via error effect */ }
    };

    const handleSetDefault = async (id) => {
        try {
            await dispatch(setDefaultCard(id));
            enqueueSnackbar('Default card updated', { variant: 'success' });
        } catch (err) { /* handled via error effect */ }
    };

    const list = cards || [];

    return (
        <>
            <MetaData title="Saved Cards" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">

                {/* <!-- row --> */}
                <div className="flex gap-3.5 sm:w-11/12 sm:mt-4 m-auto mb-7">

                    <Sidebar activeTab={"cards"} />

                    {/* <!-- cards column --> */}
                    <div className="flex-1 overflow-hidden shadow-card bg-white rounded-xl animate-fade-in">

                        <div className="flex flex-col gap-4 m-4 sm:mx-8 sm:my-6">

                            {/* <!-- header --> */}
                            <div className="flex items-center justify-between">
                                <span className="font-display font-semibold text-lg text-ink">Saved Cards</span>
                                {editing === null && (
                                    <button
                                        type="button"
                                        onClick={openAdd}
                                        className="flex items-center gap-2 text-sm text-brand-600 hover:text-brand-700 font-medium"
                                    >
                                        <CreditCardOutlinedIcon fontSize="small" /> Add a new card
                                    </button>
                                )}
                            </div>
                            {/* <!-- header --> */}

                            {/* <!-- add form --> */}
                            {editing !== null && (
                                <form
                                    onSubmit={submit}
                                    autoComplete="off"
                                    className="flex flex-col gap-3 border border-surface-border rounded-md p-4 bg-surface-muted"
                                >
                                    <span className="text-sm font-medium text-brand-700 uppercase">Add a new card</span>

                                    <TextField
                                        value={form.number}
                                        onChange={setField('number')}
                                        fullWidth
                                        size="small"
                                        label="Card Number"
                                        placeholder="1234 5678 9012 3456"
                                        variant="outlined"
                                        inputProps={{ inputMode: 'numeric', autoComplete: 'off' }}
                                        required
                                    />

                                    <TextField
                                        value={form.holderName}
                                        onChange={setField('holderName')}
                                        fullWidth
                                        size="small"
                                        label="Cardholder Name"
                                        variant="outlined"
                                        required
                                    />

                                    <div className="flex flex-col sm:flex-row gap-3">
                                        <TextField
                                            value={form.expiryMonth}
                                            onChange={setField('expiryMonth')}
                                            type="number"
                                            size="small"
                                            label="Expiry Month (MM)"
                                            fullWidth
                                            variant="outlined"
                                            required
                                        />
                                        <TextField
                                            value={form.expiryYear}
                                            onChange={setField('expiryYear')}
                                            type="number"
                                            size="small"
                                            label="Expiry Year (YYYY)"
                                            fullWidth
                                            variant="outlined"
                                            required
                                        />
                                        <TextField
                                            value={form.cvv}
                                            onChange={setField('cvv')}
                                            size="small"
                                            label="CVV"
                                            fullWidth
                                            variant="outlined"
                                            inputProps={{ inputMode: 'numeric', autoComplete: 'off' }}
                                            required
                                        />
                                    </div>

                                    {/* The CVV is collected for realism only; it is wiped on submit
                                        and is never transmitted to the server (see submit handler). */}
                                    <p className="text-xs text-ink-muted">
                                        Your full card number and CVV stay in your browser — we only save the
                                        last 4 digits, network, expiry and name.
                                    </p>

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
                            {/* <!-- add form --> */}

                            {/* <!-- card list --> */}
                            {loading && list.length === 0 ? (
                                <Loader />
                            ) : list.length === 0 && editing === null ? (
                                <div className="flex flex-col items-center gap-2 py-16 text-center">
                                    <CreditCardOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                                    <p className="text-ink-soft font-medium">No saved cards yet</p>
                                    <p className="text-sm text-ink-muted">Add a card to check out faster next time.</p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {list.map((c) => (
                                        <div
                                            key={c.id}
                                            className="flex flex-col gap-2 border border-surface-border rounded-md p-4 hover:border-brand-300 transition-colors"
                                        >
                                            <div className="flex items-center gap-3">
                                                <span className="text-[10px] font-semibold tracking-wide text-brand-700 bg-brand-50 border border-brand-200 rounded px-2 py-0.5 uppercase">
                                                    {c.brand}
                                                </span>
                                                <span className="font-mono font-medium text-ink tracking-wider">
                                                    •••• •••• •••• {c.last4}
                                                </span>
                                                {c.isDefault && (
                                                    <span className="text-[10px] font-semibold tracking-wide text-brand-700 bg-brand-50 border border-brand-200 rounded px-2 py-0.5 uppercase">Default</span>
                                                )}
                                            </div>
                                            <span className="text-sm text-ink-soft">{c.holderName}</span>
                                            <span className="text-sm text-ink-muted">
                                                Expires {pad2(c.expiryMonth)}/{c.expiryYear}
                                            </span>

                                            <div className="flex items-center gap-4 mt-1 text-sm">
                                                {!c.isDefault && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSetDefault(c.id)}
                                                        className="text-brand-600 hover:text-brand-700 font-medium"
                                                    >
                                                        Set as default
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(c.id)}
                                                    className="text-red-500 hover:text-red-600 font-medium"
                                                >
                                                    Delete
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {/* <!-- card list --> */}

                        </div>
                    </div>
                    {/* <!-- cards column --> */}
                </div>
            </main>
        </>
    );
};

export default SavedCards;
