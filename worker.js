const TG = "https://api.telegram.org";
const albumBuffer = new Map();

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/") return new Response("EXE OTP PANEL aktif.");
    if (url.pathname === "/webhook" && req.method === "POST") {
      const secret = req.headers.get("X-Telegram-Bot-Api-Secret-Token");
      if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) return new Response("Unauthorized", { status: 401 });
      let update;
      try { update = await req.json(); } catch { return new Response("Bad Request", { status: 400 }); }
      try {
        if (update.callback_query) await callback(update.callback_query, env);
        else if (update.message) await message(update.message, env);
      } catch (e) { console.error(e); }
      return new Response("OK");
    }
    if (url.pathname === "/poll-now") { await pollAllPanels(env); return new Response("Polling executed."); }
    return new Response("Not found", { status: 404 });
  },

  async scheduled(e, env, ctx) {
    ctx.waitUntil((async () => {
      for (let i = 0; i < 24; i++) {
        try { await pollAllPanels(env); } catch (err) { console.error("poll loop error", err); }
        if (i < 23) await new Promise(r => setTimeout(r, 2500));
      }
      await autoBroadcastDaily(env);
    })());
  }
};

function isWhatsApp(sender, sms) {
  return /whatsapp|\bwa\b|wabusiness|wa business|whats app/.test(`${sender || ""} ${sms || ""}`.toLowerCase());
}

// ==================== EMOJI PREMIUM ====================
const EMOJI = {
  wa:     { id: "5334998226636390258", fallback: "🟢" },
  prefix: { id: "5336972142066047577", fallback: "⚙️" },
  otp:    { id: "5082628525303792441", fallback: "🔒" },
  lang:   { id: "5105268517691720533", fallback: "🌐" }
};

function ce(key) {
  const e = EMOJI[key];
  if (!e) return "";
  if (!e.id) return e.fallback;
  return `<tg-emoji emoji-id="${e.id}">${e.fallback}</tg-emoji>`;
}

// ==================== EMOJI ID NEGARA ====================
const COUNTRY_EMOJI_ID = {
  '1876':'5294505107465982830','1868':'5294362935458548705','1246':'5294526187165471742',
  '1242':'5294031587321600012','1268':'5294005972136647964','1473':'5222234560359577687',
  '1758':'5224541228380467535','1767':'5294485513825178032','1784':'5224660353593387686',
  '1809':'5294522197140857947','1869':'5222000927023577045','1':'5294244076533600593',
  '77':'5294227175837290463','76':'5294227175837290463','79':'5913274246867456342',
  '78':'5913274246867456342','75':'5913274246867456342','74':'5913274246867456342',
  '73':'5913274246867456342','7':'5913274246867456342','880':'5291824687096027834',
  '852':'5292166459118606932','886':'5294095745543069603','960':'5292004203844097218',
  '961':'5294193108156699621','962':'5291988613112814801','963':'5294013428199869487',
  '964':'5294325010897327367','965':'5292066437920218075','966':'5294163983983463099',
  '967':'5294058972033076492','968':'5291813666209946812','970':'5294289826525238172',
  '971':'5294314831824835370','972':'5294069056616289553','973':'5294108398516720753',
  '974':'5292166360334357676','977':'5294458756178924088','992':'5294120269806328883',
  '993':'5294098958178603764','994':'5294323533428579078','995':'5294349389131697267',
  '996':'5292091954320922577','998':'5294217645304864345','81':'5291799063321139445',
  '82':'5294408281723262763','84':'5294235963340379688','86':'5294068833277990704',
  '90':'5293993400767367408','91':'5291933173674957761','92':'5291825606219029010',
  '93':'5291937511591925566','94':'5292102670264328257','95':'5294254478944393569',
  '98':'5294220170745630736','60':'5291858351049696702','61':'5294444247779399477',
  '62':'5224405893960969756','63':'5291798075478661634','65':'5294451304410663668',
  '66':'5433629779767081651','20':'5293992082212409502','27':'5294325281480266304',
  '212':'5292108962391414885','213':'5294048127240655242','216':'5294484680601521871',
  '218':'5291858711826946840','234':'5294456308047563965','254':'5292111852904416801',
  '30':'5291948395039054764','31':'5291917797692042265','32':'5291774466043435275',
  '33':'5291817660529533837','34':'5294513087515216901','36':'5294229581018975260',
  '39':'5291826830284709120','40':'5294107724206856227','41':'5291791748991835084',
  '43':'5291975174160145850','44':'5293993521026453119','45':'5294531860817268837',
  '46':'5291737091238026321','47':'5291761718580502030','48':'5292190970496963836',
  '49':'5292013274815028523','351':'5294436555492973610','353':'5294471971793293647',
  '358':'5294049961191690629','380':'5294263837678131580','420':'5294242852467923382',
  '52':'5294535073452809778','55':'5291892229751723900','221':'5292087023698466689',
  '229':'5293984969746566866','233':'5294347396266873249','237':'5291997306126626950',
  '251':'5292245976143124155','252':'5294058817414255960','253':'5294127214768468283',
  '255':'5292146096678658977','256':'5294192317882716626','257':'5294051631933967760',
  '258':'5294086708931874940','260':'5294100109229838880','261':'5291991568050312348',
  '263':'5294422158762592930','264':'5292021761670404922','265':'5294241881805312589',
  '266':'5292040693886247604','267':'5294026179957772585','268':'5294312482477724867',
  '269':'5294351381996521508','241':'5294321325815389139','242':'5294035229453865597',
  '243':'5224398158724871677','244':'5294516785482062829','245':'5294409819321550432',
  '248':'5291891186074672309','249':'5294177148058228060','250':'5294191265615729158',
  '220':'5294399820637688352','222':'5294429743674840973','223':'5292086972158858331',
  '224':'5291892096607739008','225':'5293991322003200135','226':'5294153164960848949',
  '227':'5291809418487290691','228':'5294097669688415562','230':'5294127824653797277',
  '231':'5291793810576137439','232':'5294494314213167952','235':'5291780728105753403',
  '236':'5294210571493724819','238':'5292203503211535593','239':'5292183188016222701',
  '240':'5292170045416297012','355':'5294202819077756005','370':'5294343084119708700',
  '371':'5292236016113966127','372':'5291951143818123103','373':'5294158486425325375',
  '374':'5291978717508164018','375':'5294134426018536120','376':'5294215205763434181',
  '377':'5294378161117614233','378':'5292147350809106831','381':'5294458584380230360',
  '382':'5224463399278096980','383':'5433884162090088194','385':'5291999676948569127',
  '386':'5294279359689938006','387':'5224496092569155254','389':'5294023611567332075',
  '421':'5294538440707166931','423':'5292048742654957785','501':'5294171848068584842',
  '502':'5294336633078831209','503':'5294337307388695687','504':'5291901034434682297',
  '505':'5294240825243358100','506':'5292063805105263554','507':'5291959935616178405',
  '509':'5292045130587462814','51':'5292099427564018941','53':'5291963947115631526',
  '54':'5292208210495689627','56':'5294231037012888049','57':'5294010206974397371',
  '58':'5294476442854247878','64':'5294189019347833274','591':'5294201479047957700',
  '592':'5292062692708736193','593':'5292083733753517221','595':'5294525611639852679',
  '597':'5294396668131692138','598':'5291928449210932974','673':'5292098293692650297',
  '674':'5294463274484521342','675':'5291917995260533077','677':'5294283890880433237',
  '678':'5294448585696368047','679':'5433640560134994324','680':'5433852121634060293',
  '686':'5294538934628405146','691':'5291838156113470124','692':'5294180730060954484',
  '850':'5294193812531333564','855':'5294225191562400452','856':'5291981530711746037',
  '975':'5294121983498277263','976':'5294316532631883496','359':'5294308947719640437',
  '357':'5294062721539526918','354':'5294354358408859664','352':'5294423709245787718',
  '356':'5294532213004588353','291':'5291922054004625949','211':'5224618146949773268'
};

