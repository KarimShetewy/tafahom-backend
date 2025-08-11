// File Path: backend/models/user.js

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// تعريف مخطط (Schema) للمستخدم (معلم، مدير)
const userSchema = new mongoose.Schema({
    // --- البيانات الأساسية ---
    name: { 
        type: String, 
        required: [true, 'الاسم مطلوب.']
    },
    phone: { 
        type: String, 
        required: [true, 'رقم الهاتف مطلوب.']
    },
    email: { 
        type: String, 
        required: [true, 'البريد الإلكتروني مطلوب.'], 
        unique: true, // يضمن عدم تكرار البريد الإلكتروني
        lowercase: true // يتم تحويل البريد الإلكتروني إلى أحرف صغيرة دائمًا لضمان التناسق
    },
    password: { 
        type: String, 
        required: [true, 'كلمة المرور مطلوبة.'] 
    },

    // --- الصلاحيات والحالة ---
    role: { 
        type: String, 
        enum: ['teacher', 'student', 'admin'], 
        required: true 
    },
    accountStatus: { 
        type: String, 
        enum: ['pending', 'approved', 'rejected', 'suspended'], 
        default: 'pending' // الحساب يكون قيد المراجعة افتراضيًا عند التسجيل
    },

    // --- بيانات إضافية للتسجيل ---
    idCardFrontUrl: { type: String },
    idCardBackUrl: { type: String },
    governorate: { 
        type: String, 
        required: true 
    },
    address: { 
        type: String, 
        required: true 
    },
    gender: { 
        type: String, 
        enum: ['male', 'female'], 
        required: true 
    },
    age: { 
        type: Number, 
        required: true 
    },

    // --- بيانات الاشتراك والتخصيص ---
    subscription: {
        plan: { 
            type: String, 
            enum: ['none', 'free', 'monthly', 'quarterly', 'yearly', 'exam_5_pack', 'exam_10_pack', 'lifetime'], 
            default: 'none' 
        },
        status: { 
            type: String, 
            enum: ['inactive', 'pending', 'active', 'expired', 'rejected'], 
            default: 'inactive' 
        },
        startDate: { type: Date },
        endDate: { type: Date },
        remainingExams: { type: Number, default: 0 },
        paymentScreenshotUrl: { type: String }
    },
    theme: {
        primaryColor: { type: String, default: '#e2613d' },
        backgroundColor: { type: String, default: '#f8fafc' },
    },

    // --- بيانات تلقائية ---
    createdAt: { 
        type: Date, 
        default: Date.now 
    },
});

/**
 * Middleware يتم تنفيذه "قبل" حفظ أي مستند جديد أو معدل.
 * يقوم بتشفير (Hashing) كلمة المرور تلقائيًا إذا تم تعديلها.
 */
userSchema.pre('save', async function(next) {
    // تحقق مما إذا كانت كلمة المرور قد تغيرت (أو كانت مستندًا جديدًا)
    if (this.isModified('password')) {
        // قم بتشفير كلمة المرور الجديدة باستخدام 10 جولات من الـ salting
        this.password = await bcrypt.hash(this.password, 10);
    }
    // انتقل إلى الخطوة التالية (وهي الحفظ الفعلي)
    next();
});

// تصدير النموذج (Model)
// Mongoose سيقوم بإنشاء collection باسم "users"
module.exports = mongoose.model('User', userSchema);