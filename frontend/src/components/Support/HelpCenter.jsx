import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import SearchIcon from '@mui/icons-material/Search';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import PaymentOutlinedIcon from '@mui/icons-material/PaymentOutlined';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import ShoppingBagOutlinedIcon from '@mui/icons-material/ShoppingBagOutlined';
import HelpOutlineOutlinedIcon from '@mui/icons-material/HelpOutlineOutlined';
import MetaData from '../Layouts/MetaData';
import MinCategory from '../Layouts/MinCategory';

// Browsable help hub. FAQ topic cards with client-side search over question +
// answer text, plus a prominent "raise a ticket" path to /support. Public — no
// login required to read help; only raising a ticket needs auth (handled by
// CustomerCare itself).

const topics = [
    {
        icon: <ShoppingBagOutlinedIcon />,
        category: "Orders",
        q: "How do I track my order?",
        a: "Open Orders from your account to see live status. You'll also get real-time notifications as your order moves from packed to out-for-delivery to delivered.",
        to: "/pages/shipping",
    },
    {
        icon: <AssignmentReturnOutlinedIcon />,
        category: "Returns",
        q: "How do I cancel or return an item?",
        a: "Cancel before an order ships from the Orders page; after shipping, request a return within the item's return window. Refunds go back to your original payment method.",
        to: "/pages/returns-help",
    },
    {
        icon: <PaymentOutlinedIcon />,
        category: "Payments",
        q: "What payment methods are accepted?",
        a: "Cards, UPI, net banking, gift cards, and cash on delivery where available. You can save UPI IDs and cards for faster checkout. We never store full card numbers or CVV.",
        to: "/pages/payments",
    },
    {
        icon: <LocalShippingOutlinedIcon />,
        category: "Shipping",
        q: "How long does delivery take?",
        a: "Standard delivery is typically 2–7 business days depending on your pin code. The estimated delivery date is shown at checkout.",
        to: "/pages/shipping",
    },
    {
        icon: <PersonOutlineOutlinedIcon />,
        category: "Account",
        q: "How do I change my password or update my profile?",
        a: "Go to Change Password from the account menu to update your password (this signs out other devices). Edit your name, email, and contact details from My Profile.",
        to: "/password/update",
    },
    {
        icon: <HelpOutlineOutlinedIcon />,
        category: "Refunds",
        q: "When will I get my refund?",
        a: "Approved refunds are usually processed within 5–7 business days after the returned item is received and inspected. See the Return Policy for details.",
        to: "/pages/return-policy",
    },
];

const HelpCenter = () => {
    const [query, setQuery] = useState("");

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return topics;
        return topics.filter(
            (t) =>
                t.q.toLowerCase().includes(q) ||
                t.a.toLowerCase().includes(q) ||
                t.category.toLowerCase().includes(q)
        );
    }, [query]);

    return (
        <>
            <MetaData title="Help Center" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">
                <div className="max-w-4xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 flex flex-col gap-5 animate-fade-in">

                    {/* hero + search */}
                    <div className="bg-white shadow-card rounded-xl overflow-hidden">
                        <div className="bg-accent-gradient px-6 sm:px-10 py-9 text-white">
                            <div className="flex items-center gap-3">
                                <SupportAgentOutlinedIcon style={{ fontSize: 34 }} />
                                <h1 className="font-display font-semibold text-2xl sm:text-3xl">Help Center</h1>
                            </div>
                            <p className="mt-2 text-white/90 text-sm sm:text-base">
                                Find answers to common questions, or reach our 24x7 support team.
                            </p>
                            <div className="mt-5 flex items-center gap-2 bg-white rounded-lg px-3 py-2.5 shadow-soft">
                                <SearchIcon className="text-ink-muted" />
                                <input
                                    type="text"
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    placeholder="Search help topics (e.g. refund, tracking, password)"
                                    className="w-full outline-none text-ink text-sm sm:text-base bg-transparent"
                                    aria-label="Search help topics"
                                />
                            </div>
                        </div>
                    </div>

                    {/* topic cards */}
                    {filtered.length === 0 ? (
                        <div className="bg-white shadow-card rounded-xl p-10 text-center">
                            <p className="text-ink-soft font-medium">No topics match "{query}"</p>
                            <p className="text-sm text-ink-muted mt-1">Try different keywords, or raise a ticket below.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {filtered.map((t, i) => (
                                <Link
                                    key={i}
                                    to={t.to}
                                    className="group bg-white shadow-card rounded-xl p-5 flex flex-col gap-2 border border-transparent hover:border-brand-300 transition-colors"
                                >
                                    <div className="flex items-center gap-2 text-brand-600">
                                        <span aria-hidden="true">{t.icon}</span>
                                        <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t.category}</span>
                                    </div>
                                    <span className="font-medium text-ink group-hover:text-brand-700 transition-colors">{t.q}</span>
                                    <span className="text-sm text-ink-soft leading-relaxed">{t.a}</span>
                                </Link>
                            ))}
                        </div>
                    )}

                    {/* still need help CTA */}
                    <div className="bg-white shadow-card rounded-xl px-6 sm:px-10 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
                        <div className="text-center sm:text-left">
                            <h2 className="font-display font-semibold text-lg text-ink">Still need help?</h2>
                            <p className="text-ink-soft text-sm mt-1">Raise a ticket and our support team will get back to you.</p>
                        </div>
                        <Link
                            to="/support"
                            className="bg-accent-gradient px-8 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase transition-shadow whitespace-nowrap"
                        >
                            Raise a ticket
                        </Link>
                    </div>
                </div>
            </main>
        </>
    );
};

export default HelpCenter;
