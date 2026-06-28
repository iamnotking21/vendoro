import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import PriceSidebar from './PriceSidebar';
import Stepper from './Stepper';
import { useSnackbar } from 'notistack';
import { saveShippingInfo } from '../../actions/cartAction';
import { getAddresses, addAddress } from '../../actions/addressAction';
import { useNavigate } from 'react-router-dom';
import MetaData from '../Layouts/MetaData';
import states from '../../utils/states';

const Shipping = () => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { cartItems } = useSelector((state) => state.cart);
    const { shippingInfo } = useSelector((state) => state.cart);
    const { isAuthenticated } = useSelector((state) => state.user);
    const { addresses } = useSelector((state) => state.address);

    const [address, setAddress] = useState(shippingInfo.address);
    const [city, setCity] = useState(shippingInfo.city);
    const [country, setCountry] = useState('IN');
    const [state, setState] = useState(shippingInfo.state);
    const [pincode, setPincode] = useState(shippingInfo.pincode);
    const [phoneNo, setPhoneNo] = useState(shippingInfo.phoneNo);
    const [saveToBook, setSaveToBook] = useState(false);

    // Load the saved address book for logged-in users and preselect the default.
    useEffect(() => {
        if (isAuthenticated) {
            dispatch(getAddresses());
        }
    }, [dispatch, isAuthenticated]);

    // Fill the form from a saved address card.
    const selectAddress = (a) => {
        setAddress(a.address);
        setCity(a.city);
        setState(a.state);
        setPincode(String(a.pincode));
        setPhoneNo(String(a.phoneNo));
        setSaveToBook(false);
    };

    const shippingSubmit = async (e) => {
        e.preventDefault();

        if (String(phoneNo).length !== 10) {
            enqueueSnackbar("Invalid Phone Number", { variant: "error" });
            return;
        }

        const info = { address, city, country, state, pincode, phoneNo };
        dispatch(saveShippingInfo(info));

        // Optionally persist the entered address to the user's address book.
        if (isAuthenticated && saveToBook) {
            try {
                await dispatch(addAddress({ address, city, state, country: 'India', pincode, phoneNo }));
                enqueueSnackbar("Address saved to your address book", { variant: "success" });
            } catch (err) {
                // non-fatal — checkout still proceeds with the entered address
            }
        }

        navigate("/order/confirm");
    }

    return (
        <>
            <MetaData title="Flipkart: Shipping Details" />
            <main className="w-full mt-20 bg-surface-muted min-h-screen pb-6">

                {/* <!-- row --> */}
                <div className="flex flex-col sm:flex-row gap-3.5 w-full sm:w-11/12 mt-0 sm:mt-4 m-auto sm:mb-7 overflow-hidden animate-fade-in">

                    {/* <!-- cart column --> */}
                    <div className="flex-1">

                        <Stepper activeStep={1}>
                            <div className="w-full bg-white">

                                {isAuthenticated && addresses && addresses.length > 0 && (
                                    <div className="flex flex-col gap-2 px-1 sm:px-8 pt-4">
                                        <span className="font-medium text-sm text-gray-500">Saved Addresses</span>
                                        <div className="flex flex-col gap-2">
                                            {addresses.map((a) => (
                                                <button
                                                    type="button"
                                                    key={a.id}
                                                    onClick={() => selectAddress(a)}
                                                    className="text-left border rounded-md p-3 text-sm hover:border-primary-blue transition"
                                                >
                                                    <span className="font-medium">{a.address}, {a.city}</span>
                                                    {a.isDefault && (
                                                        <span className="ml-2 text-xs text-primary-blue font-medium">DEFAULT</span>
                                                    )}
                                                    <span className="block text-gray-500">{a.state} - {a.pincode}, {a.phoneNo}</span>
                                                </button>
                                            ))}
                                        </div>
                                        <span className="text-xs text-gray-400 mt-1">Pick one to autofill, or enter a new address below.</span>
                                    </div>
                                )}

                                <form onSubmit={shippingSubmit} autoComplete="off" className="flex flex-col justify-start gap-3 w-full sm:w-3/4 mx-1 sm:mx-8 my-4">

                                    <TextField
                                        value={address}
                                        onChange={(e) => setAddress(e.target.value)}
                                        fullWidth
                                        label="Address"
                                        variant="outlined"
                                        required
                                    />

                                    <div className="flex gap-6">
                                        <TextField
                                            value={pincode}
                                            onChange={(e) => setPincode(e.target.value)}
                                            type="number"
                                            label="Pincode"
                                            fullWidth
                                            variant="outlined"
                                            required
                                        />
                                        <TextField
                                            value={phoneNo}
                                            onChange={(e) => setPhoneNo(e.target.value)}
                                            type="number"
                                            label="Phone No"
                                            fullWidth
                                            variant="outlined"
                                            required
                                        />
                                    </div>

                                    <div className="flex gap-6">
                                        <TextField
                                            value={city}
                                            onChange={(e) => setCity(e.target.value)}
                                            label="City"
                                            fullWidth
                                            variant="outlined"
                                            required
                                        />
                                        <TextField
                                            label="Landmark (Optional)"
                                            fullWidth
                                            variant="outlined"
                                        />
                                    </div>

                                    <div className="flex gap-6">

                                        <FormControl fullWidth>
                                            <InputLabel id="country-select">Country</InputLabel>
                                            <Select
                                                labelId="country-select"
                                                id="country-select"
                                                defaultValue={country}
                                                disabled
                                                label="Country"
                                                // onChange={(e) => setCountry(e.target.value)}
                                            >
                                                <MenuItem value={'IN'}>India</MenuItem>
                                            </Select>
                                        </FormControl>

                                        <FormControl fullWidth disabled={country ? false : true}>
                                            <InputLabel id="state-select">State</InputLabel>
                                            <Select
                                                labelId="state-select"
                                                id="state-select"
                                                value={state}
                                                label="State"
                                                onChange={(e) => setState(e.target.value)}
                                                required
                                            >
                                                {states.map((item) => (
                                                    <MenuItem key={item.code} value={item.code}>{item.name}</MenuItem>
                                                ))}
                                            </Select>
                                        </FormControl>

                                    </div>

                                    {isAuthenticated && (
                                        <label className="flex items-center gap-2 text-sm text-gray-600 select-none">
                                            <input
                                                type="checkbox"
                                                checked={saveToBook}
                                                onChange={(e) => setSaveToBook(e.target.checked)}
                                            />
                                            Save this address to my address book
                                        </label>
                                    )}

                                    <button type="submit" className="bg-accent-gradient w-full sm:w-1/3 my-2 py-3.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase outline-none transition-shadow">save and deliver here</button>
                                </form>
                            </div>
                        </Stepper>
                    </div>

                    <PriceSidebar cartItems={cartItems} />
                </div>
            </main>
        </>
    );
};

export default Shipping;
