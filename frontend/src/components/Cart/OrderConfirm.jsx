import { useSelector } from 'react-redux';
import CartItem from './CartItem';
import PriceSidebar from './PriceSidebar';
import Stepper from './Stepper';
import { useNavigate } from 'react-router-dom';
import MetaData from '../Layouts/MetaData';

const OrderConfirm = () => {

    const navigate = useNavigate();
    const { cartItems } = useSelector((state) => state.cart);
    const { user } = useSelector((state) => state.user);

    return (
        <>
        <MetaData title="Flipkart: Order Confirmation" />

        <main className="w-full mt-20 bg-surface-muted min-h-screen pb-6">

            {/* <!-- row --> */}
            <div className="flex flex-col sm:flex-row gap-3.5 w-full sm:w-11/12 mt-0 sm:mt-4 m-auto sm:mb-7 animate-fade-in">

                {/* <!-- cart column --> */}
                <div className="flex-1">

                    <Stepper activeStep={2}>
                        <div className="w-full bg-white">
                            {cartItems?.map((item, i) => (
                                <CartItem {...item} inCart={false} key={i} />
                            ))}
                        </div>
                        <div className="flex justify-between items-center mt-4 bg-white px-6 py-4 rounded-xl shadow-card gap-4">
                            <p className="text-sm text-ink-soft">Order confirmation email will be sent to <span className="font-medium text-ink">{user.email}</span></p>
                            <button onClick={() => { navigate('/process/payment') }} className="bg-accent-gradient px-8 py-2.5 text-white font-semibold tracking-wide rounded-md shadow-soft hover:shadow-accent-glow uppercase transition-shadow">continue</button>
                        </div>
                    </Stepper>
                </div>

                <PriceSidebar cartItems={cartItems} />
            </div>
        </main>
        </>
    );
};

export default OrderConfirm;
