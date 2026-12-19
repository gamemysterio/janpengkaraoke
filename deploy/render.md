# Deploy ฟรีบน Render (ไม่ต้องมีเซิร์ฟเวอร์หรือบัตรเครดิต)

โปรเจกต์นี้มี `render.yaml` และ `Dockerfile` พร้อมแล้ว กดปุ่มเดียวเพื่อสร้างเว็บ HTTPS ที่มี WebSocket `/ws` ใช้งานได้ทันที

## ขั้นตอน (ครั้งเดียว ประมาณ 3 นาที)

1. เปิดลิงก์นี้: https://render.com/deploy?repo=https://github.com/gamemysterio/janpengkaraoke
2. สมัคร/เข้าสู่ระบบ Render ด้วยบัญชี **GitHub** ของคุณ (`gamemysterio`) แล้วกด Allow ให้ Render อ่าน repository ได้
3. กด **Apply** / **Create Web Service** — Render จะอ่าน `render.yaml` เอง (Docker, plan free, region Singapore, health check `/api/health`)
4. รอ build ครั้งแรกประมาณ 2–4 นาที จนขึ้นสถานะ **Live**
5. เปิดลิงก์ที่ Render ให้มา (รูปแบบ `https://janpengkaraoke-xxxx.onrender.com`) เป็นหน้าโฮสต์
   - เช็กว่าขึ้นว่าระบบทำงาน: เปิด `<ลิงก์>/api/health` ต้องเห็น `{"ok":true,...}`
   - 🔑 QR ในหน้า “กลุ่ม & QR” จะสร้างลิงก์ตามโดเมน Render อัตโนมัติ ลูกค้าสแกนจากมือถือที่ไหนก็ได้ทั่วโลก
   - ครั้งต่อไปที่ push โค้ดเข้า `main` Render จะ deploy ใหม่ให้อัตโนมัติ

## ข้อจำกัดของแผนฟรี

- Render จะพักเว็บหลังไม่มีทราฟฟี 15 นาที (รวม WebSocket) ครั้งแรกที่เปิดจะตื่นใช้เวลาประมาณ 1 นาที ระหว่างปาร์ตี้ถ้าเปิดหน้าโฮสต์ค้างไว้ ระบบจะส่ง PING ทุก 20 วินาทีและไม่หลับ
- ไม่มีฐานข้อมูลถาวรบนเซิร์ฟเวอร์: สถานะคิว/ประวัติเก็บใน `localStorage` ของเบราว์เซอร์โฮสต์เหมือนเดิม (รีเลย์เป็น in-memory)
- ถ้าต้องการไม่ให้หลับเลยหรือมีโดเมนตัวเอง ภายหลังอัปเกรดเป็นแผนเสียเงินหรือย้ายไปเซิร์ฟเวอร์ Coolify เดิมได้โดยใช้ `Dockerfile` เดียวกัน

## ทางเลือกฟรีอื่น (สำรอง)

- **Back4App Containers** — ฟรี, import GitHub repo, ใช้ `Dockerfile` เดียวกัน, ตั้ง health check `/api/health`, พอร์ต 8787 (แต่ฟรีมักมี sleep/จำกัดชั่วโมงเช่นกัน)
- **Hugging Face Spaces (Docker)** — ฟรีสำหรับโปรเจกต์ส่วนตัว/สาธารณะ แต่ sleep หลังไม่มีคนใช้ 48 ชม. และต้องตั้งพอร์ต 7860/8787 ตามหน้า Space
