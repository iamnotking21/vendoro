import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Link } from 'react-router-dom';

const categories = [
    "Electronics",
    "TVs & Appliances",
    "Men",
    "Women",
    "Baby & Kids",
    "Home & Furniture",
    "Sports, Books & More",
    "Flights",
    "Offer Zone",
    "Grocery",
]

const MinCategory = () => {
    return (
        <section className="hidden sm:block bg-white w-full px-2 sm:px-12 overflow-hidden border-b border-surface-border shadow-card mt-14">
            <div className="flex items-center justify-between gap-1 py-1 no-scrollbar">
                {categories.map((el, i) => (
                    <Link to="/products" key={i} className="text-sm px-3 py-2.5 rounded-md text-ink-soft font-medium hover:text-brand-600 hover:bg-brand-50 transition-colors duration-200 flex items-center gap-0.5 group whitespace-nowrap">{el} <span className="text-ink-faint group-hover:text-brand-600 transition-colors"><ExpandMoreIcon sx={{ fontSize: "16px" }} /></span></Link>
                ))}
            </div>
        </section>
    );
};

export default MinCategory;
