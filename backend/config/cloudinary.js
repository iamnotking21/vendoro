const cloudinary = require('cloudinary');

// Configures Cloudinary for image uploads.
//
// If real credentials are present in the environment, it wires them up normally.
// If only the shipped placeholder credentials (or none) are present, it installs a
// local development stub so the app stays fully usable offline instead of failing
// every upload with "cloud_name is disabled". The stub echoes data-URI uploads
// straight back (so the image the user picked still displays) and falls back to a
// placeholder URL otherwise. Set real CLOUDINARY_* values in backend/config/config.env
// to switch to real image hosting — no code change required.
const configureCloudinary = () => {
    const cloud_name = process.env.CLOUDINARY_NAME;
    const api_key = process.env.CLOUDINARY_API_KEY;
    const api_secret = process.env.CLOUDINARY_API_SECRET;

    const isPlaceholder =
        !cloud_name || !api_secret ||
        cloud_name === 'store' || api_secret === 'secret_key';

    if (!isPlaceholder) {
        cloudinary.config({ cloud_name, api_key, api_secret });
        return;
    }

    console.warn(
        '\x1b[33m[cloudinary] No real credentials set — using a local upload stub. ' +
        'Image uploads are mocked. Set CLOUDINARY_NAME / CLOUDINARY_API_KEY / ' +
        'CLOUDINARY_API_SECRET in backend/config/config.env to enable real hosting.\x1b[0m'
    );

    const PLACEHOLDER_IMG = 'https://placehold.co/150x150?text=image';
    let counter = 0;

    cloudinary.v2.uploader.upload = async (file) => {
        counter += 1;
        const isDataUri = typeof file === 'string' && file.startsWith('data:');
        const secure_url = isDataUri ? file : PLACEHOLDER_IMG;
        return {
            public_id: `local_dev/${counter}`,
            secure_url,
            url: secure_url,
        };
    };

    cloudinary.v2.uploader.destroy = async () => ({ result: 'ok' });
};

module.exports = configureCloudinary;
