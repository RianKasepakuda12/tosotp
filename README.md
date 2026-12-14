
EXE OTP PANEL
Cloudflare Workers + D1 Database

FILES:
1. worker.js
   Main Telegram bot and API health monitoring.

2. schema.sql
   Database structure for Cloudflare D1.

3. README.txt
   Project documentation.

REQUIREMENTS:
- Cloudflare account
- Telegram Bot Token
- Cloudflare D1 Database
- Telegram Admin ID

CLOUDFLARE VARIABLES:
BOT_TOKEN
ADMIN_IDS
WEBHOOK_SECRET

D1 DATABASE BINDING:
DB

SETUP:
1. Create a Cloudflare D1 database.
2. Execute schema.sql in the D1 console.
3. Add the DB binding to your Worker.
4. Add BOT_TOKEN as a secret.
5. Add ADMIN_IDS as a variable.
6. Add WEBHOOK_SECRET as a secret.
7. Deploy worker.js.
8. Configure the Telegram webhook.

WEBHOOK:
https://YOUR-WORKER.workers.dev/webhook

NOTE:
This project supports API health checks,
panel management, and authorized test notifications.

It does not collect or forward third-party OTP messages.
