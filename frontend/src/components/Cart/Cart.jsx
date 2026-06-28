import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import MetaData from '../Layouts/MetaData';
import CartItem from './CartItem';
import EmptyCart from './EmptyCart';
import PriceSidebar from './PriceSidebar';
import SaveForLaterItem from './SaveForLaterItem';

const Cart = () => {

    const navigate = useNavigate();
    const { cartItems } = useSelector((state) => state.cart);
    const { saveForLaterItems } = useSelector((state) => state.saveForLater);

    const placeOrderHandler = () => {
        navigate('/login?redirect=shipping');
    }

    return (
        <>
            <MetaData title="Shopping Cart | Flipkart" />
            <main className="w-full mt-20 bg-surface-muted min-h-screen pb-6">

                {/* <!-- row --> */}
                <div className="flex flex-col sm:flex-row gap-3.5 w-full sm:w-11/12 mt-0 sm:mt-4 m-auto sm:mb-7 animate-fade-in">

                    {/* <!-- cart column --> */}
                    <div className="flex-1">

                        {/* <!-- cart items container --> */}
                        <div className="flex flex-col shadow-card rounded-xl bg-white overflow-hidden">
                            <span className="font-display font-semibold text-lg text-ink px-2 sm:px-8 py-4 border-b border-surface-border">My Cart ({cartItems.length})</span>

                            {cartItems && cartItems.length === 0 && (
                                <EmptyCart />
                            )}

                            {cartItems && cartItems.map((item, i) => (
                                <CartItem {...item} inCart={true} index={i} key={item.product} />
                            )
                            )}

                            {/* <!-- place order btn --> */}
                            <div className="flex justify-end sticky bottom-0 bg-white border-t border-surface-border">
                                <button onClick={placeOrderHandler} disabled={cartItems.length < 1 ? true : false} className={`${cartItems.length < 1 ? "bg-primary-grey cursor-not-allowed" : "bg-accent-gradient hover:shadow-accent-glow"} w-full sm:w-1/3 mx-2 sm:mx-6 my-4 py-3.5 font-semibold tracking-wide text-white shadow-soft rounded-md transition-shadow`}>PLACE ORDER</button>
                            </div>
                            {/* <!-- place order btn --> */}

                        </div>
                        {/* <!-- cart items container --> */}

                        {/* <!-- saved for later items container --> */}
                        <div className="flex flex-col mt-5 shadow-card rounded-xl bg-white overflow-hidden">
                            <span className="font-display font-semibold text-lg text-ink px-2 sm:px-8 py-4 border-b border-surface-border">Saved For Later ({saveForLaterItems.length})</span>
                            {saveForLaterItems && saveForLaterItems.map((item) => (
                                <SaveForLaterItem {...item} key={item.product} />
                            )
                            )}
                        </div>
                        {/* <!-- saved for later container --> */}

                    </div>
                    {/* <!-- cart column --> */}

                    <PriceSidebar cartItems={cartItems} />

                </div>
                {/* <!-- row --> */}

            </main>
        </>
    );
};

export default Cart;
