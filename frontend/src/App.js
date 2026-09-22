import WebFont from 'webfontloader';
import Footer from './components/Layouts/Footer/Footer';
import Header from './components/Layouts/Header/Header';
import { Routes, Route, useLocation } from 'react-router-dom';
import { loadUser } from './actions/userAction';
import { useEffect, lazy, Suspense } from 'react';
import { useDispatch } from 'react-redux';
import ProtectedRoute from './Routes/ProtectedRoute';
import Home from './components/Home/Home';
import Loader from './components/Layouts/Loader';

// Route-level code splitting: everything except the landing route (Home)
// and the always-mounted Header/Footer is lazy-loaded so heavy, rarely-used
// chunks (admin charts/data-grid, product details, cart/checkout flow) are
// no longer shipped in the initial bundle.
const Login = lazy(() => import('./components/User/Login'));
const Register = lazy(() => import('./components/User/Register'));
const UpdateProfile = lazy(() => import('./components/User/UpdateProfile'));
const UpdatePassword = lazy(() => import('./components/User/UpdatePassword'));
const ForgotPassword = lazy(() => import('./components/User/ForgotPassword'));
const ResetPassword = lazy(() => import('./components/User/ResetPassword'));
const Account = lazy(() => import('./components/User/Account'));
const ManageAddress = lazy(() => import('./components/User/ManageAddress'));
const MyCoupons = lazy(() => import('./components/User/MyCoupons'));
const MyReviews = lazy(() => import('./components/User/MyReviews'));
const GiftCards = lazy(() => import('./components/User/GiftCards'));
const SavedUpi = lazy(() => import('./components/User/SavedUpi'));
const SavedCards = lazy(() => import('./components/User/SavedCards'));
const Notifications = lazy(() => import('./components/User/Notifications'));
const NotificationPreferences = lazy(() => import('./components/User/NotificationPreferences'));
const ProductDetails = lazy(() => import('./components/ProductDetails/ProductDetails'));
const Products = lazy(() => import('./components/Products/Products'));
const Cart = lazy(() => import('./components/Cart/Cart'));
const Shipping = lazy(() => import('./components/Cart/Shipping'));
const OrderConfirm = lazy(() => import('./components/Cart/OrderConfirm'));
const Payment = lazy(() => import('./components/Cart/Payment'));
const OrderStatus = lazy(() => import('./components/Cart/OrderStatus'));
const OrderSuccess = lazy(() => import('./components/Cart/OrderSuccess'));
const MyOrders = lazy(() => import('./components/Order/MyOrders'));
const OrderDetails = lazy(() => import('./components/Order/OrderDetails'));
const Dashboard = lazy(() => import('./components/Admin/Dashboard'));
const MainData = lazy(() => import('./components/Admin/MainData'));
const OrderTable = lazy(() => import('./components/Admin/OrderTable'));
const UpdateOrder = lazy(() => import('./components/Admin/UpdateOrder'));
const ProductTable = lazy(() => import('./components/Admin/ProductTable'));
const NewProduct = lazy(() => import('./components/Admin/NewProduct'));
const UpdateProduct = lazy(() => import('./components/Admin/UpdateProduct'));
const UserTable = lazy(() => import('./components/Admin/UserTable'));
const UpdateUser = lazy(() => import('./components/Admin/UpdateUser'));
const ReviewsTable = lazy(() => import('./components/Admin/ReviewsTable'));
const Wishlist = lazy(() => import('./components/Wishlist/Wishlist'));
const NotFound = lazy(() => import('./components/NotFound'));
const SellOnFlipkart = lazy(() => import('./components/Seller/SellOnFlipkart'));
const CustomerCare = lazy(() => import('./components/Support/CustomerCare'));
const HelpCenter = lazy(() => import('./components/Support/HelpCenter'));
const MyChats = lazy(() => import('./components/Support/MyChats'));
const Advertise = lazy(() => import('./components/Advertise/Advertise'));
const ContentPage = lazy(() => import('./components/Pages/ContentPage'));
const Sitemap = lazy(() => import('./components/Pages/Sitemap'));
const SupportTickets = lazy(() => import('./components/Admin/SupportTickets'));
const SupportTicketDetails = lazy(() => import('./components/Admin/SupportTicketDetails'));
const CustomerChat = lazy(() => import('./components/Chat/CustomerChat'));
const AdminChatInbox = lazy(() => import('./components/Chat/AdminChatInbox'));