const COUNTRY_PREFIXES = Object.keys(COUNTRY_EMOJI_ID).sort((a, b) => b.length - a.length);

// ==================== DIAL → ISO (lengkap 200+ negara) ====================
const DIAL_TO_ISO = {
  "1":"US","7":"RU","20":"EG","27":"ZA","30":"GR","31":"NL","32":"BE","33":"FR","34":"ES",
  "36":"HU","39":"IT","40":"RO","41":"CH","43":"AT","44":"GB","45":"DK","46":"SE","47":"NO",
  "48":"PL","49":"DE","51":"PE","52":"MX","53":"CU","54":"AR","55":"BR","56":"CL","57":"CO",
  "58":"VE","60":"MY","61":"AU","62":"ID","63":"PH","64":"NZ","65":"SG","66":"TH","81":"JP",
  "82":"KR","84":"VN","86":"CN","90":"TR","91":"IN","92":"PK","93":"AF","94":"LK","95":"MM",
  "98":"IR","211":"SS","212":"MA","213":"DZ","216":"TN","218":"LY","220":"GM","221":"SN",
  "222":"MR","223":"ML","224":"GN","225":"CI","226":"BF","227":"NE","228":"TG","229":"BJ",
  "230":"MU","231":"LR","232":"SL","233":"GH","234":"NG","235":"TD","236":"CF","237":"CM",
  "238":"CV","239":"ST","240":"GQ","241":"GA","242":"CG","243":"CD","244":"AO","245":"GW",
  "248":"SC","249":"SD","250":"RW","251":"ET","252":"SO","253":"DJ","254":"KE","255":"TZ",
  "256":"UG","257":"BI","258":"MZ","260":"ZM","261":"MG","263":"ZW","264":"NA","265":"MW",
  "266":"LS","267":"BW","268":"SZ","269":"KM","291":"ER","351":"PT","352":"LU","353":"IE",
  "354":"IS","355":"AL","356":"MT","357":"CY","358":"FI","359":"BG","370":"LT","371":"LV",
  "372":"EE","373":"MD","374":"AM","375":"BY","376":"AD","377":"MC","378":"SM","380":"UA",
  "381":"RS","382":"ME","383":"XK","385":"HR","386":"SI","387":"BA","389":"MK","420":"CZ",
  "421":"SK","423":"LI","501":"BZ","502":"GT","503":"SV","504":"HN","505":"NI","506":"CR",
  "507":"PA","509":"HT","591":"BO","592":"GY","593":"EC","595":"PY","597":"SR","598":"UY",
  "670":"TL","673":"BN","674":"NR","675":"PG","676":"TO","677":"SB","678":"VU","679":"FJ",
  "680":"PW","685":"WS","686":"KI","688":"TV","691":"FM","692":"MH","850":"KP","852":"HK",
  "853":"MO","855":"KH","856":"LA","880":"BD","886":"TW","960":"MV","961":"LB","962":"JO",
  "963":"SY","964":"IQ","965":"KW","966":"SA","967":"YE","968":"OM","970":"PS","971":"AE",
  "972":"IL","973":"BH","974":"QA","977":"NP","992":"TJ","993":"TM","994":"AZ","995":"GE",
  "996":"KG","998":"UZ",
  "1242":"BS","1246":"BB","1268":"AG","1284":"VG","1340":"VI","1345":"KY","1441":"BM",
  "1473":"GD","1649":"TC","1658":"JM","1664":"MS","1670":"MP","1671":"GU","1684":"AS",
  "1721":"SX","1758":"LC","1767":"DM","1784":"VC","1787":"PR","1809":"DO","1829":"DO",
  "1849":"DO","1868":"TT","1869":"KN","1876":"JM","1939":"PR"
};

const PROVIDER_TEMPLATES = {
  thirdwave: { label: "ThirdWave SMS", provider: "thirdwave", map: { array_path: "items", sender: "sender_id", number: "number", sms: "sms", range: "range_name", rate: "rate", timestamp: "received_at" } },
  custom_data_messages: { label: "Custom: data.messages[]", provider: "custom_json", map: { array_path: "data.messages", sender: "from", number: "msisdn", sms: "text", range: "country", rate: "cost", timestamp: "time" } },
  custom_result_list: { label: "Custom: result.list[]", provider: "custom_json", map: { array_path: "result.list", sender: "app.name", number: "phone.number", sms: "content", range: "operator", rate: "price", timestamp: "created" } },
  custom_root_array: { label: "Custom: array root []", provider: "custom_json", map: { array_path: "", sender: "sender", number: "phone", sms: "message", range: "", rate: "", timestamp: "created_at" } },
  custom_json_manual: { label: "Custom: manual", provider: "custom_json", map: null }
};

function parseMap(p) {
  if (p.json_map) { try { return JSON.parse(p.json_map); } catch {} }
  return p.provider_type === "thirdwave" ? PROVIDER_TEMPLATES.thirdwave.map : null;
}
function getPath(o, p) { return !p ? undefined : p.split(".").reduce((a, k) => (a == null ? undefined : a[k]), o); }

async function getSetting(env, k, f = "") {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(k).first();
  return r?.value || f;
}
async function setSetting(env, k, v) {
  await env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(k, v).run();
}

