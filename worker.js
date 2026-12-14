
const TELEGRAM_API = "https://api.telegram.org";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response("EXE OTP PANEL - Worker Online");
    }

    if (url.pathname === "/webhook" && request.method === "POST") {
      const secret = request.headers.get(
        "X-Telegram-Bot-Api-Secret-Token"
      );

      if (secret !== env.WEBHOOK_SECRET) {
        return new Response("Unauthorized", { status: 401 });
      }

      const update = await request.json();

      if (update.message) {
        await handleMessage(update.message, env);
      }

      return new Response("OK");
    }

    return new Response("Not Found", { status: 404 });
  }
};

async function telegram(method, data, env) {
  const response = await fetch(
    `${TELEGRAM_API}/bot${env.BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    }
  );

  return response.json();
}

async function handleMessage(message, env) {
  const chatId = message.chat.id;
  const userId = String(message.from.id);
  const text = (message.text || "").trim();

  const admins = (env.ADMIN_IDS || "")
    .split(",")
    .map(id => id.trim());

  if (!admins.includes(userId)) {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "⛔ Akses ditolak."
    }, env);
  }

  if (text === "/start") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text:
        "🚀 EXE OTP PANEL\n\n" +
        "/status - Status bot\n" +
        "/panels - Daftar panel\n" +
        "/addpanel - Tambah panel\n" +
        "/removepanel ID - Hapus panel\n" +
        "/togglepanel ID - Aktif/nonaktif\n" +
        "/stats - Statistik\n" +
        "/addotpgrup - Atur grup notifikasi tes\n" +
        "/addgrupbc - Atur grup broadcast\n" +
        "/grup - Daftar grup\n" +
        "/broadcast PESAN - Broadcast\n" +
        "/test - Tes notifikasi\n" +
        "/cancel - Batalkan proses"
    }, env);
  }

  if (text === "/status") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "✅ EXE OTP PANEL aktif."
    }, env);
  }

  if (text === "/cancel") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Proses dibatalkan."
    }, env);
  }

  if (text === "/test") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "✅ Tes notifikasi berhasil."
    }, env);
  }

  if (text === "/stats") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "📊 Statistik panel tersedia setelah database dipasang."
    }, env);
  }

  if (text === "/panels") {
    const { results = [] } = await env.DB
      .prepare("SELECT * FROM panels ORDER BY id DESC")
      .all();

    const output = results.length
      ? results.map(p =>
          `${p.id}. ${p.name} - ${p.enabled ? "ON" : "OFF"}`
        ).join("\n")
      : "Belum ada panel.";

    return telegram("sendMessage", {
      chat_id: chatId,
      text: "📋 DAFTAR PANEL\n\n" + output
    }, env);
  }

  if (text.startsWith("/addpanel ")) {
    const value = text.slice(10);
    const parts = value.split("|").map(x => x.trim());

    if (parts.length !== 2 ||
        !/^https:\/\//i.test(parts[1])) {
      return telegram("sendMessage", {
        chat_id: chatId,
        text: "Format:\n/addpanel Nama | https://alamat-health-check"
      }, env);
    }

    await env.DB.prepare(
      "INSERT INTO panels (name, url, enabled) VALUES (?, ?, 1)"
    ).bind(parts[0], parts[1]).run();

    return telegram("sendMessage", {
      chat_id: chatId,
      text: "✅ Panel berhasil ditambahkan."
    }, env);
  }

  if (text.startsWith("/removepanel ")) {
    const id = Number(text.split(" ")[1]);

    if (!Number.isInteger(id) || id < 1) return;

    await env.DB.prepare(
      "DELETE FROM panels WHERE id = ?"
    ).bind(id).run();

    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Panel dihapus."
    }, env);
  }

  if (text.startsWith("/togglepanel ")) {
    const id = Number(text.split(" ")[1]);

    if (!Number.isInteger(id) || id < 1) return;

    await env.DB.prepare(
      "UPDATE panels SET enabled = CASE WHEN enabled = 1 THEN 0 ELSE 1 END WHERE id = ?"
    ).bind(id).run();

    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Status panel diperbarui."
    }, env);
  }

  if (text === "/addotpgrup" || text === "/addgrupbc") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Fitur pengaturan grup akan tersedia pada modul database berikutnya."
    }, env);
  }

  if (text === "/grup") {
    return telegram("sendMessage", {
      chat_id: chatId,
      text: "Belum ada grup yang dikonfigurasi."
    }, env);
  }

  if (text.startsWith("/broadcast ")) {
    const announcement = text.slice(11);

    return telegram("sendMessage", {
      chat_id: chatId,
      text: "📢 Pesan broadcast diterima:\n\n" + announcement
    }, env);
  }
}
