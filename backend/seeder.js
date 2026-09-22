// One-off dev seeder: creates an admin account and a sample product catalog so the
// app is usable locally with a fresh database. Safe to re-run — it upserts the admin
// and replaces the product collection. Run from the project root:  node backend/seeder.js
// Load & validate environment FIRST (absolute path, cwd-independent) before any
// model is required. Replaces the previous relative-path dotenv call.
require('./config/env');
const mongoose = require('mongoose');
const Product = require('./models/productModel');
const User = require('./models/userModel');

const ADMIN = { name: 'Admin', email: 'admin@flipkart.com', password: 'admin12345', gender: 'male', role: 'admin' };

const LOGO = { public_id: 'brand_logo', url: 'https://rukminim1.flixcart.com/www/128/128/promos/30/12/2021/0a7d1f1f.png' };

// Helper to keep each product definition compact while satisfying the schema's required fields.
const make = (name, category, brand, price, cuttedPrice, url, stock = 50, ratings = 4.2) => ({
    name,
    description: `${name} — genuine ${brand} product with full manufacturer warranty. Carefully packed and delivered with Flipkart assured quality.`,
    highlights: [`${brand} quality`, 'Flipkart Assured', '1 Year Warranty', 'Free Delivery'],
    specifications: [
        { title: 'Brand', description: brand },
        { title: 'Category', description: category },
        { title: 'Warranty', description: '1 Year Manufacturer Warranty' },
    ],
    price,
    cuttedPrice,
    images: [{ public_id: `seed_${name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`, url }],
    brand: { name: brand, logo: LOGO },
    category,
    stock,
    warranty: 1,
    ratings,
    numOfReviews: 0,
    reviews: [],
});

const products = [
    make('Apple iPhone 13 (Blue, 128 GB)', 'Mobiles', 'Apple', 59999, 69900, 'https://rukminim1.flixcart.com/image/416/416/ktketu80/mobile/6/n/d/iphone-13-mlpf3hn-a-apple-original-imag6vpyghayhhrh.jpeg'),
    make('Samsung Galaxy S21 FE 5G (Graphite, 128 GB)', 'Mobiles', 'Samsung', 39999, 54999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/mobile/l/4/n/-original-imaggj4qmegfz92h.jpeg'),
    make('Lenovo IdeaPad Slim 3 Core i5 Laptop', 'Laptops', 'Lenovo', 48990, 65890, 'https://rukminim1.flixcart.com/image/416/416/keaaavk0/computer/x/m/y/lenovo-na-laptop-original-imafuzt8r5jqppfn.jpeg'),
    make('HP 15s Ryzen 5 Thin and Light Laptop', 'Laptops', 'HP', 42990, 58999, 'https://rukminim1.flixcart.com/image/416/416/xif0q/computer/r/9/d/-original-imagg8zfwhqkmwhz.jpeg'),
    make('boAt Rockerz 255 Pro+ Bluetooth Headset', 'Electronics', 'boAt', 1299, 4490, 'https://rukminim1.flixcart.com/image/416/416/kskotjk0/headphone/p/c/b/nb120-tehalka-28-hours-playtime-neckband-aroma-original-imag6444my9aegkg.jpeg'),
    make('Fire-Boltt Ninja Smart Watch', 'Electronics', 'Fire-Boltt', 1799, 7999, 'https://rukminim1.flixcart.com/image/416/416/ky0g58w0/smartwatch/v/w/p/33-android-ios-id116-plus-fitpro-yes-original-imagacdfj58fqtgf.jpeg'),
    make('Nike Revolution 6 Running Shoes', 'Fashion', 'Nike', 2995, 4495, 'https://rukminim1.flixcart.com/image/416/416/kjn6qvk0-0/shoe/d/c/v/ck2669-001nike-12-nike-black-white-smoke-grey-original-imafz5vwe5t53z3t.jpeg'),
    make('Safari Trendy 26L Backpack', 'Fashion', 'Safari', 799, 2499, 'https://rukminim1.flixcart.com/image/416/416/jrcdsi80/backpack/n/v/j/jersey-26l-blue-backpack-jersey19cbblu-backpack-safari-original-imaf8yr6yfbbhysk.jpeg'),
    make('Whirlpool 1.5 Ton 3 Star Split AC', 'Appliances', 'Whirlpool', 32990, 45990, 'https://rukminim1.flixcart.com/image/416/416/kxdl3m80/air-conditioner-new/a/h/e/-original-imag9ua4eguhz7vr.jpeg'),
    make('Whirlpool 265 L Frost Free Refrigerator', 'Appliances', 'Whirlpool', 24990, 31990, 'https://rukminim1.flixcart.com/image/416/416/kbgu1e80/refrigerator-new/g/g/r/steel-inverter-technology-whirlpool-original-imafssu7ghxg5zgh.jpeg'),
    make('Bharat Lifestyle 3+1+1 Fabric Sofa Set', 'Home', 'Bharat Lifestyle', 18990, 39990, 'https://rukminim1.flixcart.com/image/416/416/jgcktjk0/sofa-set/z/b/u/grey-jute-nanoblkgr311-3-1-1-bharat-lifestyle-black-grey-original-imaf4myfta6nhkuh.jpeg'),
    make('Induscraft Sheesham Wood Coffee Table', 'Home', 'Induscraft', 6900, 12900, 'https://rukminim1.flixcart.com/image/416/416/jlgwmfk0/coffee-table/c/h/9/rosewood-sheesham-inlct23-induscraft-honey-brown-original-imaf8kc3gprrchxd.jpeg'),
    make('OnePlus Y1S 43 inch Full HD LED TV', 'Electronics', 'OnePlus', 22999, 32999, 'https://rukminim1.flixcart.com/image/416/416/kqidx8w0/television/o/h/9/43fa0a00-oneplus-original-imag4gy9perzvrdv.jpeg'),
    make('Titan Neo Analog Watch For Men', 'Fashion', 'Titan', 2495, 4995, 'https://rukminim1.flixcart.com/image/416/416/ku79vgw0/watch/t/f/y/nn9440nm01-titan-men-original-imag7cvayzwgazbm.jpeg'),
];

const seed = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true });
        console.log('Connected to MongoDB');

        // Ensure an admin user exists (idempotent: update if present, create otherwise).
        let admin = await User.findOne({ email: ADMIN.email });
        if (admin) {
            admin.role = 'admin';
            await admin.save();
            console.log(`Admin already exists: ${ADMIN.email}`);
        } else {
            // Pass the plaintext password — the model's pre-save hook hashes it once.
            admin = await User.create({
                name: ADMIN.name, email: ADMIN.email, gender: ADMIN.gender, role: ADMIN.role,
                password: ADMIN.password,
                avatar: { public_id: 'admin_avatar', url: 'https://placehold.co/150x150?text=Admin' },
            });
            console.log(`Created admin: ${ADMIN.email} / ${ADMIN.password}`);
        }

        await Product.deleteMany({});
        const withOwner = products.map((p) => ({ ...p, user: admin._id }));
        await Product.insertMany(withOwner);
        console.log(`Seeded ${withOwner.length} products across categories.`);

        await mongoose.disconnect();
        console.log('Done.');
        process.exit(0);
    } catch (err) {
        console.error('Seeder failed:', err.message);
        process.exit(1);
    }
};

seed();
