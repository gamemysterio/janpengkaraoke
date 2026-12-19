# JanpengKaraoke 🎤

คาราโอเกะปาร์ตี้แบบ **local-first**: จอโฮสต์คุมเวทีและคิวเพลง, ลูกค้า 10 กลุ่มสแกน QR ประจำโต๊ะเพื่อส่งเพลง YouTube เข้าคิว, รีเลย์ WebSocket อัปเดตทุกเครื่องแบบสด ๆ และใช้งานได้ทั้ง **ไทย / อังกฤษ**

สร้างใหม่ทั้งหมดเป็นโปรเจกต์สะอาด (clean-room) แทนที่เว็บเดิม “A Sing A Song Music Host” — React 19 + Vite + Tailwind, PWA ติดตั้งได้, พร้อม Capacitor และมีสคีมา SQLite ฝังไว้ในซอร์ส

> **สถานะ:** โค้ดครบ รันเทสผ่าน (`30` engine + `8` relay/HTTP) build ผ่าน และทดสอบโฟลว์จริงในเบราว์เซอร์แล้ว (สร้าง QR → ลูกค้าเข้าห้องด้วยชื่อ → ส่งเพลง → โฮสต์อนุมัติ → เล่นบนเวที → แจ้งเตือนใกล้จบ → เล่นจบอัตโนมัติ → rotate QR แล้ว QR เก่าถูกปฏิเสธ รวมถึง 10 เวทีแยกอิสระและจัดลำดับคิวด้วยปุ่ม/ลาก) โค้ด push ขึ้น GitHub แล้ว ส่วนการนำขึ้นเซิร์ฟเวอร์จริงรอเจ้าของเซิร์ฟเวอร์เปิดทางให้ก่อน ดูหัวข้อท้ายไฟล์

---

## 1. ฟีเจอร์

- **10 กลุ่ม แต่ละกลุ่มมี QR ของตัวเอง** — สร้าง/คัดลอก/ดาวน์โหลด QR และ **สร้าง QR ใหม่ (rotate)** ได้; เมื่อ rotate แล้ว QR เก่าจะถูกปฏิเสธทันที (`INVALID_QR`) ทั้งฝั่งโฮสต์และฝั่งรีเลย์
- **ฝั่งลูกค้า** — ใส่ชื่อที่แสดง → วางลิงก์ YouTube / รหัสวิดีโอ → ตรวจสอบชื่อเพลง ศิลปิน ความยาว และประเภทไลเซนส์ → ดูตัวอย่าง → ส่งเข้าคิว → เห็นสถานะคิวของโต๊ะตัวเอง (รอคิว / รออนุมัติ / กำลังเล่น / เล่นจบ) และแจ้งเตือนเมื่อเพลงใกล้จบ
- **10 เวที (กลุ่มละ 1 เวที)** — แถบเลือกเวทีด้านบน `/stage/1`–`/stage/10` (และลิงก์จากหน้ากลุ่ม) แต่ละกลุ่มมีคิว/เพลงกำลังเล่น/ประวัติของตัวเอง แยกอิสระต่อกัน; เล่นผ่าน YouTube IFrame Player ทางการ, ปุ่มเล่น/หยุด, ข้ามเพลง, แจ้งเตือนก่อนเพลงจบพร้อมนับถอยหลัง, เล่นต่ออัตโนมัติเมื่อจบ
- **คอนโซลคิวหลายเวที** — เลือกดูคิวรายกลุ่ม, อนุมัติ / ปฏิเสธ / เล่นเลย / เอาออกจากคิว / ข้าม / ดูประวัติ; **จัดลำดับเพลงได้** ด้วยการลากแถวหรือปุ่มขึ้น/ลง (บันทึกใน `queue_order`)
- **PWA / Capacitor** — ไอคอนครบหลายขนาด (48–512 + maskable + Apple touch), shortcuts 4 หน้า, runtime cache API, ปุ่มแชร์ลิงก์/QR ผ่าน Web Share หรือ Capacitor Share, haptic feedback บนมือถือ และ safe-area/overscroll สำหรับหน้าจอมือถือ
- **ตั้งค่า** — ชื่อโฮสต์, กันส่งเพลงซ้ำภายใน N นาที (`0` = กันซ้ำเฉพาะเพลงที่ยังอยู่ในคิว), ความยาวคลิปสูงสุด, จำนวนเพลงสูงสุดต่อกลุ่ม, แจ้งเตือนก่อนเพลงจบ (วินาที), อนุมัติอัตโนมัติ, อนุญาตคลิป Standard YouTube License
- **ไทย / EN** สลับได้ทุกหน้า, ธีมนีออน, **PWA** (manifest + service worker + ปุ่มติดตั้ง), พร้อม **Capacitor**
- **ข้อมูลอยู่ที่เบราว์เซอร์โฮสต์** — `localStorage` เป็นแหล่งความจริงเดียว สำรอง/นำเข้า JSON ได้; รีเลย์เป็น only-in-memory ไม่มีฐานข้อมูลฝั่งเซิร์ฟเวอร์
- **Deploy docs** — ตัวอย่าง nginx (HTTPS + HSTS + CSP + WebSocket Upgrade) สำหรับ direct IP + ฟรีโดเมน `sslip.io` และไฟล์ systemd

