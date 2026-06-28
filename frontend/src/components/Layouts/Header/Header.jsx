import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import Searchbar from './Searchbar';
import logo from '../../../assets/images/logo.png';
import PrimaryDropDownMenu from './PrimaryDropDownMenu';
import SecondaryDropDownMenu from './SecondaryDropDownMenu';
import NotificationBell from './NotificationBell';
import { useCallback, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import useDropdown from '../../../hooks/useDropdown';

const Header = () => {

  const { isAuthenticated, user } = useSelector((state) => state.user);

  const { cartItems } = useSelector(state => state.cart);

  const [togglePrimaryDropDown, setTogglePrimaryDropDown] = useState(false);
  const [toggleSecondaryDropDown, setToggleSecondaryDropDown] = useState(false);

  const primaryTriggerRef = useRef(null);
  const primaryMenuRef = useRef(null);
  const secondaryTriggerRef = useRef(null);
  const secondaryMenuRef = useRef(null);

  const closePrimary = useCallback(() => setTogglePrimaryDropDown(false), []);
  const closeSecondary = useCallback(() => setToggleSecondaryDropDown(false), []);

  useDropdown(togglePrimaryDropDown, closePrimary, primaryTriggerRef, primaryMenuRef);
  useDropdown(toggleSecondaryDropDown, closeSecondary, secondaryTriggerRef, secondaryMenuRef);

  return (

    <header className="bg-brand-gradient fixed top-0 py-2.5 w-full z-40 shadow-header">

      {/* <!-- navbar container --> */}
      <div className="w-full sm:w-9/12 px-1 sm:px-4 m-auto flex justify-between items-center relative">

        {/* <!-- logo & search container --> */}
        <div className="flex items-center flex-1">
          <Link className="h-7 mr-1 sm:mr-6 shrink-0 transition-transform duration-200 hover:scale-105" to="/" aria-label="Flipkart home">
            <img draggable="false" className="h-full w-full object-contain" src={logo} alt="Flipkart Logo" />
          </Link>

          <Searchbar />
        </div>
        {/* <!-- logo & search container --> */}

        {/* <!-- right navs --> */}
        <nav className="flex items-center justify-between ml-1 sm:ml-0 gap-0.5 sm:gap-7 relative" aria-label="User account">

          {isAuthenticated === false ?
            <Link to="/login" className="px-4 sm:px-10 py-1.5 text-brand-600 bg-white font-semibold rounded-md shadow-sm cursor-pointer transition-all duration-200 hover:shadow-md hover:-translate-y-px active:translate-y-0">Login</Link>
            :
            (
              <button ref={primaryTriggerRef} type="button" aria-haspopup="true" aria-expanded={togglePrimaryDropDown} aria-label="Account menu" className="userDropDown flex items-center text-white font-semibold gap-1 cursor-pointer px-2 py-1 rounded-md transition-colors hover:bg-white/10" onClick={() => setTogglePrimaryDropDown(!togglePrimaryDropDown)}>{user.name && user.name.split(" ", 1)}
                <span>{togglePrimaryDropDown ? <ExpandLessIcon sx={{ fontSize: "16px" }} /> : <ExpandMoreIcon sx={{ fontSize: "16px" }} />}</span>
              </button>
            )
          }

          {togglePrimaryDropDown && <PrimaryDropDownMenu ref={primaryMenuRef} setTogglePrimaryDropDown={setTogglePrimaryDropDown} user={user} />}

          <button ref={secondaryTriggerRef} type="button" aria-haspopup="true" aria-expanded={toggleSecondaryDropDown} className="moreDropDown hidden sm:flex items-center text-white font-semibold gap-1 cursor-pointer px-2 py-1 rounded-md transition-colors hover:bg-white/10" onClick={() => setToggleSecondaryDropDown(!toggleSecondaryDropDown)}>More
            <span>{toggleSecondaryDropDown ? <ExpandLessIcon sx={{ fontSize: "16px" }} /> : <ExpandMoreIcon sx={{ fontSize: "16px" }} />}</span>
          </button>

          {toggleSecondaryDropDown && <SecondaryDropDownMenu ref={secondaryMenuRef} setToggleSecondaryDropDown={setToggleSecondaryDropDown} />}

          {isAuthenticated && <NotificationBell />}

          <Link to="/cart" className="flex items-center text-white font-semibold gap-2 relative px-2 py-1 rounded-md transition-colors hover:bg-white/10" aria-label={`Cart, ${cartItems.length} items`}>
            <span><ShoppingCartIcon /></span>
            {cartItems.length > 0 &&
              // `key` retriggers the pop animation whenever the count changes,
              // giving instant visual feedback on add/remove-to-cart.
              <div key={cartItems.length} className="w-5 h-5 bg-accent-500 text-white text-xs font-bold rounded-full absolute -top-1 left-4 flex justify-center items-center ring-2 ring-white shadow-sm animate-pop" aria-hidden="true">
                {cartItems.length}
              </div>
            }
            Cart
          </Link>
        </nav>
        {/* <!-- right navs --> */}

      </div>
      {/* <!-- navbar container --> */}
    </header>
  )
};

export default Header;
