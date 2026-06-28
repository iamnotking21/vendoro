import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import MetaData from '../Layouts/MetaData';
import successfull from '../../assets/images/Transaction/success.png';
import failed from '../../assets/images/Transaction/failed.png';

const OrderSuccess = ({ success }) => {

    const navigate = useNavigate();
    const [time, setTime] = useState(3);

    useEffect(() => {
        if (time === 0) {
            if (success) {
                navigate("/orders")
            } else {
                navigate("/cart")
            }
            return;
        };
        const intervalId = setInterval(() => {
            setTime(time - 1);
        }, 1000);

        return () => clearInterval(intervalId);
        // eslint-disable-next-line
    }, [time]);

    return (
        <>
            <MetaData title={`Transaction ${success ? "Successfull" : "Failed"}`} />

            <main className="w-full mt-20 bg-surface-muted min-h-screen py-6">

                {/* <!-- row --> */}
                <div className="flex flex-col gap-2 items-center justify-center sm:w-4/6 sm:mt-4 m-auto mb-7 bg-white shadow-card-hover rounded-xl p-6 pb-12 animate-slide-up">
                    <img draggable="false" className="w-1/2 h-60 object-contain animate-floaty" src={success ? successfull : failed} alt="Transaction Status" />
                    <h1 className={`text-2xl font-display font-semibold ${success ? "text-primary-green" : "text-red-600"}`}>Transaction {success ? "Successfull" : "Failed"}</h1>
                    <p className="mt-4 text-lg text-ink-soft">Redirecting to {success ? "orders" : "cart"} in {time} sec</p>
                    <Link to={success ? "/orders" : "/cart"} className="bg-brand-gradient mt-2 py-2.5 px-8 font-medium text-white uppercase shadow-soft hover:shadow-brand-glow rounded-md transition-shadow">go to {success ? "orders" : "cart"}</Link>
                </div>
                {/* <!-- row --> */}

            </main>
        </>
    );
};

export default OrderSuccess;
