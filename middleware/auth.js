// File Path: backend/middleware/auth.js

const jwt = require('jsonwebtoken');

/**
 * وسيط (Middleware) للتحقق من صحة توكن JWT.
 * يقوم بقراءة التوكن من ترويسة الطلب (Authorization header)،
 * ويتحقق من صلاحيته. إذا كان صالحًا، يضيف بيانات المستخدم (payload) إلى كائن الطلب (req.user)
 * ويمرر الطلب إلى الوظيفة التالية.
 */
const authenticateToken = (req, res, next) => {
    // استخلاص التوكن من الترويسة، يجب أن يكون بالشكل "Bearer TOKEN"
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    // إذا لم يكن هناك توكن، أرجع خطأ "غير مصرح له"
    if (token == null) {
        return res.status(401).json({ message: 'الوصول مرفوض. لا يوجد رمز مصادقة.' });
    }

    // التحقق من التوكن
    jwt.verify(token, process.env.JWT_SECRET, (err, userPayload) => {
        // إذا كان التوكن غير صالح أو منتهي الصلاحية، أرجع خطأ "ممنوع"
        if (err) {
            return res.status(403).json({ message: 'رمز المصادقة غير صالح أو منتهي الصلاحية.' });
        }
        // إذا كان التوكن صالحًا، قم بتخزين بيانات المستخدم (مثل userId و role) في كائن الطلب
        req.user = userPayload;
        // انتقل إلى الوظيفة التالية في سلسلة الطلبات
        next();
    });
};

/**
 * وسيط للتحقق مما إذا كان المستخدم لديه دور "مدير" (admin).
 * يجب استخدامه *بعد* وسيط authenticateToken.
 */
const isAdmin = (req, res, next) => {
    // يفترض أن authenticateToken قد وضع بيانات المستخدم في req.user
    if (req.user && req.user.role === 'admin') {
        next(); // المستخدم هو مدير، اسمح له بالمرور
    } else {
        res.status(403).json({ message: 'الوصول مرفوض. صلاحيات المدير مطلوبة.' });
    }
};

/**
 * وسيط للتحقق مما إذا كان المستخدم لديه دور "معلم" (teacher).
 * يجب استخدامه *بعد* وسيط authenticateToken.
 */
const isTeacher = (req, res, next) => {
    if (req.user && req.user.role === 'teacher') {
        next(); // المستخدم هو معلم، اسمح له بالمرور
    } else {
        res.status(403).json({ message: 'الوصول مرفوض. صلاحيات المعلم مطلوبة.' });
    }
};

// تصدير الوظائف الثلاث لاستخدامها في ملفات المسارات (routes)
module.exports = {
    authenticateToken,
    isAdmin,
    isTeacher
};