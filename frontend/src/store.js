import { createStore, combineReducers, applyMiddleware, compose } from 'redux';
import thunk from 'redux-thunk';
import { composeWithDevTools } from 'redux-devtools-extension';
import { forgotPasswordReducer, profileReducer, userReducer, allUsersReducer, userDetailsReducer } from './reducers/userReducer';
import { newProductReducer, newReviewReducer, productDetailsReducer, productReducer, productsReducer, productReviewsReducer, reviewReducer } from './reducers/productReducer';
import { cartReducer } from './reducers/cartReducer';
import { saveForLaterReducer } from './reducers/saveForLaterReducer';
import { allOrdersReducer, myOrdersReducer, newOrderReducer, orderDetailsReducer, orderReducer, paymentStatusReducer } from './reducers/orderReducer';
import { wishlistReducer } from './reducers/wishlistReducer';
import { addressReducer } from './reducers/addressReducer';
import { couponReducer, availableCouponsReducer } from './reducers/couponReducer';
import { myReviewsReducer } from './reducers/myReviewsReducer';
import { giftCardReducer } from './reducers/giftCardReducer';
import { upiReducer } from './reducers/upiReducer';
import { cardReducer } from './reducers/cardReducer';
import { sellerApplicationReducer } from './reducers/sellerReducer';
import { supportReducer, adminSupportReducer } from './reducers/supportReducer';
import { adLeadReducer } from './reducers/adLeadReducer';
import { notificationReducer } from './reducers/notificationReducer';
import { chatReducer } from './reducers/chatReducer';

const reducer = combineReducers({
    user: userReducer,
    profile: profileReducer,
    forgotPassword: forgotPasswordReducer,
    products: productsReducer,
    productDetails: productDetailsReducer,
    newReview: newReviewReducer,
    cart: cartReducer,
    saveForLater: saveForLaterReducer,
    newOrder: newOrderReducer,
    myOrders: myOrdersReducer,
    paymentStatus: paymentStatusReducer,
    orderDetails: orderDetailsReducer,
    allOrders: allOrdersReducer,
    order: orderReducer,
    newProduct: newProductReducer,
    product: productReducer,
    users: allUsersReducer,
    userDetails: userDetailsReducer,
    reviews: productReviewsReducer,
    review: reviewReducer,
    wishlist: wishlistReducer,
    address: addressReducer,
    coupon: couponReducer,
    availableCoupons: availableCouponsReducer,
    myReviews: myReviewsReducer,
    giftCards: giftCardReducer,
    savedUpi: upiReducer,
    savedCards: cardReducer,
    sellerApplication: sellerApplicationReducer,
    support: supportReducer,
    adminSupport: adminSupportReducer,
    adLead: adLeadReducer,
    notifications: notificationReducer,
    chat: chatReducer,
});

let initialState = {
    cart: {
        cartItems: localStorage.getItem('cartItems')
            ? JSON.parse(localStorage.getItem('cartItems'))
            : [],
        shippingInfo: localStorage.getItem("shippingInfo")
            ? JSON.parse(localStorage.getItem("shippingInfo"))
            : {},
    },
    saveForLater: {
        saveForLaterItems: localStorage.getItem('saveForLaterItems')
            ? JSON.parse(localStorage.getItem('saveForLaterItems'))
            : [],
    },
    wishlist: {
        wishlistItems: localStorage.getItem('wishlistItems')
            ? JSON.parse(localStorage.getItem('wishlistItems'))
            : [],
    },
};

const middleware = [thunk];

const composeEnhancers =
    process.env.NODE_ENV !== 'production' ? composeWithDevTools : compose;

const store = createStore(
    reducer,
    initialState,
    composeEnhancers(applyMiddleware(...middleware))
);

export default store;
