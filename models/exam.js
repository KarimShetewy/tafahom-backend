// File Path: backend/models/exam.js

const mongoose = require('mongoose');

// تعريف مخطط (Schema) للامتحان
const examSchema = new mongoose.Schema({
    // معرف المعلم الذي أنشأ الامتحان، وهو مرجع لكائن User
    teacherId: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'User', // يشير إلى أن القيمة هي ObjectId من collection المستخدمين 'User'
        required: true 
    }, 
    // اسم الامتحان
    examName: { 
        type: String, 
        required: [true, 'اسم الامتحان مطلوب.'] // رسالة خطأ مخصصة
    },
    // عدد الأسئلة المتوقع
    numQuestions: { 
        type: Number, 
        required: [true, 'عدد الأسئلة مطلوب.'] 
    },
    // مدة الامتحان بالدقائق
    duration: { 
        type: Number, 
        required: [true, 'مدة الامتحان مطلوبة.'] 
    },
    // الصف الدراسي المستهدف
    gradeLevel: { 
        type: String, 
        required: [true, 'الصف الدراسي مطلوب.'] 
    },
    // كود الدخول الخاص بالامتحان (يجب أن يكون فريدًا)
    examCode: { 
        type: String, 
        required: true, 
        unique: true // يضمن عدم تكرار كود الامتحان في قاعدة البيانات
    },
    // حالة الامتحان (هل هو متاح للطلاب أم لا)
    isActive: { 
        type: Boolean, 
        default: true // القيمة الافتراضية عند الإنشاء هي "نشط"
    },
    // تاريخ إنشاء الامتحان
    createdAt: { 
        type: Date, 
        default: Date.now // يتم تعيينه تلقائيًا إلى التاريخ الحالي عند الإنشاء
    },
});

// تصدير النموذج (Model) المبني على المخطط أعلاه
// Mongoose سيقوم بإنشاء collection باسم "exams" (صيغة الجمع من 'Exam') في قاعدة البيانات
module.exports = mongoose.model('Exam', examSchema);