import CircularProgress from '@mui/material/CircularProgress';

const Loader = () => {
  return (
      <div className="min-h-screen min-w-full flex flex-col items-center justify-center gap-4 bg-surface-muted animate-fade-in">
          <div className="flex items-center justify-center w-16 h-16 rounded-full bg-white shadow-soft">
              <CircularProgress sx={{ color: '#2874f0' }} />
          </div>
          <span className="text-sm font-medium text-ink-muted tracking-wide">Loading…</span>
      </div>
  );
};

export default Loader;