async function pollAllPanels(env) {
  const panels = await env.DB.prepare("SELECT * FROM panels WHERE enabled=1").all();
  for (const p of panels.results) {
    try {
      if (p.provider_type === "thirdwave") await pollThirdWave(p, env);
      else if (p.provider_type === "custom_json") await pollCustomJson(p, env);
    } catch (e) { console.error(p.name, e); }
  }
}

async function pollThirdWave(panel, env) {
  if (!panel.api_key) return;
  const r = await fetch(`https://thirdwave.im/api/v1/traffic?api_key=${encodeURIComponent(panel.api_key)}&limit=20`);
  if (!r.ok) return;
  const j = await r.json();
  for (const item of (j.items || []).slice().reverse()) {
    const sender = item.sender_id || "SMS", sms = item.sms || "-";
    if (!isWhatsApp(sender, sms)) continue;
    const id = `tw_${item.received_at}_${item.number}_${sms.slice(0, 30)}`;
    if (await env.DB.prepare("SELECT 1 FROM seen_sms WHERE sms_id=?").bind(id).first()) continue;
    await env.DB.prepare("INSERT OR IGNORE INTO seen_sms(sms_id,panel_id) VALUES(?,?)").bind(id, panel.id).run();
    await forwardOtp({ number: item.number || "-", sms, range: item.range_name || "" }, env);
  }
}

async function pollCustomJson(panel, env) {
  let u = panel.url; const h = {};
  if (panel.auth_type === "query" && panel.api_key) { const x = new URL(u); x.searchParams.set("api_key", panel.api_key); u = x.toString(); }
  else if (panel.auth_type === "bearer" && panel.api_key) h.Authorization = `Bearer ${panel.api_key}`;
  else if (panel.auth_type === "key" && panel.api_key) h["X-API-Key"] = panel.api_key;
  const r = await fetch(u, { headers: h }); if (!r.ok) return;
  const j = await r.json();
  const map = parseMap(panel) || { array_path: "items", sender: "sender", number: "number", sms: "sms", range: "range", timestamp: "timestamp" };
  let items = getPath(j, map.array_path);
  if (!Array.isArray(items)) items = j.items || j.data || j.messages || j.result || (Array.isArray(j) ? j : []);
  if (!Array.isArray(items)) return;
  for (const item of items.slice().reverse()) {
    const sender = String(getPath(item, map.sender) ?? "SMS");
    const number = String(getPath(item, map.number) ?? "-");
    const sms = String(getPath(item, map.sms) ?? "-");
    const range = String(getPath(item, map.range) ?? "");
    const ts = String(getPath(item, map.timestamp) ?? "");
    if (!isWhatsApp(sender, sms)) continue;
    const id = `${panel.provider_type}_${ts}_${number}_${sms.slice(0, 30)}`;
    if (await env.DB.prepare("SELECT 1 FROM seen_sms WHERE sms_id=?").bind(id).first()) continue;
    await env.DB.prepare("INSERT OR IGNORE INTO seen_sms(sms_id,panel_id) VALUES(?,?)").bind(id, panel.id).run();
    await forwardOtp({ number, sms, range }, env);
  }
}

function flagEmoji(c) {
  if (!c || c.length !== 2 || c === "XX") return "🌐";
  return c.toUpperCase().replace(/./g, x => String.fromCodePoint(127397 + x.charCodeAt(0)));
}

const OPERATOR_MAP = [
  [/indo|telkom|indosat|xl|axis|tri|smartfren|by\.u/i, "ID"], [/malaysia|maxis|celcom|digi|umobile|unifi/i, "MY"],
  [/singapore|singtel|starhub|m1|gomo/i, "SG"], [/thailand|ais|dtac|true|truemove/i, "TH"],
  [/vietnam|viettel|vinaphone|mobifone|vietnamobile/i, "VN"], [/philippine|globe|smart|sun cellular|dito/i, "PH"],
  [/brunei|dst|progresif|imagine/i, "BN"], [/cambodia|metfone|cellcard|smart/i, "KH"], [/laos|unitel|beeline|etl/i, "LA"],
  [/myanmar|mpt|ooredoo|telenor|atom/i, "MM"], [/china|chinese|cmcc|cmnet|unicom|chinamobile/i, "CN"],
  [/hong kong|hkbn|csL|smarTone|china mobile hk/i, "HK"], [/taiwan|chunghwa|fareastone|taiwan mobile/i, "TW"],
  [/japan|ntt|docomo|softbank|au|rakuten/i, "JP"], [/korea|sk telecom|kt|lg u\+/i, "KR"],
  [/india|jio|airtel|vi |vodafone idea|bsnl/i, "IN"], [/pakistan|jazz|zong|telenor pk|ufone/i, "PK"],
  [/bangladesh|grameen|robi|banglalink|teletalk/i, "BD"], [/sri lanka|dialog|mobitel|hutch|airtel lk/i, "LK"],
  [/nepal|ntc|ncell|smart cell/i, "NP"], [/turkey|türkiye|turkcell|vodafone tr|türk telekom/i, "TR"],
  [/uae|emirates|etisalat|du /i, "AE"], [/saudi|stc|mobily|zain/i, "SA"], [/qatar|ooredoo qa|vodafone qa/i, "QA"],
  [/kuwait|zain kw|stc kw|ooredoo kw/i, "KW"], [/bahrain|batelco|stc bh|zain bh/i, "BH"], [/oman|omantel|ooredoo om/i, "OM"],
  [/jordan|zain jo|orange jo|umniah/i, "JO"], [/lebanon|touch|alfa|mtc/i, "LB"], [/iraq|zain iq|asiacell|korek/i, "IQ"],
  [/iran|mci|irancell|rightel/i, "IR"], [/israel|partner|cellcom|pelephone/i, "IL"], [/france|orange|sfr|bouygues|free mobile/i, "FR"],
  [/germany|telekom|vodafone de|o2|e-plus/i, "DE"], [/united kingdom|uk|ee|o2 uk|vodafone uk|three uk/i, "GB"],
  [/spain|movistar|vodafone es|orange es|yoigo/i, "ES"], [/italy|tim|vodafone it|windtre|iliad/i, "IT"],
  [/netherlands|kpn|vodafone nl|t-mobile nl|odido/i, "NL"], [/belgium|proximus|orange be|base/i, "BE"],
  [/switzerland|swisscom|salt|sunrise/i, "CH"], [/austria|a1|magenta|drei/i, "AT"], [/sweden|telia|tele2|telenor se|3 se/i, "SE"],
  [/norway|telenor no|telia no|ice/i, "NO"], [/denmark|t dc|telia dk|3 dk/i, "DK"], [/finland|elisa|telia fi|dna/i, "FI"],
  [/poland|orange pl|play|plus|t-mobile pl/i, "PL"], [/portugal|meo|nos|vodafone pt/i, "PT"], [/greece|cosmote|vodafone gr|wind/i, "GR"],
  [/romania|orange ro|vodafone ro|telekom ro|digi/i, "RO"], [/ukraine|kyivstar|vodafone ua|lifecell/i, "UA"],
  [/russia|mts|megafon|beeline|tele2 ru/i, "RU"], [/czech|o2 cz|t-mobile cz|vodafone cz/i, "CZ"],
  [/hungary|telekom hu|vodafone hu|telenor hu|digi/i, "HU"], [/united states|usa|verizon|at&t|t-mobile us|sprint|mint/i, "US"],
  [/canada|rogers|bell|telus|freedom|koodo/i, "CA"], [/mexico|telcel|movistar mx|at&t mx/i, "MX"], [/brazil|vivo|claro|tim br|oi/i, "BR"],
  [/argentina|claro ar|movistar ar|personal/i, "AR"], [/chile|entel|movistar cl|claro cl|wom/i, "CL"], [/colombia|claro co|movistar co|tigo/i, "CO"],
  [/peru|claro pe|movistar pe|entel pe|bitel/i, "PE"], [/venezuela|movistar ve|digitel|movilnet/i, "VE"], [/nigeria|mtn ng|glo|airtel ng|9mobile/i, "NG"],
  [/kenya|safaricom|airtel ke|telkom ke/i, "KE"], [/south africa|vodacom|mtn za|cell c|telkom/i, "ZA"], [/egypt|vodafone eg|orange eg|etisalat misr|we/i, "EG"],
  [/morocco|maroc telecom|inwi|orange ma/i, "MA"], [/algeria|mobilis|djezzy|ooredoo dz/i, "DZ"], [/ghana|mtn gh|vodafone gh|airteltigo/i, "GH"],
  [/ethiopia|ethio telecom|safaricom et/i, "ET"], [/tanzania|vodacom tz|airtel tz|tigo tz|halotel/i, "TZ"], [/australia|telstra|optus|vodafone au/i, "AU"],
  [/new zealand|vodafone nz|spark|2degrees/i, "NZ"], [/fiji|vodafone fj|digicel fj/i, "FJ"]
];