## 2. เริ่มต้นเร็ว

ต้องใช้ **Node.js 22.12+** และ npm (พัฒนาและทดสอบบน Node 26.15.1)

```bash
npm install
npm run dev        # รีเลย์ :8787 + Vite :5173  → เปิด http://localhost:5173
npm test           # Vitest (กติกาคิว 30 เทส) + node:test (รีเลย์/HTTP 8 เทส)
npm run build      # typecheck + build PWA ลง dist/
npm start          # เสิร์ฟ dist/ + API + WebSocket ที่ http://localhost:8787
```

### ทดสอบกับมือถือในวง LAN (ไม่ต้องมีอินเทอร์เน็ตก็ได้)

1. `npm run build && npm start`
2. เปิดหน้าโฮสต์จากมือถือ/คอมเครื่องอื่นด้วย `http://<LAN-IP ของเครื่องโฮสต์>:8787/` (เช่น `http://192.168.1.20:8787/`) — QR จะฝังที่อยู่นี้ให้อัตโนมัติ
3. เปิดไฟร์วอลล์พอร์ต `8787` (TCP) และให้ทุกเครื่องอยู่ใน Wi-Fi เดียวกัน
4. ถ้าเปิดโฮสต์ผ่าน `localhost` หน้า “กลุ่ม & QR” จะขึ้นคำเตือนว่ามือถือจะสแกนไม่ถึง

> ถ้าต้องการกำหนด URL สาธารณะเอง ให้ตั้ง `VITE_PUBLIC_URL` (สำหรับลิงก์ใน QR) และ `VITE_RELAY_URL` (สำหรับ WebSocket) **ก่อน `npm run build`**

### ตัวแปรสภาพแวดล้อม (`.env`)

คัดลอกจาก `.env.example` ได้เลย — `npm start`, `npm run dev` โหลด `.env` ให้อัตโนมัติผ่าน `--env-file-if-exists` (Vite อ่านเฉพาะ `VITE_*` ไปใส่ในเว็บ)

| ตัวแปร | ใช้ตอน | ค่าเริ่มต้น / ความหมาย |
| --- | --- | --- |
| `PORT` | server | `8787` |
| `HOST` | server | `0.0.0.0` — หลัง nginx แนะนำ `127.0.0.1` |
| `ALLOWED_ORIGINS` | server | รายการ origin คั่นด้วยจุลภาคที่อนุญาตให้ต่อ WebSocket; เว้นว่าง = อนุญาตทุก origin (สะดวกในวง LAN) |
| `STATIC_DIR` | server | `./dist` |
| `VITE_PUBLIC_URL` | build / dev | ฐาน URL ที่ใช้สร้างลิงก์ใน QR; เว้นว่าง = `window.location.origin` |
| `VITE_RELAY_URL` | build / dev | URL รีเลย์; เว้นว่าง = `ws(s)://<โฮสต์ปัจจุบัน>/ws` (Capacitor ต้องตั้งค่าเอง) |
| `LOG_LEVEL` | server | `info` (หรือ `debug`, `warn`, `error`, `silent`) |

