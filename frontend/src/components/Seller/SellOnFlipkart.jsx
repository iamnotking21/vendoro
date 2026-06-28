import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import TextField from '@mui/material/TextField';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import StorefrontIcon from '@mui/icons-material/Storefront';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import MetaData from '../Layouts/MetaData';
import MinCategory from '../Layouts/MinCategory';
import { applyToSell, resetSellerApplication, clearSellerErrors } from '../../actions/sellerAction';

const emptyForm = {
    businessName: '',
    contactName: '',
    email: '',
    phone: '',
    pickupCity: '',
    gstin: '',
    categories: '',
    message: '',
};

const perks = [
    { icon: <StorefrontIcon className="text-brand-500" />, title: 'Reach crores of buyers', text: 'List your catalogue in front of shoppers across India.' },
    { icon: <LocalShippingOutlinedIcon className="text-brand-500" />, title: 'Easy shipping', text: 'We pick up, pack and deliver to your customers.' },
    { icon: <PaymentsOutlinedIcon className="text-brand-500" />, title: 'Fast settlements', text: 'Get your payouts on a predictable schedule.' },
];

const SellOnFlipkart = () => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();

    const { loading, success, error } = useSelector((state) => state.sellerApplication);

    const [form, setForm] = useState(emptyForm);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearSellerErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    // Clear the success state on unmount so revisiting the page shows the form again.
    useEffect(() => () => { dispatch(resetSellerApplication()); }, [dispatch]);

    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const submit = async (e) => {
        e.preventDefault();

        if (!/^[6-9]\d{9}$/.test(String(form.phone))) {
            enqueueSnackbar('Phone number must be 10 digits', { variant: 'error' });
            return;
        }

        const payload = {
            businessName: form.businessName.trim(),
            contactName: form.contactName.trim(),
            email: form.email.trim(),
            phone: form.phone.trim(),
            pickupCity: form.pickupCity.trim(),
        };
        if (form.gstin.trim()) payload.gstin = form.gstin.trim();
        if (form.message.trim()) payload.message = form.message.trim();
        const categories = form.categories.split(',').map((c) => c.trim()).filter(Boolean);
        if (categories.length) payload.categories = categories;

        try {
            await dispatch(applyToSell(payload));
            enqueueSnackbar('Application received', { variant: 'success' });
        } catch (err) {
            // error surfaced via the `error` effect above
        }
    };

    return (
        <>
            <MetaData title="Sell on Flipkart" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">
                <div className="max-w-2xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 animate-fade-in">

                    {success ? (
                        <div className="flex flex-col items-center gap-3 bg-white shadow-card rounded-xl p-8 sm:p-12 text-center">
                            <CheckCircleOutlineIcon className="text-primary-green" style={{ fontSize: 64 }} />
                            <h1 className="font-display font-semibold text-xl text-ink">Application received</h1>
                            <p className="text-ink-soft max-w-md">
                                Thanks for your interest in selling on Flipkart. Our onboarding team will
                                review your details and reach out to you shortly.
                            </p>
                            <Link
                                to="/"
                                className="mt-2 bg-accent-gradient px-8 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase transition-shadow"
                            >
                                Back to home
                            </Link>
                        </div>
                    ) : (
                        <div className="bg-white shadow-card rounded-xl overflow-hidden">

                            {/* hero / intro */}
                            <div className="bg-accent-gradient px-6 sm:px-8 py-7 text-white">
                                <div className="flex items-center gap-3">
                                    <StorefrontOutlinedIcon style={{ fontSize: 34 }} />
                                    <h1 className="font-display font-semibold text-2xl">Sell on Flipkart</h1>
                                </div>
                                <p className="mt-2 text-white/90 text-sm sm:text-base">
                                    Grow your business with India&apos;s leading marketplace. Tell us about
                                    your business and we&apos;ll help you get started.
                                </p>
                            </div>

                            {/* perks */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 px-6 sm:px-8 py-5 border-b border-surface-border">
                                {perks.map((p) => (
                                    <div key={p.title} className="flex flex-col gap-1">
                                        <div className="flex items-center gap-2">
                                            {p.icon}
                                            <span className="font-medium text-sm text-ink">{p.title}</span>
                                        </div>
                                        <span className="text-xs text-ink-muted">{p.text}</span>
                                    </div>
                                ))}
                            </div>

                            {/* form */}
                            <form onSubmit={submit} autoComplete="off" className="flex flex-col gap-4 px-6 sm:px-8 py-6">

                                <div className="flex flex-col sm:flex-row gap-3">
                                    <TextField value={form.businessName} onChange={setField('businessName')} fullWidth size="small" label="Business name" variant="outlined" required />
                                    <TextField value={form.contactName} onChange={setField('contactName')} fullWidth size="small" label="Contact name" variant="outlined" required />
                                </div>

                                <div className="flex flex-col sm:flex-row gap-3">
                                    <TextField value={form.email} onChange={setField('email')} type="email" fullWidth size="small" label="Email" variant="outlined" required />
                                    <TextField value={form.phone} onChange={setField('phone')} type="number" fullWidth size="small" label="Phone" variant="outlined" required />
                                </div>

                                <div className="flex flex-col sm:flex-row gap-3">
                                    <TextField value={form.pickupCity} onChange={setField('pickupCity')} fullWidth size="small" label="Pickup city" variant="outlined" required />
                                    <TextField value={form.gstin} onChange={setField('gstin')} fullWidth size="small" label="GSTIN (optional)" variant="outlined" />
                                </div>

                                <TextField
                                    value={form.categories}
                                    onChange={setField('categories')}
                                    fullWidth
                                    size="small"
                                    label="Product categories (optional)"
                                    placeholder="e.g. Electronics, Apparel, Home"
                                    helperText="Separate multiple categories with commas"
                                    variant="outlined"
                                />

                                <TextField
                                    value={form.message}
                                    onChange={setField('message')}
                                    fullWidth
                                    size="small"
                                    label="Message (optional)"
                                    variant="outlined"
                                    multiline
                                    minRows={3}
                                />

                                <button
                                    type="submit"
                                    disabled={loading}
                                    className="bg-accent-gradient w-full sm:w-auto sm:self-start px-10 py-2.5 mt-1 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase outline-none transition-shadow disabled:opacity-60"
                                >
                                    {loading ? 'Submitting...' : 'Submit application'}
                                </button>
                            </form>
                        </div>
                    )}
                </div>
            </main>
        </>
    );
};

export default SellOnFlipkart;
