require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const path = require('path');

const app = express();
const port = process.env.PORT || 10000;

if (!process.env.DATABASE_URL) {
  console.error('❌ ไม่พบค่า DATABASE_URL กรุณาตั้งค่าใน Environment Variables หรือไฟล์ .env');
}

// ตั้งค่าการเชื่อมต่อ PostgreSQL / Supabase
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost')
    ? { rejectUnauthorized: false }
    : false
});

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// ตรวจสอบการเชื่อมต่อ Database
pool.connect((err, client, release) => {
  if (err) {
    console.error('❌ Database Connection Error:', err.message);
  } else {
    console.log('✅ Successfully connected to Supabase database!');
    release();
  }
});

// ================= API Endpoints =================

// 1. ดึงข้อมูลพาสปอร์ตทั้งหมด (เรียงตามรหัสพนักงาน)
app.get('/api/passports', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM passports ORDER BY emp_code ASC NULLS LAST, id ASC');
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching passports:', err);
    res.status(500).json({ error: 'ดึงข้อมูลไม่สำเร็จ', details: err.message });
  }
});

// 2. เพิ่มข้อมูลพนักงานใหม่
app.post('/api/passports', async (req, res) => {
  try {
    const {
      emp_name, emp_code, department, emp_group, passport_no,
      expiry_date, visa_expiry, work_permit_expiry, pink_card_expiry,
      ninety_day_expiry, birth_date, social_security_no, storage_location,
      photo_url, status
    } = req.body;

    const queryText = `
      INSERT INTO passports (
        emp_name, emp_code, department, emp_group, passport_no,
        expiry_date, visa_expiry, work_permit_expiry, pink_card_expiry,
        ninety_day_expiry, birth_date, social_security_no, storage_location,
        photo_url, status, is_resigned, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, FALSE, NOW())
      RETURNING *;
    `;

    const values = [
      emp_name, emp_code, department, emp_group, passport_no,
      expiry_date || null, visa_expiry || null, work_permit_expiry || null,
      pink_card_expiry || null, ninety_day_expiry || null, birth_date || null,
      social_security_no, storage_location, photo_url, status || 'Available'
    ];

    await pool.query(queryText, values);
    res.status(201).json({ message: 'บันทึกข้อมูลพนักงานเรียบร้อยแล้ว' });
  } catch (err) {
    console.error('Error adding passport:', err);
    res.status(500).json({ error: 'บันทึกข้อมูลไม่สำเร็จ', details: err.message });
  }
});

// 3. แก้ไขข้อมูลพนักงานและเอกสาร
app.put('/api/passports/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      emp_name, emp_code, department, emp_group, passport_no,
      expiry_date, visa_expiry, work_permit_expiry, pink_card_expiry,
      ninety_day_expiry, birth_date, social_security_no, storage_location,
      photo_url, is_resigned, resigned_date, resign_note
    } = req.body;

    const queryText = `
      UPDATE passports SET
        emp_name = $1, emp_code = $2, department = $3, emp_group = $4, passport_no = $5,
        expiry_date = $6, visa_expiry = $7, work_permit_expiry = $8, pink_card_expiry = $9,
        ninety_day_expiry = $10, birth_date = $11, social_security_no = $12, storage_location = $13,
        photo_url = $14,
        is_resigned = COALESCE($15, is_resigned),
        resigned_date = COALESCE($16, resigned_date),
        resign_note = COALESCE($17, resign_note)
      WHERE id = $18;
    `;

    const values = [
      emp_name, emp_code, department, emp_group, passport_no,
      expiry_date || null, visa_expiry || null, work_permit_expiry || null,
      pink_card_expiry || null, ninety_day_expiry || null, birth_date || null,
      social_security_no, storage_location, photo_url,
      typeof is_resigned === 'boolean' ? is_resigned : null,
      resigned_date !== undefined ? resigned_date : null,
      resign_note !== undefined ? resign_note : null,
      id
    ];

    await pool.query(queryText, values);
    res.json({ message: 'อัปเดตข้อมูลเรียบร้อยแล้ว' });
  } catch (err) {
    console.error('Error updating passport:', err);
    res.status(500).json({ error: 'อัปเดตข้อมูลไม่สำเร็จ', details: err.message });
  }
});

