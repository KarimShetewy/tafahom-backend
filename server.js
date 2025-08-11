// backend/server.js

// --------------------------------------------------------------------
// استيراد المكتبات الأساسية
// --------------------------------------------------------------------
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const rateLimit = require('express-rate-limit');
const pdf = require('pdf-parse');
const mammoth = require('mammoth');
const { GoogleGenerativeAI } = require('@google/generative-ai'); // تم تصحيح اسم الحزمة

const app = express();
const port = process.env.PORT || 3000;

// --------------------------------------------------------------------
// إعدادات وبيانات حساسة من ملف .env
// --------------------------------------------------------------------
const jwtSecret = process.env.JWT_SECRET;
const mongoURI = process.env.MONGO_URI;
const geminiApiKey = process.env.GEMINI_API_KEY;

// --------------------------------------------------------------------
// تهيئة خدمة Cloudinary لتخزين الملفات
// --------------------------------------------------------------------
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

// --------------------------------------------------------------------
// الاتصال بقاعدة بيانات MongoDB
// --------------------------------------------------------------------
mongoose.connect(mongoURI)
    .then(() => console.log('تم الاتصال بقاعدة بيانات MongoDB بنجاح!'))
    .catch(err => console.error('خطأ في الاتصال بـ MongoDB:', err));

// --------------------------------------------------------------------
// تعريف مخططات MongoDB (Schemas)
// --------------------------------------------------------------------

const userSchema = new mongoose.Schema({
    name: { type: String, required: true },
    phone: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['teacher', 'student', 'admin'], required: true },
    accountStatus: { type: String, enum: ['pending', 'approved', 'rejected', 'suspended'], default: 'pending' },
    idCardFrontUrl: { type: String },
    idCardBackUrl: { type: String },
    subscription: {
        plan: { type: String, enum: ['none', 'free', 'monthly', 'quarterly', 'yearly', 'exam_5_pack', 'exam_10_pack', 'lifetime'], default: 'none' },
        status: { type: String, enum: ['inactive', 'pending', 'active', 'expired', 'rejected'], default: 'inactive' },
        startDate: { type: Date },
        endDate: { type: Date },
        remainingExams: { type: Number, default: 0 },
        paymentScreenshotUrl: { type: String }
    },
    governorate: { type: String, required: true },
    address: { type: String, required: true },
    gender: { type: String, enum: ['male', 'female'], required: true },
    age: { type: Number, required: true },
    theme: {
        primaryColor: { type: String, default: '#e2613d' },
        backgroundColor: { type: String, default: '#f8fafc' },
    },
    createdAt: { type: Date, default: Date.now },
});
userSchema.pre('save', async function(next) {
    if (this.isModified('password')) { this.password = await bcrypt.hash(this.password, 10); }
    next();
});
const User = mongoose.model('User', userSchema);

const examSchema = new mongoose.Schema({
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    examName: { type: String, required: true },
    numQuestions: { type: Number, required: true },
    duration: { type: Number, required: true },
    gradeLevel: { type: String, required: true },
    examCode: { type: String, required: true, unique: true },
    isActive: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now },
});
const Exam = mongoose.model('Exam', examSchema);

const questionSchema = new mongoose.Schema({
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true },
    questionText: { type: String, required: true },
    points: { type: Number, required: true },
    options: [{ text: { type: String, required: true }, isCorrect: { type: Boolean, required: true }, imageUrl: { type: String } }],
    questionImage: { type: String },
    explanationText: { type: String },
    explanationImage: { type: String },
    explanationAudio: { type: String },
    createdAt: { type: Date, default: Date.now },
});
const Question = mongoose.model('Question', questionSchema);

const studentExamAttemptSchema = new mongoose.Schema({
    examId: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true },
    examCode: { type: String, required: true },
    studentFullName: { type: String, required: true },
    studentPhoneNumber: { type: String, required: true },
    startTime: { type: Date, default: Date.now },
    submitTime: { type: Date },
    score: { type: Number },
    status: { type: String, enum: ['in-progress', 'submitted', 'reentry_requested', 'reentry_accepted', 'reentry_rejected'], default: 'in-progress' },
    answers: [{ questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question' }, selectedOptionId: { type: mongoose.Types.ObjectId }, isCorrect: { type: Boolean } }],
    reentryRequestTime: { type: Date },
    reentryHandledBy: { type: mongoose.Types.ObjectId, ref: 'User' },
    cheatLogs: [{ 
        eventType: { type: String, required: true }, 
        timestamp: { type: Date, default: Date.now } 
    }],
});
const StudentExamAttempt = mongoose.model('StudentExamAttempt', studentExamAttemptSchema);

const feedbackSchema = new mongoose.Schema({
    name: { type: String, required: true },
    email: { type: String, required: true },
    messageType: { type: String, enum: ['complaint', 'suggestion', 'other'], required: true },
    messageText: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
});
const Feedback = mongoose.model('Feedback', feedbackSchema);

const bookSchema = new mongoose.Schema({
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true },
    bookUrl: { type: String, required: true },
    pageCount: { type: Number },
    extractedText: { type: String },
    createdAt: { type: Date, default: Date.now },
});
const Book = mongoose.model('Book', bookSchema);


// --------------------------------------------------------------------
// Middleware (الوسائط والبرمجيات الوسيطة)
// --------------------------------------------------------------------

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: 'لقد استنفذت عدد الطلبات المسموح به، يرجى المحاولة مرة أخرى بعد 15 دقيقة.'
});
const loginLimiter = rateLimit({
    windowMs: 30 * 60 * 1000,
    max: 10,
    message: 'لقد أجريت محاولات تسجيل دخول كثيرة جداً، يرجى المحاولة مرة أخرى بعد 30 دقيقة.'
});

const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (token == null) return res.status(401).json({ message: 'غير مصرح لك بالدخول.' });
    jwt.verify(token, jwtSecret, (err, user) => {
        if (err) return res.status(403).json({ message: 'رمز مصادقة غير صالح.' });
        req.user = user;
        next();
    });
};

const isAdmin = (req, res, next) => (req.user?.role === 'admin') ? next() : res.status(403).json({ message: 'ليس لديك صلاحيات المدير.' });
const isTeacher = (req, res, next) => (req.user?.role === 'teacher') ? next() : res.status(403).json({ message: 'ليس لديك صلاحيات المعلم.' });
const upload = multer({ storage: multer.memoryStorage() });

app.use(cors());
app.use(express.json());
app.use('/api/', apiLimiter);
app.get('/', (req, res) => res.send('مرحباً بك في الواجهة الخلفية لمنصة تفاهم!'));

// --------------------------------------------------------------------
// Helper Functions (وظائف مساعدة)
// --------------------------------------------------------------------
const uploadFileToCloudinary = async (file, folderName) => {
    if (!file) return null;
    return new Promise((resolve, reject) => {
        cloudinary.uploader.upload_stream({
            resource_type: 'auto', folder: `ikhtabaratak/${folderName}`,
            public_id: `${Date.now()}-${file.originalname.split('.').slice(0, -1).join('.')}`
        }, (error, result) => {
            if (error) return reject(error);
            resolve(result.secure_url);
        }).end(file.buffer);
    });
};

const planPrices = {
    monthly: 400, quarterly: 1400, yearly: 3600,
    exam_5_pack: 200, exam_10_pack: 350, lifetime: 5000,
    free: 0, none: 0
};

// تهيئة عميل Gemini
const genAI = new GoogleGenerativeAI(geminiApiKey);


