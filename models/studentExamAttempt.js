// File Path: backend/models/studentExamAttempt.js

const mongoose = require('mongoose');

// تعريف مخطط (Schema) لتسجيل محاولة الطالب لأداء امتحان
const studentExamAttemptSchema = new mongoose.Schema({
    // معرف الامتحان الذي يحاول الطالب أداءه (مرجع لكائن Exam)
    examId: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'Exam',
        required: true 
    },
    // كود الامتحان (يتم تخزينه لتسهيل بعض الاستعلامات دون الحاجة لـ populate)
    examCode: { 
        type: String, 
        required: true
    },
    // الاسم الكامل للطالب كما أدخله
    studentFullName: { 
        type: String, 
        required: true
    },
    // رقم هاتف الطالب كما أدخله
    studentPhoneNumber: {
        type: String,
        required: true
    },
    // وقت بدء المحاولة
    startTime: { 
        type: Date, 
        default: Date.now
    },
    // وقت تسليم الإجابات
    submitTime: { 
        type: Date
    },
    // الدرجة النهائية التي حصل عليها الطالب
    score: {
        type: Number 
    },
    // حالة المحاولة الحالية
    status: {
        type: String,
        // قائمة الحالات المسموح بها
        enum: ['in-progress', 'submitted', 'reentry_requested', 'reentry_accepted', 'reentry_rejected'],
        default: 'in-progress'
    },
    // مصفوفة لتخزين إجابات الطالب
    answers: [
        {
            // معرف السؤال الذي تمت الإجابة عليه
            questionId: { 
                type: mongoose.Schema.Types.ObjectId, 
                ref: 'Question' 
            },
            // رقم الخيار الذي اختاره الطالب (للتحقق من الإجابة)
            selectedOptionIndex: { 
                type: Number
            },
            // هل كانت إجابة الطالب صحيحة أم خاطئة (تُحسب عند التسليم)
            isCorrect: {
                type: Boolean
            }
        }
    ],
    // وقت تقديم طلب إعادة الدخول (إذا تم رفض المحاولة الأولى)
    reentryRequestTime: { 
        type: Date
    },
    // معرف المدير أو المعلم الذي عالج طلب إعادة الدخول
    reentryHandledBy: { 
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
});

// تصدير النموذج (Model)
// Mongoose سيقوم بإنشاء collection باسم "studentexamattempts"
module.exports = mongoose.model('StudentExamAttempt', studentExamAttemptSchema);