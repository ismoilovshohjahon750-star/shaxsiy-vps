# NodeDesk — Barcha API va Web Endpointlar Ro‘yxati

Quyida **Render/Cloud server** (`server.ts`) va **Windows PC Agent** (`agent/server.js`) dagi barcha endpointlar guruhlab keltirilgan.

---

## 1. AI Hujjatlari va Ochiq Katalog (Auth talab qilinmaydi)

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `GET` | `/llms.txt` | Ochiq | AI agentlar uchun qisqa matnli API yo‘riqnomasi |
| `GET` | `/api/ai/manifest` | Ochiq | Mashina o‘qiydigan to‘liq JSON API sxemasi |
| `GET` | `/api/health` | Ochiq | PC agent holati *(faqat PC agentda)* |

---

## 2. Autentifikatsiya

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `GET` | `/api/auth/status` | Ochiq | Admin paroli o‘rnatilgani va joriy sessiya holatini tekshirish |
| `POST` | `/api/auth/claim` | Ochiq (1 marta) | Birinchi admin parolini o‘rnatish (kamida 8 belgi) |
| `POST` | `/api/auth/login` | Ochiq | Admin paroli bilan kirish va Bearer sessiya tokenini olish |

---

## 3. Tizim Monitori va Tarmoq Diagnostikasi

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `GET` | `/api/system/metrics` | Admin Bearer | CPU, RAM, disk, uptime, tarmoq interfeyslari va grafik tarix |
| `GET` | `/api/access-info` | Admin Bearer | Mahalliy va LAN kirish URL’lari *(faqat PC agentda)* |
| `GET` | `/api/network/public-info` | Admin Bearer | Tashqi Public IPv4, CGNAT/Public turi va portlar holati |
| `GET` | `/api/network/dns-check?domain=...` | Admin Bearer | Domen A yozuvini Public IP bilan solishtirish |

---

## 4. Statik Saytlar va AI Deploy (3 GB gacha)

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `GET` | `/api/deploy/overview` | Admin Bearer | Tokenlar, joylangan saytlar va bosh sahifa (`primarySiteSlug`) ro‘yxati |
| `POST` | `/api/deploy/primary` | Admin Bearer | Saytni `/` bosh sahifasiga bog‘lash yoki Monitor’ga qaytarish *(Render)* |
| `POST` | `/api/deploy/tokens` | Admin Bearer | Yangi `nd_live_` AI token yaratish (`deploy:write` yoki `deploy:full`) |
| `DELETE` | `/api/deploy/tokens/:id` | Admin Bearer | `nd_live_` tokenini bekor qilish |
| `GET` | `/api/deploy/sites` | Admin yoki AI (`deploy:write`) | Joylangan statik saytlar ro‘yxati |
| `POST` | `/api/deploy` | Admin yoki AI (`deploy:write`) | Statik sayt joylash (`index.html` shart, JSON <= 256 MB, jami <= 3 GB, 200 faylgacha) |
| `DELETE` | `/api/deploy/sites/:slug` | Admin yoki AI (`deploy:full`) | Statik saytni o‘chirish |
| `POST` | `/api/upload/chunk` | Admin yoki AI (`deploy:write`) | Katta fayllarni 8–32 MB `application/octet-stream` bo‘laklarida 3 GB gacha oqimli yuklash (`?kind=site\|app&slug=...&path=...&offset=0&reset=1&complete=1`) |

---

## 5. Backend Ilovalar va Botlar (`node-web`, `node-bot`, `python-web`, `python-bot`)

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `GET` | `/api/apps` | Admin yoki AI (`deploy:write`) | Barcha backend ilovalar, botlar va `pcOnline` / `failoverActiveCount` holati (env qiymatlari yashirilgan) |
| `GET` | `/api/apps/:slug` | Admin yoki AI (`deploy:write`) | Bitta ilova/bot holati va oxirgi 120 qator loglari |
| `POST` | `/api/apps` | Admin yoki AI (`deploy:write`) | Node.js / Python backend yoki bot deploy qilish (3 GB gacha, 200 faylgacha) |
| `POST` | `/api/apps/:slug/control` | Admin yoki AI (`deploy:write`) | Ilova/botni boshqarish: `{"action": "start" \| "stop" \| "restart"}` |
| `PATCH` | `/api/apps/:slug/failover` | Admin yoki AI (`deploy:write`) | PC o‘chganda Render avto-zaxirasini yoqish/o‘chirish: `{"failoverEnabled": true \| false}` *(Render)* |
| `DELETE` | `/api/apps/:slug` | Admin yoki AI (`deploy:full`) | Backend ilova yoki botni to‘xtatib o‘chirish |

---

