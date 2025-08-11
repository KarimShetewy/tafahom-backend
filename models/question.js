// File Path: backend/models/question.js

const mongoose = require('mongoose');

// تعريف مخطط (Schema) للسؤال
const questionSchema = new mongoose.Schema({
    // معرف الامتحان الذي ينتمي إليه هذا السؤال (مرجع لكائن Exam)
    examId: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'Exam', // يشير إلى أن القيمة هي ObjectId من collection الامتحانات 'Exam'
        required: true 
    }, 
    // نص السؤال
    questionText: { 
        type: String, 
        required: [true, 'نص السؤال مطلوب.'] 
    },
    // عدد النقاط أو الدرجة المخصصة للسؤال
    points: { 
        type: Number, 
        required: [true, 'درجة السؤال مطلوبة.'] 
    },
    // مصفوفة (Array) تحتوي على كائنات (objects) تمثل خيارات الإجابة
    options: [
        { 
            // نص الخيار
            text: { 
                type: String, 
                required: true 
            }, 
            // يحدد ما إذا كان هذا هو الخيار الصحيح
            isCorrect: { 
                type: Boolean, 
                required: true 
            }, 
            // رابط الصورة المرفقة مع الخيار (اختياري)
            imageUrl: { 
                type: String 
            } 
        }
    ],
    // رابط الصورة المرفقة مع السؤال نفسه (اختياري)
    questionImage: { 
        type: String 
    },
    // نص الشرح للإجابة الصحيحة (اختياري وميزة للمشتركين)
    explanationText: { 
        type: String 
    },
    // رابط صورة الشرح (اختياري وميزة للمشتركين)
    explanationImage: { 
        type: String 
    },
    // رابط ملف صوتي للشرح (اختياري وميزة للمشتركين)
    explanationAudio: { 
        type: String 
    },
    // تاريخ إنشاء السؤال
    createdAt: { 
        type: Date, 
        default: Date.now 
    },
});

// تصدير النموذج (Model) المبني على المخطط أعلاه
// Mongoose سيقوم بإنشاء collection باسم "questions"
module.exports = mongoose.model('Question', questionSchema);