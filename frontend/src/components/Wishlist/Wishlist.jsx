import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import MetaData from '../Layouts/MetaData';
import MinCategory from '../Layouts/MinCategory';
import Sidebar from '../User/Sidebar';
import Product from './Product';

const Wishlist = () => {

    const { wishlistItems } = useSelector((state) => state.wishlist);

    return (
        <>
            <MetaData title="Wishlist | Flipkart" />

            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">

                <div className="flex gap-3.5 sm:w-11/12 sm:mt-4 m-auto mb-7">

                    <Sidebar activeTab={"wishlist"} />

                    <div className="flex-1 shadow-card rounded-xl bg-white overflow-hidden">
                        {/* <!-- wishlist container --> */}
                        <div className="flex flex-col">
                            <span className="font-display font-semibold text-lg text-ink px-4 sm:px-8 py-4 border-b border-surface-border">My Wishlist ({wishlistItems.length})</span>

                            {wishlistItems.length === 0 && (
                                <div className="flex items-center flex-col gap-2 m-6 py-8 animate-fade-in">
                                    <img draggable="false" className="object-contain w-44" src="https://static-assets-web.flixcart.com/www/linchpin/fk-cp-zion/img/mywishlist-empty_39f7a5.png" alt="Empty Wishlist" />
                                    <span className="text-lg font-display font-semibold text-ink mt-6">Empty Wishlist</span>
                                    <p className="text-ink-muted text-sm">You have no items in your wishlist. Start adding!</p>
                                    <Link to="/products" className="mt-4 px-8 py-2.5 bg-brand-gradient text-white rounded-md font-medium shadow-brand-glow hover:opacity-95 transition">Explore Products</Link>
                                </div>
                            )}

                            {wishlistItems.map((item, index) => (
                                <Product {...item} key={index}/>
                            )
                            ).reverse()}

                        </div>
                        {/* <!-- wishlist container --> */}

                    </div>

                </div>
            </main>
        </>
    );
};

export default Wishlist;
