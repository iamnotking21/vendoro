import { useParams, Link } from 'react-router-dom';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import MetaData from '../Layouts/MetaData';
import MinCategory from '../Layouts/MinCategory';
import contentPages from './contentPages';

// Generic renderer for any informational/policy page registered in
// contentPages.js. Route: /pages/:slug. An unknown slug renders a friendly
// not-found card rather than a blank page.
const ContentPage = () => {
    const { slug } = useParams();
    const page = contentPages[slug];

    if (!page) {
        return (
            <>
                <MetaData title="Page Not Found" />
                <MinCategory />
                <main className="w-full mt-12 sm:mt-0">
                    <div className="max-w-2xl mx-auto px-3 sm:px-0 py-10 sm:py-16 mb-7 animate-fade-in">
                        <div className="flex flex-col items-center gap-3 bg-white shadow-card rounded-xl p-8 sm:p-12 text-center">
                            <ErrorOutlineIcon className="text-brand-300" style={{ fontSize: 56 }} />
                            <h1 className="font-display font-semibold text-xl text-ink">We couldn't find that page</h1>
                            <p className="text-ink-soft max-w-md">
                                The page you're looking for doesn't exist or may have moved.
                            </p>
                            <Link
                                to="/"
                                className="mt-2 bg-accent-gradient px-8 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase transition-shadow"
                            >
                                Back to home
                            </Link>
                        </div>
                    </div>
                </main>
            </>
        );
    }

    return (
        <>
            <MetaData title={page.title} />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">
                <div className="max-w-3xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 animate-fade-in">
                    <div className="bg-white shadow-card rounded-xl overflow-hidden">

                        {/* hero */}
                        <div className="bg-accent-gradient px-6 sm:px-10 py-8 text-white">
                            <nav className="text-white/80 text-xs mb-2" aria-label="Breadcrumb">
                                <Link to="/" className="hover:text-white">Home</Link>
                                <span className="mx-1.5">/</span>
                                <span>{page.title}</span>
                            </nav>
                            <h1 className="font-display font-semibold text-2xl sm:text-3xl">{page.title}</h1>
                            {page.intro && (
                                <p className="mt-2 text-white/90 text-sm sm:text-base max-w-2xl">{page.intro}</p>
                            )}
                        </div>

                        {/* body */}
                        <div className="flex flex-col gap-7 px-6 sm:px-10 py-8">
                            {page.sections.map((section, i) => (
                                <section key={i} className="flex flex-col gap-2">
                                    {section.heading && (
                                        <h2 className="font-display font-semibold text-lg text-ink">{section.heading}</h2>
                                    )}
                                    {section.body.map((para, j) => (
                                        <p key={j} className="text-ink-soft leading-relaxed text-sm sm:text-base">{para}</p>
                                    ))}
                                </section>
                            ))}

                            <div className="border-t border-surface-border pt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
                                <span>Need more help?</span>
                                <Link to="/help-center" className="text-brand-600 font-medium hover:underline">Visit the Help Center</Link>
                                <span>or</span>
                                <Link to="/support" className="text-brand-600 font-medium hover:underline">contact support</Link>
                            </div>
                        </div>
                    </div>
                </div>
            </main>
        </>
    );
};

export default ContentPage;
