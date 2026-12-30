# Farzad Panel

پنل خودمیزبان و رایگان مدیریت VPN (شروع با **OpenVPN UDP/TCP** و معماری ماژولار برای افزودن پروتکل‌های **WireGuard**، **AmneziaWG**، **AmneziaVPN** و **VLESS / V2RayNG**) بدون وابستگی به هوش مصنوعی یا دیتابیس ابری خارجی (ذخیره‌سازی محلی در **SQLite**).

- **کانال تلگرام:** @last_circle_king
- **پشتیبانی:** @AMIRREZAPINGX · @FARZAD_KM12345

## نصب روی سرور لینوکس (VPS)

سیستم‌عامل‌های پشتیبانی‌شده: **Ubuntu 22.04 / 24.04 / 26.04 · Debian 12 · AlmaLinux 9 · Rocky 9**

```bash
git clone https://github.com/GITHUB_USER/REPO_NAME.git && cd REPO_NAME && sudo bash install.sh
```

یا مستقیم با یک دستور (آدرس مخزن خودتان را جایگزین کنید):

```bash
FARZAD_REPO_URL="https://github.com/GITHUB_USER/REPO_NAME.git" bash <(curl -fsSL https://raw.githubusercontent.com/GITHUB_USER/REPO_NAME/main/install.sh)
```

## مدیریت در ترمینال

بعد از نصب، برای مدیریت سرور تایپ کنید:

```bash
farzad
```

## ساختار مخزن

- `src/` — رابط وب پنل (React + TypeScript + Tailwind)
- `backend/` — بک‌اند سرور (Python + FastAPI + SQLite + Easy-RSA/OpenVPN)
- `install.sh` — اسکریپت نصب خودکار روی لینوکس
- `farzad` — منوی مدیریت تعاملی ترمینال
- `node.sh` — اتصال نودهای خروجی و رله ایران
- `iran-tunnel-setup.sh` — نصب تانل ایران (BackPack)
- `exit-server-setup.sh` — راه‌اندازی سرور خروجی SOCKS5 (Dante)