## 3. นำขึ้นเซิร์ฟเวอร์จริง (direct IP + `sslip.io` + nginx + Let's Encrypt)

ตัวอย่างใน `deploy/` ใช้ชื่อโฮสต์ `karaoke.45-136-236-132.sslip.io` (ชี้ไปที่ `45.136.236.132`) — **เปลี่ยนทุกจุดให้เป็น IP และชื่อโฮสต์ของคุณ** `sslip.io` แปลงขีดเป็นจุดให้เองโดยไม่ต้องมีบัญชี DNS (รูปแบบ `45-136-236-132.sslip.io` หรือ `45.136.236.132.sslip.io` ก็ใช้ได้)

```bash
# 0) ตรวจว่าโดเมนชี้เข้าเซิร์ฟเวอร์แล้ว
getent hosts karaoke.45-136-236-132.sslip.io

# 1) วางไฟล์แอปบนเซิร์ฟเวอร์ (build dist บนเครื่องนี้แล้วอัปขึ้นไป หรือ build บนเซิร์ฟเวอร์ก็ได้)
sudo mkdir -p /opt/janpengkaraoke /var/www/janpengkaraoke/dist /var/www/letsencrypt
sudo useradd --system --home /opt/janpengkaraoke --shell /usr/sbin/nologin janpeng 2>/dev/null || true
# copy source (ไม่รวม node_modules, dist, .git) ไปที่ /opt/janpengkaraoke
cd /opt/janpengkaraoke && npm ci --omit=dev && npm run build
sudo chown -R janpeng:janpeng /opt/janpengkaraoke
# nginx (worker www-data) ต้องอ่าน dist ได้
sudo cp -r dist/* /var/www/janpengkaraoke/dist/

# 2) รันรีเลย์เป็น service
sudo cp deploy/janpengkaraoke.service.example /etc/systemd/system/janpengkaraoke.service
sudo systemctl daemon-reload && sudo systemctl enable --now janpengkaraoke
curl http://127.0.0.1:8787/api/health

# 3) ขอใบรับรองครั้งแรกด้วย nginx (HTTP-only bootstrap)
sudo cp deploy/nginx-http-bootstrap.conf.example /etc/nginx/sites-available/janpengkaraoke
sudo ln -sf /etc/nginx/sites-available/janpengkaraoke /etc/nginx/sites-enabled/janpengkaraoke
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/letsencrypt \
  -d karaoke.45-136-236-132.sslip.io

# 4) เปิดใช้ config เต็ม (HTTPS + HSTS + CSP + proxy /api + WebSocket /ws)
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/janpengkaraoke
#   ...แก้ server_name, ssl_certificate, root ให้ตรงกับของคุณ...
sudo nginx -t && sudo systemctl reload nginx
```

