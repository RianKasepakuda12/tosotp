const TG = "https://api.telegram.org";

const albumBuffer = new Map();

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === "/") {
      return new Response("EXE OTP PANEL (Multi-Provider + WA Filter + Full Broadcast + Album + AutoBC + TestFwd) aktif.");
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
    ctx.waitUntil(autoBroadcastDaily(env));
  }
};

// ==================== FILTER LAYANAN ====================
function isWhatsApp(sender, sms) {
  const text = `${sender || ""} ${sms || ""}`.toLowerCase();
  return /whatsapp|\bwa\b|wabusiness|wa business|whats app/.test(text);
}

// ==================== EMOJI PREMIUM ====================
const EMOJI = {
  wa:      { id: "5368324170671202286", fallback: "🟢" },
  panel:   { id: "5368324170671202286", fallback: "🤖" },
  channel: { id: "5368324170671202286", fallback: "🔔" },
  otp:     { id: "5368324170671202286", fallback: "🔑" },
  prefix:  { id: "5368324170671202286", fallback: "⚙️" },
  rate:    { id: "5368324170671202286", fallback: "💰" }
};

function ce(key) {
  const e = EMOJI[key];
  if (!e) return "";
  return `<tg-emoji emoji-id="${e.id}">${e.fallback}</tg-emoji>`;
}

// ==================== TEMPLATE PROVIDER ====================
const PROVIDER_TEMPLATES = {
  thirdwave: {
    label: "ThirdWave SMS",
    provider: "thirdwave",
    map: {
      array_path: "items",
      sender: "sender_id",
      number: "number",
      sms: "sms",
      range: "range_name",
      rate: "rate",
      timestamp: "received_at"
    }
  },
  custom_data_messages: {
    label: "Custom: data.messages[]",
    provider: "custom_json",
    map: {
      array_path: "data.messages",
      sender: "from",
      number: "msisdn",
      sms: "text",
      range: "country",
      rate: "cost",
      timestamp: "time"
    }
  },
  custom_result_list: {
    label: "Custom: result.list[]",
    provider: "custom_json",
    map: {
      array_path: "result.list",
      sender: "app.name",
      number: "phone.number",
      sms: "content",
      range: "operator",
      rate: "price",
      timestamp: "created"
    }
  },
  custom_root_array: {
    label: "Custom: array root []",
    provider: "custom_json",
    map: {
      array_path: "",
      sender: "sender",
      number: "phone",
      sms: "message",
      range: "",
      rate: "",
      timestamp: "created_at"
    }
  },
  custom_json_manual: {
    label: "Custom: isi mapping manual",
    provider: "custom_json",
    map: null
  }
};

const DEFAULT_TW_MAP = PROVIDER_TEMPLATES.thirdwave.map;

function parseMap(panel) {
  if (panel.json_map) {
    try { return JSON.parse(panel.json_map); } catch {}
  }
  if (panel.provider_type === "thirdwave") return DEFAULT_TW_MAP;
  return null;
}

function getPath(obj, path) {
  if (!path) return undefined;
  return path.split(".").reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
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

  const map = parseMap(panel) || {
    array_path: "items",
    sender: "sender",
    number: "number",
    sms: "sms",
    range: "range",
    rate: "rate",
    timestamp: "timestamp"
  };

  let items = getPath(json, map.array_path);
  if (!Array.isArray(items)) {
    items = json.items || json.data || json.messages || json.result || (Array.isArray(json) ? json : []);
  }
  if (!Array.isArray(items)) return;

  for (const item of items.slice().reverse()) {
    const sender = String(getPath(item, map.sender) ?? "SMS");
    const number = String(getPath(item, map.number) ?? "-");
    const sms    = String(getPath(item, map.sms) ?? "-");
    const range  = String(getPath(item, map.range) ?? "");
    const rate   = String(getPath(item, map.rate) ?? "");
    const ts     = String(getPath(item, map.timestamp) ?? "");

    if (!isWhatsApp(sender, sms)) continue;

    const smsId = `${panel.provider_type}_${ts}_${number}_${sms.slice(0, 30)}`;
    const seen = await env.DB.prepare("SELECT 1 FROM seen_sms WHERE sms_id=?").bind(smsId).first();
    if (seen) continue;

    await env.DB.prepare("INSERT OR IGNORE INTO seen_sms(sms_id,panel_id) VALUES(?,?)").bind(smsId, panel.id).run();

    await forwardOtp({ sender, number, sms, range, rate, received_at: ts }, env);
  }
}

