import { useState } from 'react';
import { Link } from 'react-router-dom';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';

const Actions = ({ id, deleteHandler, name, editRoute }) => {

    const [open, setOpen] = useState(false);

    const handleClose = () => {
        setOpen(false);
    };

    return (
        <>
            <div className="flex justify-between items-center gap-3">
                {editRoute !== "review" && (
                    <Link to={`/admin/${editRoute}/${id}`} aria-label="Edit" className="text-brand-600 bg-brand-50 hover:bg-brand-100 hover:shadow-card transition-all w-9 h-9 flex items-center justify-center rounded-xl">
                        <EditIcon fontSize="small" />
                    </Link>
                )}
                <button onClick={() => setOpen(true)} aria-label="Delete" className="text-red-600 bg-red-50 hover:bg-red-100 hover:shadow-card transition-all w-9 h-9 flex items-center justify-center rounded-xl">
                    <DeleteIcon fontSize="small" />
                </button>
            </div>

            <Dialog
                open={open}
                onClose={handleClose}
                aria-labelledby="alert-dialog-title"
            >
                <DialogTitle id="alert-dialog-title">
                    {"Are you sure?"}
                </DialogTitle>
                <DialogContent>
                    <p className="text-gray-500">Do you really want to delete{name && <span className="font-medium">&nbsp;{name}</span>}? This process cannot be undone.</p>
                </DialogContent>
                <DialogActions>
                    <button onClick={handleClose} className="py-2 px-6 rounded-xl font-medium bg-surface-subtle hover:bg-surface-border text-ink-soft transition-colors">Cancel</button>
                    <button onClick={() => deleteHandler(id)} className="py-2 px-6 ml-4 rounded-xl font-semibold bg-red-600 hover:bg-red-700 text-white shadow-soft transition-colors">Delete</button>
                </DialogActions>
            </Dialog>
        </>
    );
};

export default Actions;
