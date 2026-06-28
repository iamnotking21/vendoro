const Cart = require('../models/cartModel');
const Product = require('../models/productModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');

const MAX_QTY = Cart.MAX_QTY_PER_ITEM; // 10
const MAX_ITEMS = Cart.MAX_ITEMS;      // 50

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const toInt = (v) => {
    const n = Number(v);
    return Number.isInteger(n) ? n : NaN;
};

async function getOrCreateCart(userId) {
    let cart = await Cart.findOne({ user: userId });
    if (!cart) cart = await Cart.create({ user: userId, items: [] });
    return cart;
}

// Build the display-ready cart payload. Prices/stock come from the LIVE product
// (never the snapshot or the client); the snapshot is a fallback for a deleted
// product so the line can still render. One query for all products (no N+1).
async function hydrate(cart) {
    const ids = cart.items.map((i) => i.product);
    const products = ids.length
        ? await Product.find({ _id: { $in: ids } }).select('name price cuttedPrice images brand stock')
        : [];
    const byId = new Map(products.map((p) => [String(p._id), p]));

    let subtotal = 0;
    let totalQuantity = 0;
    let hasOutOfStock = false;
    let hasPriceChange = false;

    const items = cart.items.map((item) => {
        const prod = byId.get(String(item.product));
        const available = !!prod && prod.stock > 0;
        const stock = prod ? prod.stock : 0;
        const price = prod ? prod.price : item.priceAtAdd ?? 0;
        const outOfStock = !available;
        const stockLimited = available && prod.stock < item.quantity;
        const priceChanged =
            !!prod && item.priceAtAdd != null && prod.price !== item.priceAtAdd;

        const effectiveQty = outOfStock ? 0 : Math.min(item.quantity, stock);
        const lineTotal = price * effectiveQty;

        subtotal += lineTotal;
        totalQuantity += item.quantity;
        if (outOfStock) hasOutOfStock = true;
        if (priceChanged) hasPriceChange = true;

        return {
            product: String(item.product),
            name: prod ? prod.name : item.nameAtAdd,
            seller: prod ? prod.brand?.name : item.sellerAtAdd,
            price,
            cuttedPrice: prod ? prod.cuttedPrice : undefined,
            image: prod ? prod.images?.[0]?.url : item.imageAtAdd,
            stock,
            quantity: item.quantity,
            lineTotal,
            outOfStock,
            stockLimited,
            maxAvailable: stock,
            priceChanged,
        };
    });

    return { items, subtotal, totalQuantity, hasOutOfStock, hasPriceChange };
}

const snapshotOf = (product) => ({
    nameAtAdd: product.name,
    priceAtAdd: product.price,
    imageAtAdd: product.images?.[0]?.url,
    sellerAtAdd: product.brand?.name,
});

const respond = async (res, cart, status = 200) => {
    cart.updatedAt = new Date();
    await cart.save();
    res.status(status).json({ success: true, cart: await hydrate(cart) });
};

// GET /api/v1/cart
exports.getCart = asyncErrorHandler(async (req, res) => {
    const cart = await getOrCreateCart(req.user.id);
    res.status(200).json({ success: true, cart: await hydrate(cart) });
});

// Reusable: server-computed cart subtotal (live prices, in-stock lines only).
// Used by the coupon preview endpoint so it never trusts a client amount.
exports.getCartSubtotal = async (userId) => {
    const cart = await getOrCreateCart(userId);
    const { subtotal } = await hydrate(cart);
    return subtotal;
};

// POST /api/v1/cart/item  { productId, quantity? }
exports.addCartItem = asyncErrorHandler(async (req, res, next) => {
    const { productId } = req.body;
    const qty = req.body.quantity == null ? 1 : toInt(req.body.quantity);

    if (!Number.isInteger(qty) || qty < 1) {
        return next(new ErrorHandler('Quantity must be a positive integer', 400));
    }

    const product = await Product.findById(productId);
    if (!product) return next(new ErrorHandler('Product not found', 404));
    if (product.stock < 1) return next(new ErrorHandler('Product is out of stock', 400));

    const cart = await getOrCreateCart(req.user.id);
    const existing = cart.items.find((i) => String(i.product) === String(productId));

    if (existing) {
        existing.quantity = clamp(existing.quantity + qty, 1, Math.min(MAX_QTY, product.stock));
    } else {
        if (cart.items.length >= MAX_ITEMS) {
            return next(new ErrorHandler(`Cart cannot hold more than ${MAX_ITEMS} items`, 400));
        }
        cart.items.push({
            product: product._id,
            quantity: clamp(qty, 1, Math.min(MAX_QTY, product.stock)),
            ...snapshotOf(product),
        });
    }

    await respond(res, cart, 201);
});

// PUT /api/v1/cart/item/:productId  { quantity }
exports.setCartItemQty = asyncErrorHandler(async (req, res, next) => {
    const qty = toInt(req.body.quantity);
    if (!Number.isInteger(qty) || qty < 1) {
        return next(new ErrorHandler('Quantity must be a positive integer', 400));
    }

    const cart = await getOrCreateCart(req.user.id);
    const item = cart.items.find((i) => String(i.product) === String(req.params.productId));
    if (!item) return next(new ErrorHandler('Item not in cart', 404));

    const product = await Product.findById(req.params.productId);
    const cap = product ? Math.min(MAX_QTY, product.stock) : MAX_QTY;
    item.quantity = clamp(qty, 1, Math.max(1, cap));

    await respond(res, cart);
});

// DELETE /api/v1/cart/item/:productId
exports.removeCartItem = asyncErrorHandler(async (req, res) => {
    const cart = await getOrCreateCart(req.user.id);
    cart.items = cart.items.filter((i) => String(i.product) !== String(req.params.productId));
    await respond(res, cart);
});

// DELETE /api/v1/cart
exports.clearCart = asyncErrorHandler(async (req, res) => {
    const cart = await getOrCreateCart(req.user.id);
    cart.items = [];
    await respond(res, cart);
});

// POST /api/v1/cart/merge  { items: [{ productId, quantity }] }
// Folds a guest (localStorage) cart into the server cart at login. Unknown/
// deleted/out-of-stock products and malformed entries are skipped silently so a
// stale guest cart can never block login. Quantities sum then clamp to stock.
exports.mergeCart = asyncErrorHandler(async (req, res, next) => {
    const { items } = req.body;
    if (!Array.isArray(items)) {
        return next(new ErrorHandler('items must be an array', 400));
    }

    const cart = await getOrCreateCart(req.user.id);

    // Resolve all referenced products in one query.
    const guestIds = items
        .map((i) => i && i.productId)
        .filter(Boolean);
    const products = guestIds.length
        ? await Product.find({ _id: { $in: guestIds } })
        : [];
    const byId = new Map(products.map((p) => [String(p._id), p]));

    for (const entry of items) {
        if (!entry || !entry.productId) continue;
        const qty = toInt(entry.quantity);
        if (!Number.isInteger(qty) || qty < 1) continue;

        const product = byId.get(String(entry.productId));
        if (!product || product.stock < 1) continue; // skip deleted / out of stock

        const existing = cart.items.find((i) => String(i.product) === String(entry.productId));
        const cap = Math.min(MAX_QTY, product.stock);

        if (existing) {
            existing.quantity = clamp(existing.quantity + qty, 1, cap);
        } else {
            if (cart.items.length >= MAX_ITEMS) continue; // cap new lines only
            cart.items.push({
                product: product._id,
                quantity: clamp(qty, 1, cap),
                ...snapshotOf(product),
            });
        }
    }

    await respond(res, cart);
});
