// ============================================================================
// TEST / DEV FIXTURE — NOT production data.
// Sample customer accounts used only by backend/devSeeder.js.
//
// Passwords are PLAINTEXT here on purpose: devSeeder creates each user with
// User.create(), which fires userModel's pre('save') bcrypt hook and hashes the
// password exactly once — the SAME hashing path the real app uses. Never store
// pre-hashed values here or they'd be double-hashed and login would fail.
//
// All emails use the @flipkart.test domain so devSeeder can find and clean up
// ONLY these accounts (and their carts/orders/returns) on re-run.
//
// Saved addresses are embedded inline (userModel.addresses[] -> addressSchema).
// Exactly one address per user has isDefault: true, matching the controller rule.
// ============================================================================

// Shared, easy-to-remember dev password for every mock customer (>= 8 chars).
const DEV_PASSWORD = 'Test@1234';

const mockUsers = [
    {
        name: 'Aarav Sharma',
        email: 'aarav@flipkart.test',
        gender: 'male',
        password: DEV_PASSWORD,
        role: 'user',
        avatar: { public_id: 'devseed_avatar_aarav', url: 'https://placehold.co/150x150?text=Aarav' },
        addresses: [
            {
                address: '12, Brigade Road, Shanti Nagar',
                city: 'Bengaluru',
                state: 'Karnataka',
                country: 'India',
                pincode: 560027,
                phoneNo: 9845012345,
                isDefault: true,
            },
        ],
    },
    {
        name: 'Diya Patel',
        email: 'diya@flipkart.test',
        gender: 'female',
        password: DEV_PASSWORD,
        role: 'user',
        avatar: { public_id: 'devseed_avatar_diya', url: 'https://placehold.co/150x150?text=Diya' },
        addresses: [
            {
                address: '45, C.G. Road, Navrangpura',
                city: 'Ahmedabad',
                state: 'Gujarat',
                country: 'India',
                pincode: 380009,
                phoneNo: 9925067890,
                isDefault: true,
            },
            {
                address: '88, SG Highway, Bodakdev',
                city: 'Ahmedabad',
                state: 'Gujarat',
                country: 'India',
                pincode: 380054,
                phoneNo: 9925067890,
                isDefault: false,
            },
        ],
    },
    {
        name: 'Rohan Mehta',
        email: 'rohan@flipkart.test',
        gender: 'male',
        password: DEV_PASSWORD,
        role: 'user',
        avatar: { public_id: 'devseed_avatar_rohan', url: 'https://placehold.co/150x150?text=Rohan' },
        addresses: [
            {
                address: '7, Linking Road, Bandra West',
                city: 'Mumbai',
                state: 'Maharashtra',
                country: 'India',
                pincode: 400050,
                phoneNo: 9820098200,
                isDefault: true,
            },
        ],
    },
    {
        name: 'Ananya Iyer',
        email: 'ananya@flipkart.test',
        gender: 'female',
        password: DEV_PASSWORD,
        role: 'user',
        avatar: { public_id: 'devseed_avatar_ananya', url: 'https://placehold.co/150x150?text=Ananya' },
        addresses: [
            {
                address: '23, T. Nagar, Pondy Bazaar',
                city: 'Chennai',
                state: 'Tamil Nadu',
                country: 'India',
                pincode: 600017,
                phoneNo: 9789012345,
                isDefault: true,
            },
        ],
    },
    {
        name: 'Kabir Singh',
        email: 'kabir@flipkart.test',
        gender: 'male',
        password: DEV_PASSWORD,
        role: 'user',
        avatar: { public_id: 'devseed_avatar_kabir', url: 'https://placehold.co/150x150?text=Kabir' },
        addresses: [
            {
                address: '101, Connaught Place, Block A',
                city: 'New Delhi',
                state: 'Delhi',
                country: 'India',
                pincode: 110001,
                phoneNo: 9810054321,
                isDefault: true,
            },
        ],
    },
];

// Domain marker used by devSeeder cleanup to scope deletions to fixture users.
const MOCK_EMAIL_DOMAIN = '@flipkart.test';

module.exports = { mockUsers, DEV_PASSWORD, MOCK_EMAIL_DOMAIN };