// --------------------------------------------------------------------
// APIs: Auth (مسارات المصادقة والتسجيل)
// --------------------------------------------------------------------

app.post('/api/register', loginLimiter, upload.fields([
    { name: 'idCardFront', maxCount: 1 }, { name: 'idCardBack', maxCount: 1 }
]), async (req, res) => {
    const { email, password, name, phone, governorate, address, gender, age } = req.body;
    if (!email || !password || !name || !phone || !governorate || !address || !gender || !age || !req.files.idCardFront || !req.files.idCardBack) {
        return res.status(400).json({ message: 'الرجاء توفير جميع البيانات المطلوبة.' });
    }
    try {
        const existingUser = await User.findOne({ email });
        if (existingUser) return res.status(400).json({ message: 'هذا البريد الإلكتروني مستخدم بالفعل.' });
        const frontUrl = await uploadFileToCloudinary(req.files.idCardFront[0], 'id_cards');
        const backUrl = await uploadFileToCloudinary(req.files.idCardBack[0], 'id_cards');
        if (!frontUrl || !backUrl) return res.status(500).json({ message: 'حدث خطأ أثناء رفع صور البطاقة.' });
        const newUser = new User({ name, phone, email, password, role: 'teacher', idCardFrontUrl: frontUrl, idCardBackUrl: backUrl, governorate, address, gender, age });
        await newUser.save();
        res.status(201).json({ message: 'تم إنشاء الحساب بنجاح! سيتم مراجعة بياناتك قريباً.' });
    } catch (error) {
        console.error("Registration Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء إنشاء الحساب.' });
    }
});

app.post('/api/login', loginLimiter, async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'الرجاء توفير البريد الإلكتروني وكلمة المرور.' });
    try {
        const user = await User.findOne({ email });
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
        const token = jwt.sign({ userId: user._id, role: user.role }, jwtSecret, { expiresIn: '7d' });
        res.status(200).json({ message: 'تم تسجيل الدخول بنجاح!', token, role: user.role });
    } catch (error) {
        console.error("Login Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء تسجيل الدخول.' });
    }
});

app.get('/api/auth-status', authenticateToken, async (req, res) => {
    try {
        const user = await User.findById(req.user.userId).select('-password');
        if (!user) return res.status(404).json({ authenticated: false, message: 'المستخدم غير موجود.' });
        res.json({ authenticated: true, user: user });
    } catch (error) {
        console.error("Auth Status Error:", error);
        res.status(500).json({ authenticated: false, message: 'حدث خطأ في الخادم.' });
    }
});

// --------------------------------------------------------------------
// APIs: Admin
// --------------------------------------------------------------------
app.get('/api/admin/users', authenticateToken, isAdmin, async (req, res) => {
    try {
        const users = await User.find({}).select('-password').sort({ createdAt: -1 });
        res.status(200).json({ users });
    } catch(error) {
        console.error("Error fetching all users:", error);
        res.status(500).json({ message: 'حدث خطأ في جلب المستخدمين.' });
    }
});
app.delete('/api/admin/users/:userId', authenticateToken, isAdmin, async (req, res) => {
    try {
        const userId = req.params.userId;
        const userToDelete = await User.findById(userId);
        if (!userToDelete) return res.status(404).json({ message: "لم يتم العثور على المستخدم." });
        if (userToDelete._id.toString() === req.user.userId) return res.status(400).json({ message: "لا يمكن للمدير حذف حسابه بنفسه."});
        await User.findByIdAndDelete(userId);
        res.status(200).json({ message: "تم حذف المستخدم بنجاح." });
    } catch (error) {
        console.error(`Error deleting user ${req.params.userId}:`, error);
        res.status(500).json({ message: "حدث خطأ أثناء حذف المستخدم." });
    }
});
app.get('/api/admin/pending-teachers', authenticateToken, isAdmin, async (req, res) => {
    try {
        const teachers = await User.find({ role: 'teacher', accountStatus: 'pending' });
        res.status(200).json({ teachers });
    } catch(error) {
        console.error("Error fetching pending teachers:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب طلبات المعلمين." });
    }
});
app.put('/api/admin/teacher-approval/:teacherId', authenticateToken, isAdmin, async (req, res) => {
    try {
        const { action } = req.body;
        if (!['approve', 'reject'].includes(action)) return res.status(400).json({ message: "الإجراء غير صالح." });
        const newStatus = (action === 'approve') ? 'approved' : 'rejected';
        const update = { $set: { accountStatus: newStatus } };
        if(newStatus === 'approved') {
            update['$set']['subscription.plan'] = 'free';
            update['$set']['subscription.status'] = 'active';
        }
        const updatedTeacher = await User.findByIdAndUpdate(req.params.teacherId, update, { new: true });
        if(!updatedTeacher) return res.status(404).json({ message: "لم يتم العثور على المعلم."});
        res.status(200).json({ message: `تم ${action === 'approve' ? 'الموافقة على' : 'رفض'} حساب المعلم بنجاح.` });
    } catch (error) {
        console.error("Error handling teacher approval:", error);
        res.status(500).json({ message: "حدث خطأ في الخادم." });
    }
});
app.put('/api/admin/users/:userId/status', authenticateToken, isAdmin, async (req, res) => {
    try {
        const { role, accountStatus } = req.body;
        const updateData = {};
        if (role && ['teacher', 'admin'].includes(role)) updateData.role = role;
        if (accountStatus && ['approved', 'suspended'].includes(accountStatus)) updateData.accountStatus = accountStatus;
        const updatedUser = await User.findByIdAndUpdate(req.params.userId, { $set: updateData }, { new: true });
        if(!updatedUser) return res.status(404).json({ message: 'المستخدم غير موجود.' });
        res.status(200).json({ message: 'تم تحديث حالة المستخدم بنجاح.'});
    } catch(error) {
        console.error(`Error updating user ${req.params.userId}:`, error);
        res.status(500).json({ message: 'حدث خطأ في تحديث حالة المستخدم.' });
    }
});
app.post('/api/admin/users/:userId/reset-password', authenticateToken, isAdmin, async (req, res) => {
    try {
        const { userId } = req.params;
        const userToUpdate = await User.findById(userId);
        if (!userToUpdate) {
            return res.status(404).json({ message: 'المستخدم غير موجود.' });
        }
        
        const newPassword = Math.random().toString(36).slice(-8);
        userToUpdate.password = newPassword;
        await userToUpdate.save();
        
        res.status(200).json({ message: 'تم إعادة تعيين كلمة السر بنجاح.', newPassword });
    } catch (error) {
        console.error(`Error resetting password for user ${req.params.userId}:`, error);
        res.status(500).json({ message: 'حدث خطأ أثناء إعادة تعيين كلمة السر.' });
    }
});
app.get('/api/admin/pending-subscriptions', authenticateToken, isAdmin, async (req, res) => {
    try {
        const pendingTeachers = await User.find({ 'subscription.status': 'pending' }).select('-password -idCardFrontUrl -idCardBackUrl');
        res.status(200).json({ requests: pendingTeachers });
    } catch(error) {
        console.error("Error fetching pending subscriptions:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب طلبات الاشتراك.' });
    }
});
app.put('/api/admin/subscriptions/:teacherId/status', authenticateToken, isAdmin, async (req, res) => {
    try {
        const { status } = req.body;
        if (!['active', 'rejected'].includes(status)) return res.status(400).json({ message: 'الحالة المرسلة غير صالحة.' });
        const teacher = await User.findById(req.params.teacherId);
        if (!teacher || teacher.subscription.status !== 'pending') return res.status(404).json({ message: 'لم يتم العثور على طلب اشتراك معلق لهذا المعلم.' });
        const update = { 'subscription.status': status };
        if (status === 'active') {
            const now = new Date();
            update['subscription.startDate'] = now;
            let endDate = new Date(now);
            switch (teacher.subscription.plan) {
                case 'monthly': endDate.setMonth(endDate.getMonth() + 1); break;
                case 'quarterly': endDate.setMonth(endDate.getMonth() + 4); break;
                case 'yearly': endDate.setFullYear(endDate.getFullYear() + 1); break;
                case 'exam_5_pack': update['subscription.remainingExams'] = 5; endDate = null; break;
                case 'exam_10_pack': update['subscription.remainingExams'] = 10; endDate = null; break;
                case 'lifetime': endDate = null; break;
            }
            if (endDate) update['subscription.endDate'] = endDate;
        }
        await User.findByIdAndUpdate(req.params.teacherId, { $set: update });
        res.status(200).json({ message: `تم ${status === 'active' ? 'قبول وتفعيل' : 'رفض'} الاشتراك بنجاح.` });
    } catch(error) {
        console.error("Error handling subscription status:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء معالجة الطلب.' });
    }
});
app.get('/api/admin/statistics', authenticateToken, isAdmin, async (req, res) => {
    try {
        const [teachersCount, uniqueStudentsCount, examsCount, submittedAttemptsCount] = await Promise.all([
            User.countDocuments({ role: 'teacher' }),
            StudentExamAttempt.distinct('studentPhoneNumber').then(phoneNumbers => phoneNumbers.length),
            Exam.countDocuments(),
            StudentExamAttempt.countDocuments({ status: 'submitted' })
        ]);
        res.status(200).json({ teachersCount, studentsCount: uniqueStudentsCount, examsCount, submittedAttemptsCount });
    } catch (error) {
        console.error("Error fetching statistics:", error);
        res.status(500).json({ message: "حدث خطأ في الخادم أثناء جلب الإحصائيات." });
    }
});
app.get('/api/admin/analytics/users-by-governorate', authenticateToken, isAdmin, async(req, res) => {
    try {
        const governorateStats = await User.aggregate([ { $match: { role: 'teacher' } }, { $group: { _id: '$governorate', userCount: { $sum: 1 } } }, { $sort: { userCount: -1 } }, { $project: { _id: 0, governorate: '$_id', count: '$userCount' } } ]);
        res.status(200).json(governorateStats);
    } catch (error) {
        console.error("Error fetching governorate stats:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب إحصائيات المحافظات." });
    }
});
app.get('/api/admin/analytics/revenue-last-30-days', authenticateToken, isAdmin, async (req, res) => {
    try {
        const now = new Date();
        const thirtyDaysAgo = new Date(new Date().setDate(now.getDate() - 30));
        const recentActiveSubscriptions = await User.find({ 'subscription.status': 'active', 'subscription.startDate': { $gte: thirtyDaysAgo } });
        let revenueLast30Days = 0;
        recentActiveSubscriptions.forEach(user => { revenueLast30Days += (planPrices[user.subscription.plan] || 0); });
        res.status(200).json({ revenueLast30Days });
    } catch (error) {
        console.error("Error fetching last 30 days revenue:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب أرباح آخر 30 يومًا." });
    }
});
app.get('/api/admin/analytics/revenue-details', authenticateToken, isAdmin, async(req, res) => {
    try {
        const activeSubscriptions = await User.find({ 'subscription.status': 'active' });
        let totalRevenue = 0; const revenueBreakdown = {};
        activeSubscriptions.forEach(user => {
            const plan = user.subscription.plan; const price = planPrices[plan] || 0;
            totalRevenue += price;
            if (revenueBreakdown[plan]) { revenueBreakdown[plan].count += 1; revenueBreakdown[plan].revenue += price; } 
            else { revenueBreakdown[plan] = { count: 1, revenue: price }; }
        });
        const breakdownArray = Object.keys(revenueBreakdown).map(plan => ({ plan, ...revenueBreakdown[plan] })).sort((a,b) => b.revenue - a.revenue);
        res.status(200).json({ totalRevenue, breakdown: breakdownArray });
    } catch (error) {
        console.error("Error fetching revenue details:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب تفاصيل الأرباح." });
    }
});
app.get('/api/admin/feedback', authenticateToken, isAdmin, async (req, res) => {
    try {
        const feedback = await Feedback.find({}).sort({ createdAt: -1 });
        res.status(200).json({ feedback });
    } catch (error) {
        console.error("Error fetching feedback:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب الشكاوى والاقتراحات." });
    }
});