// ==================== DETEKSI NEGARA & BENDERA ====================
function flagEmoji(code) {
  if (!code || code.length !== 2) return "🌐";
  return code.toUpperCase().replace(/./g, c =>
    String.fromCodePoint(127397 + c.charCodeAt(0))
  );
}

const OPERATOR_MAP = [
  [/indo|telkom|indosat|xl|axis|tri|smartfren|by\.u/i, "ID"],
  [/malaysia|maxis|celcom|digi|umobile|unifi/i, "MY"],
  [/singapore|singtel|starhub|m1|gomo/i, "SG"],
  [/thailand|ais|dtac|true|truemove/i, "TH"],
  [/vietnam|viettel|vinaphone|mobifone|vietnamobile/i, "VN"],
  [/philippine|globe|smart|sun cellular|dito/i, "PH"],
  [/brunei|dst|progresif|imagine/i, "BN"],
  [/cambodia|metfone|cellcard|smart/i, "KH"],
  [/laos|unitel|beeline|etl/i, "LA"],
  [/myanmar|mpt|ooredoo|telenor|atom/i, "MM"],
  [/china|chinese|cmcc|cmnet|unicom|chinamobile/i, "CN"],
  [/hong kong|hkbn|csL|smarTone|china mobile hk/i, "HK"],
  [/taiwan|chunghwa|fareastone|taiwan mobile/i, "TW"],
  [/japan|ntt|docomo|softbank|au|rakuten/i, "JP"],
  [/korea|sk telecom|kt|lg u\+/i, "KR"],
  [/india|jio|airtel|vi |vodafone idea|bsnl/i, "IN"],
  [/pakistan|jazz|zong|telenor pk|ufone/i, "PK"],
  [/bangladesh|grameen|robi|banglalink|teletalk/i, "BD"],
  [/sri lanka|dialog|mobitel|hutch|airtel lk/i, "LK"],
  [/nepal|ntc|ncell|smart cell/i, "NP"],
  [/turkey|türkiye|turkcell|vodafone tr|türk telekom/i, "TR"],
  [/uae|emirates|etisalat|du /i, "AE"],
  [/saudi|stc|mobily|zain/i, "SA"],
  [/qatar|ooredoo qa|vodafone qa/i, "QA"],
  [/kuwait|zain kw|stc kw|ooredoo kw/i, "KW"],
  [/bahrain|batelco|stc bh|zain bh/i, "BH"],
  [/oman|omantel|ooredoo om/i, "OM"],
  [/jordan|zain jo|orange jo|umniah/i, "JO"],
  [/lebanon|touch|alfa|mtc/i, "LB"],
  [/iraq|zain iq|asiacell|korek/i, "IQ"],
  [/iran|mci|irancell|rightel/i, "IR"],
  [/israel|partner|cellcom|pelephone/i, "IL"],
  [/france|orange|sfr|bouygues|free mobile/i, "FR"],
  [/germany|telekom|vodafone de|o2|e-plus/i, "DE"],
  [/united kingdom|uk|ee|o2 uk|vodafone uk|three uk/i, "GB"],
  [/spain|movistar|vodafone es|orange es|yoigo/i, "ES"],
  [/italy|tim|vodafone it|windtre|iliad/i, "IT"],
  [/netherlands|kpn|vodafone nl|t-mobile nl|odido/i, "NL"],
  [/belgium|proximus|orange be|base/i, "BE"],
  [/switzerland|swisscom|salt|sunrise/i, "CH"],
  [/austria|a1|magenta|drei/i, "AT"],
  [/sweden|telia|tele2|telenor se|3 se/i, "SE"],
  [/norway|telenor no|telia no|ice/i, "NO"],
  [/denmark|t dc|telia dk|3 dk/i, "DK"],
  [/finland|elisa|telia fi|dna/i, "FI"],
  [/poland|orange pl|play|plus|t-mobile pl/i, "PL"],
  [/portugal|meo|nos|vodafone pt/i, "PT"],
  [/greece|cosmote|vodafone gr|wind/i, "GR"],
  [/romania|orange ro|vodafone ro|telekom ro|digi/i, "RO"],
  [/ukraine|kyivstar|vodafone ua|lifecell/i, "UA"],
  [/russia|mts|megafon|beeline|tele2 ru/i, "RU"],
  [/czech|o2 cz|t-mobile cz|vodafone cz/i, "CZ"],
  [/hungary|telekom hu|vodafone hu|telenor hu|digi/i, "HU"],
  [/united states|usa|verizon|at&t|t-mobile us|sprint|mint/i, "US"],
  [/canada|rogers|bell|telus|freedom|koodo/i, "CA"],
  [/mexico|telcel|movistar mx|at&t mx/i, "MX"],
  [/brazil|vivo|claro|tim br|oi/i, "BR"],
  [/argentina|claro ar|movistar ar|personal/i, "AR"],
  [/chile|entel|movistar cl|claro cl|wom/i, "CL"],
  [/colombia|claro co|movistar co|tigo/i, "CO"],
  [/peru|claro pe|movistar pe|entel pe|bitel/i, "PE"],
  [/venezuela|movistar ve|digitel|movilnet/i, "VE"],
  [/nigeria|mtn ng|glo|airtel ng|9mobile/i, "NG"],
  [/kenya|safaricom|airtel ke|telkom ke/i, "KE"],
  [/south africa|vodacom|mtn za|cell c|telkom/i, "ZA"],
  [/egypt|vodafone eg|orange eg|etisalat misr|we/i, "EG"],
  [/morocco|maroc telecom|inwi|orange ma/i, "MA"],
  [/algeria|mobilis|djezzy|ooredoo dz/i, "DZ"],
  [/ghana|mtn gh|vodafone gh|airteltigo/i, "GH"],
  [/ethiopia|ethio telecom|safaricom et/i, "ET"],
  [/tanzania|vodacom tz|airtel tz|tigo tz|halotel/i, "TZ"],
  [/australia|telstra|optus|vodafone au/i, "AU"],
  [/new zealand|vodafone nz|spark|2degrees/i, "NZ"],
  [/fiji|vodafone fj|digicel fj/i, "FJ"]
];

