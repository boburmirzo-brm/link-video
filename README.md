# Instagram va YouTube Shorts -> Telegram video bot (NestJS)

Guruhga Instagram yoki YouTube Shorts linki tashlansa, bot videoni yuboradi, link video ostida qoladi.

## 1. Telegram sozlamalari
1. @BotFather: `/newbot`, tokenni oling.
2. @BotFather: `/setprivacy` -> botni tanlang -> **Disable**. Buni botni guruhga qo'shishdan oldin qiling (bot guruhda bo'lsa, chiqarib qayta qo'shing).
3. Botni guruhga qo'shing va xabarlarni o'chirish huquqi bilan **admin** qiling.

## 2. Ishga tushirish

    cp .env.example .env      # BOT_TOKEN ni yozing

Docker bilan:

    docker compose up -d --build
    docker compose logs -f

Dockersiz (Node 22+, Python 3.10+ va ffmpeg kerak):

    pip install -U "yt-dlp[default,curl-cffi]"
    npm install
    npm run build
    npm start

## 3. Instagram yoki YouTube login so'rasa
1. Alohida (asosiy bo'lmagan) akkaunt bilan brauzerda kerakli saytga kiring.
2. Cookie'larni (ikkala sayt uchun bitta fayl) Netscape formatida `secrets/cookies.txt` ga eksport qiling.
3. `.env` da `COOKIES_FILE=./secrets/cookies.txt` qatorini oching va botni qayta ishga tushiring.

Bu fayl akkauntga kirish kaliti bilan teng: hech kimga bermang, git'ga qo'shmang.

## 4. Yuklash birdan ishlamay qolsa
Instagram yoki YouTube o'zgarganda yt-dlp ni yangilash kerak:

    docker compose build --no-cache && docker compose up -d

Avval linkni alohida tekshirib ko'ring: `yt-dlp "LINK"`