## 6. Relay Ko‘prigi va Render Failover Sinxronizatsiyasi

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `GET` | `/api/relay/status` | Admin Bearer | PC agent onlayn holati va sinxronizatsiya navbati *(Render)* |
| `POST` | `/api/relay/heartbeat` | Admin yoki `nd_live_` | PC yoki Android Telefon agent telemetriyasi (`deviceKind`, `batteryPercent`, `isCharging`), bot/ilova holatlari va Render failover’ni qaytarish *(Render)* |
| `POST` | `/api/relay/offline` | Admin yoki `nd_live_` | PC o‘chayotganda tezkor signal berib Render failover’ni darhol ishga tushirish *(Render)* |
| `GET` | `/api/relay/pull` | Admin yoki `nd_live_` | PC agent uchun navbatdagi vazifalarni (`deploy`, `app-deploy`, `app-control`, `delete`) olish *(Render)* |
| `GET` | `/api/relay/blob` | Admin yoki `nd_live_` | Katta fayllarni (3 GB gacha) diskdan PC agentga oqimli yuklab berish (`?kind=site\|app&slug=...&path=...`) *(Render)* |
| `POST` | `/api/relay/ack` | Admin yoki `nd_live_` | Vazifa bajarilganini (`synced` / `failed`) tasdiqlash *(Render)* |
| `DELETE` | `/api/relay/jobs/:id` | Admin Bearer | Navbatdagi relay yozuvini o‘chirish *(Render)* |
| `GET` | `/api/relay/config` | Admin Bearer | PC agentdagi joriy Relay URL/ulash sozlamasi *(faqat PC agentda)* |
| `POST` | `/api/relay/config` | Admin Bearer | PC agentni Render Relay’ga ulash (`relayUrl`, `token`) *(faqat PC agentda)* |
| `DELETE` | `/api/relay/config` | Admin Bearer | PC agentning Relay ulanishini uzish *(faqat PC agentda)* |

---

## 7. WireGuard VPN va Firewall

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `GET` | `/api/vpn` | Admin Bearer | VPN server konfiguratsiyasi, peerlar va firewall qoidalari |
| `PATCH` | `/api/vpn/server` | Admin Bearer | Endpoint domen, UDP port va DNS sozlamasini yangilash |
| `POST` | `/api/vpn/peers` | Admin Bearer | Yangi WireGuard mijoz (peer) yaratish va bir martalik private key olish |
| `PATCH` | `/api/vpn/peers/:id/toggle` | Admin Bearer | VPN mijozni yoqish/o‘chirish |
| `DELETE` | `/api/vpn/peers/:id` | Admin Bearer | VPN mijozni o‘chirish |
| `POST` | `/api/firewall` | Admin Bearer | Yangi firewall port qoidasi qo‘shish |
| `PATCH` | `/api/firewall/:id/toggle` | Admin Bearer | Firewall qoidasini yoqish/o‘chirish |

---

## 8. Kriptografiya Asboblari

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `POST` | `/api/crypto/encrypt` | Admin Bearer | Matnni AES-256-GCM + scrypt bilan shifrlash |
| `POST` | `/api/crypto/decrypt` | Admin Bearer | Shifrlangan paketni deshifrlash |
| `POST` | `/api/crypto/keypair` | Admin Bearer | Curve25519 (X25519) kalitlar juftligini yaratish |

---

## 9. Masofaviy Boshqaruv, Terminal, Windows `.exe` va Android `.apk` To‘plami

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `GET` | `/api/remote` | Admin Bearer | Server xizmatlari, audit jurnali va ruxsat etilgan terminal buyruqlari |
| `PATCH` | `/api/services/:id/toggle` | Admin Bearer | Xizmat holatini yoqish/o‘chirish |
| `POST` | `/api/services/:id/restart` | Admin Bearer | Xizmatni qayta ishga tushirish |
| `POST` | `/api/terminal` | Admin Bearer | Ruxsat etilgan xavfsiz buyruqlarni bajarish (`help`, `status`, `uptime`, `cpu`, `mem`, `disk`, `net`, `vpn`, `services`, `sites`, `date`, `uname`, `whoami`) |
| `GET` | `/api/bundle/files` | Admin Bearer | Windows `.exe` / Caddy / Nginx to‘plami fayllarini ko‘rish |
| `GET` | `/api/bundle/zip` | Admin Bearer | Tayyor Windows `.exe` loyiha ZIP arxivini yuklab olish *(Render)* |
| `GET` | `/api/bundle/android/apk` | Admin Bearer | Tayyor yig‘ilgan va imzolangan `NodeDesk-Phone-VPS.apk` faylini yuklab olish *(Render)* |
| `GET` | `/api/bundle/android/files` | Admin Bearer | Android `.apk` Phone VPS loyihasi va Termux skript fayllarini ko‘rish *(Render)* |
| `GET` | `/api/bundle/android/zip` | Admin Bearer | Android loyiha manba kodi ZIP arxivini yuklab olish *(Render)* |

---

## 10. Ochiq Web / Proxy Yo‘llari (Saytlar va Dashboard)

| Method | Yo‘l | Auth | Vazifasi |
|---|---|---|---|
| `GET` | `/` | Ochiq | Asosiy sayt (`primarySiteSlug`) yoki NodeDesk boshqaruv paneli |
| `GET` | `/monitor`, `/monitor/*` | Ochiq | NodeDesk boshqaruv paneli (SPA) |
| `GET` | `/sites/:slug/*` | Ochiq (CSP Sandbox) | Deploy qilingan statik saytlar |
| `ANY` | `/apps/:slug/*` | Ochiq | Ishlayotgan `node-web` / `python-web` backendlariga reverse proxy (`127.0.0.1:4200–4999`) |
