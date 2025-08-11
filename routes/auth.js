// File Path: backend/routes/auth.js

const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');

// استيراد الوسائط (Middleware)
const { authenticateToken } = require('../middleware/auth');

// استيراد نماذج قاعدة البيانات (Models)
const User = require('../models/user');

// استيراد وظيفة الرفع إلى Cloudinary
// نفترض وجود ملف helper للوظائف المساعدة
const { uploadFileToCloudinary } = require('../utils/cloudinaryHelper'); // سيتم إنشاء هذا الملف

// إعداد Multer لتلقي الملفات في الذاكرة
const upload = multer({ storage: multer.memoryStorage() });

// --------------------------------------------------------------------
// APIs: Auth (مسارات المصادقة والتسجيل)
// --------------------------------------------------------------------

// POST /api/auth/register - تسجيل حساب معلم جديد
router.post('/register', upload.fields([
    { name: 'idCardFront', maxCount: 1 },
    { name: 'idCardBack', maxCount: 1 }
]), async (req, res) => {
    const { email, password, name, phone, governorate, address, gender, age } = req.body;
    
    // التحقق من وجود الملفات
    if (!req.files || !req.files.idCardFront || !req.files.idCardBack) {
        return res.status(400).json({ message: 'الرجاء إرفاق صور البطاقة الشخصية.' });
    }

    if (!email || !password || !name || !phone || !governorate || !address || !gender || !age) {
        return res.status(400).json({ message: 'الرجاء توفير جميع البيانات المطلوبة.' });
    }

    try {
        const existingUser = await User.findOne({ email: email.toLowerCase() });
        if (existingUser) return res.status(400).json({ message: 'هذا البريد الإلكتروني مستخدم بالفعل.' });

        // رفع الصور إلى Cloudinary بالتوازي لتحسين الأداء
        const [frontUrl, backUrl] = await Promise.all([
            uploadFileToCloudinary(req.files.idCardFront[0], 'id_cards'),
            uploadFileToCloudinary(req.files.idCardBack[0], 'id_cards')
        ]);

        if (!frontUrl || !backUrl) return res.status(500).json({ message: 'حدث خطأ أثناء رفع صور البطاقة.' });

        const newUser = new User({
            name, phone, email, password, // سيتم تشفير كلمة المرور تلقائيًا بواسطة الـ middleware في الموديل
            role: 'teacher',
            idCardFrontUrl: frontUrl,
            idCardBackUrl: backUrl,
            governorate, address, gender, age
        });

        await newUser.save();
        const token = jwt.sign({ userId: newUser._id, role: newUser.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
        
        res.status(201).json({ message: 'تم إنشاء الحساب بنجاح! سيتم مراجعة بياناتك قريباً.', token });

    } catch (error) {
        console.error("Registration Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء إنشاء الحساب.' });
    }
});

// POST /api/auth/login - تسجيل الدخول
router.post('/login', async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'الرجاء توفير البريد الإلكتروني وكلمة المرور.' });

    try {
        const user = await User.findOne({ email: email.toLowerCase() });
        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({ message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
        }

        if (user.role === 'teacher') {
            switch (user.accountStatus) {
                case 'pending': return res.status(403).json({ message: 'حسابك ما زال قيد المراجعة. لا يمكنك تسجيل الدخول بعد.' });
                case 'rejected': return res.status(403).json({ message: 'تم رفض طلب انضمامك. لا يمكنك تسجيل الدخول.' });
                case 'suspended': return res.status(403).json({ message: 'تم إيقاف حسابك مؤقتاً. يرجى التواصل مع الإدارة.' });
            }
        }
        
        const token = jwt.sign({ userId: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
        res.status(200).json({ message: 'تم تسجيل الدخول بنجاح!', token, role: user.role });

    } catch (error) {
        console.error("Login Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء تسجيل الدخول.' });
    }
});

// GET /api/auth/status - التحقق من حالة المصادقة للمستخدم الحالي
router.get('/status', authenticateToken, async (req, res) => {
    try {
        // req.user يأتي من وسيط authenticateToken ويحتوي على userId
        const user = await User.findById(req.user.userId).select('-password');
        if (!user) return res.status(404).json({ authenticated: false, message: 'المستخدم غير موجود.' });
        
        res.status(200).json({ authenticated: true, user: user });
    } catch (error) {
        console.error("Auth Status Error:", error);
        res.status(500).json({ authenticated: false, message: 'حدث خطأ في الخادم.' });
    }
});

// تصدير الراوتر لاستخدامه في ملف server.js
module.exports = router;