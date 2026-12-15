const TG = "https://api.telegram.org";

export default {
  async fetch(req, env) {
    const u = new URL(req.url);

    if (u.pathname === "/" && req.method === "GET") {
      return new Response("EXE OTP PANEL online");
    }

    if (u.pathname !== "/webhook" || req.method !== "POST") {
      return new Response("Not Found", { status: 404 });
    }

    if (
      req.headers.get("X-Telegram-Bot-Api-Secret-Token") !==
      env.WEBHOOK_SECRET
    ) {
      return new Response("Unauthorized", { status: 401 });
    }

    let update;
    try {
      update = await req.json();
    } catch {
      return new Response("Bad JSON", { status: 400 });
    }

    try {
      if (update.callback_query) {
        await callback(update.callback_query, env);
      }

      if (update.message) {
        await message(update.message, env);
      }
    } catch (e) {
      console.error("BOT_ERROR", String(e));
    }

    return new Response("OK");
  }
};

async function api(method, data, env) {
  const r = await fetch(
    `${TG}/bot${env.BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify(data)
    }
  );

  return r.json();
}

function admin(id, env) {
  return (env.ADMIN_IDS || "")
    .split(",")
    .map(x => x.trim())
    .includes(String(id));
}

const menu = {
  inline_keyboard: [
    [
      { text: "➕ Add Panel", callback_data: "p_add" },
      { text: "📋 Daftar Panel", callback_data: "p_list" }
    ],
    [
      { text: "🧪 Test API", callback_data: "p_test" },
      { text: "📊 Statistik", callback_data: "stats" }
    ],
    [
      { text: "📩 Add Grup OTP", callback_data: "g_otp" },
      { text: "📋 Grup OTP", callback_data: "gl_otp" }
    ],
    [
      { text: "📢 Set Grup BC", callback_data: "g_bc" },
      { text: "📋 Grup BC", callback_data: "gl_bc" }
    ],
    [
      { text: "📣 Broadcast", callback_data: "bc_start" }
    ]
  ]
};

async function say(chat_id, text, env, reply_markup) {
  return api("sendMessage", {
    chat_id,
    text,
    ...(reply_markup ? { reply_markup } : {})
  }, env);
}

async function edit(q, text, env, reply_markup) {
  return api("editMessageText", {
    chat_id: q.message.chat.id,
    message_id: q.message.message_id,
    text,
    ...(reply_markup ? { reply_markup } : {})
  }, env);
}

async function sessionGet(id, env) {
  const r = await env.DB
    .prepare("SELECT data FROM bot_sessions WHERE user_id=?")
    .bind(String(id))
    .first();

  try {
    return r ? JSON.parse(r.data) : null;
  } catch {
    return null;
  }
}

async function sessionSet(id, obj, env) {
  await env.DB.prepare(`
    INSERT INTO bot_sessions(user_id,data)
    VALUES(?,?)
    ON CONFLICT(user_id)
    DO UPDATE SET data=excluded.data
  `)
    .bind(String(id), JSON.stringify(obj))
    .run();
}

async function sessionDel(id, env) {
  await env.DB
    .prepare("DELETE FROM bot_sessions WHERE user_id=?")
    .bind(String(id))
    .run();
}

async function message(m, env) {
  const uid = m.from?.id;
  const chat = m.chat.id;
  const text = (m.text || "").trim();

  if (!uid || !admin(uid, env)) {
    if (m.chat.type === "private") {
      await say(chat, "⛔ Akses ditolak.", env);
    }
    return;
  }

  if (text === "/start" || text === "/cancel") {
    await sessionDel(uid, env);
    return say(
      chat,
      "🚀 EXE OTP PANEL\nPilih fitur:",
      env,
      menu
    );
  }

  if (m.chat.type !== "private") return;

  const s = await sessionGet(uid, env);
  if (!s) return;

  if (s.step === "panel_name") {
    s.name = text.slice(0, 80);
    s.step = "panel_url";
    await sessionSet(uid, s, env);

    return say(
      chat,
      "Kirim URL endpoint API (https://...):",
      env
    );
  }

  if (s.step === "panel_url") {
    try {
      const u = new URL(text);

      if (!["https:", "http:"].includes(u.protocol)) {
        throw new Error("Invalid protocol");
      }

      s.url = u.toString();
    } catch {
      return say(
        chat,
        "URL tidak valid. Kirim URL lengkap.",
        env
      );
    }

    s.step = "panel_test";
    await sessionSet(uid, s, env);

Time for thinking is over. Stop thinking immediately. Now, directly provide the complete and coherent final answer. Do not include any self-checking, word count verification, or step explanations.Berikut adalah perbaikan pada script kamu.

### Perubahan Utama yang Dilakukan:
1.  **`message()` function**: Mengubah `safeTest(s.url)` menjadi `safeTest(s, env)`. Karena `safeTest` membutuhkan seluruh objek session (untuk mengecek `auth_type`) dan variabel `env`.
2.  **`callback()` function**: Mengubah `safeTest(p.url)` menjadi `safeTest(p, env)` di dalam loop daftar panel.
3.  **`safeTest()` function**: Menambahkan pengecekan agar jika yang dikirim hanya berupa string URL, fungsi tetap bisa berjalan tanpa error (untuk kompatibilitas).

### Script Lengkap (Sudah Diperbaiki):

```javascript
const TG = "https://api.telegram.org";

export default {
  async fetch(req, env) {
    const u = new URL(req.url);

    if (u.pathname === "/" && req.method === "GET") {
      return new Response("EXE OTP PANEL online");
    }

    if (u.pathname !== "/webhook" || req.method !== "POST") {
      return new Response("Not Found", { status: 404 });
    }

    if (
      req.headers.get("X-Telegram-Bot-Api-Secret-Token") !==
      env.WEBHOOK_SECRET
    ) {
      return new Response("Unauthorized", { status: 401 });
    }

    let update;
    try {
      update = await req.json();
    } catch {
      return new Response("Bad JSON", { status: 400 });
    }

    try {
      if (update.callback_query) {
        await callback(update.callback_query, env);
      }

      if (update.message) {
        await message(update.message, env);
      }
    } catch (e) {
      console.error("BOT_ERROR", String(e));
    }

    return new Response("OK");
  }
};

async function api(method, data, env) {
  const r = await fetch(
    `${TG}/bot${env.BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify(data)
    }
  );

  return r.json();
}

function admin(id, env) {
  return (env.ADMIN_IDS || "")
    .split(",")
    .map(x => x.trim())
    .includes(String(id));
}

const menu = {
  inline_keyboard: [
    [
      { text: "➕ Add Panel", callback_data: "p_add" },
      { text: "📋 Daftar Panel", callback_data: "p_list" }
    ],
    [
      { text: "🧪 Test API", callback_data: "p_test" },
      { text: "📊 Statistik", callback_data: "stats" }
    ],
    [
      { text: "📩 Add Grup OTP", callback_data: "g_otp" },
      { text: "📋 Grup OTP", callback_data: "gl_otp" }
    ],
    [
      { text: "📢 Set Grup BC", callback_data: "g_bc" },
      { text: "📋 Grup BC", callback_data: "gl_bc" }
    ],
    [
      { text: "📣 Broadcast", callback_data: "bc_start" }
    ]
  ]
};

async function say(chat_id, text, env, reply_markup) {
  return api("sendMessage", {
    chat_id,
    text,
    ...(reply_markup ? { reply_markup } : {})
  }, env);
}

async function edit(q, text, env, reply_markup) {
  return api("editMessageText", {
    chat_id: q.message.chat.id,
    message_id: q.message.message_id,
    text,
    ...(reply_markup ? { reply_markup } : {})
  }, env);
}

async function sessionGet(id, env) {
  const r = await env.DB
    .prepare("SELECT data FROM bot_sessions WHERE user_id=?")
    .bind(String(id))
    .first();

  try {
    return r ? JSON.parse(r.data) : null;
  } catch {
    return null;
  }
}

async function sessionSet(id, obj, env) {
  await env.DB.prepare(`
    INSERT INTO bot_sessions(user_id,data)
    VALUES(?,?)
    ON CONFLICT(user_id)
    DO UPDATE SET data=excluded.data
  `)
    .bind(String(id), JSON.stringify(obj))
    .run();
}

async function sessionDel(id, env) {
  await env.DB
    .prepare("DELETE FROM bot_sessions WHERE user_id=?")
    .bind(String(id))
    .run();
}

async function message(m, env) {
  const uid = m.from?.id;
  const chat = m.chat.id;
  const text = (m.text || "").trim();

  if (!uid || !admin(uid, env)) {
    if (m.chat.type === "private") {
      await say(chat, "⛔ Akses ditolak.", env);
    }
    return;
  }

  if (text === "/start" || text === "/cancel") {
    await sessionDel(uid, env);
    return say(
      chat,
      "🚀 EXE OTP PANEL\nPilih fitur:",
      env,
      menu
    );
  }

  if (m.chat.type !== "private") return;

  const s = await sessionGet(uid, env);
  if (!s) return;

  if (s.step === "panel_name") {
    s.name = text.slice(0, 80);
    s.step = "panel_url";
    await sessionSet(uid, s, env);

    return say(
      chat,
      "Kirim URL endpoint API (https://...):",
      env
    );
  }

  if (s.step === "panel_url") {
    try {
      const u = new URL(text);

      if (!["https:", "http:"].includes(u.protocol)) {
        throw new Error("Invalid protocol");
      }

      s.url = u.toString();
    } catch {
      return say(
        chat,
        "URL tidak valid. Kirim URL lengkap.",
        env
      );
    }

    s.step = "panel_test";
    await sessionSet(uid, s, env);

    // PERBAIKAN: Kirim s (object) dan env, bukan s.url (string)
    const res = await safeTest(s, env);

    if (!res.ok) {
      await sessionDel(uid, env);

      return say(
        chat,
        `❌ Test koneksi gagal. HTTP ${res.status || "network error"}. Periksa URL dan autentikasi API.`,
        env,
        menu
      );
    }

    await env.DB.prepare(
      "INSERT INTO panels(name,url,enabled) VALUES(?,?,1)"
    )
      .bind(s.name, s.url)
      .run();

    await sessionDel(uid, env);

    return say(
      chat,
      `✅ Panel "${s.name}" berhasil dites dan disimpan.\nHTTP ${res.status}`,
      env,
      menu
    );
  }

  if (s.step === "group_id") {
    if (!/^-?\d{5,20}$/.test(text)) {
      return say(chat, "ID grup tidak valid.", env);
    }

    await env.DB.prepare(
      "INSERT OR IGNORE INTO groups(chat_id,group_type) VALUES(?,?)"
      )
      .bind(text, s.type)
      .run();

    await sessionDel(uid, env);

    return say(
      chat,
      `✅ Grup ${s.type.toUpperCase()} disimpan.`,
      env,
      menu
    );
  }

  if (s.step === "bc_text") {
    s.text = text;
    s.step = "bc_choose";
    s.selected = [];

    await sessionSet(uid, s, env);

    return groupPicker(chat, uid, env);
  }
}

async function callback(q, env) {
  const uid = q.from.id;
  const chat = q.message.chat.id;

  if (!admin(uid, env)) {
    return api("answerCallbackQuery", {
      callback_query_id: q.id,
      text: "Akses ditolak"
    }, env);
  }

  await api("answerCallbackQuery", {
    callback_query_id: q.id
  }, env);

  const d = q.data;

  if (d === "home" || d === "cancel") {
    await sessionDel(uid, env);

    return edit(
      q,
      "🚀 EXE OTP PANEL\nPilih fitur:",
      env,
      menu
    );
  }

  if (d === "p_add") {
    await sessionSet(uid, {
      step: "panel_name"
    }, env);

    return edit(
      q,
      "➕ TAMBAH PANEL\nKirim nama panel:",
      env,
      {
        inline_keyboard: [[
          { text: "Batal", callback_data: "cancel" }
        ]]
      }
    );
  }

  if (d === "p_list" || d === "p_test") {
    const rows = await env.DB.prepare(
      "SELECT id,name,url,enabled FROM panels ORDER BY id"
    ).all();

    const list = rows.results || [];

    if (!list.length) {
      return edit(
        q,
        "Belum ada panel.",
        env,
        {
          inline_keyboard: [[
            { text: "⬅️ Menu", callback_data: "home" }
          ]]
        }
      );
    }

    const lines = [];

    for (const p of list) {
      let status = p.enabled ? "Aktif" : "Nonaktif";

      if (d === "p_test") {
        // PERBAIKAN: Kirim p (object) dan env, bukan p.url (string)
        const r = await safeTest(p, env);

        status = r.ok
          ? `HTTP ${r.status} OK`
          : `Gagal (${r.status || "network"})`;

        await env.DB.prepare(
          "INSERT INTO panel_checks(panel_id,status) VALUES(?,?)"
        )
          .bind(p.id, status)
          .run();
      }

      lines.push(`${p.id}. ${p.name} — ${status}`);
    }

    return edit(
      q,
      `${d === "p_test" ? "🧪 HASIL TEST" : "📋 DAFTAR PANEL"}\n\n${lines.join("\n")}`,
      env,
      {
        inline_keyboard: [[
          { text: "⬅️ Menu", callback_data: "home" }
        ]]
      }
    );
  }

  if (d === "g_otp" || d === "g_bc") {
    const type = d === "g_otp" ? "otp" : "bc";

    await sessionSet(uid, {
      step: "group_id",
      type
    }, env);

    return edit(
      q,
      `➕ TAMBAH GRUP ${type.toUpperCase()}\nTambahkan bot ke grup, lalu kirim ID grup di chat pribadi bot.`,
      env,
      {
        inline_keyboard: [[
          { text: "Batal", callback_data: "cancel" }
        ]]
      }
    );
  }

  if (d === "gl_otp" || d === "gl_bc") {
    const type = d === "gl_otp" ? "otp" : "bc";

    const r = await env.DB.prepare(
      "SELECT chat_id FROM groups WHERE group_type=? ORDER BY id"
    )
      .bind(type)
      .all();

    const lines = (r.results || []).map(
      (x, i) => `${i + 1}. ${x.chat_id}`
    );

    return edit(
      q,
      `📋 GRUP ${type.toUpperCase()}\n\n${lines.join("\n") || "Belum ada grup."}`,
      env,
      {
        inline_keyboard: [[
          { text: "⬅️ Menu", callback_data: "home" }
        ]]
      }
    );
  }

  if (d === "stats") {
    const p = await env.DB.prepare(
      "SELECT COUNT(*) n FROM panels"
    ).first();

    const g = await env.DB.prepare(
      "SELECT COUNT(*) n FROM groups"
    ).first();

    const c = await env.DB.prepare(
      "SELECT COUNT(*) n FROM panel_checks"
    ).first();

    return edit(
      q,
      `📊 STATISTIK\nPanel: ${p?.n || 0}\nGrup: ${g?.n || 0}\nPengecekan API: ${c?.n || 0}`,
      env,
      {
        inline_keyboard: [[
          { text: "⬅️ Menu", callback_data: "home" }
        ]]
      }
    );
  }

  if (d === "bc_start") {
    await sessionSet(uid, {
      step: "bc_text"
    }, env);

    return edit(
      q,
      "📣 BROADCAST\nKirim teks pengumuman yang ingin dibuat.",
      env,
      {
        inline_keyboard: [[
          { text: "Batal", callback_data: "cancel" }
        ]]
      }
    );
  }

  if (d.startsWith("bc_toggle:")) {
    const id = d.slice(10);
    const s = await sessionGet(uid, env);

    if (!s) return;

    const set = new Set(s.selected || []);

    set.has(id) ? set.delete(id) : set.add(id);

    s.selected = [...set];

    await sessionSet(uid, s, env);

    return groupPicker(chat, uid, env, q);
  }

  if (d === "bc_all") {
    const r = await env.DB.prepare(
      "SELECT chat_id FROM groups WHERE group_type='bc'"
    ).all();

    const s = await sessionGet(uid, env);

    if (!s) return;

    s.selected = (r.results || []).map(
      x => String(x.chat_id)
    );

    await sessionSet(uid, s, env);

    return groupPicker(chat, uid, env, q);
  }

  if (d === "bc_preview") {
    const s = await sessionGet(uid, env);

    if (!s?.selected?.length) {
      return edit(q, "Pilih minimal satu grup BC.", env);
    }

    s.step = "bc_confirm";

    await sessionSet(uid, s, env);

    return edit(
      q,
      `👀 PREVIEW\n\n${s.text}\n\nTujuan: ${s.selected.length} grup.`,
      env,
      {
        inline_keyboard: [[
          { text: "✅ Kirim", callback_data: "bc_send" },
          { text: "❌ Batal", callback_data: "cancel" }
        ]]
      }
    );
  }

  if (d === "bc_send") {
    const s = await sessionGet(uid, env);

    if (!s || s.step !== "bc_confirm") return;

    let ok = 0;
    let fail = 0;

    for (const id of s.selected) {
      const r = await api(
        "sendMessage",
        {
          chat_id: id,
          text: s.text
        },
        env
      );

      r.ok ? ok++ : fail++;
    }

    await sessionDel(uid, env);

    return edit(
      q,
      `📣 BROADCAST SELESAI\nBerhasil: ${ok}\nGagal: ${fail}`,
      env,
      {
        inline_keyboard: [[
          { text: "⬅️ Menu", callback_data: "home" }
        ]]
      }
    );
  }
}

async function groupPicker(chat, uid, env, q) {
  const r = await env.DB.prepare(
    "SELECT chat_id FROM groups WHERE group_type='bc' ORDER BY id"
  ).all();

  const s =await sessionGet(uid, env);

  const selected = new Set(s?.selected || []);

  const rows = (r.results || []).map(x => [{
    text: `${selected.has(String(x.chat_id)) ? "☑️" : "⬜"} ${x.chat_id}`,
    callback_data: `bc_toggle:${x.chat_id}`
  }]);

  rows.push([
    { text: "Pilih semua", callback_data: "bc_all" }
  ]);

  rows.push([
    { text: "Preview", callback_data: "bc_preview" },
    { text: "Batal", callback_data: "cancel" }
  ]);

  const data = {
    chat_id: chat,
    text: `Pilih grup BC tujuan. Terpilih: ${selected.size}`,
    reply_markup: {
      inline_keyboard: rows
    }
  };

  return q
    ? api("editMessageText", {
        ...data,
        message_id: q.message.message_id
      }, env)
    : api("sendMessage", data, env);
}

async function safeTest(panel, env) {
  try {
    const headers = {
      Accept: "application/json"
    };

    // Handle case where panel might be a string (for backward compatibility)
    let url = (typeof panel === 'string') ? panel : panel.url;
    if (!url) return { ok: false, error: "NO_URL" };

    // Logic for authentication if panel is an object
    if (typeof panel === 'object') {
      if (panel.auth_type === "bearer") {
        const key = env[panel.secret_name];
        if (!key) return { ok: false, error: "SECRET_MISSING" };
        headers.Authorization = `Bearer ${key}`;
      }

      if (panel.auth_type === "x-api-key") {
        const key = env[panel.secret_name];
        if (!key) return { ok: false, error: "SECRET_MISSING" };
        headers["X-API-Key"] = key;
      }

      if (panel.auth_type === "url-key") {
        const key = env[panel.secret_name];
        if (!key) return { ok: false, error: "SECRET_MISSING" };

        const parsed = new URL(url);
        parsed.searchParams.set("api_key", key);
        url = parsed.toString();
      }
    }

    const r = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(10000)
    });

    return {
      ok: r.ok,
      status: r.status
    };
  } catch (e) {
    return {
      ok: false,
      error: e.name || "FETCH_ERROR"
    };
  }
}
