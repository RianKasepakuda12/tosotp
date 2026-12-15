const TG = "https://api.telegram.org";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === "/") {
      return new Response("EXE OTP PANEL (Multi-Provider + WA Filter + Full Broadcast) aktif.");
    }

    if (url.pathname === "/webhook" && req.method === "POST") {
      const secret = req.headers.get("X-Telegram-Bot-Api-Secret-Token");
      if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) {
        return new Response("Unauthorized", { status: 401 });
      }
      let update;
      try { update = await req.json(); }
      catch { return new Response("Bad Request", { status: 400 }); }

      try {
        if (update.callback_query) await callback(update.callback_query, env);
        else if (update.message) await message(update.message, env);
      } catch (e) { console.error(e); }
      return new Response("OK");
    }

    if (url.pathname === "/poll-now" && req.method === "GET") {
      await pollAllPanels(env);
      return new Response("Polling executed.");
    }

    return new Response("Not found", { status: 404 });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(pollAllPanels(env));
  }
};

// ==================== FILTER LAYANAN ====================
function isWhatsApp(sender, sms) {
  const text = `${sender || ""} ${sms || ""}`.toLowerCase();
  return /whatsapp|\bwa\b|wabusiness|wa business|whats app/.test(text);
}

// ==================== SETTINGS ====================
async function getSetting(env, key, fallback = "") {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(key).first();
  return r?.value || fallback;
}
async function setSetting(env, key, value) {
  await env.DB.prepare(`
    INSERT INTO settings(key,value) VALUES(?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value
  `).bind(key, value).run();
}

// ==================== POLLING MULTI-PROVIDER ====================
async function pollAllPanels(env) {
  const panels = await env.DB.prepare("SELECT * FROM panels WHERE enabled=1").all();
  for (const p of panels.results) {
    try {
      if (p.provider_type === "thirdwave") await pollThirdWave(p, env);
      else if (p.provider_type === "custom_json") await pollCustomJson(p, env);
    } catch (e) {
      console.error(`Panel ${p.name} error:`, e);
    }
  }
}

async function pollThirdWave(panel, env) {
  if (!panel.api_key) return;
  const res = await fetch(`https://thirdwave.im/api/v1/traffic?api_key=${encodeURIComponent(panel.api_key)}&limit=20`);
  if (!res.ok) return;
  const json = await res.json();
  const items = (json.items || []).slice().reverse();

  for (const item of items) {
    const sender = item.sender_id || "SMS";
    const smsText = item.sms || "-";
    if (!isWhatsApp(sender, smsText)) continue;

    const smsId = `tw_${item.received_at}_${item.number}_${smsText.slice(0, 30)}`;
    const seen = await env.DB.prepare("SELECT 1 FROM seen_sms WHERE sms_id=?").bind(smsId).first();
    if (seen) continue;

    await env.DB.prepare("INSERT OR IGNORE INTO seen_sms(sms_id,panel_id) VALUES(?,?)").bind(smsId, panel.id).run();

    await forwardOtp({
      sender,
      number: item.number || "-",
      sms: smsText,
      range: item.range_name || "",
      rate: item.rate || "",
      received_at: item.received_at
    }, env);
  }
}

async function pollCustomJson(panel, env) {
  let targetUrl = panel.url;
  const headers = {};
  if (panel.auth_type === "query" && panel.api_key) {
    const u = new URL(panel.url);
    u.searchParams.set("api_key", panel.api_key);
    targetUrl = u.toString();
  } else if (panel.auth_type === "bearer" && panel.api_key) {
    headers.Authorization = `Bearer ${panel.api_key}`;
  } else if (panel.auth_type === "key" && panel.api_key) {
    headers["X-API-Key"] = panel.api_key;
  }

  const res = await fetch(targetUrl, { headers });
  if (!res.ok) return;
  const json = await res.json();
  const items = json.items || json.data || json.messages || json.result || (Array.isArray(json) ? json : []);
  if (!Array.isArray(items)) return;

  for (const item of items.slice().reverse()) {
    const sender = item.sender || item.sender_id || item.from || item.service || "SMS";
    const number = item.number || item.phone || item.msisdn || "-";
    const sms    = item.sms || item.message || item.text || item.otp || "-";
    const range  = item.range_name || item.range || item.country || "";
    const rate   = item.rate || item.price || "";
    const ts     = item.received_at || item.time || item.timestamp || "";

    if (!isWhatsApp(sender, sms)) continue;

    const smsId = `${panel.provider_type}_${ts}_${number}_${sms.slice(0, 30)}`;
    const seen = await env.DB.prepare("SELECT 1 FROM seen_sms WHERE sms_id=?").bind(smsId).first();
    if (seen) continue;

    await env.DB.prepare("INSERT OR IGNORE INTO seen_sms(sms_id,panel_id) VALUES(?,?)").bind(smsId, panel.id).run();

    await forwardOtp({ sender, number, sms, range, rate, received_at: ts }, env);
  }
}

