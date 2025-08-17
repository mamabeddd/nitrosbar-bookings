// server.js
// Nitros Bar - Bookings API (Webhook) + Simple Admin UI
// Tech: Node.js (Express) + SQLite (better-sqlite3) + Dayjs + Zod

const express = require('express');
const cors = require('cors');
const Database = require('better-sqlite3');
const { z } = require('zod');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const customParseFormat = require('dayjs/plugin/customParseFormat');

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

// ====== Config ======
require('dotenv').config();
const app = express();
const PORT = process.env.PORT || 3000;
const TZ = process.env.TZ || 'Asia/Amman';
const OPEN_HOUR = 9;   // 09:00
const CLOSE_HOUR = 1;  // 01:00 (after midnight)

app.use(cors());
app.use(express.json());

// ====== Database (SQLite) ======
const db = new Database('bookings.db');
db.exec(`
CREATE TABLE IF NOT EXISTS reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  people_count INTEGER NOT NULL,
  reservation_iso TEXT NOT NULL,
  notes TEXT,
  source TEXT,
  created_at TEXT NOT NULL
);
`);

// ====== Validation Schema ======
const BookingSchema = z.object({
  customer_name: z.string().min(2).max(80),
  phone: z.string().min(6).max(30),
  people_count: z.number().int().min(1).max(20),
  reservation_iso: z.string().datetime({ offset: true }).optional(), // e.g. 2025-08-20T23:45:00+03:00
  reservation_date: z.string().optional(), // YYYY-MM-DD
  reservation_time: z.string().optional(), // HH:mm (24h)
  notes: z.string().max(300).optional(),
  source: z.string().optional()
});

// ====== Helpers ======
/**
 * Ensure a time falls within working hours: 09:00–23:59 same day OR 00:00–01:00 next day.
 * Returns: { ok: true, iso } or { ok: false, reason, suggested_iso? }
 */
function normalizeToWorkingWindow(isoStr) {
  try {
    let m = dayjs(isoStr).tz(TZ);
    if (!m.isValid()) return { ok: false, reason: 'INVALID_TIME' };

    const startOfDay = m.startOf('day');
    const open = startOfDay.hour(OPEN_HOUR).minute(0).second(0);            // 09:00
    const closeEnd = startOfDay.hour(23).minute(59).second(59);             // 23:59 same day
    const afterMidnightClose = startOfDay.add(1, 'day').hour(CLOSE_HOUR).minute(0).second(0); // 01:00 next day

    const inSameDay = m.isAfter(open) && m.isBefore(closeEnd);
    const inAfterMidnight = m.hour() < OPEN_HOUR && m.isBefore(afterMidnightClose);

    if (inSameDay || inAfterMidnight) {
      return { ok: true, iso: m.toISOString() };
    }

    // Suggest next open time (today 09:00 if not passed, else tomorrow 09:00)
    const now = dayjs().tz(TZ);
    let suggested;
    const todayOpen = now.startOf('day').hour(OPEN_HOUR).minute(0).second(0);
    if (now.isBefore(todayOpen)) suggested = todayOpen;
    else suggested = todayOpen.add(1, 'day');

    return { ok: false, reason: 'OUT_OF_HOURS', suggested_iso: suggested.toISOString() };
  } catch (e) {
    return { ok: false, reason: 'INVALID_TIME' };
  }
}

// ====== API Routes ======

