const TG = "https://api.telegram.org";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === "/") {
      return new Response("EXE OTP PANEL aktif.");
    }

    if (url.pathname !== "/webhook" || req.method !== "POST") {
      return new Response("Not found", { status: 404 });
    }

    const secret = req.headers.get("X-Telegram-Bot-Api-Secret-Token");
    if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }

    const update = await req.json();

    try {
      if (update.callback_query) {
        await callback(update.callback_query, env);
      } else if (update.message) {
        await message(update.message, env);
      }
    } catch (e) {
      console.error(e);
    }

    return new Response("OK");
  }
};

const api = async (env, method, data = {}) => {
  const r = await fetch(`${TG}/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  return r.json();
};

const admins = env => (env.ADMIN_IDS || "")
  .split(",").map(x => x.trim()).filter(Boolean);

const isAdmin = (id, env) => admins(env).includes(String(id));

const keyboard = rows => ({
  inline_keyboard: rows.map(row =>
    row.map(([text, data]) => ({
      text,
      callback_data: data
    }))
  )
});

async function say(env, chat, text, markup) {
  return api(env, "sendMessage", {
    chat_id: chat,
    text,
    parse_mode: "HTML",
    reply_markup: markup
  });
}

async function edit(env, chat, mid, text, markup) {
  return api(env, "editMessageText", {
    chat_id: chat,
    message_id: mid,
    text,
    parse_mode: "HTML",
    reply_markup: markup
  });
}

async function getSession(env, id) {
  const r = await env.DB.prepare(
    "SELECT data FROM bot_sessions WHERE user_id=?"
  ).bind(String(id)).first();

  try { return r ? JSON.parse(r.data) : null; }
  catch { return null; }
}

async function setSession(env, id, data) {
  await env.DB.prepare(`
    INSERT INTO bot_sessions(user_id,data,updated_at)
    VALUES(?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET
    data=excluded.data,updated_at=CURRENT_TIMESTAMP
  `).bind(String(id), JSON.stringify(data)).run();
}

async function clearSession(env, id) {
  await env.DB.prepare(
    "DELETE FROM bot_sessions WHERE user_id=?"
  ).bind(String(id)).run();
}

function mainMenu() {
  return keyboard([
    [["➕ Add Panel", "p_add"], ["📋 Daftar Panel", "p_list"]],
    [["🧪 Test API", "p_test"], ["📊 Statistik", "stats"]],
    [["➕ Add Grup OTP", "g_otp"], ["📋 Daftar Grup OTP", "gl_otp"]],
    [["➕ Add Grup BC", "g_bc"], ["📋 Daftar Grup BC", "gl_bc"]],
    [["📢 Broadcast", "bc_start"]]
  ]);
}

async function showMenu(env, chat, mid = null) {
  const text = "⚙️ <b>EXE OTP PANEL</b>\n\nPilih menu:";
  if (mid) return edit(env, chat, mid, text, mainMenu());
  return say(env, chat, text, mainMenu());
}

async function callback(q, env) {
  const id = q.from.id;
  const chat = q.message.chat.id;
  const mid = q.message.message_id;
  const data = q.data;

  await api(env, "answerCallbackQuery", {
    callback_query_id: q.id
  });

  if (!isAdmin(id, env)) return;

  if (data === "menu" || data === "cancel") {
    await clearSession(env, id);
    return showMenu(env, chat, mid);
  }

  if (data === "p_add") {
    await setSession(env, id, { step: "panel_name" });
    return edit(env, chat, mid,
      "Kirim nama panel:", keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "p_list" || data === "p_test") {
    const rows = await env.DB.prepare(
      "SELECT id,name,url,enabled FROM panels ORDER BY id DESC"
    ).all();

    if (!rows.results.length) {
      return edit(env, chat, mid, "Belum ada panel.",
        keyboard([[["⬅️ Menu", "menu"]]]));
    }

    const buttons = rows.results.map(p => [
      `${p.enabled ? "🟢" : "🔴"} ${p.name}`,
      data === "p_test" ? `test:${p.id}` : `detail:${p.id}`
    ]);

    buttons.push([["⬅️ Menu", "menu"]]);

    return edit(env, chat, mid,
      data === "p_test" ? "Pilih panel untuk tes health-check:" :
      "Daftar panel:", keyboard(buttons));
  }

  if (data.startsWith("detail:")) {
    const id = Number(data.split(":")[1]);
    const p = await env.DB.prepare(
      "SELECT * FROM panels WHERE id=?"
    ).bind(id).first();

    if (!p) return showMenu(env, chat, mid);

    return edit(env, chat, mid,
      `<b>${escapeHtml(p.name)}</b>\n` +
      `URL: ${escapeHtml(p.url)}\n` +
      `Status: ${p.enabled ? "Aktif" : "Nonaktif"}`,
      keyboard([
        [[p.enabled ? "Nonaktifkan" : "Aktifkan", `toggle:${id}`]],
        [["🗑 Hapus Panel", `delete:${id}`]],
        [["⬅️ Kembali", "p_list"]]
      ]));
  }

  if (data.startsWith("test:")) {
    const id = Number(data.split(":")[1]);
    const p = await env.DB.prepare(
      "SELECT * FROM panels WHERE id=?"
    ).bind(id).first();

    if (!p) return say(env, chat, "Panel tidak ditemukan.");

    const result = await testPanel(p, env);

    await env.DB.prepare(
      "INSERT INTO panel_checks(panel_id,status) VALUES(?,?)"
    ).bind(id, result.status).run();

    return edit(env, chat, mid,
      `🧪 <b>Health-check: ${escapeHtml(p.name)}</b>\n\n` +
      `Status: ${result.status}\nHTTP: ${result.code}\n` +
      `${escapeHtml(result.info)}`,
      keyboard([[["⬅️ Menu", "menu"]]]));
  }

  if (data.startsWith("toggle:")) {
    const id = Number(data.split(":")[1]);
    await env.DB.prepare(
      "UPDATE panels SET enabled=1-enabled WHERE id=?"
    ).bind(id).run();
    return showMenu(env, chat, mid);
  }

  if (data.startsWith("delete:")) {
    const id = Number(data.split(":")[1]);
    await env.DB.prepare(
      "DELETE FROM panel_checks WHERE panel_id=?"
    ).bind(id).run();
    await env.DB.prepare(
      "DELETE FROM panels WHERE id=?"
    ).bind(id).run();
    return showMenu(env, chat, mid);
  }

  if (data === "g_otp" || data === "g_bc") {
    await setSession(env, id, {
      step: "group_id",
      group_type: data === "g_otp" ? "otp" : "bc"
    });
    return edit(env, chat, mid,
      "Kirim ID grup Telegram.\n\nPastikan bot sudah menjadi anggota grup.",
      keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "gl_otp" || data === "gl_bc") {
    const type = data === "gl_otp" ? "otp" : "bc";
    const rows = await env.DB.prepare(
      "SELECT chat_id FROM groups WHERE group_type=? ORDER BY id DESC"
    ).bind(type).all();

    const list = rows.results.map((x, i) =>
      `${i + 1}. <code>${escapeHtml(x.chat_id)}</code>`
    ).join("\n");

    return edit(env, chat, mid,
      `<b>Daftar Grup ${type.toUpperCase()}</b>\n\n${list || "Belum ada grup."}`,
      keyboard([[["⬅️ Menu", "menu"]]]));
  }

  if (data === "stats") {
    const p = await env.DB.prepare(
      "SELECT COUNT(*) n FROM panels"
    ).first();
    const g = await env.DB.prepare(
      "SELECT COUNT(*) n FROM groups WHERE group_type='otp'"
    ).first();
    const b = await env.DB.prepare(
      "SELECT COUNT(*) n FROM groups WHERE group_type='bc'"
    ).first();

    return edit(env, chat, mid,
      `📊 <b>Statistik</b>\n\nPanel: ${p.n}\nGrup OTP: ${g.n}\nGrup BC: ${b.n}`,
      keyboard([[["⬅️ Menu", "menu"]]]));
  }

  if (data === "bc_start") {
    await setSession(env, id, { step: "broadcast" });
    return edit(env, chat, mid,
      "Kirim pesan broadcast.\n\nBisa berupa teks atau foto dengan caption.",
      keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "bc_send") {
    const s = await getSession(env, id);
    if (!s || s.step !== "bc_confirm") return showMenu(env, chat, mid);

    const groups = await env.DB.prepare(
      "SELECT chat_id FROM groups WHERE group_type='bc'"
    ).all();

    let sent = 0;
    for (const g of groups.results) {
      let r;
      if (s.photo) {
        r = await api(env, "sendPhoto", {
          chat_id: g.chat_id,
          photo: s.photo,
          caption: s.text || "",
          parse_mode: "HTML"
        });
      } else {
        r = await api(env, "sendMessage", {
          chat_id: g.chat_id,
          text: s.text,
          parse_mode: "HTML"
        });
      }
      if (r.ok) sent++;
    }

    await clearSession(env, id);
    return edit(env, chat, mid,
      `Broadcast selesai.\nBerhasil dikirim ke ${sent} grup.`,
      keyboard([[["⬅️ Menu", "menu"]]]));
  }

  if (data === "bc_cancel") {
    await clearSession(env, id);
    return showMenu(env, chat, mid);
  }
}

async function message(m, env) {
  const id = m.from.id;
  const chat = m.chat.id;

  if (m.text === "/start") {
    if (!isAdmin(id, env)) {
      return say(env, chat, "Akses ditolak.");
    }
    await clearSession(env, id);
    return showMenu(env, chat);
  }

  if (m.text === "/cancel") {
    await clearSession(env, id);
    return say(env, chat, "Proses dibatalkan.", mainMenu());
  }

  if (!isAdmin(id, env) || m.chat.type !== "private") return;

  const s = await getSession(env, id);
  if (!s) return;

  if (s.step === "panel_name") {
    const name = (m.text || "").trim();
    if (!name || name.length > 80) {
      return say(env, chat, "Nama panel tidak valid. Coba lagi.");
    }
    await setSession(env, id, {
      step: "panel_url",
      name
    });
    return say(env, chat, "Kirim URL health-check panel (HTTPS).");
  }

  if (s.step === "panel_url") {
    let url;
    try {
      url = new URL((m.text || "").trim());
      if (url.protocol !== "https:") throw new Error();
      if (/sms|otp|traffic/i.test(url.pathname)) throw new Error();
    } catch {
      return say(env, chat,
        "URL tidak valid. Gunakan HTTPS dan endpoint health-check non-SMS.");
    }

    await setSession(env, id, {
      step: "panel_auth",
      name: s.name,
      url: url.toString()
    });

    return say(env, chat, "Pilih autentikasi:", keyboard([
      [["Tanpa Auth", "auth_none"]],
      [["Bearer Token", "auth_bearer"]],
      [["X-API-Key", "auth_key"]]
    ]));
  }

  if (s.step === "group_id") {
    const groupId = (m.text || "").trim();
    if (!/^-?\d+$/.test(groupId)) {
      return say(env, chat, "ID grup harus berupa angka. Coba lagi.");
    }

    try {
      await env.DB.prepare(
        "INSERT INTO groups(chat_id,group_type) VALUES(?,?)"
      ).bind(groupId, s.group_type).run();
      await clearSession(env, id);
      return say(env, chat, "Grup berhasil disimpan.", mainMenu());
    } catch {
      return say(env, chat, "Grup sudah terdaftar atau gagal disimpan.");
    }
  }

  if (s.step === "broadcast") {
    const photo = m.photo?.length
      ? m.photo[m.photo.length - 1].file_id
      : null;
    const text = m.text || m.caption || "";

    if (!text && !photo) {
      return say(env, chat, "Kirim teks atau foto dengan caption.");
    }

    await setSession(env, id, {
      step: "bc_confirm",
      photo,
      text
    });

    return say(env, chat,
      `Preview broadcast:\n\n${escapeHtml(text || "[Foto]")}\n\nKirim sekarang?`,
      keyboard([
        [["✅ Kirim", "bc_send"]],
        [["❌ Batal", "bc_cancel"]]
      ]));
  }
}

async function testPanel(panel, env) {
  try {
    const headers = {};
    if (panel.auth_type === "bearer" && panel.secret_name) {
      const token = env[panel.secret_name];
      if (!token) return {
        status: "ERROR", code: "-", info: "Secret tidak ditemukan."
      };
      headers.Authorization = `Bearer ${token}`;
    }

    if (panel.auth_type === "key" && panel.secret_name) {
      const token = env[panel.secret_name];
      if (!token) return {
        status: "ERROR", code: "-", info: "Secret tidak ditemukan."
      };
      headers["X-API-Key"] = token;
    }

    const response = await fetch(panel.url, {
      method: "HEAD",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(10000)
    });

    return {
      status: response.ok ? "ONLINE" : "ERROR",
      code: response.status,
      info: response.ok ? "Health-check berhasil." : "Endpoint merespons error."
    };
  } catch {
    return {
      status: "ERROR",
      code: "-",
      info: "Koneksi gagal atau timeout."
    };
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  })[c]);
}
