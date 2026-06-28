const express = require('express');
const {
    getCart,
    addCartItem,
    setCartItemQty,
    removeCartItem,
    clearCart,
    mergeCart,
} = require('../controllers/cartController');
const { isAuthenticatedUser } = require('../middlewares/auth');

const router = express.Router();

router.route('/cart')
    .get(isAuthenticatedUser, getCart)
    .delete(isAuthenticatedUser, clearCart);

router.route('/cart/item').post(isAuthenticatedUser, addCartItem);

router.route('/cart/item/:productId')
    .put(isAuthenticatedUser, setCartItemQty)
    .delete(isAuthenticatedUser, removeCartItem);

router.route('/cart/merge').post(isAuthenticatedUser, mergeCart);

module.exports = router;