// 4. บันทึกการยืมพาสปอร์ต
app.post('/api/borrow', async (req, res) => {
  try {
    const { passport_id, borrower_name, borrow_destination, purpose, borrow_date, due_date, borrow_due_date } = req.body;
    const destination = borrow_destination || purpose || '';
    const due = borrow_due_date || due_date || '';

    if (!passport_id || !borrower_name || !destination || !due) {
      return res.status(400).json({ error: 'กรุณากรอกข้อมูลวันที่ยืม ผู้ยืม วัตถุประสงค์ และกำหนดคืนให้ครบถ้วน' });
    }

    await pool.query(
      `UPDATE passports
       SET status = 'Borrowed',
           borrow_date = $1,
           borrower_name = $2,
           borrow_destination = $3,
           borrow_due_date = $4,
           borrowed_at = NOW()
       WHERE id = $5`,
      [borrow_date ? borrow_date.trim() : null, borrower_name.trim(), destination.trim(), due.trim(), passport_id]
    );

    res.json({ message: 'บันทึกการยืมพาสปอร์ตเรียบร้อยแล้ว' });
  } catch (err) {
    console.error('Error borrowing passport:', err);
    res.status(500).json({ error: 'บันทึกการยืมไม่สำเร็จ', details: err.message });
  }
});

// 5. บันทึกการรับคืนพาสปอร์ตเข้าตู้
app.post('/api/return', async (req, res) => {
  try {
    const { passport_id } = req.body;
    if (!passport_id) {
      return res.status(400).json({ error: 'ไม่พบรหัสพาสปอร์ต' });
    }

    await pool.query(
      `UPDATE passports
       SET status = 'Available',
           borrow_date = NULL,
           borrower_name = NULL,
           borrow_destination = NULL,
           borrow_due_date = NULL,
           borrowed_at = NULL
       WHERE id = $1`,
      [passport_id]
    );

    res.json({ message: 'รับคืนพาสปอร์ตเข้าตู้เซฟเรียบร้อยแล้ว' });
  } catch (err) {
    console.error('Error returning passport:', err);
    res.status(500).json({ error: 'รับคืนไม่สำเร็จ', details: err.message });
  }
});

// 6. บันทึกสถานะพนักงานลาออก
app.post('/api/resign', async (req, res) => {
  try {
    const { passport_id, resigned_date, resign_note } = req.body;
    if (!passport_id) {
      return res.status(400).json({ error: 'ไม่พบรหัสพนักงาน' });
    }

    await pool.query(
      `UPDATE passports
       SET is_resigned = TRUE,
           resigned_date = $1,
           resign_note = $2,
           status = 'Available',
           borrow_date = NULL,
           borrower_name = NULL,
           borrow_destination = NULL,
           borrow_due_date = NULL,
           borrowed_at = NULL
       WHERE id = $3`,
      [resigned_date || null, resign_note || null, passport_id]
    );

    res.json({ message: 'บันทึกสถานะพนักงานลาออกเรียบร้อยแล้ว' });
  } catch (err) {
    console.error('Error recording resignation:', err);
    res.status(500).json({ error: 'บันทึกการลาออกไม่สำเร็จ', details: err.message });
  }
});

// 7. อัปเดตข้อมูลเป็นชุดตามรายการ ID ที่เลือก
app.post('/api/passports/bulk-update', async (req, res) => {
  try {
    const { ids, updates } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'กรุณาเลือกรายชื่อพนักงานอย่างน้อย 1 คน' });
    }

    const numericIds = ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0);
    if (numericIds.length === 0) {
      return res.status(400).json({ error: 'รหัสพนักงานไม่ถูกต้อง' });
    }

    const allowedFields = [
      'ninety_day_expiry',
      'expiry_date',
      'visa_expiry',
      'work_permit_expiry',
      'pink_card_expiry',
      'emp_group',
      'storage_location'
    ];

    const setClauses = [];
    const values = [numericIds];

    if (updates && typeof updates === 'object') {
      for (const field of allowedFields) {
        if (Object.prototype.hasOwnProperty.call(updates, field)) {
          const rawVal = updates[field];
          if (typeof rawVal === 'string' && rawVal.trim() !== '') {
            values.push(rawVal.trim());
            setClauses.push(`${field} = $${values.length}`);
          }
        }
      }
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'กรุณาระบุข้อมูลที่ต้องการอัปเดตอย่างน้อย 1 ช่อง' });
    }

    const queryText = `
      UPDATE passports
      SET ${setClauses.join(', ')}
      WHERE id = ANY($1::int[])
      RETURNING id;
    `;

    const result = await pool.query(queryText, values);
    res.json({
      message: `อัปเดตข้อมูลพร้อมกันเรียบร้อยแล้ว (${result.rowCount} คน)`,
      updatedCount: result.rowCount
    });
  } catch (err) {
    console.error('Error bulk updating passports:', err);
    res.status(500).json({ error: 'อัปเดตเป็นชุดไม่สำเร็จ', details: err.message });
  }
});

// เสิร์ฟหน้า index.html (รองรับ Express 4 และ 5)
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});
