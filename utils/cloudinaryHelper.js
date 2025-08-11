// File Path: backend/utils/cloudinaryHelper.js

const cloudinary = require('../config/cloudinary'); // استدعاء Cloudinary الذي تم إعداده

/**
 * وظيفة مساعدة لرفع ملف واحد إلى Cloudinary.
 * تستخدم Promises للتعامل مع العمليات غير المتزامنة.
 * @param {object} file - كائن الملف القادم من Multer (req.file).
 * @param {string} folderName - اسم المجلد الذي سيتم رفع الملف إليه في Cloudinary.
 * @returns {Promise<string|null>} - يعيد رابط URL الآمن للملف أو null.
 */
const uploadFileToCloudinary = (file, folderName) => {
    if (!file) return null;
    
    return new Promise((resolve, reject) => {
        // استخدم .upload_stream للسماح برفع الملف مباشرة من الـ buffer في الذاكرة
        const uploadStream = cloudinary.uploader.upload_stream(
            {
                resource_type: 'auto', // دع Cloudinary يحدد نوع الملف (صورة، صوت، فيديو)
                folder: `ikhtabaratak/${folderName}`,
                // إنشاء اسم فريد للملف لمنع الكتابة فوق الملفات
                public_id: `${Date.now()}-${file.originalname.split('.').slice(0, -1).join('.')}`
            },
            (error, result) => {
                if (error) {
                    console.error('Cloudinary Upload Error:', error);
                    return reject(new Error('فشل رفع الملف.'));
                }
                resolve(result.secure_url);
            }
        );
        // إرسال buffer الملف إلى stream الرفع
        uploadStream.end(file.buffer);
    });
};

module.exports = {
    uploadFileToCloudinary
};