import Backdrop from '@mui/material/Backdrop';
import CircularProgress from '@mui/material/CircularProgress';

const BackdropLoader = () => {
    return (
        <Backdrop
            sx={{
                color: '#fff',
                zIndex: 1500,
                backgroundColor: 'rgba(15,23,42,0.55)',
                backdropFilter: 'blur(3px)',
            }}
            open={true}
        >
            <div className="flex flex-col items-center justify-center gap-4 px-8 py-6 rounded-xl bg-white/10 shadow-soft-lg">
                <CircularProgress color="inherit" />
                <span className="text-sm font-medium tracking-wide text-white">Please wait…</span>
            </div>
        </Backdrop>
    );
};

export default BackdropLoader;
