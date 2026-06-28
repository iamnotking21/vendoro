import { memo } from 'react';
import { Link } from 'react-router-dom';

const Product = ({ image, name, offer, tag }) => {
    return (
        <Link to="/products" className="flex flex-col items-center gap-1.5 p-6 cursor-pointer rounded-xl transition-colors duration-200 hover:bg-brand-50/60 group">
            <div className="w-36 h-36 transform group-hover:scale-110 transition-transform duration-200 ease-out">
                <img draggable="false" loading="lazy" decoding="async" width="144" height="144" className="w-full h-full object-contain" src={image} alt={name} />
            </div>
            <h2 className="font-semibold text-sm mt-2 text-ink group-hover:text-brand-600 transition-colors text-center">{name}</h2>
            <span className="text-primary-green text-sm font-semibold">{offer}</span>
            <span className="text-ink-muted text-sm">{tag}</span>
        </Link>
    );
};

export default memo(Product);
