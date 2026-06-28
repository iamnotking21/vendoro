import SearchIcon from '@mui/icons-material/Search';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const Searchbar = () => {

    const [keyword, setKeyword] = useState("");
    const navigate = useNavigate();

    const handleSubmit = (e) => {
        e.preventDefault();
        if(keyword.trim()){
            navigate(`/products/${keyword}`)
        } else {
            navigate('/products');
        }
    }

    return (
        <form onSubmit={handleSubmit} role="search" className="w-full sm:w-9/12 pl-3 pr-1.5 py-1.5 flex justify-between items-center bg-white rounded-lg shadow-soft ring-1 ring-transparent focus-within:ring-brand-300 focus-within:shadow-md transition-all duration-200 overflow-hidden group">
            <span className="text-ink-faint group-focus-within:text-brand-500 transition-colors mr-2 hidden sm:flex" aria-hidden="true"><SearchIcon sx={{ fontSize: "20px" }} /></span>
            <input value={keyword} onChange={(e) => setKeyword(e.target.value)} className="text-sm flex-1 outline-none border-none bg-transparent placeholder-ink-faint text-ink" type="text" name="searchInput" aria-label="Search for products, brands and more" placeholder="Search for products, brands and more" />
            <button type="submit" aria-label="Search" className="flex items-center justify-center text-white bg-brand-gradient rounded-md px-3 py-1.5 shadow-sm transition-all duration-200 hover:brightness-105 active:scale-95"><SearchIcon sx={{ fontSize: "20px" }} /></button>
        </form>
    );
};

export default Searchbar;