// Health
app.get('/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// Create a booking (Webhook target)
app.post('/api/bookings', (req, res) => {
  const parsed = BookingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      status: 'error',
      code: 'VALIDATION_ERROR',
      message: 'البيانات غير مكتملة أو غير صحيحة.',
      details: parsed.error.issues
    });
  }

  const data = parsed.data;

  // Compose reservation time
  let reservationISO;
  if (data.reservation_iso) {
    const t = dayjs(data.reservation_iso).tz(TZ);
    if (!t.isValid()) {
      return res.status(400).json({ status: 'error', code: 'INVALID_TIME', message: 'صيغة وقت غير صحيحة (ISO).' });
    }
    reservationISO = t.toISOString();
  } else if (data.reservation_date && data.reservation_time) {
    const t = dayjs.tz(`${data.reservation_date} ${data.reservation_time}`, 'YYYY-MM-DD HH:mm', TZ);
    if (!t.isValid()) {
      return res.status(400).json({ status: 'error', code: 'INVALID_TIME', message: 'صيغة التاريخ/الوقت غير صحيحة.' });
    }
    reservationISO = t.toISOString();
  } else {
    return res.status(400).json({
      status: 'error',
      code: 'MISSING_TIME',
      message: 'أرسل reservation_iso أو (reservation_date + reservation_time).'
    });
  }

  // Working hours check
  const windowCheck = normalizeToWorkingWindow(reservationISO);
  if (!windowCheck.ok) {
    return res.status(400).json({
      status: 'error',
      code: windowCheck.reason,
      message: windowCheck.reason === 'OUT_OF_HOURS'
        ? 'الوقت خارج ساعات العمل (من 9 صباحًا حتى 1 بعد منتصف الليل).'
        : 'لم نتمكن من تفسير وقت الحجز.',
      suggested_iso: windowCheck.suggested_iso
    });
  }

  // Persist
  const nowISO = dayjs().tz(TZ).toISOString();
  const stmt = db.prepare(`
    INSERT INTO reservations (customer_name, phone, people_count, reservation_iso, notes, source, created_at)
    VALUES (@customer_name, @phone, @people_count, @reservation_iso, @notes, @source, @created_at)
  `);
  const info = stmt.run({
    customer_name: data.customer_name,
    phone: data.phone,
    people_count: data.people_count,
    reservation_iso: windowCheck.iso,
    notes: data.notes || null,
    source: data.source || 'bot',
    created_at: nowISO
  });

  res.json({
    status: 'ok',
    booking_id: `NB-${info.lastInsertRowid}`,
    message: 'تم تسجيل الحجز بنجاح.',
    reservation_iso: windowCheck.iso
  });
});

// List bookings
app.get('/api/bookings', (_req, res) => {
  const rows = db.prepare(`
    SELECT id, customer_name, phone, people_count, reservation_iso, notes, source, created_at
    FROM reservations
    ORDER BY id DESC
  `).all();
  res.json({ status: 'ok', count: rows.length, data: rows });
});

// Simple Admin UI
app.get('/admin', (_req, res) => {
  res.type('html').send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>Nitros Bar — الحجوزات</title>
  <style>
    body{font-family:system-ui,Segoe UI,Arial;max-width:980px;margin:24px auto;padding:0 16px;background:#f7f7f7;color:#222}
    h1{margin:8px 0 16px}
    table{width:100%;border-collapse:collapse;background:#fff}
    th,td{border:1px solid #ddd;padding:10px;text-align:right;font-size:14px}
    th{background:#fafafa}
    .meta{margin:8px 0 16px;color:#555}
    .badge{display:inline-block;padding:2px 8px;background:#eee;border-radius:8px;margin-left:6px}
    .hint{font-size:13px;color:#666;margin-bottom:14px}
    .code{background:#222;color:#eee;padding:2px 6px;border-radius:6px}
  </style>
</head>
<body>
  <h1>لوحة الحجوزات <span class="badge">Nitros Bar</span></h1>
  <div class="meta">تُحدّث كل 5 ثوانٍ — endpoint: <span class="code">/api/bookings</span></div>
  <div class="hint">ساعات العمل: 9 صباحًا — 1 بعد منتصف الليل (بتوقيت عمان)</div>
  <table id="tbl">
    <thead>
      <tr>
        <th>#</th>
        <th>الاسم</th>
        <th>الهاتف</th>
        <th>عدد الأشخاص</th>
        <th>وقت الحجز (ISO)</th>
        <th>ملاحظات</th>
        <th>المصدر</th>
        <th>تاريخ الإدخال</th>
      </tr>
    </thead>
    <tbody></tbody>
  </table>

<script>
async function load() {
  try {
    const res = await fetch('/api/bookings');
    const js = await res.json();
    const tbody = document.querySelector('tbody');
    tbody.innerHTML = '';
    (js.data || []).forEach(r => {
      const tr = document.createElement('tr');
      tr.innerHTML = \`
        <td>\${r.id}</td>
        <td>\${r.customer_name}</td>
        <td>\${r.phone}</td>
        <td>\${r.people_count}</td>
        <td>\${r.reservation_iso}</td>
        <td>\${r.notes ?? ''}</td>
        <td>\${r.source}</td>
        <td>\${r.created_at}</td>
      \`;
      tbody.appendChild(tr);
    });
  } catch (e) {
    console.error(e);
  }
}
load();
setInterval(load, 5000);
</script>
</body>
</html>`);
});

app.listen(PORT, () => {
  console.log(`Nitros Bar Bookings API running on http://localhost:${PORT}`);
});
