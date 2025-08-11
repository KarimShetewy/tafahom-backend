// File Path: backend/routes/admin.js

const express = require('express');
const router = express.Router();

// استيراد الوسائط (Middleware) للتحقق من الصلاحيات
const { authenticateToken, isAdmin } = require('../middleware/auth');

// استيراد نماذج قاعدة البيانات (Models)
const User = require('../models/user');
const Exam = require('../models/exam');
const StudentExamAttempt = require('../models/studentExamAttempt');

// استيراد الثوابت (مثل أسعار الباقات) من الملف المركزي
const { planPrices } = require('../config/constants');

// --- تطبيق الوسائط على جميع المسارات في هذا الملف ---
// سيتم التحقق أولاً من التوكن (authenticateToken) ثم من صلاحيات المدير (isAdmin)
// قبل تنفيذ أي مسار من مسارات المدير أدناه
router.use(authenticateToken);
router.use(isAdmin);

// --------------------------------------------------------------------
// APIs: إدارة المستخدمين
// --------------------------------------------------------------------

// GET /api/admin/users - جلب كل المستخدمين
router.get('/users', async (req, res) => {
    try {
        const users = await User.find({}).select('-password').sort({ createdAt: -1 });
        res.status(200).json({ users });
    } catch (error) {
        console.error("Admin Fetch Users Error:", error);
        res.status(500).json({ message: 'حدث خطأ في جلب المستخدمين.' });
    }
});

// DELETE /api/admin/users/:userId - حذف مستخدم
router.delete('/users/:userId', async (req, res) => {
    try {
        const userId = req.params.userId;
        const userToDelete = await User.findById(userId);
        if (!userToDelete) return res.status(404).json({ message: "لم يتم العثور على المستخدم." });
        if (userToDelete._id.toString() === req.user.userId) return res.status(400).json({ message: "لا يمكن للمدير حذف حسابه بنفسه."});
        await User.findByIdAndDelete(userId);
        res.status(200).json({ message: "تم حذف المستخدم بنجاح." });
    } catch (error) {
        console.error(`Admin Delete User Error (${req.params.userId}):`, error);
        res.status(500).json({ message: "حدث خطأ أثناء حذف المستخدم." });
    }
});

// PUT /api/admin/users/:userId/status - تحديث حالة أو دور مستخدم
router.put('/users/:userId/status', async (req, res) => {
    try {
        const { role, accountStatus } = req.body;
        const updateData = {};
        if (role && ['teacher', 'admin'].includes(role)) {
            updateData.role = role;
        }
        if (accountStatus && ['approved', 'suspended'].includes(accountStatus)) {
            updateData.accountStatus = accountStatus;
        }
        
        const updatedUser = await User.findByIdAndUpdate(req.params.userId, { $set: updateData }, { new: true });
        if(!updatedUser) return res.status(404).json({ message: 'المستخدم غير موجود.' });
        res.status(200).json({ message: 'تم تحديث حالة المستخدم بنجاح.'});
    } catch(error) {
        console.error(`Admin Update User Status Error (${req.params.userId}):`, error);
        res.status(500).json({ message: 'حدث خطأ في تحديث حالة المستخدم.' });
    }
});

// --------------------------------------------------------------------
// APIs: مراجعة الطلبات
// --------------------------------------------------------------------

// GET /api/admin/pending-teachers - جلب طلبات تسجيل المعلمين المعلقة
router.get('/pending-teachers', async (req, res) => {
    try {
        const teachers = await User.find({ role: 'teacher', accountStatus: 'pending' });
        res.status(200).json({ teachers });
    } catch (error) {
        console.error("Admin Fetch Pending Teachers Error:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب طلبات المعلمين." });
    }
});

// PUT /api/admin/teacher-approval/:teacherId - الموافقة/الرفض لطلب تسجيل معلم
router.put('/teacher-approval/:teacherId', async (req, res) => {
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
        console.error("Admin Teacher Approval Error:", error);
        res.status(500).json({ message: "حدث خطأ في الخادم." });
    }
});

