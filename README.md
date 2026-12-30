<div dir="rtl">

# 🛡️ Farzad Panel — پنل رایگان مدیریت VPN

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local%20DB-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-UI-38B2AC?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Free](https://img.shields.io/badge/100%25-Free-3DD6C3?style=for-the-badge)

**Farzad Panel** یک پنل مدیریت VPN **کاملاً رایگان، خودمیزبان و بدون نیاز به هوش مصنوعی یا دیتابیس ابری** است که همه‌ی اطلاعات را مستقیم روی سرور خودتان (**SQLite**) نگه می‌دارد.
این پنل برای مدیران سرور و فروشندگان/ادمین‌هایی مناسب است که می‌خواهند با یک رابط فارسی/انگلیسی ساده و سریع، کاربران، حجم، مدت، نودهای خارج و تانل ایران را مدیریت کنند.

---

## ✨ قابلیت‌های فعلی پنل

### 🔌 پروتکل و اتصال
- پشتیبانی از **OpenVPN** روی هر دو حالت **UDP** (پیش‌فرض `1194`) و **TCP** (پیش‌فرض `8443`) و حالت ترکیبی (**Both**).
- پشتیبانی از **DNS پیش‌فرض و انتخابی** (لیست آماده + امکان وارد کردن دستی DNS).
- مناسب برای اتصال مستقیم به سرور خارج **و** مسیر **تانل ایران با BackPack** (گوشی ← سرور ایران ← سرور خارج).
- گواهی **TLS/SSL** خودکار (گواهی خودامضا برای IP و گواهی رایگان برای دامنه).

### 👥 مدیریت کاربران
- ساخت کاربر به‌صورت **دستی** یا **سرویس آماده** (با تعرفه‌های قابل ذخیره، مدت و حجم دلخواه).
- نام کاربری و رمز اختصاصی برنامه‌ی OpenVPN برای هر کاربر + **QR Code** و **لینک اشتراک (Sub)** با رمز دانلود.
- مدیریت **تمدید** (افزایش یا کسر زمان و حجم، یا نامحدود کردن)، **تعلیق/فعال‌سازی** و حذف کاربر همراه با باطل‌سازی گواهی (**CRL**).
- پشتیبانی از تولید گواهی **CA / tls-crypt** و فایل `.ovpn` اختصاصی (یا `.zip` دوتایی UDP/TCP).

### 🌍 مدیریت نودها و بکاپ
- مدیریت چند نود (**خروجی خارج** و **رله ایران**) با توکن یک‌بارمصرف.
- **پشتیبان‌گیری و بازیابی** (دستی و بکاپ خودکار روزانه روی سرور).
- **امنیت پنل:** هش رمز عبور، محدودیت تلاش ورود ناموفق، **ورود دومرحله‌ای (2FA)** با QR و تغییر بین IP و دامنه.

---

## 🚀 پروتکل‌های در حال اضافه شدن (آینده)

معماری پروژه ماژولار طراحی شده تا در نسخه‌های بعدی این سرویس‌ها به همین پنل اضافه شوند:
- **VLESS + Reality (TCP 443)** *(پورت 443 از الان آزاد نگه داشته شده است)*
- **WireGuard**
- **AmneziaWG**
- **AmneziaVPN**
- **V2RayNG / هسته‌ی مولتی‌پروتکل (Sing-box)**

---

## 🛠️ معماری و پیش‌نیازها

- **بک‌اند:** Python + FastAPI + SQLite (محلی روی سرور)
- **مدیریت سرویس:** `systemd` + OpenVPN + Easy-RSA
- **رابط وب:** React + TypeScript + Tailwind CSS (تم تیره و روشن، فارسی/انگلیسی)
- **سیستم‌عامل‌های سرور:** `Ubuntu 22.04 / 24.04 / 26.04` · `Debian 12` · `AlmaLinux 9` · `Rocky 9` (با دسترسی `root`)
- **دستگاه‌های کاربر:** اندروید، iOS، ویندوز، مک و لینوکس

---

## 📦 نصب ساده با یک دستور (VPS)

کاربران فقط کافی است این یک دستور را داخل ترمینال سرور خود کپی و اجرا کنند (هیچ چیزی لازم نیست تغییر دهند):

```bash
git clone https://github.com/Farzaf65/Farzad_UI.git && cd Farzad_UI && sudo bash install.sh
```

> **نام کاربری و رمز ورود از کجا می‌آیند؟**
> موقع نصب نیازی به ساختن دستی رمز نیست: نام کاربری پیش‌فرض `admin` است (با زدن Enter تأیید می‌شود یا می‌توانید اسم دلخواه بزنید) و **رمز عبور به‌صورت تصادفی و امن توسط خود اسکریپت ساخته شده** و فقط یک بار در پایان نصب نمایش داده می‌شود.

پس از نصب، هر زمان در ترمینال دستور زیر را بزنید تا منوی مدیریت باز شود:

```bash
farzad
```

از داخل منوی `farzad` می‌توانید آدرس پنل را ببینید، نام کاربری/رمز، پورت، مسیر، دامنه یا IP را تغییر دهید، **2FA** را خاموش/روشن کنید، سرویس را ریستارت یا متوقف کنید، لاگ ببینید، آپدیت، بکاپ، بازیابی یا حذف کامل انجام دهید.

---

## ⚠️ وضعیت فعلی و مواردی که برای تکمیل نسخه اصلی نیاز است

این پروژه رایگان است و مرحله‌به‌مرحله تکمیل می‌شود. اگر ایده‌ای داشتید یا موردی کم بود حتماً اطلاع دهید:
- پروتکل‌های **WireGuard**، **AmneziaWG**، **AmneziaVPN**، **VLESS/V2RayNG** هنوز در مرحله‌ی برنامه هستند و فعلاً هسته‌ی اصلی روی **OpenVPN** متمرکز است.
- امکانات تکمیلی مثل **زیرمجموعه / نماینده‌فروشی با سهمیه**، **جمع‌آوری زنده‌ی مصرف/ترافیک سرور در بک‌اند**، **اتصال کامل رابط وب بیلدشده داخل `install.sh`** و **تست مستقیم روی VPS واقعی** در به‌روزرسانی‌های بعدی اضافه و نهایی می‌شوند.

---

## 📬 ارتباط و پشتیبانی

این پنل رایگان است؛ بدون لایسنس و بدون کد فعال‌سازی.

- **کانال تلگرام:** [@last_circle_king](https://t.me/last_circle_king)
- **پشتیبانی:** [@AMIRREZAPINGX](https://t.me/AMIRREZAPINGX) · [@FARZAD_KM12345](https://t.me/FARZAD_KM12345)

---

## ❤️ حمایت اختیاری

این پنل کاملاً رایگان است و استفاده از آن هیچ نیازی به پرداخت ندارد. اما اگر دوست داشتید حمایت کنید:

> می‌خوام بخشی از کمک‌های جمع‌آوری‌شده رو برای هزینه‌های درمان مادرم اختصاص بدم. ایشون با مشکل انحراف زانوها مواجه هستن و برای بهبود وضعیتشون به بررسی و درمان تخصصی نیاز دارن. همچنین انجام عمل چشمشون هم از اهداف مهم این بخشه.
> هزینه‌های معاینه، آزمایش‌ها، درمان و جراحی احتمالی، بخش اصلی این کمک‌ها رو تشکیل می‌ده. امیدوارم با حمایت شما بتونم شرایط لازم برای پیگیری درمان و بهبود سلامتی مادرم رو فراهم کنم. ❤️

### 💳 حمایت ریالی (کارت‌به‌کارت)

- **بانک:** بانک کشاورزی (`BANK KESHAVARZI`)
- **نام صاحب کارت:** فرزاد کریم‌پور (`Farzad Karimpour`)
- **شماره کارت:**

```text
6037 7015 7939 3833
```

### 💎 حمایت کریپتو (ارز دیجیتال)

<div align="left" dir="ltr">

<p>
  <img src="https://img.shields.io/badge/Gram%20(TON)-TON%20Network-0098EA?style=for-the-badge&logo=ton&logoColor=white" alt="Gram (TON)" />
</p>

```text
UQBRuOUGyPqTPpg4GksFAvkcupMKqqYEnY2c0A4VNEC1mVoL
```

<p>
  <img src="https://img.shields.io/badge/USDT-TRC--20%20(TRON)-26A17B?style=for-the-badge&logo=tether&logoColor=white" alt="USDT TRC-20" />
</p>

```text
TD2qqetwcFNFu1YGAFVR5QCdQxU1kE8y8z
```

<p>
  <img src="https://img.shields.io/badge/TRX-TRC--20%20(TRON)-EF0027?style=for-the-badge&logo=tron&logoColor=white" alt="TRX TRC-20" />
</p>

```text
TD2qqetwcFNFu1YGAFVR5QCdQxU1kE8y8z
```

<p>
  <img src="https://img.shields.io/badge/USDT-TON%20(Jetton)-0098EA?style=for-the-badge&logo=tether&logoColor=white" alt="USDT TON" />
</p>

```text
UQBRuOUGyPqTPpg4GksFAvkcupMKqqYEnY2c0A4VNEC1mVoL
```

<p>
  <img src="https://img.shields.io/badge/NOT-TON%20(Jetton)-111111?style=for-the-badge&logo=telegram&logoColor=white" alt="NOT TON" />
</p>

```text
UQBRuOUGyPqTPpg4GksFAvkcupMKqqYEnY2c0A4VNEC1mVoL
```

</div>

---

<p align="center">کانال @last_circle_king · پشتیبانی @AMIRREZAPINGX · @FARZAD_KM12345</p>

</div>
