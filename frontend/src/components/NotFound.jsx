import notFound from '../assets/images/404-not-found.svg';
import { Link } from 'react-router-dom';

const NotFound = () => {
    return (
        <div className="min-h-[70vh] py-16 px-4 flex flex-col gap-6 items-center justify-center text-center bg-surface-muted animate-fade-in">
            <img draggable="false" className="w-4/5 sm:w-1/3 h-full animate-slide-up" src={notFound} alt="Page Not Found" />
            <div className="flex flex-col gap-2">
                <h1 className="font-display font-bold text-2xl sm:text-3xl text-ink">Oops! Page not found</h1>
                <p className="text-ink-muted text-sm sm:text-base max-w-md">The page you are looking for doesn't exist or has been moved. Let's get you back on track.</p>
            </div>
            <Link to="/" className="px-8 py-2.5 bg-brand-gradient rounded-md uppercase font-medium shadow-brand-glow hover:opacity-95 transition text-white">Back To Home</Link>
        </div>
    );
};

export default NotFound;