// --------------------------------------------------------------------
// APIs: Teacher
// --------------------------------------------------------------------
app.post('/api/teacher/create-exam', authenticateToken, isTeacher, async (req, res) => {
    const { examName, numQuestions, duration, gradeLevel } = req.body;
    if (!examName || !numQuestions || !duration || !gradeLevel) return res.status(400).json({ message: 'الرجاء توفير جميع بيانات الامتحان المطلوبة.' });
    try {
        const teacher = await User.findById(req.user.userId);
        if (!teacher) return res.status(404).json({ message: 'لم يتم العثور على حساب المعلم.' });
        
        const { plan, status, remainingExams } = teacher.subscription;
        const isExamPackActive = ['exam_5_pack', 'exam_10_pack'].includes(plan) && status === 'active';
        if (isExamPackActive && remainingExams <= 0) {
            return res.status(403).json({ message: 'لقد استهلكت جميع الامتحانات في باقتك. يرجى التجديد.' });
        }
        
        const examCode = Math.random().toString(36).substring(2, 8).toUpperCase();
        const newExam = new Exam({ teacherId: req.user.userId, examName, numQuestions, duration, gradeLevel, examCode, isActive: true });
        await newExam.save();

        if (isExamPackActive) {
            teacher.subscription.remainingExams -= 1;
            await teacher.save();
        }
        res.status(201).json({ message: 'تم إنشاء الامتحان بنجاح!', examId: newExam._id, examCode: newExam.examCode });
    } catch (error) {
        console.error("Create Exam Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء إنشاء الامتحان.' });
    }
});
app.post('/api/teacher/exams/:examId/questions', authenticateToken, isTeacher, upload.fields([ { name: 'questionImage', maxCount: 1 }, { name: 'optionImage0', maxCount: 1 }, { name: 'optionImage1', maxCount: 1 }, { name: 'optionImage2', maxCount: 1 }, { name: 'optionImage3', maxCount: 1 }, { name: 'optionImage4', maxCount: 1 }, { name: 'optionImage5', maxCount: 1 }, { name: 'explanationImage', maxCount: 1 }, { name: 'explanationAudio', maxCount: 1 } ]), async (req, res) => {
    const { examId } = req.params;
    const { questionText, points, options, explanationText } = req.body;
    if (!questionText || !points || !options) return res.status(400).json({ message: 'الرجاء توفير نص السؤال، الدرجة، والخيارات.' });
    try {
        const parsedOptions = JSON.parse(options);
        if (!Array.isArray(parsedOptions) || parsedOptions.length < 2 || !parsedOptions.some(opt => opt.isCorrect)) return res.status(400).json({ message: 'خيارات الإجابة غير صالحة.' });
        
        const teacher = await User.findById(req.user.userId);
        if (!teacher) return res.status(404).json({ message: 'لم يتم العثور على حساب المعلم.' });
        
        const exam = await Exam.findOne({ _id: examId, teacherId: req.user.userId });
        if (!exam) return res.status(403).json({ message: 'ليس لديك صلاحية لإدارة هذا الامتحان.' });
        
        const isSubscribed = teacher.subscription.status === 'active' && teacher.subscription.plan !== 'free';
        if (!isSubscribed) {
            const currentQuestionCount = await Question.countDocuments({ examId: examId });
            if (currentQuestionCount >= 10) return res.status(403).json({ message: 'لقد وصلت إلى الحد الأقصى للأسئلة (10) في هذا الامتحان للباقة المجانية.' });
            if (req.files && Object.keys(req.files).length > 0) return res.status(403).json({ message: 'ميزة إضافة الصور والملفات الصوتية متاحة للمشتركين فقط.' });
            if (explanationText && explanationText.trim() !== '') return res.status(403).json({ message: 'ميزة إضافة شرح للإجابة متاحة للمشتركين فقط.' });
        }
        
        const questionImageUrl = await uploadFileToCloudinary(req.files?.questionImage?.[0], `question_images/${examId}`);
        const explanationImageUrl = await uploadFileToCloudinary(req.files?.explanationImage?.[0], `explanation_images/${examId}`);
        const explanationAudioUrl = await uploadFileToCloudinary(req.files?.explanationAudio?.[0], `explanation_audios/${examId}`);
        for (let i = 0; i < parsedOptions.length; i++) {
            if (req.files[`optionImage${i}`]) { parsedOptions[i].imageUrl = await uploadFileToCloudinary(req.files[`optionImage${i}`][0], `option_images/${examId}`); }
        }
        
        const newQuestion = new Question({ examId, questionText, points: parseInt(points), options: parsedOptions, questionImage: questionImageUrl, explanationText, explanationImage: explanationImageUrl, explanationAudio: explanationAudioUrl });
        await newQuestion.save();
        res.status(201).json({ message: 'تم إضافة السؤال بنجاح!', question: newQuestion });
    } catch (error) {
        console.error("Add Question Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء إضافة السؤال.' });
    }
});
app.post('/api/teacher/exams/:examId/clone', authenticateToken, isTeacher, async(req, res) => {
    try {
        const originalExam = await Exam.findOne({ _id: req.params.examId, teacherId: req.user.userId });
        if(!originalExam) return res.status(404).json({ message: 'الامتحان الأصلي غير موجود.' });
        const originalQuestions = await Question.find({ examId: originalExam._id });
        const newExamCode = Math.random().toString(36).substring(2, 8).toUpperCase();
        const clonedExam = new Exam({ teacherId: originalExam.teacherId, examName: `نسخة من - ${originalExam.examName}`, numQuestions: originalExam.numQuestions, duration: originalExam.duration, gradeLevel: originalExam.gradeLevel, examCode: newExamCode, isActive: false });
        const savedNewExam = await clonedExam.save();
        if (originalQuestions.length > 0) {
            const clonedQuestions = originalQuestions.map(q => { const questionData = q.toObject(); delete questionData._id; delete questionData.createdAt; delete questionData.updatedAt; return { ...questionData, examId: savedNewExam._id }; });
            await Question.insertMany(clonedQuestions);
        }
        res.status(201).json({ message: 'تم استنساخ الامتحان بنجاح!', newExam: savedNewExam });
    } catch(error) {
        console.error(`Error cloning exam ${req.params.examId}:`, error);
        res.status(500).json({ message: 'حدث خطأ أثناء استنساخ الامتحان.' });
    }
});
app.post('/api/teacher/subscribe', authenticateToken, isTeacher, upload.single('paymentScreenshot'), async (req, res) => {
    try {
        const { plan } = req.body;
        const paymentScreenshotFile = req.file;
        const allowedPlans = ['monthly', 'quarterly', 'yearly', 'exam_5_pack', 'exam_10_pack', 'lifetime'];
        if (!plan || !allowedPlans.includes(plan)) return res.status(400).json({ message: 'الرجاء اختيار باقة اشتراك صالحة.' });
        if (!paymentScreenshotFile) return res.status(400).json({ message: 'الرجاء إرفاق صورة إثبات الدفع.' });
        const teacher = await User.findById(req.user.userId);
        if (!teacher) return res.status(404).json({ message: 'لم يتم العثور على حساب المعلم.' });
        if (teacher.subscription.status === 'pending') return res.status(400).json({ message: 'لديك بالفعل طلب اشتراك قيد المراجعة.' });
        const screenshotUrl = await uploadFileToCloudinary(paymentScreenshotFile, 'payment_screenshots');
        if (!screenshotUrl) return res.status(500).json({ message: 'فشل رفع صورة إثبات الدفع.' });
        teacher.subscription.plan = plan; teacher.subscription.status = 'pending';
        teacher.subscription.paymentScreenshotUrl = screenshotUrl;
        teacher.subscription.startDate = undefined; teacher.subscription.endDate = undefined;
        await teacher.save();
        res.status(200).json({ message: 'تم استلام طلب اشتراكك بنجاح! سيتم مراجعته قريباً.' });
    } catch (error) {
        console.error("Subscribe Error:", error);
        res.status(500).json({ message: "حدث خطأ في الخادم أثناء معالجة طلبك." });
    }
});
app.put('/api/teacher/theme', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { primaryColor, backgroundColor } = req.body;
        const teacher = await User.findById(req.user.userId);
        if (teacher.subscription.status !== 'active') return res.status(403).json({ message: 'هذه الميزة متاحة للمشتركين فقط.' });
        const updatedTeacher = await User.findByIdAndUpdate(req.user.userId, { $set: { 'theme.primaryColor': primaryColor, 'theme.backgroundColor': backgroundColor } }, { new: true }).select('theme');
        if (!updatedTeacher) return res.status(404).json({ message: 'لم يتم العثور على المعلم.' });
        res.status(200).json({ message: 'تم تحديث التصميم بنجاح.', theme: updatedTeacher.theme });
    } catch (error) {
        console.error("Theme Update Error:", error);
        res.status(500).json({ message: "حدث خطأ أثناء تحديث التصميم." });
    }
});
app.get('/api/teacher/exams', authenticateToken, isTeacher, async (req, res) => {
    try {
        const examsList = await Exam.find({ teacherId: req.user.userId }).sort({ createdAt: -1 });
        res.status(200).json({ exams: examsList });
    } catch (error) {
        console.error("Fetch Teacher Exams Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب الامتحانات.' });
    }
});
app.get('/api/teacher/exams/:examId', authenticateToken, isTeacher, async (req, res) => {
    try {
        const exam = await Exam.findOne({ _id: req.params.examId, teacherId: req.user.userId });
        if (!exam) return res.status(404).json({ message: 'الامتحان غير موجود أو ليس لديك صلاحية الوصول إليه.' });
        res.status(200).json({ exam });
    } catch (error) {
        console.error("Fetch Single Exam Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب تفاصيل الامتحان.' });
    }
});
app.put('/api/teacher/exams/:examId/toggle-active', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { isActive } = req.body;
        if (typeof isActive !== 'boolean') return res.status(400).json({ message: 'حالة التفعيل غير صالحة.' });
        const exam = await Exam.findOneAndUpdate({ _id: req.params.examId, teacherId: req.user.userId }, { isActive }, { new: true });
        if (!exam) return res.status(404).json({ message: 'الامتحان غير موجود أو ليس لديك صلاحية.' });
        res.status(200).json({ message: `تم ${isActive ? 'تفعيل' : 'تعطيل'} الامتحان بنجاح.` });
    } catch (error) {
        console.error("Toggle Active Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء تحديث حالة الامتحان.' });
    }
});
app.delete('/api/teacher/exams/:examId', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { examId } = req.params;
        const exam = await Exam.findOne({ _id: examId, teacherId: req.user.userId });
        if (!exam) {
            return res.status(403).json({ message: 'ليس لديك صلاحية لحذف هذا الامتحان.' });
        }
        await Question.deleteMany({ examId: examId });
        await StudentExamAttempt.deleteMany({ examId: examId });
        await Exam.findByIdAndDelete(examId);
        res.status(200).json({ message: 'تم حذف الامتحان وكل بياناته بنجاح.' });
    } catch (error) {
        console.error("Delete Exam Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء حذف الامتحان.' });
    }
});
app.get('/api/teacher/reentry-requests', authenticateToken, isTeacher, async (req, res) => {
    try {
        const exams = await Exam.find({ teacherId: req.user.userId }).select('_id');
        const examIds = exams.map(e => e._id);
        const requests = await StudentExamAttempt.find({ 
            examId: { $in: examIds }, 
            status: 'reentry_requested' 
        }).populate('examId', 'examName examCode').sort({ reentryRequestTime: -1 });
        
        res.status(200).json({ requests });
    } catch (error) {
        console.error("Fetch Re-entry Requests Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب طلبات إعادة الدخول.' });
    }
});
app.put('/api/teacher/reentry-requests/:requestId/status', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { status } = req.body;
        if (!['accepted', 'rejected'].includes(status)) return res.status(400).json({ message: 'الحالة غير صالحة.' });
        const request = await StudentExamAttempt.findById(req.params.requestId).populate('examId');
        if (!request) return res.status(404).json({ message: 'طلب إعادة الدخول غير موجود.' });
        if (request.examId.teacherId.toString() !== req.user.userId) { return res.status(403).json({ message: 'ليس لديك صلاحية لمعالجة هذا الطلب.' }); }
        request.status = status === 'accepted' ? 'in-progress' : 'reentry_rejected';
        request.reentryHandledBy = req.user.userId;
        if(status === 'accepted'){
            request.startTime = new Date(); request.submitTime = undefined; request.score = undefined; request.answers = [];
        }
        await request.save();
        res.status(200).json({ message: `تم ${status === 'accepted' ? 'قبول' : 'رفض'} طلب إعادة الدخول بنجاح.` });
    } catch (error) {
        console.error("Handle Re-entry Request Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء معالجة طلب إعادة الدخول.' });
    }
});
app.get('/api/teacher/cheat-reports', authenticateToken, isTeacher, async (req, res) => {
    try {
        const teacherExams = await Exam.find({ teacherId: req.user.userId }).select('_id examName');
        const examIds = teacherExams.map(exam => exam._id);
        
        const cheatReports = await StudentExamAttempt.find({ 
            examId: { $in: examIds }, 
            'cheatLogs.0': { $exists: true } 
        }).populate('examId', 'examName').select('studentFullName studentPhoneNumber cheatLogs').lean();
        
        const formattedReports = cheatReports.map(report => ({
            attemptId: report._id,
            studentFullName: report.studentFullName,
            studentPhoneNumber: report.studentPhoneNumber,
            examName: report.examId.examName,
            cheatCount: report.cheatLogs.length,
            logs: report.cheatLogs
        }));
        
        res.status(200).json({ reports: formattedReports });
    } catch(error) {
        console.error("Fetch Cheat Reports Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب تقارير الغش.' });
    }
});
app.delete('/api/teacher/cheat-reports/:attemptId', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { attemptId } = req.params;
        const attempt = await StudentExamAttempt.findById(attemptId);
        
        if (!attempt) {
            return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });
        }

        const exam = await Exam.findById(attempt.examId);
        if (!exam || exam.teacherId.toString() !== req.user.userId) {
            return res.status(403).json({ message: 'ليس لديك صلاحية لحذف هذا التحذير.' });
        }
        
        attempt.cheatLogs = [];
        await attempt.save();
        
        res.status(200).json({ message: 'تم حذف سجل التحذير بنجاح.' });
    } catch (error) {
        console.error("Delete Cheat Report Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء حذف سجل التحذير.' });
    }
});
app.get('/api/teacher/results/:attemptId', authenticateToken, isTeacher, async (req, res) => {
    try {
        const attempt = await StudentExamAttempt.findById(req.params.attemptId);
        if (!attempt) {
            return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });
        }
        
        const exam = await Exam.findById(attempt.examId);
        if (!exam || exam.teacherId.toString() !== req.user.userId) {
            return res.status(403).json({ message: 'ليس لديك صلاحية للوصول لهذه النتيجة.' });
        }
        
        const allQuestions = await Question.find({ examId: attempt.examId._id });
        const totalPoints = allQuestions.reduce((sum, q) => sum + q.points, 0);

        const durationMilliseconds = attempt.submitTime ? new Date(attempt.submitTime).getTime() - new Date(attempt.startTime).getTime() : 0;
        const minutes = Math.floor(durationMilliseconds / 60000);
        const seconds = Math.floor((durationMilliseconds % 60000) / 1000);
        const duration = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
        
        res.status(200).json({ 
            examName: exam.examName,
            totalPoints,
            studentFullName: attempt.studentFullName,
            studentPhoneNumber: attempt.studentPhoneNumber,
            studentScore: attempt.score,
            submitTime: attempt.submitTime,
            duration,
            cheatLogs: attempt.cheatLogs
        });
    } catch (error) {
        console.error("Fetch Single Attempt Results Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب نتيجة الامتحان.' });
    }
});
app.get('/api/teacher/exams/:examId/questions', authenticateToken, isTeacher, async (req, res) => {
    try {
        const exam = await Exam.findOne({ _id: req.params.examId, teacherId: req.user.userId });
        if (!exam) return res.status(403).json({ message: 'ليس لديك صلاحية لعرض أسئلة هذا الامتحان.' });
        const questionsList = await Question.find({ examId: req.params.examId });
        res.status(200).json({ questions: questionsList });
    } catch (error) {
        console.error("Fetch Exam Questions Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب الأسئلة.' });
    }
});
app.get('/api/teacher/exams/:examId/questions/:questionId', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { examId, questionId } = req.params;
        const exam = await Exam.findOne({ _id: examId, teacherId: req.user.userId });
        if (!exam) return res.status(403).json({ message: 'ليس لديك صلاحية لهذا الامتحان.' });
        const question = await Question.findOne({ _id: questionId, examId: examId });
        if (!question) return res.status(404).json({ message: 'السؤال المحدد غير موجود.' });
        res.status(200).json({ question });
    } catch (error) {
        console.error("Fetch Single Question Error:", error);
        if (error.kind === 'ObjectId') return res.status(404).json({ message: 'معرف غير صالح.' });
        res.status(500).json({ message: 'حدث خطأ أثناء جلب السؤال.' });
    }
});
app.put('/api/teacher/exams/:examId/questions/:questionId', authenticateToken, isTeacher, upload.fields([ { name: 'questionImage', maxCount: 1 }, { name: 'optionImage0', maxCount: 1 }, { name: 'optionImage1', maxCount: 1 }, { name: 'optionImage2', maxCount: 1 }, { name: 'optionImage3', maxCount: 1 }, { name: 'optionImage4', maxCount: 1 }, { name: 'optionImage5', maxCount: 1 }, { name: 'explanationImage', maxCount: 1 }, { name: 'explanationAudio', maxCount: 1 } ]), async (req, res) => {
    const { examId, questionId } = req.params;
    const { questionText, points, options, explanationText, removeQuestionImage, removeExplanationImage, removeExplanationAudio } = req.body;
    if (!questionText || !points || !options) return res.status(400).json({ message: 'بيانات التحديث غير مكتملة.' });
    try {
        const parsedOptions = JSON.parse(options);
        const exam = await Exam.findOne({ _id: examId, teacherId: req.user.userId });
        if (!exam) return res.status(403).json({ message: 'ليس لديك صلاحية.' });
        let question = await Question.findOne({ _id: questionId, examId });
        if (!question) return res.status(404).json({ message: 'السؤال غير موجود.' });
        question.questionText = questionText; question.points = parseInt(points); question.explanationText = explanationText;
        if (req.files?.questionImage) question.questionImage = await uploadFileToCloudinary(req.files.questionImage[0], `question_images/${examId}`);
        else if (removeQuestionImage === 'true') question.questionImage = null;
        if (req.files?.explanationImage) question.explanationImage = await uploadFileToCloudinary(req.files.explanationImage[0], `explanation_images/${examId}`);
        else if (removeExplanationImage === 'true') question.explanationImage = null;
        if (req.files?.explanationAudio) question.explanationAudio = await uploadFileToCloudinary(req.files.explanationAudio[0], `explanation_audios/${examId}`);
        else if (removeExplanationAudio === 'true') question.explanationAudio = null;
        for (let i = 0; i < parsedOptions.length; i++) {
            if (req.files[`optionImage${i}`]) { parsedOptions[i].imageUrl = await uploadFileToCloudinary(req.files[`optionImage${i}`][0], `option_images/${examId}`); }
        }
        question.options = parsedOptions;
        const updatedQuestion = await question.save();
        res.status(200).json({ message: 'تم تحديث السؤال بنجاح!', question: updatedQuestion });
    } catch(error) {
        console.error("Update Question Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء تحديث السؤال.' });
    }
});
app.delete('/api/teacher/exams/:examId/questions/:questionId', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { examId, questionId } = req.params;
        const exam = await Exam.findOne({ _id: examId, teacherId: req.user.userId });
        if (!exam) return res.status(403).json({ message: 'ليس لديك صلاحية.' });
        const result = await Question.deleteOne({ _id: questionId, examId: examId });
        if (result.deletedCount === 0) return res.status(404).json({ message: 'السؤال غير موجود.' });
        res.status(200).json({ message: 'تم حذف السؤال بنجاح!' });
    } catch (error) {
        console.error("Delete Question Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء حذف السؤال.' });
    }
});

