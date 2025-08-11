// backend/createAdmin.js
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const readline = require('readline');

// **إعدادات MongoDB:**
const mongoURI = "mongodb+srv://karimshetewy0:VxpfmhyPiYOD7d68@tafahomcluster.74vxwr5.mongodb.net/ikhtabaratak?retryWrites=true&w=majority&appName=TafahomCluster";

// تعريف مخطط المستخدم (يجب أن يكون مطابقاً لما في server.js)
const userSchema = new mongoose.Schema({
    name: { type: String, required: true }, phone: { type: String, required: true },
    email: { type: String, required: true, unique: true }, password: { type: String, required: true },
    role: { type: String, enum: ['teacher', 'student', 'admin'], required: true },
    createdAt: { type: Date, default: Date.now },
});
const User = mongoose.model('User', userSchema);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

async function createAdmin() {
    try {
        await mongoose.connect(mongoURI);
        console.log('✅ تم الاتصال بقاعدة بيانات MongoDB بنجاح!');
        rl.question('👤 أدخل اسم المدير الكامل: ', (name) => {
        rl.question('📧 أدخل البريد الإلكتروني للمدير: ', (email) => {
        rl.question('🔑 أدخل كلمة المرور للمدير: ', async (password) => {
        rl.question('📞 أدخل رقم هاتف المدير: ', async (phone) => {
            if (!name || !email || !password || !phone) {
                console.error('❌ خطأ: يجب توفير جميع البيانات.');
                rl.close(); await mongoose.disconnect(); return;
            }
            try {
                const existingAdmin = await User.findOne({ email });
                if (existingAdmin) {
                    console.log('⚠️ هذا البريد الإلكتروني مستخدم بالفعل.');
                } else {
                    const hashedPassword = await bcrypt.hash(password, 10);
                    const newAdmin = new User({ name, email, password: hashedPassword, phone, role: 'admin' });
                    await newAdmin.save();
                    console.log('\n🎉 تم إنشاء حساب المدير بنجاح!');
                    console.log(`   البريد الإلكتروني: ${newAdmin.email}`);
                    console.log('   الرجاء استخدام كلمة المرور التي أدخلتها الآن لتسجيل الدخول.');
                }
            } catch (dbError) {
                console.error('حدث خطأ أثناء إنشاء المدير:', dbError);
            } finally {
                rl.close(); await mongoose.disconnect();
                console.log('🔌 تم قطع الاتصال بقاعدة البيانات.');
            }
        });});});});
    } catch (connectError) {
        console.error('فشل الاتصال بـ MongoDB:', connectError); rl.close();
    }
}
createAdmin();