- เปิดพอร์ต `80` และ `443` ในไฟร์วอลล์/security group (เช่น `sudo ufw allow 'Nginx Full'`)
- `deploy/nginx.conf.example` ใช้ `http2 on;` (nginx ≥ 1.25.1); เวอร์ชันเก่าให้ลบแล้วใช้ `listen 443 ssl http2;`
- **ต่ออายุใบรับรองอัตโนมัติ**: `certbot renew` ใช้ webroot เดิมผ่าน location `/.well-known/acme-challenge/` ในไฟล์ config (timer ของแพ็กเกจ certbot จะ reload nginx ให้เอง)
- **HSTS** (`max-age=31536000; includeSubDomains`) ถูกใส่ในตัวอย่าง config เท่านั้น ยังไม่ได้ deploy จริง — เปิดใช้เมื่อ HTTPS ทำงานแน่นอนแล้ว และอย่าเพิ่งส่งโดเมนเข้า preload list
- **CSP** ในตัวอย่างอนุญาตเฉพาะ `'self'`, YouTube player (`www.youtube.com`, `s.ytimg.com`), รูปปก (`i.ytimg.com`, `img.youtube.com`, `*.ytimg.com`) และ `wss://<โฮสต์>/ws` — ถ้าเพิ่ม CDN/analytics ต้องปรับ `img-src` / `connect-src` / `script-src`
- ถ้าไม่อยากให้ nginx เสิร์ฟไฟล์เอง ใช้ทางเลือกในคอมเมนต์ท้ายไฟล์: `proxy_pass` ทุกอย่างไปที่ Node (รวม `dist/`) แต่ต้องคง location `/ws` ที่มี `Upgrade`/`Connection` ไว้
- รีเลย์เก็บ channel ในหน่วยความจำ: รีสตาร์ทแล้วห้องหาย แต่เบราว์เซอร์ลูกค้า/โฮสต์ reconnect เองและโฮสต์ส่ง state ปัจจุบันกลับไปให้ใหม่

## 4. PWA และ Capacitor

- **PWA**: `npm run build` สร้าง `dist/manifest.webmanifest`, `dist/sw.js` และ precache ให้; ปุ่มติดตั้งจะแสดงบนเบราว์เซอร์ที่รองรับ (Chrome/Edge) ข้อมูลแอปถูก precache เปิดซ้ำได้แม้ไม่มีเน็ต (แต่การเล่น YouTube ต้องมีเน็ต) — มีทางลัดไปหน้าเวที/คิว/กลุ่ม/ตั้งค่า, แคชผลค้นหา/QR, ไอคอนหลายขนาดและ Apple touch icon; `npm run icons` สร้างไอคอนใหม่ทั้งหมด
- **แชร์และแรงสั่น**: หน้ากลุ่ม/QR มีปุ่มแชร์ลิงก์ (ใช้ Web Share API, Capacitor Share หรือคัดลอกเป็น fallback); `src/lib/native.ts` รวมตรรกะแพลตฟอร์มและ haptic ไว้ที่เดียว
- **Capacitor** (`capacitor.config.ts`, appId `com.janpeng.karaoke`):
  ```bash
  npx cap add android        # ครั้งแรกครั้งเดียว (ต้องมี Android Studio + JDK; โฟลเดอร์ android/ ยังไม่ได้ commit)
  # ตั้ง VITE_RELAY_URL=wss://<โดเมนจริง>/ws และ VITE_PUBLIC_URL=https://<โดเมนจริง> ใน .env ก่อน build
  npm run cap:android        # build + cap sync + เปิด Android Studio
  ```
  บนมือถือต้องใช้ `https://` / `wss://` (ตัวอย่างตั้ง `allowMixedContent: false` ไว้) ส่วน iOS ให้เพิ่มบนเครื่อง Mac ด้วย `npx cap add ios`

## 5. โครงสร้างโปรเจกต์