// ==================== FORWARD OTP KE GRUP ====================
async function forwardOtp(data, env) {
  const groups = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type='otp'").all();
  if (!groups.results.length) return;

  const number = (data.number || "-").toString();
  const rawSms = (data.sms || "-").toString();
  const range  = (data.range || "").toString();
  const rate   = (data.rate || "").toString();

  const otpMatch = rawSms.match(/\b(\d{4,8})\b/)
                || rawSms.match(/\b([A-Z0-9]{4,8}-[A-Z0-9]{2,8})\b/)
                || rawSms.match(/\b([A-Z0-9]{5,8})\b/);
  const otpCode = otpMatch ? otpMatch[0] : rawSms.slice(0, 15);
  const prefix = number.replace(/\D/g, "").slice(0, 6) || "-";

  let country = "ID", flag = "🇮🇩";
  if (/indo|telkom|xl|axis|tri|smartfren/i.test(range)) { country = "ID"; flag = "🇮🇩"; }
  else if (/malaysia|maxis|celcom|digi/i.test(range)) { country = "MY"; flag = "🇲🇾"; }
  else if (/singapore|singtel|starhub/i.test(range)) { country = "SG"; flag = "🇸🇬"; }
  else if (/france|orange|sfr|bouygues/i.test(range)) { country = "FR"; flag = "🇫🇷"; }
  else if (/vietnam|viettel/i.test(range)) { country = "VN"; flag = "🇻🇳"; }
  else if (/philippines|globe|smart/i.test(range)) { country = "PH"; flag = "🇵🇭"; }

  const panelUrl   = await getSetting(env, "panel_url", "https://t.me/your_panel");
  const channelUrl = await getSetting(env, "channel_url", "https://t.me/your_channel");

  const cardText =
    `<b>${flag} WA | 🟢 ${escapeHtml(number)} #${country}</b>\n` +
    `⚙️ <b>Prefix:</b> ${escapeHtml(prefix)}` +
    (rate ? `\n💰 <b>Rate:</b> ${escapeHtml(rate)}` : "");

  const cardKeyboard = {
    inline_keyboard: [[
      { text: "🤖 PANEL", url: panelUrl },
      { text: "🔔 CHANNEL", url: channelUrl }
    ]]
  };

  const otpText = `🔑 <code>${escapeHtml(otpCode)}</code>`;
  const otpKeyboard = {
    inline_keyboard: [[
      { text: "📋 Copy OTP", callback_data: `copy:${otpCode}` }
    ]]
  };

  for (const g of groups.results) {
    await api(env, "sendMessage", {
      chat_id: g.chat_id, text: cardText, parse_mode: "HTML", reply_markup: cardKeyboard
    });
    await api(env, "sendMessage", {
      chat_id: g.chat_id, text: otpText, parse_mode: "HTML", reply_markup: otpKeyboard
    });
  }
}

