import { Link } from 'react-router-dom';

const EmptyCart = () => {
    return (
        <div className="flex items-center flex-col gap-3 m-6 sm:m-10 py-8 animate-fade-in">
            <div className="w-52 h-44 animate-floaty">
                <img draggable="false" className="w-full h-full object-contain" src="https://rukminim1.flixcart.com/www/800/800/promos/16/05/2019/d438a32e-765a-4d8b-b4a6-520b560971e8.png" alt="Empty Cart" />
            </div>
            <span className="text-xl font-display font-semibold text-ink">Your cart is empty!</span>
            <p className="text-sm text-ink-muted">Add items to it now.</p>
            <Link to="/products" className="bg-brand-gradient text-sm font-medium text-white px-12 py-2.5 rounded-md shadow-soft hover:shadow-brand-glow transition-shadow mt-3">Shop Now</Link>
        </div>
    );
};

export default EmptyCart;