```
janpengkaraoke/
├─ src/
│  ├─ App.tsx, main.tsx, index.css      โครงแอป + ธีม Tailwind v4
│  ├─ pages/JoinPage.tsx                หน้าลูกค้า (ชื่อ, ส่งเพลง, คิวของโต๊ะ)
│  ├─ host/                             HostContext, HostLayout, StagePage, QueuePage, GroupsPage, SettingsPage
│  ├─ queue/engine.ts (+ .test.ts)      กติกาคิวทั้งหมด (pure functions + 30 เทส)
│  ├─ db/                               types.ts, schema.ts (SQLite DDL), localDb.ts (localStorage)
│  ├─ net/                              protocol.ts (ข้อความรีเลย์), relayClient.ts (reconnect)
│  ├─ lib/                              youtube.ts (parse id), native.ts (share/haptics), links.ts (QR URL), clipboard, format, random
│  ├─ i18n/                             messages.ts (ไทย/อังกฤษ), i18n.tsx
│  └─ components/                       YouTubePlayer, LanguageToggle, InstallButton, Switch, Toasts
├─ server/
│  ├─ index.mjs                         entry point (PORT/HOST/LOG_LEVEL, graceful shutdown)
│  ├─ app.mjs                           Express: /api + static dist + SPA fallback + rate limit
│  ├─ relay.mjs                         WebSocket relay (PING/PONG, stats, per-socket rate limit)
│  ├─ youtube-url.mjs                   รับรหัส/ลิงก์ YouTube หลายรูปแบบ (share text, Shorts, music ฯลฯ)
│  ├─ logger.mjs                        logger ตามระดับ LOG_LEVEL
│  └─ metadata.mjs                      ตรวจวิดีโอ YouTube ผ่าน oEmbed + หน้า watch (แคชในหน่วยความจำ)
├─ tests/relay.test.mjs                 เทสรีเลย์ + HTTP (node:test)
├─ deploy/                              ตัวอย่าง nginx (bootstrap + เต็ม) และ systemd unit
├─ public/                              ไอคอน PWA/Apple, favicon.svg, robots.txt
├─ scripts/generate-icons.mjs           สร้างไอคอนทั้งหมดจาก SVG เดียว (sharp)
├─ vite.config.ts, vitest.config.ts, capacitor.config.ts
└─ .env.example
```

### เส้นทางในแอป
| Path | หน้า |
| --- | --- |
| `/` | จอเวทีของกลุ่ม 1 (หรือเปลี่ยนกลุ่มผ่านแถบเวที) |
| `/stage/1`–`/stage/10` | จอเวทีแยกของแต่ละกลุ่ม |
| `/queue` | คอนโซลคิว (เลือกกลุ่ม + จัดลำดับเพลง) |
| `/groups` | กลุ่ม & QR (1–10) |
| `/settings` | ตั้งค่า + สำรอง/นำเข้าข้อมูล + บันทึกกิจกรรม |
| `/join?h=<publicId>&g=<1-10>&t=<qrToken>` | หน้าลูกค้า (ลิงก์จาก QR) |

## 6. ข้อมูลและสคีมา

คีย์ใน `localStorage`:

- `janpengkaraoke.host.v1` — snapshot ของโฮสต์ (โปรไฟล์, กลุ่ม 10 กลุ่มรวม `qrToken`, คิว, ประวัติ, ตั้งค่า, บันทึกกิจกรรม)
- `janpengkaraoke.guest.v1` — `{ clientId, name }` ของลูกค้าแต่ละเครื่อง
- `janpengkaraoke.lang` — `th` / `en`

สคีมา SQLite 4 ตารางอยู่ใน `src/db/schema.ts` (`SQLITE_SCHEMA`) และถูก mirror รูปแบบเดียวกันใน `localDb.ts` เพื่อให้ย้ายไปฐานข้อมูลจริง (SQLite/Turso/D1) ได้โดยสลับ repository:

1. `host_profile` — โปรไฟล์โฮสต์ (`public_id`, `relay_channel_id`, `settings_json`)
2. `host_groups` — 10 กลุ่ม (`group_number` 1–10, `qr_token`, `current_client_id/name`, `is_active`, `is_enabled`, เวลาเชื่อมต่อ/เล่นล่าสุด)
3. `music_queue` — คำขอเพลง (`id`, `group_number`, `client_id/name`, `youtube_video_id`, `song_title`, `artist_name`, `thumbnail_url`, `duration_seconds`, `license`, `status`, `requested_at`, ...)
4. `system_logs` — บันทึกกิจกรรม (`id`, `level`, `message`, `created_at`)

## 7. รีเลย์ WebSocket (สรุปโปรโตคอล)

ปลายทาง: `ws(s)://<host>/ws` — ข้อความ JSON ทุกเฟรม ดูชนิดเต็มได้ที่ `src/net/protocol.ts`

