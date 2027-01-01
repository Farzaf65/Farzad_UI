<div dir="rtl">

# 🛡️ Farzad Panel — پنل رایگان و خودمیزبان مدیریت VPN

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local%20DB-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-UI-38B2AC?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Active Development](https://img.shields.io/badge/Status-Continuously%20Updated-22C55E?style=for-the-badge)
![Free](https://img.shields.io/badge/100%25-Free-3DD6C3?style=for-the-badge)

**Farzad Panel** یک پنل مدیریت VPN **کاملاً رایگان، خودمیزبان و بدون نیاز به هوش مصنوعی یا دیتابیس ابری** است که همه‌ی اطلاعات را مستقیم روی سرور خودتان (**SQLite**) نگه می‌دارد.
این پنل برای مدیران سرور و ادمین‌هایی ساخته شده که می‌خواهند با یک رابط فارسی/انگلیسی سریع و قابل‌شخصی‌سازی، کاربران، حجم، مدت، نودهای خارج و تانل ایران را مدیریت کنند.

> 🔄 **این پنل مدام در حال آپدیت و توسعه است!**  
> قابلیت‌ها، بهینه‌سازی‌های شبکه و پروتکل‌های جدید به‌صورت مداوم در آپدیت‌های بعدی اضافه می‌شوند.

---

## ✨ قابلیت‌های فعلی پنل

### 🔌 پروتکل و اتصال
- پشتیبانی کامل از **OpenVPN** روی هر دو حالت **UDP** (پیش‌فرض `1194` / `10.8.0.0/24`) و **TCP** (پیش‌فرض `8443` / `10.9.0.0/24`) و حالت ترکیبی (**Both**).
- تنظیم خودکار `NAT / MASQUERADE`، `FORWARD`، `rp_filter=0`، `TCPMSS --clamp-mss-to-pmtu` و سرویس دائمی `farzad-nat.service` برای اتصال پایدار پس از ریبوت.
- پشتیبانی از **DNS پیش‌فرض و دوم پشتیبان** (لیست آماده + امکان وارد کردن دستی DNS).
- مناسب برای اتصال مستقیم به سرور خارج **و** مسیر **تانل ایران با BackPack** (گوشی ← سرور ایران ← سرور خارج).
- صدور **۱۰۰٪ خودکار گواهی کلاینت (Easy-RSA)** روی سرور و گواهی **TLS/SSL** (خودامضا برای IP و رایگان Let's Encrypt برای دامنه).

### 👥 مدیریت کاربران
- ساخت کاربر به‌صورت **دستی** یا **سرویس آماده** (با تعرفه‌های قابل ذخیره، مدت و حجم دلخواه).
- خروجی آماده `.ovpn` (یا `.zip` دوتایی UDP/TCP) + **QR Code** و **لینک اشتراک (Sub)** اختصاصی.
- مدیریت **تمدید** (افزایش یا کسر زمان و حجم، یا نامحدود کردن)، **تعلیق/فعال‌سازی** و حذف کاربر همراه با باطل‌سازی گواهی (**CRL**).

### 🌍 مدیریت نودها، ظاهر و بکاپ
- مدیریت چند نود (**خروجی خارج** و **رله ایران**) با توکن اتصال و ثبت خودکار وضعیت نود (`node.sh`).
- رابط وب **تم تیره و روشن** + **۱۲۰ تم رنگی قابل انتخاب** (۵ سبک × ۲۴ طیف رنگی) با پشتیبانی فارسی و انگلیسی.
- **پشتیبان‌گیری و بازیابی** دستی و خودکار روزانه روی سرور.
- **امنیت پنل:** هش رمز عبور، محدودیت تلاش ورود ناموفق، **ورود دومرحله‌ای (2FA)** با QR و جابه‌جایی بین IP و دامنه.

---

## 📦 نصب ساده با یک دستور (VPS)

مخزن را روی حالت **Public** بگذارید و این دستور را داخل ترمینال سرور اجرا کنید:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/Farzaf65/Farzad_UI/main/install.sh)
```

> **نام کاربری و رمز ورود:**  
> هنگام نصب از شما پرسیده می‌شود؛ می‌توانید با زدن `Enter` از مقدار پیش‌فرض (`admin` و یک رمز تصادفی امن) استفاده کنید یا نام کاربری و رمز دلخواهتان را وارد کنید.

پس از نصب، هر زمان در ترمینال دستور زیر را بزنید تا منوی مدیریت و آپدیت باز شود:

```bash
farzad
```

از داخل منوی `farzad` می‌توانید آدرس پنل، نام کاربری/رمز، پورت، دامنه یا IP را مدیریت کنید، **2FA** را خاموش/روشن کنید، قوانین شبکه OpenVPN را ترمیم کنید، لاگ ببینید، **آپدیت**، **بکاپ**، **بازیابی** یا حذف کامل انجام دهید.

---

## 🛠️ معماری و پیش‌نیازها

- **بک‌اند:** Python + FastAPI + SQLite (محلی روی سرور)
- **مدیریت سرویس:** `systemd` + OpenVPN + Easy-RSA + `farzad-nat.service`
- **رابط وب:** React + TypeScript + Tailwind CSS (فارسی/انگلیسی، تم تیره/روشن و ۱۲۰ پالت رنگی)
- **سیستم‌عامل‌های سرور:** `Ubuntu 22.04 / 24.04 / 26.04` · `Debian 12` · `AlmaLinux 9` · `Rocky 9` (با دسترسی `root`)
- **دستگاه‌های کاربر:** اندروید، iOS، ویندوز، مک و لینوکس

---

## 🚀 نقشه راه و آپدیت‌های آینده

**این پنل مدام در حال آپدیت است** و به‌تدریج پروتکل‌ها و امکانات زیر در نسخه‌های بعدی به همین پنل اضافه می‌شوند:

- **VLESS + Reality (TCP 443)** *(پورت `443` از الان آزاد نگه داشته شده است)*
- **WireGuard**
- **AmneziaWG**
- **AmneziaVPN**
- **V2RayNG / هسته‌ی مولتی‌پروتکل (Sing-box)**
- **مدیریت پیشرفته مصرف ترافیک و ثبت دائمی حجم در SQLite**
- **نماینده‌فروشی / زیرمجموعه با سهمیه مجزا**

---

## 📬 ارتباط و پشتیبانی

این پنل رایگان است؛ بدون لایسنس و بدون کد فعال‌سازی.

- **کانال تلگرام:** [@last_circle_king](https://t.me/last_circle_king)
- **پشتیبانی:** [@AMIRREZAPINGX](https://t.me/AMIRREZAPINGX) · [@FARZAD_KM12345](https://t.me/FARZAD_KM12345)

---

<a id="support"></a>

## ❤️ حمایت از پروژه و درمان مادرم (اختیاری)

**این پنل کاملاً رایگان است** و استفاده از آن هیچ نیازی به پرداخت ندارد. اما اگر از کارکرد آن راضی بودید و دوست داشتید در هزینه‌های پروژه و درمان مادرم سهیم باشید، از صمیم قلب سپاسگزارم:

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

<p align="center">🔄 این پنل مدام در حال آپدیت است · کانال @last_circle_king · پشتیبانی @AMIRREZAPINGX · @FARZAD_KM12345</p>

</div>
