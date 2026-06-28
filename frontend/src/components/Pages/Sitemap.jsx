import { Link } from 'react-router-dom';
import MetaData from '../Layouts/MetaData';
import MinCategory from '../Layouts/MinCategory';
import contentPages from './contentPages';

// HTML sitemap — a human-browsable index of the store's main routes plus every
// registered content page. The content-page columns are derived from
// contentPages.js so this stays in sync automatically as pages are added.

const shopLinks = [
    { name: "Home", to: "/" },
    { name: "All Products", to: "/products" },
    { name: "Cart", to: "/cart" },
    { name: "Wishlist", to: "/wishlist" },
    { name: "Help Center", to: "/help-center" },
    { name: "Customer Care", to: "/support" },
    { name: "Sell On Flipkart", to: "/sell" },
    { name: "Advertise", to: "/advertise" },
];

const accountLinks = [
    { name: "My Profile", to: "/account" },
    { name: "Orders", to: "/orders" },
    { name: "My Chats", to: "/account/chats" },
    { name: "Addresses", to: "/account/addresses" },
    { name: "Coupons", to: "/account/coupons" },
    { name: "Gift Cards", to: "/account/gift-cards" },
    { name: "Notifications", to: "/account/notifications" },
    { name: "My Reviews", to: "/account/reviews" },
    { name: "Change Password", to: "/password/update" },
];

const Column = ({ title, links }) => (
    <div className="flex flex-col gap-2">
        <h2 className="font-display font-semibold text-base text-ink mb-1">{title}</h2>
        {links.map((l) => (
            <Link key={l.to} to={l.to} className="text-ink-soft hover:text-brand-600 transition-colors text-sm w-fit">{l.name}</Link>
        ))}
    </div>
);

const Sitemap = () => {
    // Group content pages by their `group` field (Company / Help / Policy).
    const grouped = Object.entries(contentPages).reduce((acc, [slug, page]) => {
        const key = page.group || "More";
        (acc[key] = acc[key] || []).push({ name: page.title, to: `/pages/${slug}` });
        return acc;
    }, {});

    return (
        <>
            <MetaData title="Sitemap" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">
                <div className="max-w-5xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 animate-fade-in">
                    <div className="bg-white shadow-card rounded-xl overflow-hidden">
                        <div className="bg-accent-gradient px-6 sm:px-10 py-8 text-white">
                            <h1 className="font-display font-semibold text-2xl sm:text-3xl">Sitemap</h1>
                            <p className="mt-2 text-white/90 text-sm sm:text-base">Browse everything on the store from one place.</p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8 px-6 sm:px-10 py-8">
                            <Column title="Shop" links={shopLinks} />
                            <Column title="My Account" links={accountLinks} />
                            {Object.entries(grouped).map(([group, links]) => (
                                <Column key={group} title={group} links={links} />
                            ))}
                        </div>
                    </div>
                </div>
            </main>
        </>
    );
};

export default Sitemap;