- **ลงทะเบียน**
  - โฮสต์: `{type:"HOST_HELLO", channel, secret, hostName?}` → `{type:"WELCOME", role:"host", channel}`
  - ลูกค้า: `{type:"GUEST_HELLO", channel, group, clientId, clientName, token?}` → `WELCOME` + `HOST_STATUS` + `PRESENCE`
  - รีเลย์ผูก channel กับ `secret` ของโฮสต์ (การเชื่อมต่อโฮสต์ล่าสุดที่ secret ถูกต้องเป็นเจ้าของห้อง)
- **ลูกค้า → โฮสต์**: `{type:"TO_HOST", data:{kind:"REQUEST", video}}` → รีเลย์ส่ง `{type:"GUEST_MSG", from: PresenceGuest, data}` (รวม `from.token` = QR token ที่ลูกค้าใช้เข้ามา เพื่อให้โฮสต์ตรวจ `INVALID_QR` ได้)
- **โฮสต์ → ลูกค้า**:
  - `{type:"BROADCAST", data:{kind:"STATE", state: PublicSnapshot}}` → ทุกคนได้ `{type:"FROM_HOST", data}`
  - `{type:"TO_GUEST", to: clientId, data:{kind:"NOTICE", code:"REQUEST_ACCEPTED" | "REQUEST_PENDING" | "REQUEST_REJECTED", title?, reason?, params?}}`
- **heartbeat/stats**: `{type:"PING", t}` → `{type:"PONG", t, serverTime}`, `{type:"RELAY_STATS"}` → `RELAY_STATS {stats}`; ไคลเอนต์ reconnect แบบ exponential backoff พร้อม jitter และตัดลิงก์ที่ตายเองเมื่อไม่ได้รับ PONG
- **เหตุการณ์จากรีเลย์**: `PRESENCE {guests}`, `HOST_STATUS {online, hostName?}`, `ERROR {code, message?}` (เช่น `RATE_LIMITED`)
- รีเลย์เป็นเพียงตัวส่งต่อข้อความล้วน: ไม่มีฐานข้อมูล, ไม่ตรวจเนื้อหาคิว, จำกัดขนาดข้อความ (256 KB), จำกัดอัตราข้อความ 300 ข้อความ/10 วินาที ต่อการเชื่อมต่อ

