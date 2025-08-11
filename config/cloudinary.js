// File Path: backend/config/cloudinary.js

const cloudinary = require('cloudinary').v2;

// تهيئة خدمة Cloudinary باستخدام متغيرات البيئة لمزيد من الأمان
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

// تصدير كائن Cloudinary المهيّأ لاستخدامه في باقي أجزاء التطبيق
module.exports = cloudinary;