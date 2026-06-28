const User = require('../models/userModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');

const MAX_ADDRESSES = 10;

// Public shape: expose `id`, never `_id`/`__v`.
const serialize = (a) => ({
    id: a._id,
    address: a.address,
    city: a.city,
    state: a.state,
    country: a.country,
    pincode: a.pincode,
    phoneNo: a.phoneNo,
    isDefault: a.isDefault,
});

// Validate the shippingInfo-shaped payload. pincode = 6 digits, phoneNo = 10
// digits (matches the order checkout contract).
function validateAddress(body) {
    const { address, city, state, country, pincode, phoneNo } = body;
    if (!address || !city || !state || !country || pincode == null || phoneNo == null) {
        return 'Please provide address, city, state, country, pincode and phoneNo';
    }
    if (!/^\d{6}$/.test(String(pincode))) return 'Pincode must be 6 digits';
    if (!/^\d{10}$/.test(String(phoneNo))) return 'Phone number must be 10 digits';
    return null;
}

const pick = (body) => ({
    address: body.address,
    city: body.city,
    state: body.state,
    country: body.country,
    pincode: Number(body.pincode),
    phoneNo: Number(body.phoneNo),
});

// GET /api/v1/addresses
exports.getAddresses = asyncErrorHandler(async (req, res) => {
    const user = await User.findById(req.user.id);
    res.status(200).json({
        success: true,
        addresses: user.addresses.map(serialize),
    });
});

// POST /api/v1/address
exports.addAddress = asyncErrorHandler(async (req, res, next) => {
    const error = validateAddress(req.body);
    if (error) return next(new ErrorHandler(error, 400));

    const user = await User.findById(req.user.id);
    if (user.addresses.length >= MAX_ADDRESSES) {
        return next(new ErrorHandler(`You can save at most ${MAX_ADDRESSES} addresses`, 400));
    }

    // First address is always default; an explicit isDefault clears the others.
    const makeDefault = user.addresses.length === 0 || req.body.isDefault === true;
    if (makeDefault) user.addresses.forEach((a) => { a.isDefault = false; });

    user.addresses.push({ ...pick(req.body), isDefault: makeDefault });
    await user.save();

    const created = user.addresses[user.addresses.length - 1];
    res.status(201).json({
        success: true,
        address: serialize(created),
        addresses: user.addresses.map(serialize),
    });
});

// PUT /api/v1/address/:id  (isDefault changes go through the dedicated endpoint)
exports.updateAddress = asyncErrorHandler(async (req, res, next) => {
    const error = validateAddress(req.body);
    if (error) return next(new ErrorHandler(error, 400));

    const user = await User.findById(req.user.id);
    const addr = user.addresses.id(req.params.id);
    if (!addr) return next(new ErrorHandler('Address not found', 404));

    Object.assign(addr, pick(req.body));
    await user.save();

    res.status(200).json({
        success: true,
        address: serialize(addr),
        addresses: user.addresses.map(serialize),
    });
});

// DELETE /api/v1/address/:id
exports.deleteAddress = asyncErrorHandler(async (req, res, next) => {
    const user = await User.findById(req.user.id);
    const addr = user.addresses.id(req.params.id);
    if (!addr) return next(new ErrorHandler('Address not found', 404));

    const wasDefault = addr.isDefault;
    user.addresses.pull(addr._id);

    // Preserve the exactly-one-default invariant: if we removed the default and
    // addresses remain, promote the first one.
    if (wasDefault && user.addresses.length > 0) {
        user.addresses[0].isDefault = true;
    }
    await user.save();

    res.status(200).json({
        success: true,
        addresses: user.addresses.map(serialize),
    });
});

// PUT /api/v1/address/:id/default
exports.setDefaultAddress = asyncErrorHandler(async (req, res, next) => {
    const user = await User.findById(req.user.id);
    const addr = user.addresses.id(req.params.id);
    if (!addr) return next(new ErrorHandler('Address not found', 404));

    user.addresses.forEach((a) => { a.isDefault = false; });
    addr.isDefault = true;
    await user.save();

    res.status(200).json({
        success: true,
        addresses: user.addresses.map(serialize),
    });
});
