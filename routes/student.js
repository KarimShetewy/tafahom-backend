// File Path: backend/routes/student.js

const express = require('express');
const router = express.Router();

// لا نحتاج وسائط المصادقة هنا لأن هذه المسارات إما عامة أو لا تتطلب حساب مستخدم

// استيراد نماذج قاعدة البيانات (Models)
const Exam = require('../models/exam');
const Question = require('../models/question');
const StudentExamAttempt = require('../models/studentExamAttempt');

// --------------------------------------------------------------------
// API: مسار عام لجلب تفاصيل الامتحان قبل الدخول
// --------------------------------------------------------------------

// GET /api/student/public/exam-details/:examCode - (متاح للجميع)
router.get('/public/exam-details/:examCode', async (req, res) => {
    try {
        const exam = await Exam.findOne({ examCode: req.params.examCode.toUpperCase() })
            .populate({ path: 'teacherId', select: 'name theme' });

        if (!exam || !exam.isActive) {
            return res.status(404).json({ message: 'الامتحان غير موجود أو غير نشط حالياً.' });
        }
        
        res.status(200).json({
            teacherName: exam.teacherId.name,
            examName: exam.examName,
            theme: exam.teacherId.theme,
            examId: exam._id
        });
    } catch (error) {
        console.error("Fetch Public Exam Details Error:", error);
        res.status(500).json({ message: "حدث خطأ في الخادم." });
    }
});

// --------------------------------------------------------------------
// APIs: مسارات خاصة بتجربة الطالب أثناء الامتحان
// --------------------------------------------------------------------

