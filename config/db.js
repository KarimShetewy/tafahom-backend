// File Path: backend/config/db.js

const mongoose = require('mongoose');

/**
 * وظيفة للاتصال بقاعدة البيانات MongoDB Atlas باستخدام async/await.
 * تستخدم الرابط المخزن في متغيرات البيئة لمزيد من الأمان.
 */
const connectDB = async () => {
    try {
        // محاولة الاتصال باستخدام الرابط من ملف .env
        await mongoose.connect(process.env.MONGO_URI, {
            // Options to avoid deprecation warnings (optional but recommended)
            useNewUrlParser: true,
            useUnifiedTopology: true,
        });

        // رسالة تأكيد في الكونسول عند نجاح الاتصال
        console.log('تم الاتصال بقاعدة بيانات MongoDB بنجاح!');

    } catch (err) {
        // طباعة رسالة الخطأ بالتفصيل في الكونسول
        console.error('فشل الاتصال بقاعدة بيانات MongoDB:', err.message);

        // إيقاف عملية التشغيل (الخادم) مع رمز خطأ (1)
        // هذا يمنع تشغيل التطبيق مع اتصال قاعدة بيانات فاشل
        process.exit(1);
    }
};

// تصدير الوظيفة لاستخدامها في ملف server.js الرئيسي
module.exports = connectDB;