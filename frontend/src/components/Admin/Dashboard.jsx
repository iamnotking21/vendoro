import { useEffect, useState } from 'react';
import Sidebar from './Sidebar/Sidebar';
import MenuIcon from '@mui/icons-material/Menu';
import CalendarTodayIcon from '@mui/icons-material/CalendarToday';

const Dashboard = ({ activeTab, children }) => {

    const [onMobile, setOnMobile] = useState(false);
    const [toggleSidebar, setToggleSidebar] = useState(false);

    useEffect(() => {
        if (window.innerWidth < 600) {
            setOnMobile(true);
        }
    }, [])

    const now = new Date();
    const today = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
    const todayShort = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

    return (
        <>
            <main className="flex min-h-screen mt-14 sm:min-w-full">

                {!onMobile && <Sidebar activeTab={activeTab} />}
                {toggleSidebar && <Sidebar activeTab={activeTab} setToggleSidebar={setToggleSidebar}/>}

                <div className="flex-1 min-w-0 sm:ml-72 min-h-screen bg-surface-muted flex flex-col">

                    {/* Sticky admin top bar */}
                    <header className="sticky top-14 z-30 glass border-b border-surface-border px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <button onClick={() => setToggleSidebar(true)} aria-label="Open admin menu" className="sm:hidden bg-brand-gradient w-10 h-10 rounded-xl shadow-soft text-white flex items-center justify-center hover:shadow-brand-glow transition-shadow shrink-0"><MenuIcon /></button>
                            <div className="flex flex-col min-w-0">
                                <span className="text-sm font-semibold text-ink leading-tight truncate">Admin Console</span>
                                <span className="text-xs text-ink-muted leading-tight hidden sm:block">Flipkart Store Management</span>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 text-xs font-medium text-ink-soft bg-surface border border-surface-border rounded-full px-3 py-1.5 shadow-card shrink-0">
                            <CalendarTodayIcon sx={{ fontSize: 15 }} aria-hidden="true" />
                            <span className="hidden sm:inline">{today}</span>
                            <span className="sm:hidden">{todayShort}</span>
                        </div>
                    </header>

                    <div className="flex flex-col gap-5 sm:gap-6 p-3 sm:p-8 pb-10">
                        {children}
                    </div>
                </div>
            </main>
        </>
    );
};

export default Dashboard;