### HTTP API (ฝั่ง server)
- `GET /api/health` → `{ok:true, service:"janpengkaraoke", uptime, relay:{channels,hosts,guests,uptimeSec,messagesIn,messagesOut,rateLimited}}`
- `GET /api/health/detailed` → health + version, node, memory, features (`videoFormats`, `searchModes`, `qrPng`, `websocketPing`)
- `GET /api/relay/stats` → สถิติรีเลย์สด
- `GET /api/parse-video?url=<ลิงก์/รหัส/ข้อความแชร์>` → `{ok:true, videoId, canonicalUrl, embedUrl, ...}` รองรับ `youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `/embed/`, `/live/`, `/v/`, `/e/`, `music.youtube.com`, `m.youtube.com`, `nocookie`, รหัส 11 ตัว และข้อความที่มีลิงก์ปนอยู่; ผิด → `400 VIDEO_ID_INVALID`
- `GET /api/yt-video-status?video_id=<รหัส 11 ตัว>` (หรือ `?url=`, `?id=`) → `{ok:true, videoId, status:{license:"youtube"|"creativeCommon", embeddable}, title, artist, thumbnailUrl, durationSeconds, cached}`; รองรับ `POST` JSON เช่นกัน
  - ใช้ YouTube oEmbed + หน้า watch ฝั่งเซิร์ฟเวอร์ (แคชในหน่วยความจำ) ไม่ต้องใช้ API key
  - ข้อผิดพลาด: `400 VIDEO_ID_INVALID`, `404 VIDEO_UNAVAILABLE`, `502 METADATA_UNAVAILABLE`
- `GET /api/yt-search?q=<คำค้น>&mode=normal|karaoke` → ผลค้นหา; ถ้าวางลิงก์/รหัสวิดีโอจะคืนคลิปนั้นเป็นผลเดียวทันที (ต้องมี `q`; โหมดไม่ถูกต้อง → `400 SEARCH_MODE_INVALID`)
- `GET /api/qr?text=<ข้อความ>&size=<px>` → QR เป็น PNG
- จำกัดอัตรา: status 120/นาที, search 60/นาที, parse 180/นาที, qr 120/นาที ต่อ IP — เกินได้ `429 RATE_LIMITED` พร้อม `Retry-After`; JSON ผิดรูปแบบได้ `400 BAD_JSON`; `/api/*` ที่ไม่รู้จักได้ JSON 404

## 8. เทส

```bash
npm test          # vitest run (src/queue/engine.test.ts 30 เทส) + node --test tests/relay.test.mjs (8 เทส)
npm run typecheck # tsc --noEmit
npm run build     # typecheck + vite build (PWA)
```

## 9. ข้อจำกัดที่ควรรู้

- **คลิปบางตัวเล่นในเว็บอื่นไม่ได้** (YouTube error 150/101) — จอเวทีจะแสดงข้อความ “เล่นคลิปนี้ไม่ได้” พร้อมปุ่มข้าม; ฝั่งลูกค้าจะบล็อกตั้งแต่ขั้นตรวจสอบถ้า metadata บอกว่า `embeddable: false`
- **หน้า metadata ต้องออกเน็ตจากเซิร์ฟเวอร์ไป YouTube** — ถ้าเซิร์ฟเวอร์ถูกบล็อกหรือ YouTube เปลี่ยนหน้าเว็บ ให้ลองใหม่; ข้อมูลที่แคชไว้ยังใช้ต่อได้จนกว่าจะรีสตาร์ท
- **โฮสต์ต้องเปิดแท็บไว้ตลอดปาร์ตี้** — สถานะคิวอยู่ในเบราว์เซอร์โฮสต์; ถ้าปิด/รีเฟรช ข้อมูลไม่หาย (อยู่ใน localStorage) และรีเลย์จะ reconnect ให้เอง
- **localStorage แยกตามเบราว์เซอร์/อุปกรณ์** — ย้ายเครื่องให้ใช้ปุ่มสำรอง/นำเข้าข้อมูลในหน้าตั้งค่า
- ไม่มีระบบชำระเงิน/VIP (Stripe ในเว็บเดิมไม่ถูกนำมารวม เพราะไม่อยู่ในสเปกที่ขอ)

## 10. GitHub

repo อยู่บน branch `main` เชื่อมกับ `https://github.com/gamemysterio/janpengkaraoke.git` และ push งานล่าสุดขึ้นไปแล้ว — ดูประวัติ/ส่งโค้ดต่อด้วย `git push origin main` (ต้องยืนยันตัวตน GitHub ของคุณเอง)

---

## English (quick reference)

**JanpengKaraoke** is a clean-room, local-first karaoke party app: 10 customer groups each get their own QR code, guests submit YouTube songs from their phones, and the host runs the stage (official YouTube IFrame player) and queue console with live WebSocket sync. Thai/English UI, installable PWA, Capacitor-ready, dark neon theme.

- **Stack:** React 19 + Vite + Tailwind v4 + TypeScript (`src/`), plain ESM Express + `ws` relay (`server/`), Vitest + `node:test`.
- **Run:** `npm install`, `npm run dev` (relay `:8787` + Vite `:5173`), or `npm run build && npm start` (`:8787`). Node 22.12+.
- **LAN phones:** open the host page via `http://<LAN-IP>:8787/` after a production build so QR codes encode the LAN address; allow TCP 8787. Or set `VITE_PUBLIC_URL` / `VITE_RELAY_URL` before building.
- **Settings:** host name, dedupe window (minutes), max clip duration (minutes), max songs per group, warning before song ends (seconds), auto-approve, allow Standard YouTube License (off = Creative Commons only).
- **QR rotation:** rotating a group's QR invalidates the old link (`INVALID_QR`) — the token is verified on the host and forwarded by the relay.
- **Data:** host state lives in `localStorage` (`janpengkaraoke.host.v1`), guests in `janpengkaraoke.guest.v1`, language in `janpengkaraoke.lang`. The 4-table SQLite schema (`host_profile`, `host_groups`, `music_queue`, `system_logs`) is embedded in `src/db/schema.ts`. The relay is stateless/in-memory; no server database.
- **Deploy:** see `deploy/nginx.conf.example` (HTTPS + HSTS + CSP + `/api` proxy + `/ws` Upgrade, static `dist/` with SPA fallback), `deploy/nginx-http-bootstrap.conf.example` (first certbot webroot issuance), and `deploy/janpengkaraoke.service.example` (systemd). Hostnames in examples use the direct-IP `sslip.io` pattern `karaoke.45-136-236-132.sslip.io` — replace with your own IP/hostname. Configs are documentation-of-record and not deployed by this repo.
- **PWA/Capacitor:** `npm run build` emits manifest + service worker + icons (48–512, maskable, Apple touch); shortcuts, runtime caching, Web Share/Capacitor Share and haptics are included; for native use run `npx cap add android` once, set `VITE_RELAY_URL`/`VITE_PUBLIC_URL`, then `npm run cap:android`.
- **10 independent stages:** `/stage/1`–`/stage/10`, one per group, each with its own queue, playing song and history; switch via the stage strip in the host header or from the Groups page.
- **Queue reordering:** drag rows or use up/down buttons in the queue console; order is persisted in `queue_order`.
- **Relay frames** (full types in `src/net/protocol.ts`): `HOST_HELLO` / `GUEST_HELLO` → `WELCOME`; guest `TO_HOST {kind:"REQUEST", video}` → host `GUEST_MSG {from, data}`; host `BROADCAST {kind:"STATE", state}` / `TO_GUEST {to, data:{kind:"NOTICE", code, ...}}` → guest `FROM_HOST`; relay `PRESENCE`, `HOST_STATUS`, `ERROR`, `PONG`, `RELAY_STATS`; heartbeat `PING`/`PONG`, reconnect with jittered backoff, per-socket rate limit.
- **API:** `GET /api/health`, `GET /api/health/detailed`, `GET /api/relay/stats`, `GET /api/parse-video?url=...` (many YouTube URL/id/share-text formats), `GET|POST /api/yt-video-status?video_id=<11-char id>` (oEmbed + watch-page metadata, cached in memory, no API key), `GET /api/yt-search?q=...&mode=normal|karaoke`, `GET /api/qr?text=...` (PNG); per-IP rate limits with `Retry-After`; JSON 404/`BAD_JSON`.
- **Tests:** `npm test` → 30 engine tests + 8 relay/HTTP tests; `npm run typecheck`; `npm run build`.
- **Limitations:** some YouTube videos disallow embedding (the stage shows a skip prompt; guests are warned at lookup); metadata lookup requires the server to reach YouTube; the host tab must stay open (state is restored from localStorage on refresh); single-host-per-channel with the latest authenticated host connection owning the channel; Stripe/VIP from the original site is intentionally not included.
- **GitHub:** repository is on `main` at `https://github.com/gamemysterio/janpengkaraoke.git`; push with your own GitHub credentials.

---

## License

MIT (`package.json`)

## 11. Deploy ฟรีบน Render (ไม่ต้องมีเซิร์ฟเวอร์)

มี `render.yaml` + `Dockerfile` พร้อม deploy แบบกดปุ่มเดียว:

1. เปิด https://render.com/deploy?repo=https://github.com/gamemysterio/janpengkaraoke
2. Sign in with GitHub (บัญชี `gamemysterio`) → Apply
3. รอ 2–4 นาที จะได้ URL `https://<ชื่อ>.onrender.com` ใช้ได้ทุกที่แบบ HTTPS + WebSocket
4. QR ฝั่งโฮสต์จะใช้โดเมน Render อัตโนมัติ ไม่ต้องตั้ง `VITE_PUBLIC_URL`

รายละเอียดและข้อจำกัดแผนฟรี (sleep หลังไม่มีทราฟฟี 15 นาที, ครั้งแรกตื่น ~1 นาที): ดู `deploy/render.md`

