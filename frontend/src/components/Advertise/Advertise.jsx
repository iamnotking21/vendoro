import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import MetaData from '../Layouts/MetaData';
import MinCategory from '../Layouts/MinCategory';
import { submitAdLead, resetAdLead, clearAdLeadErrors } from '../../actions/adLeadAction';

const objectiveOptions = [
    { value: 'awareness', label: 'Brand awareness' },
    { value: 'traffic', label: 'Traffic' },
    { value: 'conversions', label: 'Conversions' },
    { value: 'other', label: 'Other' },
];

const emptyForm = {
    companyName: '',
    email: '',
    phone: '',
    objective: 'awareness',
    monthlyBudget: '',
    productCategories: '',
    message: '',
};

const Advertise = () => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();

    const { loading, success, error } = useSelector((state) => state.adLead);

    const [form, setForm] = useState(emptyForm);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearAdLeadErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    // Clear the success state on unmount so revisiting the page shows the form again.
    useEffect(() => () => { dispatch(resetAdLead()); }, [dispatch]);

    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const submit = async (e) => {
        e.preventDefault();

        if (!/^[6-9]\d{9}$/.test(String(form.phone))) {
            enqueueSnackbar('Phone number must be 10 digits', { variant: 'error' });
            return;
        }

        const payload = {
            companyName: form.companyName.trim(),
            email: form.email.trim(),
            phone: form.phone.trim(),
            objective: form.objective,
        };
        if (String(form.monthlyBudget).trim()) payload.monthlyBudget = Number(form.monthlyBudget);
        if (form.message.trim()) payload.message = form.message.trim();
        const productCategories = form.productCategories.split(',').map((c) => c.trim()).filter(Boolean);
        if (productCategories.length) payload.productCategories = productCategories;

        try {
            await dispatch(submitAdLead(payload));
            enqueueSnackbar('Request received', { variant: 'success' });
        } catch (err) {
            // error surfaced via the `error` effect above
        }
    };

    return (
        <>
            <MetaData title="Advertise on Flipkart" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">
                <div className="max-w-2xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 animate-fade-in">

                    {success ? (
                        <div className="flex flex-col items-center gap-3 bg-white shadow-card rounded-xl p-8 sm:p-12 text-center">
                            <CheckCircleOutlineIcon className="text-primary-green" style={{ fontSize: 64 }} />
                            <h1 className="font-display font-semibold text-xl text-ink">Request received</h1>
                            <p className="text-ink-soft max-w-md">
                                Thanks for your interest in advertising with Flipkart. Our ads team will
                                get in touch to build a campaign that meets your goals.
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
                                    <TrendingUpOutlinedIcon style={{ fontSize: 34 }} />
                                    <h1 className="font-display font-semibold text-2xl">Advertise on Flipkart</h1>
                                </div>
                                <p className="mt-2 text-white/90 text-sm sm:text-base">
                                    Put your brand in front of millions of shoppers. Tell us about your goals
                                    and our team will craft a campaign that delivers.
                                </p>
                            </div>

                            {/* form */}
                            <form onSubmit={submit} autoComplete="off" className="flex flex-col gap-4 px-6 sm:px-8 py-6">

                                <div className="flex flex-col sm:flex-row gap-3">
                                    <TextField value={form.companyName} onChange={setField('companyName')} fullWidth size="small" label="Company name" variant="outlined" required />
                                    <TextField value={form.email} onChange={setField('email')} type="email" fullWidth size="small" label="Email" variant="outlined" required />
                                </div>

                                <div className="flex flex-col sm:flex-row gap-3">
                                    <TextField value={form.phone} onChange={setField('phone')} type="number" fullWidth size="small" label="Phone" variant="outlined" required />
                                    <FormControl fullWidth size="small">
                                        <InputLabel id="objective-select">Objective</InputLabel>
                                        <Select
                                            labelId="objective-select"
                                            value={form.objective}
                                            label="Objective"
                                            onChange={setField('objective')}
                                            required
                                        >
                                            {objectiveOptions.map((o) => (
                                                <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
                                            ))}
                                        </Select>
                                    </FormControl>
                                </div>

                                <div className="flex flex-col sm:flex-row gap-3">
                                    <TextField value={form.monthlyBudget} onChange={setField('monthlyBudget')} type="number" fullWidth size="small" label="Monthly budget ₹ (optional)" variant="outlined" />
                                    <TextField
                                        value={form.productCategories}
                                        onChange={setField('productCategories')}
                                        fullWidth
                                        size="small"
                                        label="Product categories (optional)"
                                        placeholder="e.g. Electronics, Apparel"
                                        variant="outlined"
                                    />
                                </div>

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
                                    {loading ? 'Submitting...' : 'Get in touch'}
                                </button>
                            </form>
                        </div>
                    )}
                </div>
            </main>
        </>
    );
};

export default Advertise;