// GET /api/admin/pending-subscriptions - جلب طلبات الاشتراك المعلقة
router.get('/pending-subscriptions', async (req, res) => {
    try {
        const pendingTeachers = await User.find({ 'subscription.status': 'pending' }).select('-password -idCardFrontUrl -idCardBackUrl');
        res.status(200).json({ requests: pendingTeachers });
    } catch(error) {
        console.error("Admin Fetch Pending Subscriptions Error:", error);
        res.status(500).json({ message: 'حدث خطأ أثناء جلب طلبات الاشتراك.' });
    }
});

// PUT /api/admin/subscriptions/:teacherId/status - الموافقة/الرفض لطلب اشتراك
router.put('/subscriptions/:teacherId/status', async (req, res) => {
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
        console.error("Admin Handle Subscription Error:", error);
        res.status(500).json({ message: 'حدث خطأ في الخادم أثناء معالجة الطلب.' });
    }
});

// --------------------------------------------------------------------
// APIs: الإحصائيات والتحليلات
// --------------------------------------------------------------------

// GET /api/admin/statistics - الإحصائيات الأساسية
router.get('/statistics', async (req, res) => {
    try {
        const [teachersCount, uniqueStudentsCount, examsCount, submittedAttemptsCount] = await Promise.all([
            User.countDocuments({ role: 'teacher' }),
            StudentExamAttempt.distinct('studentPhoneNumber').then(phoneNumbers => phoneNumbers.length),
            Exam.countDocuments(),
            StudentExamAttempt.countDocuments({ status: 'submitted' })
        ]);
        res.status(200).json({ teachersCount, studentsCount: uniqueStudentsCount, examsCount, submittedAttemptsCount });
    } catch (error) {
        console.error("Admin Fetch Statistics Error:", error);
        res.status(500).json({ message: "حدث خطأ في الخادم أثناء جلب الإحصائيات." });
    }
});

// GET /api/admin/analytics/users-by-governorate - توزيع المعلمين على المحافظات
router.get('/analytics/users-by-governorate', async(req, res) => {
    try {
        const governorateStats = await User.aggregate([
            { $match: { role: 'teacher' } }, { $group: { _id: '$governorate', userCount: { $sum: 1 } } },
            { $sort: { userCount: -1 } }, { $project: { _id: 0, governorate: '$_id', count: '$userCount' } }
        ]);
        res.status(200).json(governorateStats);
    } catch (error) {
        console.error("Admin Fetch Governorate Stats Error:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب إحصائيات المحافظات." });
    }
});

// GET /api/admin/analytics/revenue-last-30-days - أرباح آخر 30 يوم
router.get('/analytics/revenue-last-30-days', async (req, res) => {
    try {
        const thirtyDaysAgo = new Date(new Date().setDate(new Date().getDate() - 30));
        const recentActiveSubscriptions = await User.find({
            'subscription.status': 'active',
            'subscription.startDate': { $gte: thirtyDaysAgo }
        });
        let revenueLast30Days = 0;
        recentActiveSubscriptions.forEach(user => { revenueLast30Days += (planPrices[user.subscription.plan] || 0); });
        res.status(200).json({ revenueLast30Days });
    } catch (error) {
        console.error("Admin Fetch Last 30 Days Revenue Error:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب أرباح آخر 30 يومًا." });
    }
});

// GET /api/admin/analytics/revenue-details - تفاصيل الأرباح الإجمالية
router.get('/analytics/revenue-details', async(req, res) => {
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
        console.error("Admin Fetch Revenue Details Error:", error);
        res.status(500).json({ message: "حدث خطأ أثناء جلب تفاصيل الأرباح." });
    }
});

// تصدير الراوتر لاستخدامه في ملف server.js
module.exports = router;