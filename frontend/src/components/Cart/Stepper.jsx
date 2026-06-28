import { useSelector } from 'react-redux';
import CheckIcon from '@mui/icons-material/Check';

const Stepper = ({ activeStep, children }) => {

    const { user } = useSelector((state) => state.user);
    const { shippingInfo, cartItems } = useSelector((state) => state.cart);

    const address = `${shippingInfo.address}, ${shippingInfo.city}, ${shippingInfo.state} - ${shippingInfo.pincode}`;

    const steps = [
        {
            label: "LOGIN",
            desc: <p className="font-medium text-sm">{user.name} <span className="text-sm font-normal">{user.email}</span></p>
        },
        {
            label: "DELIVERY ADDRESS",
            desc: <p className="font-medium text-sm">{user.name} <span className="text-sm font-normal">{address}</span></p>
        },
        {
            label: "ORDER SUMMARY",
            desc: <p className="font-medium text-sm">{cartItems.length} Item</p>
        },
        {
            label: "PAYMENT OPTIONS",
            desc: <p className="font-medium text-sm">Paytm</p>
        }
    ]

    return (
        <div className="flex flex-col gap-4">

            {steps.map((step, index) => {

                return (
                    <>
                        {activeStep === index ? (
                            <div className="flex flex-col shadow-card rounded-xl overflow-hidden bg-white animate-fade-in">
                                <div className="flex items-center rounded-t-xl bg-brand-gradient px-6 py-3 gap-4">
                                    <span className="h-6 w-6 flex items-center justify-center text-xs font-semibold bg-white rounded-full text-brand-600 shadow-soft">{index + 1}</span>
                                    <h2 className="font-display font-semibold tracking-wide text-white">{step.label}</h2>
                                </div>
                                {children}
                            </div>
                        ) : (
                            <>
                                {activeStep > index ? (
                                    <Step isDesc={true} {...step} index={index} />
                                ) : (
                                    <Step isDesc={false} {...step} index={index} />
                                )}
                            </>
                        )}
                    </>
                )
            })}

        </div>
    );
};

const Step = ({ isDesc, label, desc, index }) => {
    return (
        <div className="flex bg-white shadow-card px-4 py-3 pb-4 rounded-xl">
            <span className={`mt-2 ml-2 mr-4 h-6 w-6 flex items-center justify-center text-xs font-semibold rounded-full ${isDesc ? "bg-brand-50 text-brand-600 ring-1 ring-brand-200" : "bg-surface-subtle text-ink-muted"}`}>{index + 1}</span>
            <div className="flex flex-col mt-1 gap-0.5">
                <h2 className="font-semibold text-ink-muted flex items-center gap-2">{label}
                    {isDesc && (
                        <span className="text-primary-green mb-1"><CheckIcon sx={{ fontSize: "20px" }} /></span>
                    )}
                </h2>
                {isDesc && desc}
            </div>
        </div>
    )
}

export default Stepper;