function detectCountry(range, number) {
  const r = (range || "").toLowerCase();
  for (const [re, code] of OPERATOR_MAP) {
    if (re.test(r)) return code;
  }
  const p = (number || "").replace(/\D/g, "");
  if (p.startsWith("1")) return "US";
  if (p.startsWith("44")) return "GB";
  if (p.startsWith("33")) return "FR";
  if (p.startsWith("49")) return "DE";
  if (p.startsWith("81")) return "JP";
  if (p.startsWith("82")) return "KR";
  if (p.startsWith("86")) return "CN";
  if (p.startsWith("91")) return "IN";
  if (p.startsWith("60")) return "MY";
  if (p.startsWith("65")) return "SG";
  if (p.startsWith("66")) return "TH";
  if (p.startsWith("84")) return "VN";
  if (p.startsWith("63")) return "PH";
  if (p.startsWith("62")) return "ID";
  if (p.startsWith("61")) return "AU";
  if (p.startsWith("55")) return "BR";
  if (p.startsWith("7")) return "RU";
  if (p.startsWith("90")) return "TR";
  if (p.startsWith("20")) return "EG";
  if (p.startsWith("27")) return "ZA";
  if (p.startsWith("234")) return "NG";
  if (p.startsWith("254")) return "KE";
  return "ID";
}