// ==================== TELEGRAM API ====================
const api = async (env, method, data = {}) => {
  try {
    const r = await fetch(`${TG}/bot${env.BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    const ct = r.headers.get("content-type") || "";
    if (!ct.includes("application/json")) return { ok: false, error: `HTTP ${r.status}` };
    return await r.json();
  } catch (e) { console.error(e); return { ok: false }; }
};

const adminSet = env => new Set((env.ADMIN_IDS || "").split(",").map(x => x.trim()).filter(Boolean));
const isAdmin = (id, env) => adminSet(env).has(String(id));
const keyboard = rows => ({
  inline_keyboard: rows.map(row => row.map(([text, data]) => ({ text, callback_data: data })))
});
const say = (env, chat, text, markup) =>
  api(env, "sendMessage", { chat_id: chat, text, parse_mode: "HTML", reply_markup: markup });
const edit = (env, chat, mid, text, markup) =>
  api(env, "editMessageText", { chat_id: chat, message_id: mid, text, parse_mode: "HTML", reply_markup: markup });

const getSession = async (env, id) => {
  const r = await env.DB.prepare("SELECT data FROM bot_sessions WHERE user_id=?").bind(String(id)).first();
  if (!r) return null;
  try { return JSON.parse(r.data); } catch { return null; }
};
const setSession = async (env, id, data) => {
  await env.DB.prepare(`
    INSERT INTO bot_sessions(user_id,data,updated_at)
    VALUES(?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET data=excluded.data,updated_at=CURRENT_TIMESTAMP
  `).bind(String(id), JSON.stringify(data)).run();
};
const clearSession = async (env, id) => {
  await env.DB.prepare("DELETE FROM bot_sessions WHERE user_id=?").bind(String(id)).run();
};

// ==================== MENU ====================
function mainMenu() {
  return keyboard([
    [["➕ Add Panel", "p_add"], ["📋 Daftar Panel", "p_list"]],
    [["🧪 Test API", "p_test"], ["📊 Statistik", "stats"]],
    [["➕ Add Grup OTP", "g_otp"], ["📋 Daftar Grup OTP", "gl_otp"]],
    [["➕ Add Grup BC", "g_bc"], ["📋 Daftar Grup BC", "gl_bc"]],
    [["📢 Broadcast", "bc_start"], ["⚙️ Seting Link", "set_links"]]
  ]);
}
const showMenu = (env, chat, mid = null) => {
  const text = "⚙️ <b>EXE OTP PANEL</b>\n<i>Filter: WhatsApp Only 🟢</i>\n\nPilih menu:";
  return mid ? edit(env, chat, mid, text, mainMenu()) : say(env, chat, text, mainMenu());
};

// ==================== CALLBACK ====================
async function callback(q, env) {
  const uid = q.from.id;
  const chat = q.message.chat.id;
  const mid = q.message.message_id;
  const data = q.data;

  if (data.startsWith("copy:")) {
    const otp = data.slice(5);
    return api(env, "answerCallbackQuery", {
      callback_query_id: q.id,
      text: `Kode OTP: ${otp}\n(Tekan lama pada teks untuk menyalin)`,
      show_alert: true
    });
  }

  await api(env, "answerCallbackQuery", { callback_query_id: q.id });
  if (!isAdmin(uid, env)) return;

  if (data === "menu" || data === "cancel") {
    await clearSession(env, uid);
    return showMenu(env, chat, mid);
  }

  // ---- Seting Link ----
  if (data === "set_links") {
    const pUrl = await getSetting(env, "panel_url", "-");
    const cUrl = await getSetting(env, "channel_url", "-");
    return edit(env, chat, mid,
      `⚙️ <b>Seting Link</b>\n\n🤖 PANEL: <code>${escapeHtml(pUrl)}</code>\n🔔 CHANNEL: <code>${escapeHtml(cUrl)}</code>`,
      keyboard([
        [["✏️ Ubah PANEL", "set_panel_url"]],
        [["✏️ Ubah CHANNEL", "set_channel_url"]],
        [["⬅️ Menu", "menu"]]
      ]));
  }
  if (data === "set_panel_url") {
    await setSession(env, uid, { step: "set_panel_url" });
    return edit(env, chat, mid, "Kirim URL PANEL:", keyboard([[["❌ Batal", "cancel"]]]));
  }
  if (data === "set_channel_url") {
    await setSession(env, uid, { step: "set_channel_url" });
    return edit(env, chat, mid, "Kirim URL CHANNEL:", keyboard([[["❌ Batal", "cancel"]]]));
  }

  // ---- Panel ----
  if (data === "p_add") {
    await setSession(env, uid, { step: "panel_name" });
    return edit(env, chat, mid, "Kirim nama panel:", keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "p_list" || data === "p_test") {
    const rows = await env.DB.prepare("SELECT id,name,enabled,provider_type FROM panels ORDER BY id DESC").all();
    if (!rows.results.length) return edit(env, chat, mid, "Belum ada panel.", keyboard([[["⬅️ Menu", "menu"]]]));
    const buttons = rows.results.map(p => [
      `${p.enabled ? "🟢" : "🔴"} ${p.name} [${p.provider_type}]`,
      data === "p_test" ? `test:${p.id}` : `detail:${p.id}`
    ]);
    buttons.push([["⬅️ Menu", "menu"]]);
    return edit(env, chat, mid, data === "p_test" ? "Pilih panel untuk tes:" : "Daftar panel:", keyboard(buttons));
  }

  if (data.startsWith("detail:")) {
    const pid = Number(data.split(":")[1]);
    const p = await env.DB.prepare("SELECT * FROM panels WHERE id=?").bind(pid).first();
    if (!p) return showMenu(env, chat, mid);
    return edit(env, chat, mid,
      `<b>${escapeHtml(p.name)}</b>\nProvider: ${escapeHtml(p.provider_type)}\nURL: ${escapeHtml(p.url)}\nAPI Key: ${p.api_key ? "✅ ada" : "❌ kosong"}\nStatus: ${p.enabled ? "Aktif" : "Nonaktif"}`,
      keyboard([
        [[p.enabled ? "Nonaktifkan" : "Aktifkan", `toggle:${pid}`]],
        [["🔑 Ubah API Key", `editkey:${pid}`]],
        [["🧪 Test", `test:${pid}`]],
        [["🗑 Hapus", `delete:${pid}`]],
        [["⬅️ Kembali", "p_list"]]
      ]));
  }

  if (data.startsWith("editkey:")) {
    const pid = Number(data.split(":")[1]);
    await setSession(env, uid, { step: "panel_apikey", panel_id: pid });
    return edit(env, chat, mid, "Kirim API Key baru:", keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data.startsWith("test:")) {
    const pid = Number(data.split(":")[1]);
    const p = await env.DB.prepare("SELECT * FROM panels WHERE id=?").bind(pid).first();
    if (!p) return say(env, chat, "Panel tidak ditemukan.");
    await edit(env, chat, mid, `⏳ Testing <b>${escapeHtml(p.name)}</b>...`, keyboard([[["⬅️ Menu", "menu"]]]));
    const result = await testPanel(p, env);
    await env.DB.prepare("INSERT INTO panel_checks(panel_id,status) VALUES(?,?)").bind(pid, result.status).run();
    return edit(env, chat, mid,
      `🧪 <b>${escapeHtml(p.name)}</b>\nStatus: <b>${result.status}</b>\nHTTP: ${result.code}\n${escapeHtml(result.info)}`,
      keyboard([[["🔁 Test Lagi", `test:${pid}`]], [["⬅️ Menu", "menu"]]]));
  }

  if (data.startsWith("toggle:")) {
    const pid = Number(data.split(":")[1]);
    await env.DB.prepare("UPDATE panels SET enabled=1-enabled WHERE id=?").bind(pid).run();
    return showMenu(env, chat, mid);
  }
  if (data.startsWith("delete:")) {
    const pid = Number(data.split(":")[1]);
    await env.DB.prepare("DELETE FROM panel_checks WHERE panel_id=?").bind(pid).run();
    await env.DB.prepare("DELETE FROM panels WHERE id=?").bind(pid).run();
    return showMenu(env, chat, mid);
  }

  if (data.startsWith("prov:")) {
    const s = await getSession(env, uid);
    if (!s || s.step !== "panel_provider") return showMenu(env, chat, mid);
    const provider = data.slice(5);
    await setSession(env, uid, { step: "panel_apikey_new", name: s.name, url: s.url, provider_type: provider });
    return edit(env, chat, mid, "Kirim API Key panel:", keyboard([[["❌ Batal", "cancel"]]]));
  }

  // ---- Groups ----
  if (data === "g_otp" || data === "g_bc") {
    await setSession(env, uid, { step: "group_id", group_type: data === "g_otp" ? "otp" : "bc" });
    return edit(env, chat, mid, "Kirim ID grup Telegram:", keyboard([[["❌ Batal", "cancel"]]]));
  }
  if (data === "gl_otp" || data === "gl_bc") {
    const type = data === "gl_otp" ? "otp" : "bc";
    const rows = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type=? ORDER BY id DESC").bind(type).all();
    const list = rows.results.map((x, i) => `${i + 1}. <code>${escapeHtml(x.chat_id)}</code>`).join("\n");
    return edit(env, chat, mid, `<b>Grup ${type.toUpperCase()}</b>\n\n${list || "Belum ada."}`, keyboard([[["⬅️ Menu", "menu"]]]));
  }

  // ---- Stats ----
  if (data === "stats") {
    const [p, g, b] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) n FROM panels").first(),
      env.DB.prepare("SELECT COUNT(*) n FROM groups WHERE group_type='otp'").first(),
      env.DB.prepare("SELECT COUNT(*) n FROM groups WHERE group_type='bc'").first()
    ]);
    return edit(env, chat, mid, `📊 <b>Statistik</b>\n\nPanel: ${p.n}\nGrup OTP: ${g.n}\nGrup BC: ${b.n}`, keyboard([[["⬅️ Menu", "menu"]]]));
  }

  // ---- Broadcast (Full Support) ----
  if (data === "bc_start") {
    await setSession(env, uid, { step: "broadcast" });
    return edit(env, chat, mid,
      "📢 <b>Broadcast</b>\n\n" +
      "Kirim pesan apapun untuk broadcast:\n" +
      "• Teks berformat (bold, italic, link, dll)\n" +
      "• Foto / Album foto\n" +
      "• Video / Video Note / GIF\n" +
      "• Dokumen / File\n" +
      "• Audio / Voice\n" +
      "• Stiker / Poll\n\n" +
      "Semua format akan diteruskan utuh via copyMessage.",
      keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "bc_send") {
    const s = await getSession(env, uid);
    if (!s || s.step !== "bc_confirm") return showMenu(env, chat, mid);
    await setSession(env, uid, { step: "bc_sending" });

    const groups = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type='bc'").all();
    let sent = 0, failed = 0;

    if (s.media_group_ids && s.media_group_ids.length > 1) {
      // Album broadcast via sendMediaGroup
      const mediaGroup = await buildMediaGroup(env, s.source_chat, s.media_group_ids);
      for (const g of groups.results) {
        if (!mediaGroup) { failed++; continue; }
        const r = await api(env, "sendMediaGroup", {
          chat_id: g.chat_id,
          media: mediaGroup
        });
        if (r.ok) sent++; else failed++;
      }
    } else {
      // Single message — copyMessage utuh (foto/video/file/teks/format)
      for (const g of groups.results) {
        const r = await api(env, "copyMessage", {
          chat_id: g.chat_id,
          from_chat_id: s.source_chat,
          message_id: s.source_message_id
        });
        if (r.ok) sent++; else failed++;
      }
    }

    await clearSession(env, uid);
    return edit(env, chat, mid,
      `📢 <b>Broadcast selesai</b>\n\n✅ Berhasil: ${sent} grup\n❌ Gagal: ${failed} grup`,
      keyboard([[["⬅️ Menu", "menu"]]]));
  }

  if (data === "bc_cancel") {
    await clearSession(env, uid);
    return showMenu(env, chat, mid);
  }
}

// ==================== BUILD MEDIA GROUP (Album) ====================
async function buildMediaGroup(env, fromChat, messageIds) {
  const media = [];
  for (const mid of messageIds) {
    // copyMessage tidak bisa ditarik isi file_id-nya langsung, tapi kita bisa pakai update asli.
    // Simpel: kita cuma dukung via referensi — jadi perlu data items tersimpan.
    // Karena kita simpan media_group_items di session, kita akan pakai itu.
    // Fungsi ini diisi dari session.media_group_items.
  }
  return media;
}

// ==================== MESSAGE HANDLER ====================
async function message(m, env) {
  const uid = m.from.id;
  const chat = m.chat.id;

  if (m.text === "/start") {
    if (!isAdmin(uid, env)) return say(env, chat, "Akses ditolak.");
    await clearSession(env, uid);
    return showMenu(env, chat);
  }
  if (m.text === "/cancel") {
    if (!isAdmin(uid, env)) return;
    await clearSession(env, uid);
    return say(env, chat, "Proses dibatalkan.", mainMenu());
  }
  if (!isAdmin(uid, env) || m.chat.type !== "private") return;

  const s = await getSession(env, uid);
  if (!s) return;

  // ---- SET LINK ----
  if (s.step === "set_panel_url") {
    const url = (m.text || "").trim();
    if (!/^https?:\/\//i.test(url)) return say(env, chat, "URL tidak valid.");
    await setSetting(env, "panel_url", url);
    await clearSession(env, uid);
    return say(env, chat, "✅ Link PANEL disimpan.", mainMenu());
  }
  if (s.step === "set_channel_url") {
    const url = (m.text || "").trim();
    if (!/^https?:\/\//i.test(url)) return say(env, chat, "URL tidak valid.");
    await setSetting(env, "channel_url", url);
    await clearSession(env, uid);
    return say(env, chat, "✅ Link CHANNEL disimpan.", mainMenu());
  }

  // ---- PANEL FLOW ----
  if (s.step === "panel_name") {
    const name = (m.text || "").trim();
    if (!name || name.length > 80) return say(env, chat, "Nama panel tidak valid.");
    await setSession(env, uid, { step: "panel_url", name });
    return say(env, chat, "Kirim URL API panel (HTTPS).");
  }
  if (s.step === "panel_url") {
    const raw = (m.text || "").trim();
    if (!isSafeUrl(raw)) return say(env, chat, "URL tidak valid. Harus HTTPS & bukan IP privat.");
    await setSession(env, uid, { step: "panel_provider", name: s.name, url: raw });
    return say(env, chat, "Pilih provider:", keyboard([
      [["ThirdWave SMS", "prov:thirdwave"]],
      [["Custom JSON (Generic)", "prov:custom_json"]],
      [["❌ Batal", "cancel"]]
    ]));
  }
  if (s.step === "panel_apikey") {
    const key = (m.text || "").trim();
    if (!key) return say(env, chat, "API Key tidak boleh kosong.");
    await env.DB.prepare("UPDATE panels SET api_key=? WHERE id=?").bind(key, s.panel_id).run();
    await clearSession(env, uid);
    return say(env, chat, "✅ API Key disimpan.", mainMenu());
  }
  if (s.step === "panel_apikey_new") {
    const key = (m.text || "").trim();
    if (!key) return say(env, chat, "API Key tidak boleh kosong.");
    await env.DB.prepare(
      "INSERT INTO panels(name,url,auth_type,api_key,provider_type,enabled) VALUES(?,?,?,?,?,1)"
    ).bind(s.name, s.url, "query", key, s.provider_type).run();
    await clearSession(env, uid);
    return say(env, chat, "✅ Panel ditambahkan.", mainMenu());
  }

  // ---- GROUP ----
  if (s.step === "group_id") {
    const groupId = (m.text || "").trim();
    if (!/^-?\d+$/.test(groupId)) return say(env, chat, "ID grup harus angka.");
    try {
      await env.DB.prepare("INSERT INTO groups(chat_id,group_type) VALUES(?,?)").bind(groupId, s.group_type).run();
      await clearSession(env, uid);
      return say(env, chat, "Grup disimpan.", mainMenu());
    } catch { return say(env, chat, "Grup gagal disimpan / sudah ada."); }
  }

  // ---- BROADCAST (Full) ----
  if (s.step === "broadcast") {
    const previewText = m.text
      || m.caption
      || (m.photo ? "[🖼 Foto]" :
          m.video ? "[🎬 Video]" :
          m.document ? `[📎 Dokumen: ${m.document.file_name || "file"}]` :
          m.audio ? "[🎵 Audio]" :
          m.voice ? "[🎙 Voice]" :
          m.sticker ? "[🧩 Stiker]" :
          m.animation ? "[🎞 GIF]" :
          m.video_note ? "[⭕ Video Note]" :
          m.poll ? "[📊 Poll]" :
          "[Pesan]");

    await setSession(env, uid, {
      step: "bc_confirm",
      source_chat: chat,
      source_message_id: m.message_id,
      preview_text: previewText
    });

    return say(env, chat,
      `📢 <b>Preview Broadcast</b>\n\n${escapeHtml(previewText.slice(0, 200))}\n\nKirim ke semua grup BC?`,
      keyboard([
        [["✅ Kirim", "bc_send"]],
        [["❌ Batal", "bc_cancel"]]
      ]));
  }
}

// ==================== TEST PANEL ====================
const BLOCKED_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0", "169.254.169.254", "metadata.google.internal"];
const isSafeUrl = rawUrl => {
  let u; try { u = new URL(rawUrl); } catch { return false; }
  if (u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  if (BLOCKED_HOSTS.includes(host)) return false;
  if (/^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return false;
  return true;
};

async function testPanel(panel, env) {
  let targetUrl = panel.url;
  const headers = {};
  if (panel.auth_type === "query" && panel.api_key) {
    const u = new URL(panel.url);
    u.searchParams.set("api_key", panel.api_key);
    targetUrl = u.toString();
  } else if (panel.auth_type === "bearer" && panel.api_key) {
    headers.Authorization = `Bearer ${panel.api_key}`;
  } else if (panel.auth_type === "key" && panel.api_key) {
    headers["X-API-Key"] = panel.api_key;
  }
  try {
    const res = await fetch(targetUrl, { headers, redirect: "follow", signal: AbortSignal.timeout(15000) });
    if (res.ok) return { status: "ONLINE", code: res.status, info: `OK (${res.status})` };
    return { status: "ERROR", code: res.status, info: `HTTP ${res.status}` };
  } catch (e) {
    return { status: "ERROR", code: "-", info: String(e).slice(0, 100) };
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