function App() {

  const dispatch = useDispatch();
  const { pathname } = useLocation();

  useEffect(() => {
    WebFont.load({
      google: {
        families: ["Roboto:300,400,500,600,700"]
      },
    });
  }, []);

  useEffect(() => {
    dispatch(loadUser());
  }, [dispatch]);

  // always scroll to top on route/path change
  useEffect(() => {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "smooth"
    });
  }, [pathname])

  // disable right click & devtools shortcuts (registered once, with cleanup)
  useEffect(() => {
    const handleContextMenu = (e) => e.preventDefault();
    const handleKeyDown = (e) => {
      if (e.keyCode === 123) e.preventDefault();
      if (e.ctrlKey && e.shiftKey && e.keyCode === 73) e.preventDefault();
      if (e.ctrlKey && e.shiftKey && e.keyCode === 74) e.preventDefault();
    };
    window.addEventListener("contextmenu", handleContextMenu);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("contextmenu", handleContextMenu);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <>
      <Header />
      <Suspense fallback={<Loader />}>
      {/* Keyed on pathname so each navigation replays a quick fade+rise
          entrance (see `.page-transition` in index.css). Enter-only keeps it
          dependency-free; reduced-motion users get an instant cut. */}
      <div key={pathname} className="page-transition">
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />

        <Route path="/product/:id" element={<ProductDetails />} />
        <Route path="/products" element={<Products />} />
        <Route path="/products/:keyword" element={<Products />} />

        <Route path="/cart" element={<Cart />} />

        {/* order process */}
        <Route path="/shipping" element={
          <ProtectedRoute>
            <Shipping />
          </ProtectedRoute>
        } ></Route>

        <Route path="/order/confirm" element={
          <ProtectedRoute>
            <OrderConfirm />
          </ProtectedRoute>
        } ></Route>

        <Route path="/process/payment" element={
          <ProtectedRoute>
            {/* // stripeApiKey && ( */}
            {/* // <Elements stripe={loadStripe(stripeApiKey)}> */}
            <Payment />
            {/* // </Elements> */}
            {/* ) */}
          </ProtectedRoute>
        } ></Route>

        <Route path="/orders/success" element={<OrderSuccess success={true} />} />
        <Route path="/orders/failed" element={<OrderSuccess success={false} />} />
        {/* order process */}

        <Route path="/order/:id" element={
          <ProtectedRoute>
            <OrderStatus />
          </ProtectedRoute>
        } ></Route>

        <Route path="/orders" element={
          <ProtectedRoute>
            <MyOrders />
          </ProtectedRoute>
        }></Route>

        <Route path="/order_details/:id" element={
          <ProtectedRoute>
            <OrderDetails />
          </ProtectedRoute>
        }></Route>

        <Route path="/account" element={
          <ProtectedRoute>
            <Account />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/addresses" element={
          <ProtectedRoute>
            <ManageAddress />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/coupons" element={
          <ProtectedRoute>
            <MyCoupons />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/reviews" element={
          <ProtectedRoute>
            <MyReviews />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/gift-cards" element={
          <ProtectedRoute>
            <GiftCards />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/upi" element={
          <ProtectedRoute>
            <SavedUpi />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/cards" element={
          <ProtectedRoute>
            <SavedCards />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/notifications" element={
          <ProtectedRoute>
            <Notifications />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/chats" element={
          <ProtectedRoute>
            <MyChats />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/notifications/preferences" element={
          <ProtectedRoute>
            <NotificationPreferences />
          </ProtectedRoute>
        } ></Route>

        <Route path="/account/update" element={
          <ProtectedRoute>
            <UpdateProfile />
          </ProtectedRoute>
        } ></Route>

        <Route path="/password/update" element={
          <ProtectedRoute>
            <UpdatePassword />
          </ProtectedRoute>
        } ></Route>

        <Route path="/password/forgot" element={<ForgotPassword />} />

        <Route path="/password/reset/:token" element={<ResetPassword />} />

        <Route path="/wishlist" element={
          <ProtectedRoute>
            <Wishlist />
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/dashboard" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={0}>
              <MainData />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/orders" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={1}>
              <OrderTable />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/order/:id" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={1}>
              <UpdateOrder />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/products" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={2}>
              <ProductTable />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/new_product" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={3}>
              <NewProduct />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/product/:id" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={2}>
              <UpdateProduct />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/users" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={4}>
              <UserTable />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/user/:id" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={4}>
              <UpdateUser />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/reviews" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={5}>
              <ReviewsTable />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        {/* marketing / support pages (former external links — now our own) */}
        <Route path="/sell" element={<SellOnFlipkart />} />
        <Route path="/advertise" element={<Advertise />} />

        <Route path="/support" element={
          <ProtectedRoute>
            <CustomerCare />
          </ProtectedRoute>
        } ></Route>

        {/* F9 customer live-chat surface (real-time, scope='customer') */}
        <Route path="/chat" element={
          <ProtectedRoute>
            <CustomerChat />
          </ProtectedRoute>
        } ></Route>

        {/* public help & informational pages (former dead footer links) */}
        <Route path="/help-center" element={<HelpCenter />} />
        <Route path="/pages/:slug" element={<ContentPage />} />
        <Route path="/sitemap" element={<Sitemap />} />

        {/* admin support-ticket inbox */}
        <Route path="/admin/support" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={6}>
              <SupportTickets />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="/admin/support/:id" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={6}>
              <SupportTicketDetails />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        {/* F9 admin live-chat inbox (real-time, scope='admin') — the functional
            replacement for the old non-working admin "MyChat" entry. */}
        <Route path="/admin/chat" element={
          <ProtectedRoute isAdmin={true}>
            <Dashboard activeTab={7}>
              <AdminChatInbox />
            </Dashboard>
          </ProtectedRoute>
        } ></Route>

        <Route path="*" element={<NotFound />}></Route>

      </Routes>
      </div>
      </Suspense>
      <Footer />
    </>
  );
}

export default App;
