// ============================================================================
// TEST / DEV FIXTURE — NOT production data.
// Sample Flipkart-style catalog used only by backend/devSeeder.js so the app can
// be run and smoke-tested with realistic Indian-context content (₹ prices, real
// brand/category names, plausible stock & ratings).
//
// Owner (`user`) is intentionally NOT set here — productModel requires it, and
// devSeeder injects the seeded admin's _id at insert time.
//
// Every fixture product carries an images[].public_id prefixed `devseed_` so the
// dev seeder can find and clean up ONLY these rows on re-run, without touching
// products created by the real backend/seeder.js or the app.
// ============================================================================

const LOGO = {
    public_id: 'devseed_brand_logo',
    url: 'https://rukminim1.flixcart.com/www/128/128/promos/30/12/2021/0a7d1f1f.png',
};

// Marker used by devSeeder cleanup to scope deletions to fixture products only.
const SEED_TAG = 'devseed_';

// Keeps each product definition compact while satisfying productModel's required
// fields. Mirrors the shape of the helper in backend/seeder.js exactly.
const make = (name, category, brand, price, cuttedPrice, url, stock = 50, ratings = 4.2, numOfReviews = 0) => ({
    name,
    description: `${name} — genuine ${brand} product with full manufacturer warranty. Carefully packed and delivered with Flipkart Assured quality.`,
    highlights: [`${brand} quality`, 'Flipkart Assured', '1 Year Warranty', 'Free Delivery'],
    specifications: [
        { title: 'Brand', description: brand },
        { title: 'Category', description: category },
        { title: 'Warranty', description: '1 Year Manufacturer Warranty' },
    ],
    price,
    cuttedPrice,
    images: [{ public_id: `${SEED_TAG}${name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`, url }],
    brand: { name: brand, logo: LOGO },
    category,
    stock,
    warranty: 1,
    ratings,
    numOfReviews,
    reviews: [],
});

// 16 products across the storefront categories. Distinct from backend/seeder.js
// so this fixture is purely additive when both are run.
const mockProducts = [
    make('Apple iPhone 14 (Midnight, 256 GB)', 'Mobiles', 'Apple', 71999, 79900, 'https://rukminim1.flixcart.com/image/416/416/xif0q/mobile/p/v/9/-original-imaghx9qkmkanu7s.jpeg', 35, 4.6, 1280),
    make('Redmi Note 13 Pro 5G (Coral Purple, 128 GB)', 'Mobiles', 'Redmi', 23999, 27999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/mobile/q/g/o/-original-imagy2gz8hjf9zhz.jpeg', 120, 4.3, 5400),
    make('Realme Narzo 60x 5G (Stellar Green, 128 GB)', 'Mobiles', 'Realme', 13999, 16999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/mobile/d/4/d/-original-imagwfyxfjqf9v6w.jpeg', 90, 4.1, 2100),
    make('ASUS TUF Gaming F15 Core i5 RTX 3050 Laptop', 'Laptops', 'ASUS', 62990, 84990, 'https://rukminim1.flixcart.com/image/416/416/xif0q/computer/v/c/m/-original-imagshfwhfgmtfym.jpeg', 25, 4.4, 870),
    make('Dell Inspiron 15 Core i3 Thin and Light Laptop', 'Laptops', 'Dell', 35990, 49990, 'https://rukminim1.flixcart.com/image/416/416/xif0q/computer/j/r/9/-original-imagxq9fhz9hzr9h.jpeg', 40, 4.0, 640),
    make('Sony WH-CH520 Wireless Bluetooth Headphones', 'Electronics', 'Sony', 3490, 5990, 'https://rukminim1.flixcart.com/image/416/416/xif0q/headphone/k/q/n/-original-imagshg5gz9hzfjf.jpeg', 150, 4.5, 3200),
    make('Noise ColorFit Pro 5 Smart Watch', 'Electronics', 'Noise', 3499, 7999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/smartwatch/k/9/p/-original-imagy8h9zhfjzhgz.jpeg', 200, 4.2, 8900),
    make('Sony Bravia 50 inch 4K Ultra HD Smart LED TV', 'Electronics', 'Sony', 54990, 79900, 'https://rukminim1.flixcart.com/image/416/416/xif0q/television/x/c/q/-original-imagz9hzfhjzhfgz.jpeg', 18, 4.6, 1450),
    make('Puma Smashic Sneakers For Men', 'Fashion', 'Puma', 2099, 3999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/shoe/m/9/q/-original-imagshfqzhf9zhgz.jpeg', 110, 4.1, 980),
    make('Allen Solly Slim Fit Men Cotton Casual Shirt', 'Fashion', 'Allen Solly', 999, 1999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/shirt/q/9/m/-original-imagshf9zhfjzhgz.jpeg', 75, 4.0, 540),
    make('Wildcraft 44L Casual Travel Backpack', 'Fashion', 'Wildcraft', 1299, 2999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/backpack/9/q/m/-original-imagshfzhf9zhgzj.jpeg', 60, 4.3, 1200),
    make('LG 1.5 Ton 5 Star Inverter Split AC', 'Appliances', 'LG', 41990, 58990, 'https://rukminim1.flixcart.com/image/416/416/xif0q/air-conditioner-new/9/q/m/-original-imagshfzhfjzhgzj.jpeg', 22, 4.5, 760),
    make('Samsung 192 L Direct Cool Single Door Refrigerator', 'Appliances', 'Samsung', 14490, 18990, 'https://rukminim1.flixcart.com/image/416/416/xif0q/refrigerator-new/q/9/m/-original-imagshfzhfjzhgzk.jpeg', 33, 4.2, 410),
    make('Prestige IRIS 750 W Mixer Grinder (3 Jars)', 'Appliances', 'Prestige', 2299, 3995, 'https://rukminim1.flixcart.com/image/416/416/xif0q/mixer-grinder/m/9/q/-original-imagshfzhfjzhgzl.jpeg', 140, 4.1, 2700),
    make('Wakefit Orthopedic Memory Foam Mattress (Queen)', 'Home', 'Wakefit', 11999, 24999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/mattress/9/q/m/-original-imagshfzhfjzhgzm.jpeg', 28, 4.4, 6100),
    make('Solimo 4-Door Engineered Wood Wardrobe', 'Home', 'Solimo', 12990, 26999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/wardrobe/q/9/m/-original-imagshfzhfjzhgzn.jpeg', 15, 4.0, 320),
    make('Pigeon Healthifry Digital Air Fryer 4.2L', 'Home', 'Pigeon', 3499, 6995, 'https://rukminim1.flixcart.com/image/416/416/xif0q/air-fryer/9/q/m/-original-imagshfzhfjzhgzo.jpeg', 95, 4.2, 1850),
];

module.exports = { mockProducts, SEED_TAG };