// POST /api/student/exam-entry - تسجيل الدخول للامتحان
router.post('/exam-entry', async (req, res) => {
    const { examCode, fullName, phoneNumber } = req.body;
    if (!examCode || !fullName || !phoneNumber) return res.status(400).json({ message: 'الرجاء توفير كود الامتحان، الاسم الكامل، ورقم الهاتف.' });

    try {
        const exam = await Exam.findOne({ examCode: examCode.toUpperCase() });
        if (!exam) return res.status(404).json({ message: 'كود الامتحان غير صحيح أو الامتحان غير موجود.' });
        if (!exam.isActive) return res.status(403).json({ message: 'هذا الامتحان غير نشط حالياً.' });

        let attempt = await StudentExamAttempt.findOne({ examId: exam._id, studentPhoneNumber: phoneNumber });

        if (attempt) {
            // منطق معالجة المحاولات السابقة
            switch(attempt.status) {
                case 'in-progress': return res.status(200).json({ message: 'تم استئناف جلستك الحالية!', attemptId: attempt._id });
                case 'submitted':
                case 'reentry_rejected':
                    attempt.status = 'reentry_requested';
                    attempt.reentryRequestTime = new Date();
                    await attempt.save();
                    return res.status(403).json({ message: 'لقد أديت هذا الامتحان. تم إرسال طلب إعادة دخول للمشرف.' });
                case 'reentry_requested':
                    return res.status(403).json({ message: 'تم إرسال طلب إعادة دخول بالفعل. يرجى انتظار الموافقة.' });
                case 'reentry_accepted':
                     attempt.status = 'in-progress';
                     attempt.studentFullName = fullName; // تحديث الاسم في حال تغير
                     await attempt.save();
                     return res.status(200).json({ message: 'تم قبول طلبك. يمكنك الآن بدء الامتحان.', attemptId: attempt._id });
            }
        }
        
        // إنشاء محاولة جديدة
        const newAttempt = new StudentExamAttempt({
            examId: exam._id, examCode: exam.examCode,
            studentFullName: fullName, studentPhoneNumber: phoneNumber,
            status: 'in-progress'
        });
        await newAttempt.save();
        
        res.status(201).json({ message: 'تم تسجيل دخولك للامتحان بنجاح!', attemptId: newAttempt._id });

    } catch (error) {
        console.error("Exam Entry Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء معالجة طلب دخول الامتحان.' });
    }
});

// GET /api/student/take-exam/:attemptId - جلب بيانات الامتحان والأسئلة لبدء الحل
router.get('/take-exam/:attemptId', async (req, res) => {
    try {
        const attempt = await StudentExamAttempt.findById(req.params.attemptId);
        if(!attempt || attempt.status !== 'in-progress') return res.status(403).json({message: 'لا يمكنك الوصول لهذا الامتحان حالياً.'});

        const exam = await Exam.findById(attempt.examId, 'examName duration isActive').populate('teacherId', 'theme');
        if (!exam || !exam.isActive) return res.status(404).json({ message: 'الامتحان الأصلي غير موجود أو غير نشط.' });
        
        const questions = await Question.find({ examId: attempt.examId });
        // إزالة الإجابات الصحيحة وبيانات الشرح قبل إرسالها للطالب
        const questionsForStudent = questions.map(q => {
            const { options, explanationText, explanationImage, explanationAudio, ...rest } = q.toObject();
            return {
                ...rest,
                options: options.map(opt => ({ _id: opt._id, text: opt.text, imageUrl: opt.imageUrl }))
            };
        });
        
        res.status(200).json({ exam, questions: questionsForStudent, attempt });

    } catch(error){
        console.error("Take Exam Data Fetch Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب بيانات الامتحان.' });
    }
});


// POST /api/student/submit-exam - تسليم إجابات الامتحان
router.post('/submit-exam', async (req, res) => {
    const { attemptId, answers } = req.body;
    if (!attemptId || !answers) return res.status(400).json({ message: 'بيانات التسليم غير مكتملة.' });

    try {
        const attempt = await StudentExamAttempt.findById(attemptId);
        if (!attempt || attempt.status !== 'in-progress') return res.status(400).json({ message: 'محاولة الامتحان غير صالحة أو تم تسليمها بالفعل.' });
        
        const questions = await Question.find({ examId: attempt.examId });
        const questionsMap = new Map(questions.map(q => [q._id.toString(), q]));
        
        let score = 0;
        const processedAnswers = answers.map(ans => {
            const question = questionsMap.get(ans.questionId);
            let isCorrect = false;
            if (question) {
                const correctOption = question.options.find(opt => opt.isCorrect);
                if (correctOption && correctOption._id.toString() === ans.selectedOptionId) {
                    isCorrect = true;
                    score += question.points;
                }
            }
            return { questionId: ans.questionId, selectedOptionId: ans.selectedOptionId, isCorrect };
        });

        attempt.submitTime = new Date();
        attempt.score = score;
        attempt.answers = processedAnswers;
        attempt.status = 'submitted';
        await attempt.save();

        res.status(200).json({ message: 'تم تسليم الامتحان بنجاح!', attemptId: attempt._id });
    } catch (error) {
        console.error("Submit Exam Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء تسليم الامتحان.' });
    }
});

// GET /api/student/results/:attemptId - عرض صفحة النتائج بعد التسليم
router.get('/results/:attemptId', async (req, res) => {
    try {
        const attempt = await StudentExamAttempt.findById(req.params.attemptId).populate('examId', 'examName');
        if (!attempt) return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });
        if (attempt.status === 'in-progress') return res.status(403).json({message: 'يجب تسليم الامتحان أولاً لعرض النتيجة.'});
        
        const allQuestions = await Question.find({ examId: attempt.examId._id });
        const totalPoints = allQuestions.reduce((sum, q) => sum + q.points, 0);
        
        res.status(200).json({
            studentScore: attempt.score, totalPoints,
            studentFullName: attempt.studentFullName, examName: attempt.examId.examName,
            attemptId: attempt._id
        });
    } catch (error) {
        console.error("Fetch Student Results Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب نتيجة الامتحان.' });
    }
});

// GET /api/student/review/:attemptId - عرض صفحة مراجعة الأخطاء
router.get('/review/:attemptId', async (req, res) => {
    try {
        const attempt = await StudentExamAttempt.findById(req.params.attemptId).populate({
            path: 'examId',
            select: 'teacherId',
            populate: { path: 'teacherId', select: 'subscription' }
        });
        if (!attempt) return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });

        const isTeacherSubscribed = attempt.examId.teacherId.subscription.status === 'active' && attempt.examId.teacherId.subscription.plan !== 'free';
        const incorrectAnswers = attempt.answers.filter(a => !a.isCorrect);
        const incorrectQuestionIds = incorrectAnswers.map(a => a.questionId);
        
        if (incorrectQuestionIds.length === 0) {
            return res.status(200).json({ incorrectQuestions: [], message: 'لقد أجبت على جميع الأسئلة بشكل صحيح!' });
        }
        
        const fullIncorrectQuestions = await Question.find({ '_id': { $in: incorrectQuestionIds } });
        const reviewData = fullIncorrectQuestions.map(question => {
            const studentAnswer = incorrectAnswers.find(a => a.questionId.equals(question._id));
            let questionObject = question.toObject();
            if (!isTeacherSubscribed) {
                // حذف حقول الشرح إذا لم يكن المعلم مشتركًا
                delete questionObject.explanationText;
                delete questionObject.explanationImage;
                delete questionObject.explanationAudio;
            }
            return {
                ...questionObject,
                studentSelectedOptionId: studentAnswer?.selectedOptionId
            };
        });
        
        res.status(200).json({ incorrectQuestions: reviewData });
    } catch (error) {
        console.error("Fetch Review Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب بيانات المراجعة.' });
    }
});


module.exports = router;