// ==================== EKSTRAKSI OTP UNIVERSAL ====================
function extractOtp(rawSms) {
  let otpCode = "";

  let m = rawSms.match(/(?:code|otp|kode|verification|vérification|pin|passcode)\D{0,10}(\d{3,8}(?:[-\s]\d{2,4})?)/i);
  if (m) otpCode = m[1].replace(/[-\s]/g, "");

  if (!otpCode) {
    m = rawSms.match(/<#>\s*([A-Z0-9]{1,3}[-\s]?\d{3,8})/i);
    if (m) otpCode = m[1].replace(/\s/g, "");
  }

  if (!otpCode) {
    const nums = rawSms.match(/\b\d{4,8}\b/g);
    if (nums && nums.length) otpCode = nums[nums.length - 1];
  }

  if (!otpCode) {
    m = rawSms.match(/\b([A-Z0-9]{5,8})\b/);
    otpCode = m ? m[1] : rawSms.slice(0, 15);
  }

  return otpCode;
}

// ==================== FORMAT KOTAK OTP ====================
function buildOtpBox({ number, otpCode, range, country, prefix }) {
  const flag = flagEmoji(country);
  const box =
    `┌────────────────────┬────────────────────┐\n` +
    `│ 🟢 WhatsApp        │ #${escapeHtml(country)} ${escapeHtml(number)}\n` +
    `│ ${flag} ${escapeHtml(range.slice(0, 16).padEnd(18))} │\n` +
    `├────────────────────┼────────────────────┤\n` +
    `│ 🔑 ${escapeHtml(otpCode).padEnd(10)} ⧉ │ Prefix #${escapeHtml(prefix)}\n` +
    `└────────────────────┴────────────────────┘`;
  return `<pre>${box}</pre>`;
}

// ==================== FORWARD OTP KE GRUP ====================
async function forwardOtp(data, env) {
  const groups = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type='otp'").all();
  if (!groups.results.length) return;

  const number = (data.number || "-").toString();
  const rawSms = (data.sms || "-").toString();
  const range  = (data.range || "").toString();

  const otpCode = extractOtp(rawSms);
  const prefix = number.replace(/\D/g, "").slice(0, 6) || "-";
  const country = detectCountry(range, number);

  const methodUrl = await getSetting(env, "method_url", "https://t.me/your_method");
  const cleanNumber = number.replace(/\D/g, "");
  const numberUrl = `https://wa.me/${cleanNumber}`;

  const text = buildOtpBox({ number, otpCode, range, country, prefix });

  const markup = {
    inline_keyboard: [[
      { text: "📱 NUMBER", url: numberUrl },
      { text: "⚙️ METHOD", url: methodUrl }
    ]]
  };

  for (const g of groups.results) {
    await api(env, "sendMessage", {
      chat_id: g.chat_id,
      text,
      parse_mode: "HTML",
      reply_markup: markup
    });
  }
}

// ==================== ALBUM BROADCAST FLUSH ====================
async function flushAlbum(key, env, uid, adminChatId) {
  const items = albumBuffer.get(key);
  albumBuffer.delete(key);

  if (!items || !items.length) return;

  const s = await getSession(env, uid);
  if (!s || s.step !== "broadcast") return;

  let caption = "";
  for (const it of items) {
    if (it.caption) { caption = it.caption; break; }
  }

  const media = items.map((it, i) => {
    let type = "photo";
    let fileId = it.photo?.[it.photo.length - 1]?.file_id;

    if (it.document) { type = "document"; fileId = it.document.file_id; }
    else if (it.video) { type = "video"; fileId = it.video.file_id; }
    else if (it.audio) { type = "audio"; fileId = it.audio.file_id; }

    const obj = { type, media: fileId };
    if (i === 0 && caption) {
      obj.caption = caption;
      obj.parse_mode = "HTML";
    }
    return obj;
  });

  await setSession(env, uid, {
    step: "bc_confirm",
    is_album: true,
    media,
    caption,
    preview_text: `[🖼 Album ${items.length} media] ${caption.slice(0, 120)}`
  });

  return say(env, adminChatId,
    `📢 <b>Preview Broadcast Album</b>\n\n${escapeHtml(caption.slice(0, 200) || "[Tanpa caption]")}\n\n` +
    `📦 Total media: ${items.length}\n\nKirim ke semua grup BC?`,
    keyboard([
      [["✅ Kirim", "bc_send"]],
      [["❌ Batal", "bc_cancel"]]
    ]));
}

// ==================== AUTO BROADCAST 24 JAM ====================
async function autoBroadcastDaily(env) {
  const rules = await env.DB.prepare("SELECT * FROM auto_broadcast WHERE enabled=1").all();
  if (!rules.results.length) return;

  const now = Date.now();

  for (const r of rules.results) {
    const lastRun = r.last_run ? new Date(r.last_run).getTime() : 0;
    const intervalMs = (r.interval_hours || 24) * 60 * 60 * 1000;
    if (now - lastRun < intervalMs) continue;

    const groups = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type='bc'").all();

    for (const g of groups.results) {
      await api(env, "copyMessage", {
        chat_id: g.chat_id,
        from_chat_id: r.chat_id,
        message_id: r.message_id
      });
    }

    await env.DB.prepare(
      "UPDATE auto_broadcast SET last_run=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(r.id).run();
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
    [["📢 Broadcast", "bc_start"], ["⏰ Auto BC 24j", "abc_start"]],
    [["🧪 Tes Forward", "test_fwd"], ["⚙️ Seting Link", "set_links"]]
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
    return api(env, "answerCallbackQuery", { callback_query_id: q.id });
  }

  await api(env, "answerCallbackQuery", { callback_query_id: q.id });
  if (!isAdmin(uid, env)) return;

  if (data === "menu" || data === "cancel") {
    await clearSession(env, uid);
    return showMenu(env, chat, mid);
  }

  // ---- Tes Forward ----
  if (data === "test_fwd") {
    const groups = await env.DB.prepare(
      "SELECT chat_id FROM groups WHERE group_type='otp'"
    ).all();

    if (!groups.results.length) {
      return edit(env, chat, mid,
        "❌ Belum ada Grup OTP. Tambahkan lewat ➕ Add Grup OTP dulu.",
        keyboard([[["⬅️ Menu", "menu"]]]));
    }

    await edit(env, chat, mid,
      `⏳ Mengirim tes forward ke ${groups.results.length} grup OTP...`,
      keyboard([[["⬅️ Menu", "menu"]]]));

    const methodUrl = await getSetting(env, "method_url", "https://t.me/your_method");
    const sampleNumber = "6281234567890";
    const samplePrefix = "628123";
    const sampleOtp = "99072";
    const sampleRange = "Indonesia Telkomsel";
    const sampleCountry = "ID";

    const text = buildOtpBox({
      number: sampleNumber,
      otpCode: sampleOtp,
      range: sampleRange,
      country: sampleCountry,
      prefix: samplePrefix
    });

    const markup = {
      inline_keyboard: [[
        { text: "📱 NUMBER", url: `https://wa.me/${sampleNumber}` },
        { text: "⚙️ METHOD", url: methodUrl }
      ]]
    };

    let sent = 0, failed = 0;
    for (const g of groups.results) {
      const res = await api(env, "sendMessage", {
        chat_id: g.chat_id,
        text,
        parse_mode: "HTML",
        reply_markup: markup
      });
      if (res.ok) sent++; else failed++;
    }

    return edit(env, chat, mid,
      `🧪 <b>Tes Forward Selesai</b>\n\n✅ Berhasil: ${sent} grup\n❌ Gagal: ${failed} grup`,
      keyboard([[["⬅️ Menu", "menu"]]]));
  }

  // ---- Seting Link ----
  if (data === "set_links") {
    const pUrl = await getSetting(env, "panel_url", "-");
    const cUrl = await getSetting(env, "channel_url", "-");
    const mUrl = await getSetting(env, "method_url", "-");
    return edit(env, chat, mid,
      `⚙️ <b>Seting Link</b>\n\n` +
      `🤖 PANEL: <code>${escapeHtml(pUrl)}</code>\n` +
      `🔔 CHANNEL: <code>${escapeHtml(cUrl)}</code>\n` +
      `⚙️ METHOD: <code>${escapeHtml(mUrl)}</code>`,
      keyboard([
        [["✏️ Ubah PANEL", "set_panel_url"]],
        [["✏️ Ubah CHANNEL", "set_channel_url"]],
        [["✏️ Ubah METHOD", "set_method_url"]],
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
  if (data === "set_method_url") {
    await setSession(env, uid, { step: "set_method_url" });
    return edit(env, chat, mid, "Kirim URL METHOD:", keyboard([[["❌ Batal", "cancel"]]]));
  }

  // ---- Panel ----
  if (data === "p_add") {
    await setSession(env, uid, { step: "panel_name" });
    return edit(env, chat, mid, "Kirim nama panel:", keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "p_list" || data === "p_test") {
    const rows = await env.DB.prepare(
      "SELECT id,name,enabled,provider_type FROM panels ORDER BY id DESC"
    ).all();

    if (!rows.results.length) {
      return edit(env, chat, mid, "Belum ada panel.",
        keyboard([[["⬅️ Menu", "menu"]]]));
    }

    const buttons = rows.results.map(p => [[
      `${p.enabled ? "🟢" : "🔴"} ${p.name} (${p.provider_type})`,
      data === "p_test" ? `test:${p.id}` : `detail:${p.id}`
    ]]);

    buttons.push([["⬅️ Menu", "menu"]]);

    return edit(env, chat, mid,
      data === "p_test" ? "Pilih panel untuk tes:" : "Daftar panel:",
      keyboard(buttons));
  }

  if (data.startsWith("detail:")) {
    const pid = Number(data.split(":")[1]);
    const p = await env.DB.prepare("SELECT * FROM panels WHERE id=?").bind(pid).first();
    if (!p) return showMenu(env, chat, mid);

    const map = parseMap(p);
    const mapText = map
      ? `\n🧩 Mapping: <code>${escapeHtml(JSON.stringify(map))}</code>`
      : `\n🧩 Mapping: <i>belum diset</i>`;

    return edit(env, chat, mid,
      `<b>${escapeHtml(p.name)}</b>\n` +
      `Provider: ${escapeHtml(p.provider_type)}\n` +
      `URL: ${escapeHtml(p.url)}\n` +
      `API Key: ${p.api_key ? "✅ ada" : "❌ kosong"}\n` +
      `Status: ${p.enabled ? "Aktif" : "Nonaktif"}` +
      mapText,
      keyboard([
        [[p.enabled ? "Nonaktifkan" : "Aktifkan", `toggle:${pid}`]],
        [["🧩 JSON Mapping", `jsonmap:${pid}`]],
        [["🧪 Test", `test:${pid}`]],
        [["🗑 Hapus", `delete:${pid}`]],
        [["⬅️ Kembali", "p_list"]]
      ]));
  }

  if (data.startsWith("jsonmap:")) {
    const pid = Number(data.split(":")[1]);
    const p = await env.DB.prepare("SELECT * FROM panels WHERE id=?").bind(pid).first();
    if (!p) return showMenu(env, chat, mid);

    const map = parseMap(p) || {};
    await setSession(env, uid, { step: "jsonmap_input", panel_id: pid });

    return edit(env, chat, mid,
      `🧩 <b>JSON Mapping — ${escapeHtml(p.name)}</b>\n\n` +
      `Mapping sekarang:\n<code>${escapeHtml(JSON.stringify(map))}</code>\n\n` +
      `Kirim JSON mapping baru (satu baris), contoh:\n` +
      `<code>{"array_path":"items","sender":"sender_id","number":"number","sms":"sms","range":"range_name","rate":"rate","timestamp":"received_at"}</code>`,
      keyboard([[["❌ Batal", "cancel"]]]));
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

    const key = data.slice(5);
    const tpl = PROVIDER_TEMPLATES[key];
    if (!tpl) return showMenu(env, chat, mid);

    if (tpl.map) {
      await setSession(env, uid, {
        step: "panel_apikey_new",
        name: s.name,
        url: s.url,
        provider_type: tpl.provider,
        json_map: tpl.map
      });
      return edit(env, chat, mid,
        `Provider: <b>${escapeHtml(tpl.label)}</b>\n🧩 Mapping otomatis terisi.\n\nKirim API Key panel:`,
        keyboard([[["❌ Batal", "cancel"]]]));
    }

    await setSession(env, uid, {
      step: "panel_jsonmap_new",
      name: s.name,
      url: s.url,
      provider_type: "custom_json"
    });
    return edit(env, chat, mid,
      "Kirim <b>JSON Mapping</b> satu baris:\n" +
      `<code>{"array_path":"items","sender":"sender","number":"number","sms":"sms","range":"range","rate":"rate","timestamp":"timestamp"}</code>`,
      keyboard([[["❌ Batal", "cancel"]]]));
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

  // ---- Broadcast ----
  if (data === "bc_start") {
    await setSession(env, uid, { step: "broadcast" });
    return edit(env, chat, mid,
      "📢 <b>Broadcast</b>\n\n" +
      "Kirim pesan untuk broadcast:\n" +
      "• Teks berformat (bold, italic, link, code)\n" +
      "• Foto + caption\n" +
      "• Dokumen + caption\n" +
      "• Video / GIF / Audio / Voice / Stiker\n" +
      "• Album (beberapa foto/dokumen sekaligus + caption)\n\n" +
      "Semua format diteruskan utuh via copyMessage / sendMediaGroup.",
      keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "bc_send") {
    const s = await getSession(env, uid);
    if (!s || s.step !== "bc_confirm") return showMenu(env, chat, mid);
    await setSession(env, uid, { step: "bc_sending" });

    const groups = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type='bc'").all();
    let sent = 0, failed = 0;

    if (s.is_album && Array.isArray(s.media)) {
      for (const g of groups.results) {
        const r = await api(env, "sendMediaGroup", { chat_id: g.chat_id, media: s.media });
        if (r.ok) sent++; else failed++;
      }
    } else {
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

  // ---- Auto BC 24 jam ----
  if (data === "abc_start") {
    const rows = await env.DB.prepare("SELECT id FROM auto_broadcast").all();
    const total = rows.results.length;

    return edit(env, chat, mid,
      `⏰ <b>Auto Broadcast 24 Jam</b>\n\nTotal tersimpan: <b>${total}</b>\n\nPilih aksi:`,
      keyboard([
        [["➕ Tambah Auto BC", "abc_add"]],
        [["📋 Daftar Auto BC", "abc_list"]],
        [["⬅️ Menu", "menu"]]
      ]));
  }

  if (data === "abc_add") {
    await setSession(env, uid, { step: "abc_message" });
    return edit(env, chat, mid,
      "⏰ <b>Tambah Auto Broadcast 24 Jam</b>\n\n" +
      "Kirim pesan yang akan dikirim otomatis ke semua grup BC tiap 24 jam.\n\n" +
      "Bisa teks/foto/video/dokumen/stiker/dll.",
      keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "abc_list") {
    const rows = await env.DB.prepare(
      "SELECT id,interval_hours,last_run,enabled FROM auto_broadcast ORDER BY id DESC"
    ).all();

    if (!rows.results.length) {
      return edit(env, chat, mid, "Belum ada Auto BC.",
        keyboard([
          [["➕ Tambah", "abc_add"]],
          [["⬅️ Kembali", "abc_start"]]
        ]));
    }

    const buttons = rows.results.map(r => [[
      `${r.enabled ? "🟢" : "🔴"} #${r.id} • ${r.interval_hours || 24}j • last: ${r.last_run || "-"}`,
      `abc_detail:${r.id}`
    ]]);
    buttons.push([["⬅️ Kembali", "abc_start"]]);

    return edit(env, chat, mid, "📋 <b>Daftar Auto BC</b>", keyboard(buttons));
  }

  if (data.startsWith("abc_detail:")) {
    const aid = Number(data.split(":")[1]);
    const r = await env.DB.prepare(
      "SELECT * FROM auto_broadcast WHERE id=?"
    ).bind(aid).first();
    if (!r) return showMenu(env, chat, mid);

    return edit(env, chat, mid,
      `<b>Auto BC #${r.id}</b>\n` +
      `Interval: ${r.interval_hours} jam\n` +
      `Last run: ${r.last_run || "-"}\n` +
      `Status: ${r.enabled ? "Aktif" : "Nonaktif"}`,
      keyboard([
        [["🔄 Toggle Aktif/Nonaktif", `abc_toggle:${aid}`]],
        [["🕒 Kirim Sekarang", `abc_run:${aid}`]],
        [["🗑 Hapus", `abc_delete:${aid}`]],
        [["⬅️ Kembali", "abc_list"]]
      ]));
  }

  if (data.startsWith("abc_toggle:")) {
    const aid = Number(data.split(":")[1]);
    await env.DB.prepare(
      "UPDATE auto_broadcast SET enabled=1-enabled WHERE id=?"
    ).bind(aid).run();
    return edit(env, chat, mid,
      "✅ Status diubah.",
      keyboard([[["⬅️ Kembali", "abc_list"]]]));
  }

  if (data.startsWith("abc_run:")) {
    const aid = Number(data.split(":")[1]);
    const r = await env.DB.prepare(
      "SELECT * FROM auto_broadcast WHERE id=?"
    ).bind(aid).first();
    if (!r) return edit(env, chat, mid, "Tidak ditemukan.", keyboard([[["⬅️ Kembali", "abc_list"]]]));

    const groups = await env.DB.prepare(
      "SELECT chat_id FROM groups WHERE group_type='bc'"
    ).all();

    let sent = 0, failed = 0;
    for (const g of groups.results) {
      const res = await api(env, "copyMessage", {
        chat_id: g.chat_id,
        from_chat_id: r.chat_id,
        message_id: r.message_id
      });
      if (res.ok) sent++; else failed++;
    }

    await env.DB.prepare(
      "UPDATE auto_broadcast SET last_run=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(aid).run();

    return edit(env, chat, mid,
      `🕒 <b>Force Run Auto BC #${aid}</b>\n\n✅ Berhasil: ${sent} grup\n❌ Gagal: ${failed} grup`,
      keyboard([[["⬅️ Kembali", "abc_list"]]]));
  }

  if (data.startsWith("abc_delete:")) {
    const aid = Number(data.split(":")[1]);
    await env.DB.prepare("DELETE FROM auto_broadcast WHERE id=?").bind(aid).run();
    return edit(env, chat, mid,
      "🗑 Auto BC dihapus.",
      keyboard([[["⬅️ Kembali", "abc_list"]]]));
  }

  if (data === "abc_save") {
    const s = await getSession(env, uid);
    if (!s || s.step !== "abc_confirm") return showMenu(env, chat, mid);
    await setSession(env, uid, { step: "abc_saving" });

    await env.DB.prepare(
      "INSERT INTO auto_broadcast(chat_id,message_id,interval_hours,enabled) VALUES(?,?,24,1)"
    ).bind(s.source_chat, s.source_message_id).run();

    await clearSession(env, uid);
    return edit(env, chat, mid,
      "✅ Auto Broadcast 24 jam disimpan.\nPesan akan dikirim ke semua grup BC tiap 24 jam.",
      keyboard([[["⬅️ Menu", "menu"]]]));
  }

  if (data === "abc_cancel") {
    await clearSession(env, uid);
    return showMenu(env, chat, mid);
  }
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

  // ---- ALBUM BROADCAST ----
  if (s.step === "broadcast" && m.media_group_id) {
    const key = `${chat}:${m.media_group_id}`;
    if (!albumBuffer.has(key)) albumBuffer.set(key, []);
    albumBuffer.get(key).push(m);

    setTimeout(() => {
      flushAlbum(key, env, uid, chat).catch(console.error);
    }, 2000);
    return;
  }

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
  if (s.step === "set_method_url") {
    const url = (m.text || "").trim();
    if (!/^https?:\/\//i.test(url)) return say(env, chat, "URL tidak valid.");
    await setSetting(env, "method_url", url);
    await clearSession(env, uid);
    return say(env, chat, "✅ Link METHOD disimpan.", mainMenu());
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
    return say(env, chat, "Pilih <b>Provider</b>:", keyboard([
      [["🟢 ThirdWave SMS (auto)", "prov:thirdwave"]],
      [["🧩 Custom: data.messages[]", "prov:custom_data_messages"]],
      [["🧩 Custom: result.list[]", "prov:custom_result_list"]],
      [["🧩 Custom: array root []", "prov:custom_root_array"]],
      [["✏️ Custom: isi manual", "prov:custom_json_manual"]],
      [["❌ Batal", "cancel"]]
    ]));
  }
  if (s.step === "panel_jsonmap_new") {
    const raw = (m.text || "").trim();
    let obj;
    try { obj = JSON.parse(raw); }
    catch { return say(env, chat, "JSON tidak valid. Coba lagi."); }

    const required = ["array_path", "sender", "number", "sms"];
    for (const k of required) {
      if (obj[k] === undefined) return say(env, chat, `Field "${k}" wajib ada.`);
    }

    await setSession(env, uid, {
      step: "panel_apikey_new",
      name: s.name,
      url: s.url,
      provider_type: "custom_json",
      json_map: obj
    });
    return say(env, chat, "✅ Mapping tersimpan. Sekarang kirim API Key panel:");
  }
  if (s.step === "panel_apikey_new") {
    const key = (m.text || "").trim();
    if (!key) return say(env, chat, "API Key tidak boleh kosong.");

    await env.DB.prepare(
      "INSERT INTO panels(name,url,auth_type,api_key,provider_type,json_map,enabled) VALUES(?,?,?,?,?,?,1)"
    ).bind(
      s.name,
      s.url,
      "query",
      key,
      s.provider_type,
      s.json_map ? JSON.stringify(s.json_map) : null
    ).run();

    await clearSession(env, uid);
    return say(env, chat,
      `✅ Panel <b>${escapeHtml(s.name)}</b> ditambahkan.\n` +
      `Provider: ${escapeHtml(s.provider_type)}\n` +
      `Mapping: ${s.json_map ? "✅ tersimpan" : "default"}`,
      mainMenu());
  }
  if (s.step === "jsonmap_input") {
    const raw = (m.text || "").trim();
    let obj;
    try { obj = JSON.parse(raw); }
    catch { return say(env, chat, "JSON tidak valid. Coba lagi."); }

    const required = ["array_path", "sender", "number", "sms"];
    for (const k of required) {
      if (obj[k] === undefined) return say(env, chat, `Field "${k}" wajib ada.`);
    }

    await env.DB.prepare("UPDATE panels SET json_map=? WHERE id=?")
      .bind(JSON.stringify(obj), s.panel_id).run();
    await clearSession(env, uid);
    return say(env, chat, "✅ JSON Mapping diperbarui.", mainMenu());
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

  // ---- BROADCAST ----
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

  // ---- AUTO BROADCAST 24 JAM ----
  if (s.step === "abc_message") {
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
          "[Pesan]");

    await setSession(env, uid, {
      step: "abc_confirm",
      source_chat: chat,
      source_message_id: m.message_id,
      preview_text: previewText
    });

    return say(env, chat,
      `⏰ <b>Preview Auto Broadcast 24 Jam</b>\n\n${escapeHtml(previewText.slice(0, 200))}\n\n` +
      `Pesan ini akan dikirim ke semua grup BC tiap 24 jam?`,
      keyboard([
        [["✅ Simpan", "abc_save"]],
        [["❌ Batal", "abc_cancel"]]
      ]));
  }
}

// ==================== TEST PANEL ====================
const BLOCKED_HOSTS = [
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "169.254.169.254",
  "metadata.google.internal"
];

const isSafeUrl = rawUrl => {
  let u;
  try { u = new URL(rawUrl); } catch { return false; }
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
    const res = await fetch(targetUrl, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(15000)
    });
    if (res.ok) {
      return { status: "ONLINE", code: res.status, info: `OK (${res.status})` };
    }
    return { status: "ERROR", code: res.status, info: `HTTP ${res.status}` };
  } catch (e) {
    return {
      status: "ERROR",
      code: "-",
      info: String(e).slice(0, 100)
    };
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}
