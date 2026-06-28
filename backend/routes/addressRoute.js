const express = require('express');
const {
    getAddresses,
    addAddress,
    updateAddress,
    deleteAddress,
    setDefaultAddress,
} = require('../controllers/addressController');
const { isAuthenticatedUser } = require('../middlewares/auth');

const router = express.Router();

router.route('/addresses').get(isAuthenticatedUser, getAddresses);

router.route('/address').post(isAuthenticatedUser, addAddress);

router.route('/address/:id')
    .put(isAuthenticatedUser, updateAddress)
    .delete(isAuthenticatedUser, deleteAddress);

router.route('/address/:id/default').put(isAuthenticatedUser, setDefaultAddress);

module.exports = router;