// مسار لجلب جميع نتائج امتحان معين
app.get('/api/teacher/exams/:examId/results', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { examId } = req.params;
        const exam = await Exam.findOne({ _id: examId, teacherId: req.user.userId });
        if (!exam) return res.status(404).json({ message: 'الامتحان غير موجود أو ليس لديك صلاحية الوصول إليه.' });
        const attempts = await StudentExamAttempt.find({ examId: examId, status: 'submitted' }).sort({ submitTime: -1 });
        const allQuestions = await Question.find({ examId: examId });
        const totalPoints = allQuestions.reduce((sum, q) => sum + q.points, 0);
        const results = attempts.map(attempt => {
            const durationMilliseconds = new Date(attempt.submitTime).getTime() - new Date(attempt.startTime).getTime();
            const minutes = Math.floor(durationMilliseconds / 60000);
            const seconds = Math.floor((durationMilliseconds % 60000) / 1000);
            return {
                attemptId: attempt._id,
                studentFullName: attempt.studentFullName,
                studentPhoneNumber: attempt.studentPhoneNumber,
                score: attempt.score,
                submitTime: attempt.submitTime,
                duration: `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
            };
        });
        res.status(200).json({ examName: exam.examName, totalPoints: totalPoints, results: results });
    } catch (error) {
        console.error("Fetch Results Error:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب نتائج الطلاب." });
    }
});

// مسار جديد لرفع ملفات الكتب لـ "فهيم"
app.post('/api/teacher/faheem/upload-book', authenticateToken, isTeacher, upload.single('bookFile'), async (req, res) => {
    try {
        const { title } = req.body;
        const bookFile = req.file;

        if (!bookFile || !title) {
            return res.status(400).json({ message: 'الرجاء توفير ملف الكتاب وعنوانه.' });
        }

        const teacher = await User.findById(req.user.userId);
        if (!teacher || teacher.subscription.status !== 'active' || teacher.subscription.plan === 'free') {
            return res.status(403).json({ message: 'هذه الميزة متاحة للمشتركين فقط.' });
        }

        let extractedText = '';
        let pageCount = 0;

        if (bookFile.mimetype === 'application/pdf') {
            const data = await pdf(bookFile.buffer);
            extractedText = data.text;
            pageCount = data.numpages;
        } else if (bookFile.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
            const result = await mammoth.extractRawText({ buffer: bookFile.buffer });
            extractedText = result.value;
            pageCount = 0; 
        } else {
            return res.status(400).json({ message: 'نوع الملف غير مدعوم. يرجى رفع ملف PDF أو DOCX.' });
        }

        const bookUrl = await uploadFileToCloudinary(bookFile, 'faheem_books');
        if (!bookUrl) {
            return res.status(500).json({ message: 'فشل رفع ملف الكتاب.' });
        }

        const newBook = new Book({
            teacherId: req.user.userId,
            title: title,
            bookUrl: bookUrl,
            pageCount: pageCount,
            extractedText: extractedText
        });
        await newBook.save();

        res.status(201).json({ 
            message: 'تم رفع الكتاب واستخراج النص بنجاح!', 
            bookId: newBook._id,
            pageCount: pageCount
        });
    } catch (error) {
        console.error("Faheem Upload Book Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء رفع الكتاب.' });
    }
});

app.get('/api/teacher/faheem/uploaded-books', authenticateToken, isTeacher, async (req, res) => {
    try {
        const books = await Book.find({ teacherId: req.user.userId }).sort({ createdAt: -1 });
        res.status(200).json({ books });
    } catch (error) {
        console.error("Faheem Fetch Uploaded Books Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب قائمة الكتب المرفوعة.' });
    }
});

// مسار توليد الأسئلة باستخدام الذكاء الاصطناعي
app.post('/api/teacher/faheem/generate-questions', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { bookId, pageRange, numQuestions, difficulty, questionType } = req.body;
        
        const teacher = await User.findById(req.user.userId);
        if (!teacher || teacher.subscription.status !== 'active' || teacher.subscription.plan === 'free') {
            return res.status(403).json({ message: 'هذه الميزة متاحة للمشتركين فقط.' });
        }
        
        const book = await Book.findById(bookId);
        if (!book) {
            return res.status(404).json({ message: 'لم يتم العثور على الكتاب المحدد.' });
        }
        
        const bookContent = book.extractedText;

        const prompt = `
            بناءً على هذا النص من كتاب:
            "${bookContent}"
            
            قم بتوليد ${numQuestions} أسئلة من نوع ${questionType} بمستوى صعوبة ${difficulty}.
            تأكد أن كل سؤال يحتوي على إجابة صحيحة واحدة.
            
            الإخراج يجب أن يكون بتنسيق JSON، مثل:
            [
                {
                    "questionText": "نص السؤال هنا؟",
                    "options": [
                        {"text": "الخيار الأول", "isCorrect": false},
                        {"text": "الخيار الثاني", "isCorrect": true},
                        {"text": "الخيار الثالث", "isCorrect": false}
                    ],
                    "explanationText": "شرح الإجابة الصحيحة."
                }
            ]
        `;

        const model = genAI.getGenerativeModel({ model: "gemini-1.5-pro" });
        const result = await model.generateContent(prompt);
        const generatedQuestionsText = result.response.text();

        const generatedQuestions = JSON.parse(generatedQuestionsText);

        res.status(200).json({
            message: 'تم توليد الأسئلة بنجاح!',
            questions: generatedQuestions
        });

    } catch (error) {
        console.error("Faheem Generate Questions Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء توليد الأسئلة. ربما كانت البيانات غير صالحة أو حدث خطأ في خدمة الذكاء الاصطناعي.' });
    }
});

app.post('/api/teacher/exams/:examId/add-generated-questions', authenticateToken, isTeacher, async (req, res) => {
    try {
        const { examId } = req.params;
        const { questions } = req.body;

        if (!Array.isArray(questions) || questions.length === 0) {
            return res.status(400).json({ message: 'الرجاء توفير قائمة أسئلة صالحة.' });
        }

        const exam = await Exam.findOne({ _id: examId, teacherId: req.user.userId });
        if (!exam) {
            return res.status(403).json({ message: 'ليس لديك صلاحية لإدارة هذا الامتحان.' });
        }

        const questionsWithExamId = questions.map(q => ({
            ...q,
            examId: examId,
            options: q.options.map(opt => ({ text: opt.text, isCorrect: opt.isCorrect }))
        }));

        await Question.insertMany(questionsWithExamId);

        res.status(201).json({ message: `تم إضافة ${questions.length} أسئلة بنجاح إلى الامتحان.` });
    } catch (error) {
        console.error("Add Generated Questions Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء إضافة الأسئلة.' });
    }
});


// --------------------------------------------------------------------
// APIs: General (مسارات عامة)
// --------------------------------------------------------------------
app.post('/api/feedback', async (req, res) => {
    const { name, email, messageType, messageText } = req.body;
    if (!name || !email || !messageType || !messageText) {
        return res.status(400).json({ message: 'الرجاء توفير جميع الحقول المطلوبة.' });
    }

    try {
        const newFeedback = new Feedback({ name, email, messageType, messageText });
        await newFeedback.save();
        res.status(201).json({ message: 'تم إرسال رسالتك بنجاح! شكراً لك.' });
    } catch (error) {
        console.error("Feedback submission error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء إرسال الرسالة.' });
    }
});

// --------------------------------------------------------------------
// APIs: Student (مسارات الطلاب)
// --------------------------------------------------------------------

// مسار لجلب تفاصيل الامتحان لتخصيص الواجهة
app.get('/api/student/exam-details/:examCode', async (req, res) => {
    try {
        const { examCode } = req.params;
        const exam = await Exam.findOne({ examCode: examCode.toUpperCase(), isActive: true }).populate('teacherId');
        if (!exam) {
            return res.status(404).json({ message: 'رمز الامتحان غير صالح أو الامتحان غير نشط.' });
        }
        if (!exam.teacherId || exam.teacherId.accountStatus !== 'approved' || exam.teacherId.role !== 'teacher') {
            return res.status(403).json({ message: 'لا يمكن بدء هذا الامتحان في الوقت الحالي.' });
        }
        const teacherTheme = exam.teacherId.theme || {};
        const responseData = {
            examName: exam.examName,
            teacherName: exam.teacherId.name,
            theme: {
                primaryColor: teacherTheme.primaryColor,
                backgroundColor: teacherTheme.backgroundColor,
            }
        };
        res.status(200).json(responseData);
    } catch (error) {
        console.error("Fetch Exam Details Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء جلب تفاصيل الامتحان.' });
    }
});

// مسار لتسجيل الطالب وبدء محاولة امتحان جديدة
app.post('/api/student/exam-entry', async (req, res) => {
    try {
        const { examCode, fullName, phoneNumber } = req.body;
        if (!examCode || !fullName || !phoneNumber) {
            return res.status(400).json({ message: 'الرجاء إدخال جميع البيانات المطلوبة.' });
        }
        const exam = await Exam.findOne({ examCode: examCode.toUpperCase(), isActive: true });
        if (!exam) {
            return res.status(404).json({ message: 'رمز الامتحان غير صالح أو الامتحان غير نشط.' });
        }
        // التحقق من وجود محاولة سابقة لنفس الطالب ورقم الهاتف
        const existingAttempt = await StudentExamAttempt.findOne({ examCode: examCode.toUpperCase(), studentPhoneNumber: phoneNumber });
        if (existingAttempt) {
            if (existingAttempt.status === 'in-progress') {
                 // في حال كانت المحاولة قيد التقدم، يسمح للطالب بالعودة لاستكمالها
                return res.status(200).json({ message: 'لديك بالفعل محاولة قيد التقدم لهذا الاختبار.', attemptId: existingAttempt._id });
            } else if (existingAttempt.status === 'submitted' || existingAttempt.status === 'reentry_requested' || existingAttempt.status === 'reentry_rejected') {
                return res.status(403).json({ message: 'لا يمكنك بدء الاختبار حالياً. لديك طلب إعادة دخول قيد المراجعة أو تم رفضه.' });
            }
        }
        const newAttempt = new StudentExamAttempt({ examId: exam._id, examCode: examCode.toUpperCase(), studentFullName: fullName, studentPhoneNumber: phoneNumber });
        await newAttempt.save();
        res.status(201).json({ message: 'تم بدء الامتحان بنجاح!', attemptId: newAttempt._id });
    } catch (error) {
        console.error("Exam Entry Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء بدء الامتحان.' });
    }
});

// مسار لجلب بيانات الامتحان والأسئلة للطالب
app.get('/api/student/take-exam/:attemptId', async (req, res) => {
    try {
        const { attemptId } = req.params;
        const attempt = await StudentExamAttempt.findById(attemptId).populate({
            path: 'examId',
            populate: {
                path: 'teacherId',
                select: 'theme'
            }
        });

        if (!attempt || attempt.status === 'submitted' || attempt.status === 'reentry_requested') {
            return res.status(404).json({ message: 'محاولة الامتحان غير موجودة أو انتهت.' });
        }
        
        if (!attempt.examId.isActive) {
            return res.status(403).json({ message: 'هذا الامتحان غير نشط حاليًا.' });
        }

        const questions = await Question.find({ examId: attempt.examId._id }).select('-options.isCorrect -explanationText -explanationImage -explanationAudio');
        
        // إزالة الحقول الحساسة من بيانات الامتحان قبل إرسالها للطالب
        const examDetails = {
            examName: attempt.examId.examName,
            duration: attempt.examId.duration,
            numQuestions: attempt.examId.numQuestions,
            teacherId: attempt.examId.teacherId._id,
            theme: attempt.examId.teacherId.theme,
        };

        res.status(200).json({
            exam: examDetails,
            questions: questions,
            attempt: {
                _id: attempt._id,
                startTime: attempt.startTime,
                answers: attempt.answers
            }
        });
    } catch (error) {
        console.error("Fetch Exam for Student Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء جلب بيانات الامتحان.' });
    }
});

// مسار لتسليم إجابات الطالب
app.post('/api/student/submit-exam/:attemptId', async (req, res) => {
    try {
        const { attemptId } = req.params;
        const { studentAnswers } = req.body;

        if (!studentAnswers) {
            return res.status(400).json({ message: 'الرجاء توفير الإجابات.' });
        }
        
        const attempt = await StudentExamAttempt.findById(attemptId).populate('examId');
        if (!attempt) {
            return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });
        }

        if (attempt.status !== 'in-progress') {
            return res.status(403).json({ message: 'هذا الامتحان قد تم تسليمه بالفعل أو تم إيقافه.' });
        }

        const questions = await Question.find({ examId: attempt.examId._id });
        let score = 0;
        const correctAnswers = [];

        // حساب الدرجة وتخزين الإجابات
        questions.forEach(question => {
            const studentAnswer = studentAnswers.find(ans => ans.questionId === question._id.toString());
            const correctAnswer = question.options.find(opt => opt.isCorrect);

            let isCorrect = false;
            if (studentAnswer && studentAnswer.selectedOptionId === correctAnswer._id.toString()) {
                isCorrect = true;
                score += question.points;
            }
            
            correctAnswers.push({
                questionId: question._id,
                selectedOptionId: studentAnswer ? new mongoose.Types.ObjectId(studentAnswer.selectedOptionId) : null,
                isCorrect
            });
        });

        // تحديث حالة المحاولة
        attempt.status = 'submitted';
        attempt.submitTime = new Date();
        attempt.score = score;
        attempt.answers = correctAnswers;

        await attempt.save();
        res.status(200).json({ message: 'تم تسليم الامتحان بنجاح!', score, attemptId: attempt._id });
    } catch (error) {
        console.error("Submit Exam Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء تسليم الامتحان.' });
    }
});

// مسار لجلب نتيجة امتحان طالب معين
app.get('/api/student/results/:attemptId', async (req, res) => {
    try {
        const { attemptId } = req.params;
        const attempt = await StudentExamAttempt.findById(attemptId).populate('examId');
        if (!attempt) {
            return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });
        }
        if (attempt.status !== 'submitted') {
            return res.status(403).json({ message: 'النتيجة غير متاحة بعد، لم يتم تسليم هذا الاختبار.' });
        }

        const questions = await Question.find({ examId: attempt.examId._id });
        const totalPoints = questions.reduce((sum, q) => sum + q.points, 0);

        const responseData = {
            examName: attempt.examId.examName,
            studentFullName: attempt.studentFullName,
            studentScore: attempt.score,
            totalPoints: totalPoints
        };

        res.status(200).json(responseData);
    } catch (error) {
        console.error("Fetch Student Results Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء جلب النتيجة.' });
    }
});

// مسار مراجعة الإجابات للطالب
app.get('/api/student/review/:attemptId', async (req, res) => {
    try {
        const attempt = await StudentExamAttempt.findById(req.params.attemptId).populate({ path: 'examId', populate: { path: 'teacherId', select: 'subscription' } });
        if (!attempt) return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });
        
        if (attempt.status !== 'submitted') {
            return res.status(403).json({ message: 'لا يمكن مراجعة هذا الاختبار حتى يتم تسليمه.' });
        }
        
        const isTeacherSubscribed = attempt.examId.teacherId.subscription.status === 'active' && attempt.examId.teacherId.subscription.plan !== 'free';
        
        // جلب الأسئلة التي أجاب عليها الطالب بشكل خاطئ فقط
        const incorrectAnswers = attempt.answers.filter(a => !a.isCorrect);
        const incorrectQuestionIds = incorrectAnswers.map(a => a.questionId);

        if (incorrectQuestionIds.length === 0) {
            return res.status(200).json({ incorrectQuestions: [], message: 'لقد أجبت على جميع الأسئلة بشكل صحيح!' });
        }
        
        // جلب جميع البيانات الكاملة للأسئلة الخاطئة فقط
        const fullIncorrectQuestions = await Question.find({ '_id': { $in: incorrectQuestionIds } });

        const reviewData = fullIncorrectQuestions.map(question => {
            const studentAnswer = incorrectAnswers.find(a => a.questionId.equals(question._id));
            const questionObject = question.toObject();
            
            if (!isTeacherSubscribed) {
                delete questionObject.explanationText;
                delete questionObject.explanationImage;
                delete questionObject.explanationAudio;
            }

            const optionsWithIds = questionObject.options.map(opt => ({
                _id: opt._id.toString(), // Ensure _id is a string
                text: opt.text,
                imageUrl: opt.imageUrl,
                isCorrect: opt.isCorrect
            }));

            return { 
                ...questionObject,
                options: optionsWithIds,
                studentSelectedOptionId: studentAnswer?.selectedOptionId?.toString()
            };
        });

        res.status(200).json({ incorrectQuestions: reviewData });

    } catch (error) {
        console.error("Fetch Review Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب بيانات المراجعة.' });
    }
});

// مسار API لطلب إعادة دخول الامتحان
app.post('/api/student/reentry-request/:attemptId', async (req, res) => {
    try {
        const { attemptId } = req.params;
        const attempt = await StudentExamAttempt.findById(attemptId);
        if (!attempt) {
            return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });
        }
        if (attempt.status !== 'submitted') {
            return res.status(400).json({ message: 'لا يمكنك طلب إعادة دخول إلا بعد تسليم الامتحان.' });
        }
        attempt.status = 'reentry_requested';
        attempt.reentryRequestTime = new Date();
        await attempt.save();
        res.status(200).json({ message: 'تم إرسال طلب إعادة الدخول بنجاح. يرجى انتظار موافقة المعلم.' });
    } catch (error) {
        console.error("Re-entry Request Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء إرسال الطلب.' });
    }
});

// مسار جديد لتسجيل حالة خروج الطالب من الامتحان (Interruption)
app.post('/api/student/report-interruption', async (req, res) => {
    try {
        const { attemptId } = req.body;
        if (!attemptId) {
            return res.status(400).json({ message: 'بيانات غير مكتملة.' });
        }
        const attempt = await StudentExamAttempt.findById(attemptId);
        if (!attempt) {
            return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });
        }
        if (attempt.status === 'in-progress') {
            attempt.status = 'reentry_requested';
            attempt.reentryRequestTime = new Date();
            await attempt.save();
        }
        res.status(200).json({ message: 'تم تسجيل الخروج من الامتحان بنجاح.' });
    } catch (error) {
        console.error("Report Interruption Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم.' });
    }
});

// مسار API لتسجيل محاولات الغش
app.post('/api/student/report-cheat', async (req, res) => {
    try {
        const { attemptId, eventType } = req.body;
        if (!attemptId || !eventType) {
            return res.status(400).json({ message: 'بيانات غير مكتملة.' });
        }
        const attempt = await StudentExamAttempt.findById(attemptId);
        if (!attempt) {
            return res.status(404).json({ message: 'محاولة الامتحان غير موجودة.' });
        }
        // إضافة حدث الغش إلى السجل
        attempt.cheatLogs.push({ eventType, timestamp: new Date() });
        await attempt.save();
        res.status(200).json({ message: 'تم الإبلاغ عن محاولة الغش بنجاح.' });
    } catch (error) {
        console.error("Report Cheating Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم.' });
    }
});


// --------------------------------------------------------------------
// تشغيل الخادم
// --------------------------------------------------------------------
app.listen(port, () => {
    console.log(`خادم اختباراتك يعمل الآن على المنفذ http://localhost:${port}`);
});