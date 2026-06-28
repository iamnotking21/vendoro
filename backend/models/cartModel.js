const mongoose = require('mongoose');

const MAX_QTY_PER_ITEM = 10;
const MAX_ITEMS = 50;

// A cart line REFERENCES the product (live price/stock looked up on read) and
// keeps an add-time snapshot used ONLY as a display fallback when the product is
// later deleted. Money math always uses the live product price, never the snapshot.
const cartItemSchema = new mongoose.Schema(
    {
        product: {
            type: mongoose.Schema.ObjectId,
            ref: 'Product',
            required: true,
        },
        quantity: {
            type: Number,
            required: true,
            min: 1,
            max: MAX_QTY_PER_ITEM,
            default: 1,
        },
        // snapshot (fallback only)
        nameAtAdd: String,
        priceAtAdd: Number,
        imageAtAdd: String,
        sellerAtAdd: String,
    },
    { _id: false }
);

// Exactly one cart document per user (enforced by the unique index below).
// Save-for-later lives in the same document so cart <-> saved moves are a single
// atomic write.
const cartSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
        unique: true,
    },
    items: [cartItemSchema],
    savedForLater: [cartItemSchema],
    updatedAt: {
        type: Date,
        default: Date.now,
    },
});

cartSchema.statics.MAX_QTY_PER_ITEM = MAX_QTY_PER_ITEM;
cartSchema.statics.MAX_ITEMS = MAX_ITEMS;

module.exports = mongoose.model('Cart', cartSchema);
