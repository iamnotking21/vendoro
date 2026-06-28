import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import CircleIcon from '@mui/icons-material/Circle';
import { formatDate } from '../../utils/functions';

const TrackStepper = ({ activeStep, orderOn, shippedAt, deliveredAt }) => {

    const steps = [
        {
            status: "Ordered",
            dt: formatDate(orderOn),
        },
        {
            status: "Shipped",
            dt: formatDate(shippedAt),
        },
        {
            status: "Delivered",
            dt: formatDate(deliveredAt),
        },
    ];

    const completedIcon = <span className="text-brand-500 animate-pulse"><CircleIcon sx={{ fontSize: "16px" }} /></span>;
    const pendingIcon = <span className="text-ink-faint"><CircleIcon sx={{ fontSize: "16px" }} /></span>;

    return (
        <Stepper activeStep={activeStep} alternativeLabel>
            {steps.map((item, index) => (
                <Step
                    key={index}
                    active={activeStep === index ? true : false}
                    completed={activeStep >= index ? true : false}
                >
                    <StepLabel
                        icon={
                            activeStep >= index ? completedIcon : pendingIcon
                        }
                    >
                        {activeStep >= index ? (
                            <div className="flex flex-col">
                                <span className="text-brand-600 font-semibold">{item.status}</span>
                                {item.dt !== "Invalid Date" && (
                                    <span className="text-brand-500 font-medium">{item.dt}</span>
                                )}
                            </div>
                        ) : (
                            <span className="text-ink-faint font-medium">{item.status}</span>
                        )}
                    </StepLabel>
                </Step>
            ))}
        </Stepper>
    );
};

export default TrackStepper;
