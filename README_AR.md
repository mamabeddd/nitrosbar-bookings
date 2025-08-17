# Nitros Bar — Webhook الحجز + قاعدة بيانات + لوحة إدارة (عربي)

هذا مشروع جاهز لتشغيل **Webhook** للحجز لنيتروس بار مع **قاعدة بيانات SQLite** ولوحة بسيطة لعرض الحجوزات.

## 1) المتطلبات
- تثبيت **Node.js** (الإصدار 18 أو أحدث). حمّله من: https://nodejs.org
- (اختياري) تثبيت **Git**.

## 2) تشغيل محلي (على جهازك)
1. فك ضغط المجلد.
2. افتح الطرفية داخل المجلد ثم:
   ```bash
   npm install
   cp .env.example .env   # على ويندوز: انسخ الملف يدويًا وأعد تسميته إلى .env
   npm start
   ```
3. افتح المتصفح:  
   - لوحة الإدارة: `http://localhost:3000/admin`  
   - فحص الصحة: `http://localhost:3000/health`

### اختبار الـ Webhook
- أرسل طلب حجز عبر `POST`:
```bash
curl -X POST http://localhost:3000/api/bookings   -H "Content-Type: application/json"   -d '{"customer_name":"محمد","phone":"+962790000000","people_count":3,"reservation_date":"2025-08-25","reservation_time":"22:15","notes":"طاولة هادئة","source":"bot"}'
```

## 3) نشر سريع على الإنترنت
### خيار A: ngrok (عنوان عام مؤقت)
1. نزّل ngrok من https://ngrok.com
2. شغله محليًا:
   ```bash
   ngrok http 3000
   ```
3. خذ رابط الـ HTTPS الظاهر واستخدمه في البوت كـ Webhook URL، مثل:  
   `https://xxxx-xx-xx-xx.ngrok-free.app/api/bookings`

### خيار B: Render (استضافة مجانية/مدفوعة + قرص دائم)
1. أنشئ حسابًا على https://render.com
2. ارفع هذا المشروع إلى GitHub.
3. في Render: **New + → Web Service** → اربط المستودع.
4. إعدادات:
   - Runtime: Node
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Add Disk: اسم `data`, Size: 1GB (أو أكثر), Mount Path: `/opt/render/project/src`
   - Environment Variables: 
     - `TZ=Asia/Amman`
5. أنشئ الخدمة وانتظر حتى تعمل. افتح الرابط العام:
   - `/admin` لعرض الحجوزات
   - `/api/bookings` لواجهة الـ API

> ملاحظة: نستخدم **SQLite** المخزّنة كملف داخل المسار. في Render يجب إضافة **Disk** حتى تكون البيانات دائمة.

### خيار C: خادوم VPS (DigitalOcean/Hetzner)
1. احجز خادوم Ubuntu صغير.
2. ثبّت Node.js و Git.
3. انسخ المشروع للخادوم وشغّله بخلفية عبر `pm2`:
   ```bash
   npm install -g pm2
   npm install
   pm2 start server.js --name nitrosbar
   pm2 save
   ```
4. اربط اسم نطاقك عبر Nginx + شهادة Let’s Encrypt (اختياري).

## 4) ربطه مع البوت
- ضع عنوان: `https://YOUR_DOMAIN/api/bookings` في Webhook Node.
- أرسل الحقول التالية: `customer_name, phone, people_count, reservation_date + reservation_time` أو `reservation_iso`, `notes`.
- الرد الناجح:
```json
{ "status": "ok", "booking_id": "NB-1", "message": "تم تسجيل الحجز بنجاح.", "reservation_iso": "..." }
```

## 5) ساعات العمل
- يتحقق السيرفر أن وقت الحجز ضمن: **من 9 صباحًا حتى 1 بعد منتصف الليل** (بتوقيت عمّان).

## 6) حماية بسيطة (اختياري)
- يمكنك إضافة توكن سري في الهيدر (Authorization) والتحقق منه قبل الإدخال.

بالتوفيق! إذا حبيت نحول القاعدة لاحقًا إلى PostgreSQL أو نضيف إشعارات واتساب—الكود قابل للتوسّع.