// ==================== DETEKSI NEGARA: PREFIX NOMOR DULU ====================
function detectCountry(range, number) {
  const p = String(number || "").replace(/\D/g, "");

  for (const prefix of COUNTRY_PREFIXES) {
    if (p.startsWith(prefix)) {
      const iso = DIAL_TO_ISO[prefix];
      if (iso) return iso;
    }
  }

  const r = (range || "").toLowerCase();
  for (const [re, c] of OPERATOR_MAP) if (re.test(r)) return c;

  return "XX";
}

function detectCountryAndEmoji(range, number) {
  const clean = String(number || "").replace(/\D/g, "");
  for (const prefix of COUNTRY_PREFIXES) {
    if (clean.startsWith(prefix)) {
      return { emojiId: COUNTRY_EMOJI_ID[prefix] || null };
    }
  }
  return { emojiId: null };
}

// ==================== EKSTRAKSI OTP SEMUA BAHASA ====================
function extractOtp(raw) {
  const clean = String(raw || "").replace(/<[^>]+>/g, "").trim();

  let m = clean.match(/(?:codul|cod|code|kode|verification|vérification|pin|passcode|código|codice|kód|bestätigungscode|رمز|كود|код|验证码|驗證碼|รหัส|mã xác minh|doğrulama)\D{0,12}(\d{3,8}(?:[-\s]\d{2,4})?)/i);
  if (m) return m[1].replace(/[-\s]/g, "");

  m = clean.match(/<#>\s*([A-Z0-9]{1,3}[-\s]?\d{3,8})/i);
  if (m) return m[1].replace(/\s/g, "");

  m = clean.match(/\[[^\]]+\]\s*(\d{3,8}(?:[-\s]\d{2,4})?)/i);
  if (m) return m[1].replace(/[-\s]/g, "");

  const n = clean.match(/\b\d{3,4}[-\s]\d{2,4}\b|\b\d{4,8}\b/g);
  if (n && n.length) return n[n.length - 1].replace(/[-\s]/g, "");

  m = clean.match(/\b([A-Z0-9]{5,8})\b/);
  return m ? m[1] : clean.slice(0, 15);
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
  const flag = flagEmoji(country);
  const { emojiId: flagEmojiId } = detectCountryAndEmoji(range, number);

  const flagHtml = flagEmojiId
    ? `<tg-emoji emoji-id="${flagEmojiId}">${flag}</tg-emoji>`
    : flag;

  const methodUrl = await getSetting(env, "method_url", "https://t.me/your_method");
  const cleanNumber = number.replace(/\D/g, "");
  const numberBase = await getSetting(env, "number_url", "https://wa.me/");
  const numberUrl = `${numberBase}${cleanNumber}`;

  const text =
    `<b>${flagHtml} ${ce("wa")} ${escapeHtml(number)} #${country}</b>\n` +
    `${ce("prefix")} <b>Prefix:</b> ${escapeHtml(prefix)}`;

  const markup = {
    inline_keyboard: [
      [{ text: `🔒 ${otpCode}`, copy_text: { text: otpCode } }],
      [
        { text: "📞 Number", url: numberUrl },
        { text: "⚙️ METHOD", url: methodUrl }
      ]
    ]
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

async function flushAlbum(key, env, uid, adminChat) {
  const items = albumBuffer.get(key); albumBuffer.delete(key);
  if (!items?.length) return;
  const s = await getSession(env, uid);
  if (!s || s.step !== "broadcast") return;
  let caption = ""; for (const it of items) if (it.caption) { caption = it.caption; break; }
  const media = items.map((it, i) => {
    let type = "photo", fileId = it.photo?.[it.photo.length - 1]?.file_id;
    if (it.document) { type = "document"; fileId = it.document.file_id; }
    else if (it.video) { type = "video"; fileId = it.video.file_id; }
    else if (it.audio) { type = "audio"; fileId = it.audio.file_id; }
    const o = { type, media: fileId };
    if (i === 0 && caption) { o.caption = caption; o.parse_mode = "HTML"; }
    return o;
  });
  await setSession(env, uid, { step: "bc_confirm", is_album: true, media, caption, preview_text: `[Album ${items.length}]` });
  return say(env, adminChat, `📢 <b>Preview Broadcast Album</b>\n\n${escapeHtml(caption.slice(0, 200) || "[Tanpa caption]")}\n\n📦 Total media: ${items.length}\n\nKirim?`,
    keyboard([[["✅ Kirim", "bc_send"]], [["❌ Batal", "bc_cancel"]]]));
}

async function autoBroadcastDaily(env) {
  const rules = await env.DB.prepare("SELECT * FROM auto_broadcast WHERE enabled=1").all();
  if (!rules.results.length) return;
  const now = Date.now();
  for (const r of rules.results) {
    const last = r.last_run ? new Date(r.last_run).getTime() : 0;
    if (now - last < (r.interval_hours || 24) * 3600000) continue;
    const groups = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type='bc'").all();
    for (const g of groups.results) {
      await api(env, "copyMessage", { chat_id: g.chat_id, from_chat_id: r.chat_id, message_id: r.message_id });
    }
    await env.DB.prepare("UPDATE auto_broadcast SET last_run=CURRENT_TIMESTAMP WHERE id=?").bind(r.id).run();
  }
}

const api = async (env, method, data = {}) => {
  try {
    const r = await fetch(`${TG}/bot${env.BOT_TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    if (!(r.headers.get("content-type") || "").includes("application/json")) return { ok: false };
    return await r.json();
  } catch { return { ok: false }; }
};

const adminSet = env => new Set((env.ADMIN_IDS || "").split(",").map(x => x.trim()).filter(Boolean));
const isAdmin = (id, env) => adminSet(env).has(String(id));
const keyboard = rows => ({ inline_keyboard: rows.map(r => r.map(([t, d]) => ({ text: t, callback_data: d }))) });
const say = (env, chat, text, markup) => api(env, "sendMessage", { chat_id: chat, text, parse_mode: "HTML", reply_markup: markup });
const edit = (env, chat, mid, text, markup) => api(env, "editMessageText", { chat_id: chat, message_id: mid, text, parse_mode: "HTML", reply_markup: markup });

const getSession = async (env, id) => {
  const r = await env.DB.prepare("SELECT data FROM bot_sessions WHERE user_id=?").bind(String(id)).first();
  if (!r) return null; try { return JSON.parse(r.data); } catch { return null; }
};
const setSession = async (env, id, data) => {
  await env.DB.prepare("INSERT INTO bot_sessions(user_id,data,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data,updated_at=CURRENT_TIMESTAMP").bind(String(id), JSON.stringify(data)).run();
};
const clearSession = async (env, id) => env.DB.prepare("DELETE FROM bot_sessions WHERE user_id=?").bind(String(id)).run();

function mainMenu() {
  return {
    keyboard: [
      [{ text: "➕ Add Panel" }, { text: "📋 Daftar Panel" }],
      [{ text: "🧪 Test API" }, { text: "📊 Statistik" }],
      [{ text: "➕ Add Grup OTP" }, { text: "📋 Daftar Grup OTP" }],
      [{ text: "➕ Add Grup BC" }, { text: "📋 Daftar Grup BC" }],
      [{ text: "📢 Broadcast" }, { text: "⏰ Auto BC 24j" }],
      [{ text: "🧪 Tes Forward" }, { text: "⚙️ Seting Link" }]
    ],
    resize_keyboard: true,
    one_time_keyboard: false,
    is_persistent: true
  };
}

const MENU_MAP = {
  "➕ Add Panel": "p_add",
  "📋 Daftar Panel": "p_list",
  "🧪 Test API": "p_test",
  "📊 Statistik": "stats",
  "➕ Add Grup OTP": "g_otp",
  "📋 Daftar Grup OTP": "gl_otp",
  "➕ Add Grup BC": "g_bc",
  "📋 Daftar Grup BC": "gl_bc",
  "📢 Broadcast": "bc_start",
  "⏰ Auto BC 24j": "abc_start",
  "🧪 Tes Forward": "test_fwd",
  "⚙️ Seting Link": "set_links"
};

const showMenu = (env, chat, mid = null) => {
  const text = "⚙️ <b>EXE OTP PANEL</b>\n<i>Filter: WhatsApp Only 🟢</i>\n\nPilih menu di bawah:";
  return say(env, chat, text, mainMenu());
};

async function buildStartStats(env) {
  const total = await env.DB.prepare("SELECT COUNT(*) n FROM seen_sms").first();
  const panels = await env.DB.prepare("SELECT COUNT(*) n FROM panels WHERE enabled=1").first();
  const groupsOtp = await env.DB.prepare("SELECT COUNT(*) n FROM groups WHERE group_type='otp'").first();
  const groupsBc = await env.DB.prepare("SELECT COUNT(*) n FROM groups WHERE group_type='bc'").first();

  const recent = await env.DB.prepare("SELECT sms_id FROM seen_sms ORDER BY created_at DESC LIMIT 200").all();

  const countryCount = {};
  for (const row of recent.results) {
    const m = row.sms_id.match(/_(\d{6,})_/);
    if (!m) continue;
    const c = detectCountry("", m[1]);
    countryCount[c] = (countryCount[c] || 0) + 1;
  }
  const topCountries = Object.entries(countryCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topText = topCountries.length
    ? topCountries.map(([c, n], i) => `${i + 1}. ${flagEmoji(c)} #${c} — ${n} OTP`).join("\n")
    : "Belum ada data.";

  return (
    `📊 <b>EXE OTP PANEL — Statistik</b>\n\n` +
    `🧾 Total OTP terkirim: <b>${total.n}</b>\n` +
    `📡 Panel aktif: <b>${panels.n}</b>\n` +
    `👥 Grup OTP: <b>${groupsOtp.n}</b> | Grup BC: <b>${groupsBc.n}</b>\n\n` +
    `🌍 <b>Top Negara:</b>\n${topText}`
  );
}

async function callback(q, env) {
  const uid = q.from.id, chat = q.message.chat.id, mid = q.message.message_id, data = q.data;
  await api(env, "answerCallbackQuery", { callback_query_id: q.id });
  if (!isAdmin(uid, env)) return;
  if (data === "menu" || data === "cancel") { await clearSession(env, uid); return showMenu(env, chat); }

  if (data === "test_fwd") {
    const groups = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type='otp'").all();
    if (!groups.results.length) return say(env, chat, "❌ Belum ada Grup OTP.", mainMenu());
    const methodUrl = await getSetting(env, "method_url", "https://t.me/your_method");
    const numberBase = await getSetting(env, "number_url", "https://wa.me/");
    const flagHtml = `<tg-emoji emoji-id="5224405893960969756">🇮🇩</tg-emoji>`;
    const text = `<b>${flagHtml} ${ce("wa")} 6281234567890 #ID</b>\n${ce("prefix")} <b>Prefix:</b> 628123`;
    const markup = {
      inline_keyboard: [
        [{ text: `🔒 99072`, copy_text: { text: "99072" } }],
        [{ text: "📞 Number", url: `${numberBase}6281234567890` }, { text: "⚙️ METHOD", url: methodUrl }]
      ]
    };
    let sent = 0, failed = 0;
    for (const g of groups.results) {
      const r = await api(env, "sendMessage", { chat_id: g.chat_id, text, parse_mode: "HTML", reply_markup: markup });
      if (r.ok) sent++; else failed++;
    }
    return say(env, chat, `🧪 <b>Tes Forward Selesai</b>\n\n✅ Berhasil: ${sent}\n❌ Gagal: ${failed}`, mainMenu());
  }

  if (data === "set_links") {
    const m = await getSetting(env, "method_url", "-");
    const n = await getSetting(env, "number_url", "https://wa.me/");
    return say(env, chat,
      `⚙️ <b>Seting Link</b>\n\n⚙️ METHOD: <code>${escapeHtml(m)}</code>\n📞 NUMBER: <code>${escapeHtml(n)}</code>`,
      keyboard([
        [["✏️ Ubah METHOD", "set_method_url"]],
        [["✏️ Ubah NUMBER", "set_number_url"]],
        [["⬅️ Menu", "menu"]]
      ]));
  }
  if (data === "set_method_url") { await setSession(env, uid, { step: "set_method_url" }); return say(env, chat, "Kirim URL METHOD:", keyboard([[["❌ Batal", "cancel"]]])); }
  if (data === "set_number_url") { await setSession(env, uid, { step: "set_number_url" }); return say(env, chat, "Kirim base URL NUMBER:", keyboard([[["❌ Batal", "cancel"]]])); }

  if (data === "p_add") { await setSession(env, uid, { step: "panel_name" }); return say(env, chat, "Kirim nama panel:", keyboard([[["❌ Batal", "cancel"]]])); }

  if (data === "p_list" || data === "p_test") {
    const rows = await env.DB.prepare("SELECT id,name,enabled,provider_type FROM panels ORDER BY id DESC").all();
    if (!rows.results.length) return say(env, chat, "Belum ada panel.", mainMenu());
    const buttons = rows.results.map(p => [[`${p.enabled ? "🟢" : "🔴"} ${p.name} (${p.provider_type})`, data === "p_test" ? `test:${p.id}` : `detail:${p.id}`]]);
    buttons.push([["⬅️ Menu", "menu"]]);
    return say(env, chat, data === "p_test" ? "Pilih panel untuk tes:" : "Daftar panel:", keyboard(buttons));
  }

  if (data.startsWith("detail:")) {
    const pid = Number(data.split(":")[1]);
    const p = await env.DB.prepare("SELECT * FROM panels WHERE id=?").bind(pid).first();
    if (!p) return showMenu(env, chat);
    const map = parseMap(p);
    return say(env, chat,
      `<b>${escapeHtml(p.name)}</b>\nProvider: ${escapeHtml(p.provider_type)}\nURL: ${escapeHtml(p.url)}\nAPI Key: ${p.api_key ? "✅ ada" : "❌ kosong"}\nStatus: ${p.enabled ? "Aktif" : "Nonaktif"}\n🧩 Mapping: <code>${escapeHtml(JSON.stringify(map || {}))}</code>`,
      keyboard([[[p.enabled ? "Nonaktifkan" : "Aktifkan", `toggle:${pid}`]], [["🧩 JSON Mapping", `jsonmap:${pid}`]], [["🧪 Test", `test:${pid}`]], [["🗑 Hapus", `delete:${pid}`]], [["⬅️ Kembali", "p_list"]]]));
  }

  if (data.startsWith("jsonmap:")) {
    const pid = Number(data.split(":")[1]);
    await setSession(env, uid, { step: "jsonmap_input", panel_id: pid });
    return say(env, chat, `🧩 Kirim JSON mapping baru:\n<code>{"array_path":"items","sender":"sender_id","number":"number","sms":"sms","range":"range_name","rate":"rate","timestamp":"received_at"}</code>`, keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data.startsWith("test:")) {
    const pid = Number(data.split(":")[1]);
    const p = await env.DB.prepare("SELECT * FROM panels WHERE id=?").bind(pid).first();
    if (!p) return say(env, chat, "Panel tidak ditemukan.");
    const res = await testPanel(p, env);
    await env.DB.prepare("INSERT INTO panel_checks(panel_id,status) VALUES(?,?)").bind(pid, res.status).run();
    return say(env, chat, `🧪 <b>${escapeHtml(p.name)}</b>\nStatus: <b>${res.status}</b>\nHTTP: ${res.code}\n${escapeHtml(res.info)}`,
      keyboard([[["🔁 Test Lagi", `test:${pid}`]], [["⬅️ Menu", "menu"]]]));
  }

  if (data.startsWith("toggle:")) { const pid = Number(data.split(":")[1]); await env.DB.prepare("UPDATE panels SET enabled=1-enabled WHERE id=?").bind(pid).run(); return showMenu(env, chat); }
  if (data.startsWith("delete:")) {
    const pid = Number(data.split(":")[1]);
    await env.DB.prepare("DELETE FROM panel_checks WHERE panel_id=?").bind(pid).run();
    await env.DB.prepare("DELETE FROM panels WHERE id=?").bind(pid).run();
    return showMenu(env, chat);
  }

  if (data.startsWith("prov:")) {
    const s = await getSession(env, uid);
    if (!s || s.step !== "panel_provider") return showMenu(env, chat);
    const tpl = PROVIDER_TEMPLATES[data.slice(5)];
    if (!tpl) return showMenu(env, chat);
    if (tpl.map) {
      await setSession(env, uid, { step: "panel_apikey_new", name: s.name, url: s.url, provider_type: tpl.provider, json_map: tpl.map });
      return say(env, chat, `Provider: <b>${escapeHtml(tpl.label)}</b>\n🧩 Mapping otomatis terisi.\n\nKirim API Key:`, keyboard([[["❌ Batal", "cancel"]]]));
    }
    await setSession(env, uid, { step: "panel_jsonmap_new", name: s.name, url: s.url, provider_type: "custom_json" });
    return say(env, chat, "Kirim <b>JSON Mapping</b>:", keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "g_otp" || data === "g_bc") {
    await setSession(env, uid, { step: "group_id", group_type: data === "g_otp" ? "otp" : "bc" });
    return say(env, chat, "Kirim ID grup Telegram:", keyboard([[["❌ Batal", "cancel"]]]));
  }
  if (data === "gl_otp" || data === "gl_bc") {
    const type = data === "gl_otp" ? "otp" : "bc";
    const rows = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type=? ORDER BY id DESC").bind(type).all();
    const list = rows.results.map((x, i) => `${i + 1}. <code>${escapeHtml(x.chat_id)}</code>`).join("\n");
    return say(env, chat, `<b>Grup ${type.toUpperCase()}</b>\n\n${list || "Belum ada."}`, mainMenu());
  }

  if (data === "stats") {
    const text = await buildStartStats(env);
    return say(env, chat, text, mainMenu());
  }

  if (data === "bc_start") {
    await setSession(env, uid, { step: "broadcast" });
    return say(env, chat, "📢 Kirim teks/foto/dokumen/album untuk broadcast:", keyboard([[["❌ Batal", "cancel"]]]));
  }

  if (data === "bc_send") {
    const s = await getSession(env, uid);
    if (!s || s.step !== "bc_confirm") return showMenu(env, chat);
    await setSession(env, uid, { step: "bc_sending" });
    const groups = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type='bc'").all();
    let sent = 0, failed = 0;
    for (const g of groups.results) {
      const r = s.is_album
        ? await api(env, "sendMediaGroup", { chat_id: g.chat_id, media: s.media })
        : await api(env, "copyMessage", { chat_id: g.chat_id, from_chat_id: s.source_chat, message_id: s.source_message_id });
      if (r.ok) sent++; else failed++;
    }
    await clearSession(env, uid);
    return say(env, chat, `📢 <b>Broadcast selesai</b>\n\n✅ Berhasil: ${sent}\n❌ Gagal: ${failed}`, mainMenu());
  }

  if (data === "bc_cancel") { await clearSession(env, uid); return showMenu(env, chat); }

  if (data === "abc_start") {
    const rows = await env.DB.prepare("SELECT id FROM auto_broadcast").all();
    return say(env, chat, `⏰ <b>Auto Broadcast 24 Jam</b>\n\nTotal: <b>${rows.results.length}</b>`,
      keyboard([[["➕ Tambah Auto BC", "abc_add"]], [["📋 Daftar Auto BC", "abc_list"]], [["⬅️ Menu", "menu"]]]));
  }
  if (data === "abc_add") {
    await setSession(env, uid, { step: "abc_message" });
    return say(env, chat, "⏰ Kirim pesan yang akan di-auto-broadcast tiap 24 jam:", keyboard([[["❌ Batal", "cancel"]]]));
  }
  if (data === "abc_list") {
    const rows = await env.DB.prepare("SELECT id,interval_hours,last_run,enabled FROM auto_broadcast ORDER BY id DESC").all();
    if (!rows.results.length) return say(env, chat, "Belum ada Auto BC.", keyboard([[["➕ Tambah", "abc_add"]], [["⬅️ Kembali", "abc_start"]]]));
    const buttons = rows.results.map(r => [[`${r.enabled ? "🟢" : "🔴"} #${r.id} • ${r.interval_hours || 24}j • ${r.last_run || "-"}`, `abc_detail:${r.id}`]]);
    buttons.push([["⬅️ Kembali", "abc_start"]]);
    return say(env, chat, "📋 <b>Daftar Auto BC</b>", keyboard(buttons));
  }
  if (data.startsWith("abc_detail:")) {
    const aid = Number(data.split(":")[1]);
    const r = await env.DB.prepare("SELECT * FROM auto_broadcast WHERE id=?").bind(aid).first();
    if (!r) return showMenu(env, chat);
    return say(env, chat, `<b>Auto BC #${r.id}</b>\nInterval: ${r.interval_hours}j\nLast run: ${r.last_run || "-"}\nStatus: ${r.enabled ? "Aktif" : "Nonaktif"}`,
      keyboard([[["🔄 Toggle", `abc_toggle:${aid}`]], [["🕒 Kirim Sekarang", `abc_run:${aid}`]], [["🗑 Hapus", `abc_delete:${aid}`]], [["⬅️ Kembali", "abc_list"]]]));
  }
  if (data.startsWith("abc_toggle:")) { await env.DB.prepare("UPDATE auto_broadcast SET enabled=1-enabled WHERE id=?").bind(Number(data.split(":")[1])).run(); return say(env, chat, "✅ Status diubah.", keyboard([[["⬅️ Kembali", "abc_list"]]])); }
  if (data.startsWith("abc_run:")) {
    const aid = Number(data.split(":")[1]);
    const r = await env.DB.prepare("SELECT * FROM auto_broadcast WHERE id=?").bind(aid).first();
    if (!r) return say(env, chat, "Tidak ditemukan.", keyboard([[["⬅️ Kembali", "abc_list"]]]));
    const groups = await env.DB.prepare("SELECT chat_id FROM groups WHERE group_type='bc'").all();
    let sent = 0;
    for (const g of groups.results) {
      const res = await api(env, "copyMessage", { chat_id: g.chat_id, from_chat_id: r.chat_id, message_id: r.message_id });
      if (res.ok) sent++;
    }
    await env.DB.prepare("UPDATE auto_broadcast SET last_run=CURRENT_TIMESTAMP WHERE id=?").bind(aid).run();
    return say(env, chat, `🕒 Force Run #${aid}\n✅ Terkirim: ${sent}`, keyboard([[["⬅️ Kembali", "abc_list"]]]));
  }
  if (data.startsWith("abc_delete:")) { await env.DB.prepare("DELETE FROM auto_broadcast WHERE id=?").bind(Number(data.split(":")[1])).run(); return say(env, chat, "🗑 Dihapus.", keyboard([[["⬅️ Kembali", "abc_list"]]])); }
  if (data === "abc_save") {
    const s = await getSession(env, uid);
    if (!s || s.step !== "abc_confirm") return showMenu(env, chat);
    await env.DB.prepare("INSERT INTO auto_broadcast(chat_id,message_id,interval_hours,enabled) VALUES(?,?,24,1)").bind(s.source_chat, s.source_message_id).run();
    await clearSession(env, uid);
    return say(env, chat, "✅ Auto BC 24 jam disimpan.", mainMenu());
  }
  if (data === "abc_cancel") { await clearSession(env, uid); return showMenu(env, chat); }
}

async function message(m, env) {
  const uid = m.from.id, chat = m.chat.id;

  if (m.text === "/start") {
    if (!isAdmin(uid, env)) return say(env, chat, "Akses ditolak.");
    await clearSession(env, uid);
    const text = await buildStartStats(env);
    return say(env, chat, text, mainMenu());
  }

  if (!isAdmin(uid, env) || m.chat.type !== "private") return;

  if (m.text === "/cancel") { await clearSession(env, uid); return say(env, chat, "Dibatalkan.", mainMenu()); }

  const menuCb = MENU_MAP[m.text];
  if (menuCb) {
    await clearSession(env, uid);
    return callback({ id: "0", from: m.from, message: m, data: menuCb }, env);
  }

  const s = await getSession(env, uid); if (!s) return;

  if (s.step === "broadcast" && m.media_group_id) {
    const key = `${chat}:${m.media_group_id}`;
    if (!albumBuffer.has(key)) albumBuffer.set(key, []);
    albumBuffer.get(key).push(m);
    setTimeout(() => { flushAlbum(key, env, uid, chat).catch(console.error); }, 2000);
    return;
  }

  if (s.step === "set_method_url") { const u = (m.text || "").trim(); if (!/^https?:\/\//i.test(u)) return say(env, chat, "URL tidak valid."); await setSetting(env, "method_url", u); await clearSession(env, uid); return say(env, chat, "✅ Disimpan.", mainMenu()); }
  if (s.step === "set_number_url") { const u = (m.text || "").trim(); if (!/^https?:\/\//i.test(u)) return say(env, chat, "URL tidak valid."); await setSetting(env, "number_url", u); await clearSession(env, uid); return say(env, chat, "✅ Disimpan.", mainMenu()); }

  if (s.step === "panel_name") { const n = (m.text || "").trim(); if (!n || n.length > 80) return say(env, chat, "Nama tidak valid."); await setSession(env, uid, { step: "panel_url", name: n }); return say(env, chat, "Kirim URL API panel (HTTPS)."); }
  if (s.step === "panel_url") {
    const u = (m.text || "").trim();
    if (!isSafeUrl(u)) return say(env, chat, "URL tidak valid. Harus HTTPS & bukan IP privat.");
    await setSession(env, uid, { step: "panel_provider", name: s.name, url: u });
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
    let o; try { o = JSON.parse((m.text || "").trim()); } catch { return say(env, chat, "JSON tidak valid."); }
    for (const k of ["array_path", "sender", "number", "sms"]) if (o[k] === undefined) return say(env, chat, `Field "${k}" wajib ada.`);
    await setSession(env, uid, { step: "panel_apikey_new", name: s.name, url: s.url, provider_type: "custom_json", json_map: o });
    return say(env, chat, "✅ Mapping tersimpan. Kirim API Key:");
  }
  if (s.step === "panel_apikey_new") {
    const key = (m.text || "").trim(); if (!key) return say(env, chat, "API Key kosong.");
    await env.DB.prepare("INSERT INTO panels(name,url,auth_type,api_key,provider_type,json_map,enabled) VALUES(?,?,?,?,?,?,1)")
      .bind(s.name, s.url, "query", key, s.provider_type, s.json_map ? JSON.stringify(s.json_map) : null).run();
    await clearSession(env, uid);
    return say(env, chat, `✅ Panel <b>${escapeHtml(s.name)}</b> ditambahkan.`, mainMenu());
  }
  if (s.step === "jsonmap_input") {
    let o; try { o = JSON.parse((m.text || "").trim()); } catch { return say(env, chat, "JSON tidak valid."); }
    for (const k of ["array_path", "sender", "number", "sms"]) if (o[k] === undefined) return say(env, chat, `Field "${k}" wajib ada.`);
    await env.DB.prepare("UPDATE panels SET json_map=? WHERE id=?").bind(JSON.stringify(o), s.panel_id).run();
    await clearSession(env, uid);
    return say(env, chat, "✅ Mapping diperbarui.", mainMenu());
  }

  if (s.step === "group_id") {
    const gid = (m.text || "").trim(); if (!/^-?\d+$/.test(gid)) return say(env, chat, "ID grup harus angka.");
    try { await env.DB.prepare("INSERT INTO groups(chat_id,group_type) VALUES(?,?)").bind(gid, s.group_type).run(); await clearSession(env, uid); return say(env, chat, "Grup disimpan.", mainMenu()); }
    catch { return say(env, chat, "Grup gagal disimpan / sudah ada."); }
  }

  if (s.step === "broadcast") {
    const preview = m.text || m.caption || (m.photo ? "[🖼 Foto]" : m.video ? "[🎬 Video]" : m.document ? `[📎 ${m.document.file_name || "file"}]` : m.audio ? "[🎵 Audio]" : m.voice ? "[🎙 Voice]" : m.sticker ? "[🧩 Stiker]" : m.animation ? "[🎞 GIF]" : "[Pesan]");
    await setSession(env, uid, { step: "bc_confirm", source_chat: chat, source_message_id: m.message_id, preview_text: preview });
    return say(env, chat, `📢 <b>Preview Broadcast</b>\n\n${escapeHtml(preview.slice(0, 200))}\n\nKirim?`, keyboard([[["✅ Kirim", "bc_send"]], [["❌ Batal", "bc_cancel"]]]));
  }

  if (s.step === "abc_message") {
    const preview = m.text || m.caption || (m.photo ? "[🖼 Foto]" : m.video ? "[🎬 Video]" : m.document ? `[📎 ${m.document.file_name || "file"}]` : "[Pesan]");
    await setSession(env, uid, { step: "abc_confirm", source_chat: chat, source_message_id: m.message_id, preview_text: preview });
    return say(env, chat, `⏰ <b>Preview Auto BC 24 Jam</b>\n\n${escapeHtml(preview.slice(0, 200))}\n\nSimpan?`, keyboard([[["✅ Simpan", "abc_save"]], [["❌ Batal", "abc_cancel"]]]));
  }
}

const BLOCKED_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0", "169.254.169.254", "metadata.google.internal"];
const isSafeUrl = raw => {
  let u; try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "https:") return false;
  const h = u.hostname.toLowerCase();
  if (BLOCKED_HOSTS.includes(h)) return false;
  if (/^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return false;
  return true;
};

async function testPanel(panel, env) {
  let url = panel.url; const headers = {};
  if (panel.auth_type === "query" && panel.api_key) { const u = new URL(panel.url); u.searchParams.set("api_key", panel.api_key); url = u.toString(); }
  else if (panel.auth_type === "bearer" && panel.api_key) headers.Authorization = `Bearer ${panel.api_key}`;
  else if (panel.auth_type === "key" && panel.api_key) headers["X-API-Key"] = panel.api_key;
  try {
    const r = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(15000) });
    return r.ok ? { status: "ONLINE", code: r.status, info: `OK (${r.status})` } : { status: "ERROR", code: r.status, info: `HTTP ${r.status}` };
  } catch (e) { return { status: "ERROR", code: "-", info: String(e).slice(0, 100) }; }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
