/* The Sporting Almanac — Form Guide
   Loads results from the form guide database on Cloudflare and fills each page.
   Pages: form-guide.html, meeting.html, race.html, horse.html, comparison.html, blackbook.html */
(function () {
  "use strict";
  const API = window.FG_API || "https://formguide.thesportingalmanac.workers.dev";
  const SPELL_DAYS = 84;                        // 12 weeks between runs = a spell (first-up next time)

  // ------------------------------------------------------------ small helpers
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const mgn = (v) => String(v ?? "").trim().replace(/\s*L$/i, "");   // "21L" from a source that writes the L itself
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const qs = (k) => new URLSearchParams(location.search).get(k) || "";
  const DAY = 86400000;
  const toDate = (iso) => new Date(iso + "T12:00:00");
  const days = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);
  const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne" }).format(new Date());
  const fmtDate = (iso, long) => !iso ? "" : toDate(iso).toLocaleDateString("en-AU",
    long ? { weekday: "long", day: "numeric", month: "long", year: "numeric" } : { day: "2-digit", month: "short", year: "2-digit" });
  const num = (v) => { const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")); return isNaN(n) ? null : n; };
  const money = (v) => { const n = num(v); return n ? "$" + Math.round(n).toLocaleString("en-AU") : "—"; };
  const dash = (v) => (v === null || v === undefined || v === "" ? "—" : v);

  // some names arrive with HTML codes in them ("&amp;", "&#8217;"): turn them back into characters
  // text garbled by a wrong character set somewhere upstream: "Moï¿½t" (letter lost) and "MoÃ«t" (letter recoverable)
  const LOST = "(?:ï¿½|\uFFFD|�)";
  const KNOWN = [["Mo", "t", "Moët"], ["Ros", "", "Rosé"], ["Caf", "", "Café"], ["Ch", "teau", "Château"], ["P", "tillant", "Pétillant"],
    ["Cr", "me", "Crème"], ["Entr", "e", "Entrée"], ["Soir", "e", "Soirée"], ["Matin", "e", "Matinée"], ["Fianc", "", "Fiancé"], ["Fianc", "e", "Fiancée"],
    ["Clich", "", "Cliché"], ["Na", "ve", "Naïve"], ["Beyonc", "", "Beyoncé"], ["Pok", "mon", "Pokémon"], ["Se", "or", "Señor"], ["Se", "orita", "Señorita"],
    ["Ma", "ana", "Mañana"], ["Jos", "", "José"], ["Andr", "", "André"], ["Ren", "e", "Renée"], ["Ren", "", "René"], ["Z", "rich", "Zürich"],
    ["M", "nchen", "München"], ["D", "j", "Déjà"], ["Fa", "ade", "Façade"], ["Gar", "on", "Garçon"], ["Ol", "", "Olé"], ["Expos", "", "Exposé"],
    ["Prot", "g", "Protégé"], ["Souffl", "", "Soufflé"], ["Saut", "", "Sauté"], ["Pur", "e", "Purée"], ["Caf", "s", "Cafés"]]
    .map(([a, b, w]) => [new RegExp("(^|[^A-Za-z])" + a + LOST + "+" + b + "(?![A-Za-z])", "gi"), w]);
  const CP1252 = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
    0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98,
    0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  function fixGarbled(v) {
    if (typeof v !== "string") return v;
    if (/[ÃÂÅÄ][\u0080-\u00bf\u0152-\u2122]/.test(v)) {           // UTF-8 read as Latin-1 / Windows-1252: decode it back
      try {
        const bytes = Uint8Array.from([...v].map((ch) => { const c = ch.charCodeAt(0); return c < 256 ? c : (CP1252[c] ?? 63); }));
        const d = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (d && !/[ÃÂ][\u0080-\u00bf]/.test(d)) v = d;
      } catch (e) { /* not that kind of mix-up: leave it */ }
    }
    if (!/ï¿½|\uFFFD|�/.test(v)) return v;
    KNOWN.forEach(([re, w]) => { v = v.replace(re, (m, pre) => pre + w); });
    return v.replace(new RegExp(LOST + "+", "g"), "e");      // a lost letter we can't name: "e" is by far the most common
  }
  const unent0 = (v) => typeof v !== "string" || v.indexOf("&") < 0 ? v : v.replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const unent = unent0;                       // the stored text stays as it is (lookups use it); fixGarbled is applied when race names are shown
  // one spelling per jockey: "Fred W Kersley" / "Fred W. Kersley" -> "Fred Kersley" (middle initials dropped), "FRED KERSLEY" -> "Fred Kersley"
  // trainers too, one partner at a time: "Jay P. Bernardini" -> "Jay Bernardini", "Annabel & Rob Archibald" stays as it is
  // "Michael Kent (Jnr)", "Michael Kent Jr" -> "Michael Kent Jnr" (and Snr), so the same person isn't listed twice
  const juniorFix = (v) => String(v || "").replace(/\(\s*(jnr|jr|junior)\.?\s*\)|\b(jr|junior)\b\.?/gi, " Jnr").replace(/\(\s*(snr|sr|senior)\.?\s*\)|\b(sr|senior)\b\.?/gi, " Snr").replace(/\s+/g, " ").trim();
  function personName(v) {
    v = juniorFix(v);
    const one = (x) => {
      let w = x.replace(/\s+/g, " ").trim().split(" ");
      if (w.length >= 3) w = [w[0], ...w.slice(1, -1).filter((y) => !/^[A-Za-z]\.?$/.test(y)), w[w.length - 1]];
      return w.join(" ");
    };
    const t = String(v || "").split(/(\s*&\s*|\s+and\s+|\s*\/\s*)/).map((x, i) => i % 2 ? x : one(x)).join("");
    const out = /[a-z]/.test(t) ? t : t.toLowerCase().replace(/(^|[\s'&-])([a-z])/g, (m, p, c) => p + c.toUpperCase());
    // an apprentice's claim in brackets: "Bella Youngberry A2" / "(A2)" -> "Bella Youngberry (a2)"
    return out.replace(/\s+\(?\s*a\s*(\d(?:\.\d)?)\s*\)?\s*$/i, " (a$1)");
  }
  async function get(path) {
    const r = await fetch(API + path);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "HTTP " + r.status);
    return JSON.parse(await r.text(), (k, v) => typeof v !== "string" ? v : (k === "jockey" || k === "trainer") ? personName(unent(v))
      : HORSEKEYS.has(k) ? fixHorseCase(unent(v)) : k === "race_name" ? fixRaceAcr(unent(v)) : unent(v));
  }
  // a few capitals that go wrong in the source data: "Amelia'S Affair" -> "Amelia's Affair"; "Tab Plate" -> "TAB Plate"
  const HORSEKEYS = new Set(["horse", "horse_name", "sire", "dam", "dam_sire", "winner", "unnamed"]);
  // an unnamed horse trials as "SIRE/DAM/YEAR": show it as "Jacquinot x Sheeznodoubt 2024 (unnamed)"
  const titleCase = (w) => w.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const fixHorseCase = (v) => { const u = v.match(/^\s*([^/]+?)\s*\/\s*([^/]+?)\s*\/\s*((?:19|20)\d\d)\s*$/);
    return u ? `${titleCase(u[1])} x ${titleCase(u[2])} ${u[3]} (unnamed)` : v.replace(/([A-Za-z])(['’])S\b/g, "$1$2s"); };
  const ACR = { tab: "TAB", atc: "ATC", vrc: "VRC", mrc: "MRC", qtc: "QTC", brc: "BRC", ajc: "AJC", sajc: "SAJC", watc: "WATC", rsl: "RSL", wfa: "WFA", swp: "SWP", sw: "SW", rsn: "RSN", tabtouch: "TABtouch", bm: "BM" };
  // club initials: ITC (Ipswich Turf Club), GCTC, SCTC, MVRC, SDRC, TTC... any short word ending in tc / jc / rc (not Arc, Marc)
  const fixRaceAcr = (v) => /[a-z]/.test(v) ? v.replace(/\b(Tabtouch|Tab|Rsl|Wfa|Swp|Rsn)\b/g, (m) => ACR[m.toLowerCase()] || m).replace(/\bBm(\d+)\b/g, "BM$1")
    .replace(/\b([A-Z][a-z]{0,3}(?:tc|jc|rc))\b/g, (m) => /^(Arc|Marc|Narc)$/.test(m) ? m : m.toUpperCase()) : v;

  // ------------------------------------------------------------ tracks, horses, races
  const TRACKS = window.TRACKS || {};
  const AU = new Set(["NSW", "VIC", "QLD", "WA", "SA", "TAS", "NT", "ACT"]);
  const TYPE_ORDER = ["Metro", "Provincial", "Country", "Picnic", "International", ""];
  // picnic meetings are left out of the Month Review (they're bet on course)
  const isPicnic = (code, r) => track(code, r).type === "Picnic";
  // track names -> codes, so venue names from the fields feed ("Pakenham") find your entry (PAKM)
  const nameKey = (n) => String(n || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]/g, "");
  const BY_NAME = {};
  Object.entries(TRACKS).forEach(([c, t]) => { const k = nameKey(t[0]); if (k) (BY_NAME[k] ||= []).push(c); });
  // same name in two countries (Ascot WA / Ascot UK): pick the one in the right country
  const byName = (n, intl) => { const l = BY_NAME[nameKey(n)] || []; return l.find((c) => AU.has(TRACKS[c][1]) !== intl) || (l.length === 1 && TRACKS[l[0]][2] !== "International" && !intl ? l[0] : null); };
  // overseas track codes seen in the CSV form (Nmkt, Asc., Newb…): name and country
  const ABBR = {
    asc: ["Ascot", "GB"], ascot: ["Ascot", "GB"], ayr: ["Ayr", "GB"], bath: ["Bath", "GB"], bevl: ["Beverley", "GB"], bev: ["Beverley", "GB"],
    brig: ["Brighton", "GB"], brgh: ["Brighton", "GB"], carl: ["Carlisle", "GB"], catt: ["Catterick", "GB"], chel: ["Cheltenham", "GB"],
    ches: ["Chester", "GB"], chst: ["Chester", "GB"], chep: ["Chepstow", "GB"], donc: ["Doncaster", "GB"], epsm: ["Epsom", "GB"], epsom: ["Epsom",
    "GB"], ffos: ["Ffos Las", "GB"], good: ["Goodwood", "GB"], gdwd: ["Goodwood", "GB"], hami: ["Hamilton", "GB"], hmtn: ["Hamilton", "GB"],
    hayd: ["Haydock", "GB"], kemp: ["Kempton", "GB"], kmpt: ["Kempton", "GB"], leic: ["Leicester", "GB"], ling: ["Lingfield", "GB"],
    muss: ["Musselburgh", "GB"], newb: ["Newbury", "GB"], newc: ["Newcastle", "GB"], ncsl: ["Newcastle", "GB"], nmkt: ["Newmarket", "GB"],
    newm: ["Newmarket", "GB"], nmkj: ["Newmarket (July)", "GB"], nott: ["Nottingham", "GB"], pont: ["Pontefract", "GB"], redc: ["Redcar", "GB"],
    ripn: ["Ripon", "GB"], ripo: ["Ripon", "GB"], sals: ["Salisbury", "GB"], sand: ["Sandown Park", "GB"], sthw: ["Southwell", "GB"],
    souw: ["Southwell", "GB"], thir: ["Thirsk", "GB"], wind: ["Windsor", "GB"], winds: ["Windsor", "GB"], wolv: ["Wolverhampton", "GB"],
    wolvs: ["Wolverhampton", "GB"], warw: ["Warwick", "GB"], wrwk: ["Warwick", "GB"], yarm: ["Yarmouth", "GB"], york: ["York", "GB"],
    curr: ["The Curragh", "IRE"], curragh: ["The Curragh", "IRE"], leop: ["Leopardstown", "IRE"], fair: ["Fairyhouse", "IRE"], gowr: ["Gowran Park",
    "IRE"], dund: ["Dundalk", "IRE"], galw: ["Galway", "IRE"], naas: ["Naas", "IRE"], navn: ["Navan", "IRE"], nava: ["Navan", "IRE"],
    punc: ["Punchestown", "IRE"], tipp: ["Tipperary", "IRE"], list: ["Listowel", "IRE"], lstl: ["Listowel", "IRE"], cork: ["Cork", "IRE"],
    kill: ["Killarney", "IRE"], limk: ["Limerick", "IRE"], rosc: ["Roscommon", "IRE"], slig: ["Sligo", "IRE"], tram: ["Tramore", "IRE"],
    wexf: ["Wexford", "IRE"], bell: ["Bellewstown", "IRE"], ball: ["Ballinrobe", "IRE"], down: ["Down Royal", "GB"], lchp: ["Longchamp", "FR"],
    long: ["Longchamp", "FR"], chan: ["Chantilly", "FR"], deau: ["Deauville", "FR"], stcl: ["Saint-Cloud", "FR"], mlaf: ["Maisons-Laffitte",
    "FR"], shat: ["Sha Tin", "HK"], shtn: ["Sha Tin", "HK"], hapv: ["Happy Valley", "HK"], toky: ["Tokyo", "JPN"], kyot: ["Kyoto", "JPN"],
    hans: ["Hanshin", "JPN"], naka: ["Nakayama", "JPN"], meyd: ["Meydan", "UAE"], belm: ["Belmont Park", "USA"], sara: ["Saratoga", "USA"],
    keen: ["Keeneland", "USA"], chur: ["Churchill Downs", "USA"] };
  // names to show differently from how the feed spells them
  const RENAME = { parislongchamp: "Longchamp" };
  const shortCode = (c) => /^[A-Z0-9 .]{2,5}$/.test(c || "");
  // New Zealand is covered like Australia (rail, settling, weather, fast races, its own tab): nz marks its tracks,
  // anz = Australia or New Zealand
  function track(code, extra) {
    const t = track0(code, extra);
    if (t.nz === undefined) { t.nz = /^(NZ|NZL|NEW ZEALAND)$/i.test(String(t.state || "")); t.anz = !!t.aus || t.nz; }
    return t;
  }
  function track0(code, extra) {
    const x = extra || {};
    // overseas? from the venue's country, else a non-Australian state/country on the row (GBR, FRA, USA…)
    const st = String(x.venue_country || x.state || x.venue_state || "").toUpperCase();
    const intl = st ? !(AU.has(st) || /^AU/.test(st)) : /-(fr|gbr|ire|usa|jpn|ger|ity|can|brz|saf|uae|hk)$/i.test(code || "");
    const c = TRACKS[code] ? code : TRACKS[(code || "").toUpperCase()] ? (code || "").toUpperCase()
      : byName(x.venue_name, intl) || byName(String(code || "").replace(/-(fr|gbr|ire|usa|jpn|ger|ity|nz|aus|can|brz|saf)$/i, "").replace(/-/g, " "), intl);
    const t = c && TRACKS[c];
    if (t) return { code, show: shortCode(c) ? c : "", name: t[0], state: t[1], type: t[2], aus: AU.has(t[1]) };
    const ab = !x.venue_name && ABBR[String(code || "").toLowerCase().replace(/[^a-z]/g, "")];
    if (ab && !(st && AU.has(st))) return { code, show: shortCode(code) ? code : "", name: ab[0], state: ab[1], type: "International", aus: false };
    const name = x.venue_name || String(code || "").replace(/-(fr|gbr|ire|usa|jpn|ger|ity|nz|aus)$/i, "").replace(/-/g, " ").toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
    return { code, show: shortCode(code) ? code : "", name: RENAME[nameKey(name)] || name, state: intl ? (x.venue_country || st) : (x.venue_state || (AU.has(st) ? st : "")), type: intl ? "International" : "Country", aus: !intl };
  }
  // the same track under two codes (MVAL / M V) counts as one track in a horse's record
  const sameTrack = (a, b) => a === b || (!!a && !!b && nameKey(track(a).name) === nameKey(track(b).name) && track(a).aus === track(b).aus);
  // (a start time of exactly midnight is a placeholder before the real times are set: shown as blank, not "12:00 am")
  const fmtTime = (iso) => { if (!iso) return ""; const t = new Date(iso).toLocaleTimeString("en-AU", { timeZone: "Australia/Melbourne", hour: "numeric", minute: "2-digit" });
    return /^12:00\s*am$/i.test(t.replace(/\u202f/g, " ")) ? "" : t; };
  const isScr = (r) => Number(r.scratched) === 1;
  const wt = (r) => r.weight ? r.weight + (r.claim && r.claim !== "0" ? ` <span class="mini">(a${esc(r.claim)})</span>` : "") : "—";
  const horseKey = (n) => String(n || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim()
    .replace(/\s*\([a-z]{2,4}\)\s*$/, "").replace(/[^a-z0-9]/g, "");
  const pos = (r) => { const n = parseInt(r.position, 10); return isNaN(n) ? null : n; };
  const posLabel = (r) => { const p = pos(r); if (!p) return dash(r.position); const s = ["th", "st", "nd", "rd"], v = p % 100; return p + (s[(v - 20) % 10] || s[v] || s[0]); };
  const going = (r) => { const t = String(r.track_condition || "").toLowerCase();
    return t.startsWith("good") ? "Good" : t.startsWith("soft") ? "Soft" : t.startsWith("heavy") ? "Heavy" : t.startsWith("synth") ? "Synthetic" : t.startsWith("firm") ? "Firm" : (r.track_condition || ""); };
  const goingLabel = (r) => [going(r), r.track_condition_numeric && r.track_condition_numeric !== "0" ? r.track_condition_numeric : ""].filter(Boolean).join(" ");
  const grade = (r) => r.race_grade || "";
  // the age the race is for, when it's restricted to one age: "3YO" for 3-Y-O (not 3-Y-O & Up), "2YO", "4YO"
  function ageTag(r) {
    const t = `${r.class || ""}, ${r.race_name || ""}`;
    const m = t.match(/\b([2-5])\s*-?\s*Y(?:R|EAR)?S?\s*-?\s*O(?:LDS?)?\b(?!\s*(?:&|\+|and|plus)\s*(?:UP|OLDER|O\b))(?!\s*\+)/i)
      || t.match(/\b(two|three|four)\s*-?\s*year\s*-?\s*olds?\b(?!\s*(?:&|and)\s*(?:up|older))/i);
    if (!m) return "";
    const n = { two: 2, three: 3, four: 4 }[String(m[1]).toLowerCase()] || m[1];
    return n + "YO";
  }
  // the grade found in a race's name: "Ladbrokes BM58 Handicap" -> BM58, "Class 2 Handicap" -> CL2, "Rating 0-64" -> RTG 0-64
  function gradeFromName(nm) {
    nm = String(nm || "");
    let m;
    if ((m = nm.match(/\b(?:BM|Benchmark)\s*(\d+)/i))) return "BM" + m[1];
    if ((m = nm.match(/\b(?:Class|CL)\s*(\d)\b/i))) return "Class " + m[1];
    if ((m = nm.match(/\b(?:Rating|RTG|Rated)\s*(\d+(?:\s*-\s*\d+)?)/i))) return "RTG " + m[1].replace(/\s+/g, "");
    if ((m = nm.match(/\b(?:RS)?(\d{1,3})\s*-\s*(\d{2,3})\b/)) && +m[1] <= 100 && +m[2] <= 130 && +m[2] > +m[1]) return `${m[1]}-${m[2]}`;
    if (/\bmaiden|\bmdn\b/i.test(nm)) return "Maiden";
    if (/\brestricted\b/i.test(nm)) return "Restricted";
    return "";
  }
  function classLabel(r) {
    const age = ageTag(r), base = classBase(r);
    // a plain "Handicap" (or Open, Plate …) says nothing of the grade: take it from the race's name where it's there
    const main = !base || /^(h'?ca?p|handicap|open|quality|stakes|plate|special conditions|novice|highweight|sw|set weights)$/i.test(base) ? gradeFromName(r.race_name) || base : base;
    return age && !/\dYO|\d-Y-O/i.test(main) ? `${age} ${main}`.trim() : main;
  }
  function classBase(r) {
    if (r.race_grade) return r.race_grade;
    const c = String(r.class || "").split(",").map((x) => x.trim()).filter(Boolean);
    // the part that says how good the race is, not who can run in it (3-Y-O & Up, F&M, Apprentices…)
    const age = (x) => /^\d\s*-?\s*Y\s*-?\s*O|^\d+yo|year.?old|^(F|C|G|M|F&M|C&G|Fillies|Mares|Colts|Geldings|Fillies & Mares|Apprentices?|Amateurs?)$/i.test(x);
    const main = c.find((x) => /^(Group|G[123]\b|Listed|LR\b)/i.test(x))
      || c.find((x) => /^(BM|Benchmark|RTG|Rating|Rated|Class|CL\s*\d|Maiden|Mdn|Restricted|Rst)/i.test(x))
      || c.find((x) => /^\d{1,3}\s*-\s*\d{1,3}$/.test(x))            // a ratings band: "0 - 56" (Vic country / picnic)
      || c.find((x) => /^(Open|Quality|Stakes|SW|WFA|Weight for Age|Set Weights|Special Conditions|Hcp|Handicap|Novice|Highweight)/i.test(x))
      || c.find((x) => !age(x)) || c[0] || "";
    return main.replace(/^(\d{1,3})\s*-\s*(\d{1,3})$/, "$1-$2").replace(/^Group (\d)$/i, "G$1").replace(/^Listed$/i, "LR").replace(/^Weight for Age$/i, "WFA").replace(/^Set Weights$/i, "SW");
  }
  // the race's actual class for the race page: the feed's class when it says how good the race is, otherwise the grade
  // found in the race name ("Ladbrokes BM64 Handicap" -> "BM64 Handicap", "Class 1 Plate" -> "Class 1")
  function raceClassText(r) {
    const raw = String(r.class || "").trim(), g = String(r.race_grade || "").toUpperCase();
    const grade = /^G[123]$/.test(g) ? "Group " + g[1] : g === "LR" ? "Listed" : "";
    const has = (t) => /\b(BM|Benchmark|RTG|Rating|Rated|Class\s*\d|CL\s*\d|Maiden|Mdn|Restricted|Rst|Group|Listed|G[123]|LR|Open|Quality)\b/i.test(t);
    if (raw && has(raw)) return grade && !/group|listed|\bG[123]\b|\bLR\b/i.test(raw) ? `${grade}, ${raw}` : raw;
    const nm = String(r.race_name || "");
    const m = nm.match(/\b(BM|Benchmark)\s*(\d+)/i) || nm.match(/\b(Class|CL)\s*(\d)\b/i) || nm.match(/\b(Rating|RTG|Rated)\s*(\d+(?:\s*-\s*\d+)?)/i);
    let found = m ? (/^(bm|benchmark)$/i.test(m[1]) ? "BM" + m[2] : /^(class|cl)$/i.test(m[1]) ? "Class " + m[2] : "Rating " + m[2].replace(/\s+/g, "")) : "";
    if (!found && /\bmaiden|\bmdn\b/i.test(nm)) found = "Maiden";
    if (!found && /\brestricted|\brst\b/i.test(nm)) found = "Restricted";
    const parts = [grade, found, raw].filter(Boolean);
    return [...new Set(parts)].join(" ") || classLabel(r);
  }
  const dist = (r) => num(r.distance);
  const WORDS = { TRPHY: "Trophy", TRPY: "Trophy", TPHY: "Trophy", MDN: "Maiden", NOV: "Novice", NOVS: "Novice", HCP: "Handicap", HCAP: "Handicap", "H'CAP": "Handicap",
    STKS: "Stakes", STK: "Stakes", CLM: "Claiming", CLMG: "Claiming", ALW: "Allowance", ALWC: "Allowance", FIL: "Fillies", FILS: "Fillies", MRS: "Mares", CND: "Conditions",
    COND: "Conditions", INTL: "International", MEM: "Memorial", CHAMP: "Championship", CHMP: "Championship", APP: "Apprentice", APPR: "Apprentice", AMAT: "Amateur", SPR: "Sprint" };
  const KEEP = /^(G[123]|LR|SW|SWP|WFA|BM\d*|F&M|CL\d*|MSW|TAB|RSL|[A-Z]{1,4}(?:TC|JC)|(?!ARC$|MARC$)[A-Z]{1,4}RC|RL|PB|NZ|UK|USA|[IVX]{2,5}|[0-9]+YO\+?|[0-9]+[A-Z]?)$/;
  const SMALL = new Set(["of", "the", "and", "at", "in", "for", "on", "by", "to", "a", "de", "du", "la", "le"]);
  function raceName(v) {
    const t = fixGarbled(String(v || "").trim());
    if (!t || /[a-z]/.test(t)) return fixRaceAcr(t);      // already in normal case (bar a few acronyms)
    return t.split(/(\s+|-|\/)/).map((w, i) => {
      if (/^(\s+|-|\/)$/.test(w) || !w) return w;
      if (WORDS[w]) return WORDS[w];
      const m = w.match(/^(\d+)Y(O?)(\+?)$/); if (m) return m[1] + "yo" + m[3];
      if (KEEP.test(w)) return w;
      const low = w.toLowerCase();
      if (i > 0 && SMALL.has(low)) return low;
      if (i > 0 && /^[ld]'[a-z]/.test(low)) return low.slice(0, 2) + low.charAt(2).toUpperCase() + low.slice(3);   // de l'Arc, d'Or
      return low.replace(/^([^a-z]*)([a-z])/, (x, p, c) => p + c.toUpperCase()).replace(/'([a-z])([a-z]+)/, (x, a, b) => "'" + a.toUpperCase() + b);
    }).join("");
  }
  // race time for display: 1-40.00 -> 1:40.00, and Excel's "Jan-40" -> 1:40.00
  const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  function runTime(v) {
    let t = String(v || "").trim(), m;
    if ((m = t.match(/^([A-Za-z]{3})[-:\s]?(\d{1,2})(\.\d+)?$/)) && MON.includes(m[1].toLowerCase())) t = `${MON.indexOf(m[1].toLowerCase()) + 1}:${m[2].padStart(2, "0")}${m[3] || ".00"}`;
    // "1-Apr" is Excel's day-month reading of 1-04, i.e. 1:04 (day = minutes, month = seconds)
    else if ((m = t.match(/^(\d{1,2})[-\s]([A-Za-z]{3})$/)) && MON.includes(m[2].toLowerCase())) t = `${Number(m[1])}:${String(MON.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0")}.00`;
    return dash(t.replace("-", ":"));
  }
  // a race time for a table cell: the time, or a blank cell with the reason on hover
  const timeCell = (r) => { const t = runTime(r.finish_time); if (t !== "—") return t;
    return `<span class="nodata" title="${pos(r) ? "No time recorded for this race" : "Didn't finish"}"></span>`; };
  const timeSecs = (v) => { const t = runTime(v); if (t === "—") return null; const p = t.split(":"); const x = p.length > 1 ? Number(p[0]) * 60 + Number(p[1]) : Number(p[0]); return x > 0 ? x : null; };
  const SECS_PER_LENGTH = 0.17;
  // class band, same rules as Cloudflare: each stakes level on its own, the rest by benchmark
  function classBand(r) {
    const g = String(r.race_grade || "").toUpperCase(), c = String(r.class || "").toUpperCase();
    if (["G1", "G2", "G3", "LR"].includes(g)) return g;
    if (c.includes("GROUP 1")) return "G1"; if (c.includes("GROUP 2")) return "G2"; if (c.includes("GROUP 3")) return "G3"; if (c.includes("LISTED")) return "LR";
    const bm = c.match(/(?:BENCHMARK|BM)\s*(\d+)/);
    if (/BM|BENCHMARK/.test(c)) { const n = bm ? Number(bm[1]) : 0; return n >= 78 ? "High" : n >= 64 ? "Mid" : n > 0 ? "Low" : "Other"; }
    if (/OPEN|QUALITY|CLASS [456]/.test(c)) return "High";
    if (/CLASS [23]/.test(c)) return "Mid";
    if ((c.includes("MAIDEN") && !c.includes("MAIDENS INELIGIBLE")) || /CLASS 1|RESTRICTED|RATING/.test(c)) return "Low";
    return "Other";
  }
  const BAND_NAME = { G1: "Group 1", G2: "Group 2", G3: "Group 3", LR: "Listed", High: "BM78+ / Open", Mid: "BM64–77", Low: "BM63 & below / Maiden" };
  // age group of a race: 2yo, 3yo-only, or open/older (same rules as the averages on the server)
  function ageGroup(r) {
    const t = (String(r.race_name || "") + " " + String(r.class || "")).toUpperCase();
    if (/2YO|2-Y-O|2 YO|2 Y\.O|TWO YEAR|JUVENILE/.test(t) || String(r.horse_age || "").trim() === "2") return "2";
    if (/3YO|3-Y-O|3 YO|3 Y\.O|THREE YEAR/.test(t) && !/&\s*UP|AND UP|\+|UPWARD|OLDER/.test(t)) return "3";
    if (String(r.horse_age || "").trim() === "3" && Number(r.field_age) === 3) return "3";   // nobody older than 3 in the race (Guineas, Derby)
    return "O";
  }
  const AGE_NAME = { 2: "2yo", 3: "3yo", O: "open-age" };
  // fillies & mares only (FanOdds: every runner female), or the race name / class says so
  const sexGroup = (r) => Number(r.fm) === 1 || /FILLIES|MARES|F\s*&\s*M|\(F\)/i.test(String(r.race_name || "") + " " + String(r.class || "")) ? "F" : "O";
  const avgKey = (r, b, ag, sx) => `${String(r.track || "").toUpperCase()}|${parseInt(r.distance, 10) || 0}|${going(r)}|${b}${ag ? "|" + ag : ""}${sx ? "|" + sx : ""}`;
  // the closest average with at least 3 winners: same class, age and sex first, widening one step at a time
  function bestAvg(r, avgs, withAge = true) {
    const band = classBand(r), ag = withAge ? ageGroup(r) : "", sx = withAge ? sexGroup(r) : "";
    const tries = (ag ? [[band, ag, sx], ["*", ag, sx], [band, ag, ""], ["*", ag, ""]] : []).concat([[band, "", ""], ["*", "", ""]]).filter(([b]) => b !== "Other");
    for (const [b, x, y] of tries) { const c = avgs && avgs[avgKey(r, b, x, y)]; if (c && c.n >= 3) return { a: c, b, x, y, band, ag, sx, same: b === band && x === ag && y === sx }; }
    return { a: null, b: "*", x: "", y: "", band, ag, sx, same: false };
  }
  // "+2.4L" (faster than the average winner) / "−1.1L" (slower), shaded green/red by how far.
  // lengths faster (+) or slower (-) than the average winner of this class and age at this track/distance/going, or null
  function lengthsVsAvg(r, avgs) {
    const { a } = bestAvg(r, avgs), t = timeSecs(r.finish_time);
    if (!a || t === null) return null;
    return Math.round((a.avg - t) / SECS_PER_LENGTH * 10) / 10;
  }
  function vsAverage(r, avgs, noun = "races") {
    const B = bestAvg(r, avgs, noun === "races"), a = B.a, same = B.same, t = timeSecs(r.finish_time);
    if (!a || a.n < 3 || t === null) return `<td class="mini" title="${t === null ? (pos(r) ? "No time recorded" : "Didn't finish") : a ? "Only " + a.n + " " + noun.replace(/s$/, "") + (a.n === 1 ? "" : "s") + " here to average" : "Not enough " + noun + " here to average"}"></td>`;
    const L = Math.round((a.avg - t) / SECS_PER_LENGTH * 10) / 10, k = Math.min(1, Math.abs(L) / 8);
    const bg = L > 0 ? `rgba(22,163,74,${(0.08 + 0.32 * k).toFixed(2)})` : L < 0 ? `rgba(220,38,38,${(0.08 + 0.32 * k).toFixed(2)})` : "transparent";
    const avgTxt = Math.floor(a.avg / 60) + ":" + (a.avg % 60).toFixed(2).padStart(5, "0");
    const sxName = (y) => y === "F" ? "fillies & mares " : y === "O" ? "open-sex " : "";
    const what = noun !== "races" ? noun : (B.x ? AGE_NAME[B.x] + " " : "") + sxName(B.y) + (B.b === "*" ? "races of all classes" : BAND_NAME[B.b] + " races")
      + (same ? "" : ` (not enough ${B.ag ? AGE_NAME[B.ag] + " " : ""}${B.sx === "F" ? "fillies & mares " : ""}${BAND_NAME[B.band] || ""} races here yet)`);
    return `<td style="background:${bg};font-weight:600" title="Average ${noun === "races" ? "" : "trial "}winning time: ${avgTxt} — ${a.n} ${esc(what)} at ${esc(track(r.track).name)} ${parseInt(r.distance, 10)}m, ${esc(going(r) || "any going")}">${L > 0 ? "+" : L < 0 ? "−" : ""}${Math.abs(L).toFixed(1)}L${same || noun !== "races" ? "" : '<span class="mini">*</span>'}</td>`;
  }
  const raceURL = (r) => `race.html?track=${encodeURIComponent(r.track)}&date=${r.date}&race=${r.race}`;
  const meetingURL = (t, d) => `meeting.html?track=${encodeURIComponent(t)}&date=${d}`;
  // ---- same name, different horses (Lady Catalina in Australia and another in the USA)
  // Runs are grouped by the country they were run in (Australia + NZ count as one, so do Britain + Ireland),
  // and two countries are joined when the same trainer had the horse in both (an Irish raider in the Melbourne Cup).
  const CC = { NZL: "NZ", UK: "GBR", GB: "GBR", ENG: "GBR", IRL: "IRE", RSA: "SAF", ZAF: "SAF", US: "USA", HKG: "HK", JAP: "JPN" };
  const countryOf = (r) => { const t = track(r.track, r); if (t.aus) return "AUS"; const c = String(t.state || "").toUpperCase().replace(/[^A-Z]/g, ""); return CC[c] || c || "INT"; };
  const regionOf = (r) => { const c = countryOf(r); return c === "AUS" || c === "NZ" ? "ANZ" : c === "GBR" || c === "IRE" ? "GBI" : c; };
  // year of birth from a run's age. Southern-hemisphere horses turn a year older on 1 August (a 3yo in March 2026 was
  // foaled in spring 2022); northern ones on 1 January (a 2yo in 2026 was foaled in 2024)
  const SOUTH = new Set(["AUS", "NZ", "SAF", "ARG", "BRZ", "CHI", "URU"]);
  const foalYear = (r) => { const y = parseInt(r.date, 10), a = parseInt(r.horse_age, 10), m = parseInt(String(r.date).slice(5, 7), 10);
    if (!(y > 1990) || !(a > 0)) return null; return SOUTH.has(countryOf(r)) ? y - a - (m >= 8 ? 0 : 1) : y - a; };
  const trainerKeys = (t) => String(t || "").toLowerCase().split(/\s*(?:&|\/|,|\band\b)\s*/).map((x) => {
    const w = x.replace(/[^a-z\s]/g, " ").trim().split(/\s+/).filter(Boolean); return w.length ? (w.length > 1 ? w[0][0] : "") + w[w.length - 1] : ""; }).filter((k) => k.length > 2);
  // one key per stable, however the name is written: "Mick Price & Michael Kent Jnr" = "M Price & M Kent (Jnr)" -> "mkent|mprice"
  const stableKey = (t) => String(t || "").toLowerCase().split(/\s*(?:&|\/|,|\band\b)\s*/).map((x) => {
    const w = x.replace(/[^a-z\s]/g, " ").trim().split(/\s+/).filter((y) => y && !/^(jnr|snr|jr|sr|junior|senior)$/.test(y));
    return w.length ? (w.length > 1 ? w[0][0] : "") + w[w.length - 1] : ""; }).filter(Boolean).sort().join("|");
  // is this the same stable? ("Ciaron Maher" and "Ciaron Maher & David Eustace" are)
  const sameStable = (a, b) => { const A = stableKey(a).split("|").filter(Boolean), B = stableKey(b).split("|").filter(Boolean);
    return !!A.length && !!B.length && A.some((x) => B.includes(x)); };
  // a runner's place in its stint with its current stable: { n: starts already for this stable, from: previous trainer }, or null if it's always been there
  function stableStint(trainer, hist) {
    if (!trainer || !hist || !hist.length) return null;
    let n = 0;
    for (const h of hist) { if (sameStable(h.trainer, trainer)) n++; else return h.trainer ? { n, from: h.trainer } : null; }
    return null;
  }
  // racebook: "(first start for X, previously Y)" after the trainer, only at the first start for the new stable
  const firstForTrainer = (r, hist) => { const st = stableStint(r && r.trainer, hist);
    return st && st.n < 3 ? `<div class="rbnewtr">(New tr: ex ${esc(pname(st.from))}${st.n ? ` · ${ordStart(st.n + 1)} start` : ""})</div>` : ""; };
  const ordStart = (n) => ["", "1st", "2nd", "3rd"][n] || n + "th";
  const arrivalsFor = {};
  const stableArrivals = (t) => arrivalsFor[stableKey(t)] ||= get(`/api/stable-arrivals?trainer=${encodeURIComponent(t)}`).catch(() => null);
  // Groups of runs that are one horse. Within a country, different trainers at the same time = different horses;
  // a trainer change from one period to the next = the same horse changing stables.
  // two trainer keys that are the same name spelt slightly differently ("fgraffard" / "fgraffal")
  const nearName = (a, b) => {
    if (a === b || a.length < 6 || b.length < 6 || a.slice(0, 6) !== b.slice(0, 6)) return false;
    const d = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) { let prev = d[0]; d[0] = i;
      for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } }
    return d[b.length] <= 2;
  };
  // the way a trainer's name is usually written in this horse's runs, so one misspelt result ("F Graffal" in Japan)
  // doesn't become the name on the page
  const usualTrainer = (t, runs) => {
    const k = trainerKeys(t)[0]; if (!k || !runs || !runs.length) return t;
    const n = {}; runs.forEach((r) => { const rk = trainerKeys(r.trainer)[0]; if (rk && (rk === k || nearName(rk, k))) n[r.trainer] = (n[r.trainer] || 0) + 1; });
    const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
    return best && best[1] > (n[t] || 0) ? best[0] : t;
  };

  const mdnRun = (r) => { const c = String(r.class || ""), n = String(r.race_name || "");
    // a maiden hurdle or steeple is open to flat winners (Sandpiper won on the flat in 2022, ran a maiden hurdle in 2024)
    if (/hurdle|steeple|jump|chase/i.test(`${c} ${n} ${r.race_type || ""}`)) return false;
    if (/\b(group|listed|LR|G[123]|BM\d+|RTG\d+|rating|benchmark|handicap|open|set weights|weight for age|WFA|quality)\b/i.test(c)) return false;
    return /\bmaiden\b|\bmdn\b/i.test(c) || /\bmaiden\b|\bmdn\b/i.test(n); };
  function horseGroups(runs) {
    // the same run stored twice under two codes for one track (SING and SINGAPORE): keep one, preferring a known code
    const once = new Map();
    runs.forEach((r) => {
      const k = [r.date, nameKey(track(r.track, r).name), parseInt(r.distance, 10) || "", String(r.position || "").trim(), String(r.finish_time || r.margin || "").trim()].join("|");
      const o = once.get(k);
      if (!o || (!TRACKS[String(o.track).toUpperCase()] && TRACKS[String(r.track).toUpperCase()])) once.set(k, r);
    });
    runs = [...once.values()];
    // country-of-birth suffix when the results give one: "Beyond Question (NZ)" and "Beyond Question (IRE)" can never be
    // the same horse. Most runs have none (Australian-breds, many overseas results) and those can go with either.
    const sfx = (r) => { const m = String(r.horse || "").match(/\(([A-Za-z]{2,4})\)\s*$/); return m ? m[1].toUpperCase().replace(/^GBR$/, "GB") : ""; };
    const units = {};                                   // region|trainer|suffix -> runs
    runs.forEach((r) => { const k = regionOf(r) + "|" + (trainerKeys(r.trainer)[0] || "?") + "|" + sfx(r); (units[k] ||= []).push(r); });
    const keys = Object.keys(units), parent = Object.fromEntries(keys.map((k) => [k, k]));
    const bred = Object.fromEntries(keys.map((k) => [k, k.split("|")[2]]));      // per group: its suffix, if any run has one
    const find = (k) => parent[k] === k ? k : (parent[k] = find(parent[k]));
    // what each group knows that can prove two horses: its breeding (sire|dam), when it first won, its maiden runs.
    // Two groups are never joined - by trainer, by stable change or anything else - when the breeding differs, or one
    // had won before the other ran in a maiden (Chancellor: a four-time winner in England, a maiden here)
    const info = Object.fromEntries(keys.map((k) => { const rs = units[k];
      const w = rs.filter((r) => pos(r) === 1).map((r) => r.date).sort()[0] || null;
      return [k, { br: new Set(rs.map(breedId).filter(Boolean)), fy: new Set(rs.map((r) => { try { return foalYear(r); } catch (e) { return null; } }).filter(Boolean)), won: w, mdn: rs.filter(mdnRun).map((r) => r.date) }]; }));
    // born in different years (more than a year apart, allowing for northern / southern birthdays) = two horses
    const fyClash = (x, y) => x.fy.size && y.fy.size && ![...x.fy].some((a) => [...y.fy].some((b) => Math.abs(a - b) <= 1));
    const clash = (x, y) => x.br.size && y.br.size ? ![...x.br].some((v) => y.br.has(v)) : fyClash(x, y)
      || (x.won && y.mdn.some((d) => d > x.won)) || (y.won && x.mdn.some((d) => d > y.won));
    const join = (a, b, force) => { a = find(a); b = find(b); if (a === b || (!force && ((bred[a] && bred[b] && bred[a] !== bred[b]) || clash(info[a], info[b])))) return false;
      parent[b] = a; bred[a] ||= bred[b];
      const A = info[a], B = info[b]; B.br.forEach((v) => A.br.add(v)); B.fy.forEach((v) => A.fy.add(v)); A.won = [A.won, B.won].filter(Boolean).sort()[0] || null; A.mdn.push(...B.mdn);
      return true; };
    // the same sire and dam = the same horse, whatever the trainer, region or dates (Cosmic Crusader: Grantham in Perth,
    // Leek for a Melbourne spring, back to Grantham). This goes first, so nothing below can split them
    const byBreed = {};
    keys.forEach((k) => info[k].br.forEach((b) => (byBreed[b] ||= []).push(k)));
    // same name + same sire and dam = the same horse. Nothing else is checked
    Object.values(byBreed).forEach((l) => l.slice(1).forEach((k) => join(l[0], k, true)));
    // the same trainer (or partner) anywhere = the same horse (an Irish raider in Melbourne)
    const byTrainer = {};
    keys.forEach((k) => units[k].forEach((r) => trainerKeys(r.trainer).forEach((t) => (byTrainer[t] ||= new Set()).add(k))));
    Object.values(byTrainer).forEach((set) => { const l = [...set]; l.slice(1).forEach((k) => join(l[0], k)); });
    // the same trainer spelt slightly differently by another country's results ("F Graffard" in France, "F Graffal" in
    // Japan): same initial, the first 5 letters of the surname alike and at most 2 letters different -> same horse.
    // Only across regions, so two local stables with similar names are never mixed up.
    const tks = Object.keys(byTrainer);
    tks.forEach((a, i) => tks.slice(i + 1).forEach((b) => { if (!nearName(a, b)) return;
      byTrainer[a].forEach((x) => byTrainer[b].forEach((y) => { if (x.split("|")[0] !== y.split("|")[0]) join(x, y); })); }));
    // within a region: join stables one after the other; keep apart stables racing at the same time
    const span = (k) => { const ds = keys.filter((x) => find(x) === k).flatMap((x) => units[x].map((r) => r.date)).sort(); return [ds[0], ds[ds.length - 1]]; };
    const runsIn = (k) => keys.filter((x) => find(x) === k).flatMap((x) => units[x]);
    // ages that don't hang together (every run of a Hong Kong horse saying "8", its age today) can't be trusted: no age check
    const foalOf = (rs) => { const y = rs.map(foalYear).filter((x) => x > 1990).sort(); return !y.length || y[y.length - 1] - y[0] > 2 ? null : y[Math.floor(y.length / 2)]; };
    const nested = (a, b) => {   // all of b's runs fall in one break in a's career, of at most 3 years
      const A = runsIn(a).map((r) => r.date).sort(), B = runsIn(b).map((r) => r.date).sort();
      if (!A.length || !B.length) return false;
      const b0 = B[0], b1 = B[B.length - 1], before = A.filter((d) => d < b0), after = A.filter((d) => d > b1);
      if (!before.length || !after.length || before.length + after.length !== A.length) return false;
      if (days(before[before.length - 1], after[0]) > 1095) return false;
      const fa = foalOf(runsIn(a)), fb = foalOf(runsIn(b));
      return !(fa && fb && Math.abs(fa - fb) > 1);
    };
    // two stables taking turns with one horse in the same country (Cosmic Crusader: Grantham in Perth, Leek for each
    // Melbourne spring, back to Grantham): never two runs within 14 days of each other across the two, the same country,
    // and ages that agree. Two namesakes racing in one country at once would have runs closer together than that
    const turns = (a, b) => {
      const A = runsIn(a), B = runsIn(b);
      if (!A.length || !B.length) return false;
      const ca = new Set(A.map(countryOf)), cb = new Set(B.map(countryOf));
      if (ca.size !== 1 || cb.size !== 1 || [...ca][0] !== [...cb][0]) return false;
      const fa = foalOf(A), fb = foalOf(B);
      if (fa && fb && Math.abs(fa - fb) > 1) return false;
      return !A.some((x) => B.some((y) => Math.abs(days(x.date, y.date)) < 14));
    };
    if (qs("debug")) {
      const lines = keys.map((k) => { const rs = units[k], ds = rs.map((r) => r.date).sort(), f = foalOf(rs);
        return `${k}: ${rs.length} runs ${ds[0]}..${ds[ds.length - 1]} · foaled ${f} · ages ${[...new Set(rs.map((r) => r.horse_age))].join("/")} · countries ${[...new Set(rs.map(countryOf))].join("/")} · group ${find(k)}`; });
      for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++)
        lines.push(`${keys[i]} + ${keys[j]}: clash ${clash(info[keys[i]], info[keys[j]])} (breeding ${[...info[keys[i]].br].join("/") || "-"} v ${[...info[keys[j]].br].join("/") || "-"}, foaled ${[...info[keys[i]].fy].join("/")} v ${[...info[keys[j]].fy].join("/")}, won ${info[keys[i]].won} v ${info[keys[j]].won}, maidens ${info[keys[i]].mdn.join("/") || "-"} v ${info[keys[j]].mdn.join("/") || "-"}) · nested ${nested(keys[i], keys[j]) || nested(keys[j], keys[i])} · turns ${turns(keys[i], keys[j])}`);
      (globalThis.__fgdebug ||= []).push(...lines);
    }
    const byRegion = {};
    keys.forEach((k) => (byRegion[k.split("|")[0]] ||= new Set()).add(find(k)));
    Object.values(byRegion).forEach((set) => {
      const noTrainer = (k) => k.split("|")[1] === "?";
      const roots = [...set].filter((k) => !noTrainer(k));
      let changed = true;
      while (changed) {
        changed = false;
        const live = [...new Set(roots.map(find))].map((k) => ({ k, s: span(k) })).sort((a, b) => a.s[0].localeCompare(b.s[0]));
        for (let i = 0; i < live.length && !changed; i++) for (let j = i + 1; j < live.length && !changed; j++) {
          const A = live[i], B = live[j], gap = days(A.s[1], B.s[0]);
          // one ends (give or take two weeks) before the other starts: same horse, new stable
          // ... unless another horse of the name races right through the change. One whose age shows it's a different
          // horse doesn't count (Katsu: a 4yo in NZ racing all through 2026 while the 6yo moved from Hayes to Bedggood)
          const fA = foalOf(runsIn(A.k)), fB = foalOf(runsIn(B.k));
          const sameAge = (C) => { const fc = foalOf(runsIn(C.k)); return !fc || ((!fA || Math.abs(fc - fA) <= 1) && (!fB || Math.abs(fc - fB) <= 1)); };
          if (gap >= -14 && gap <= 1095 && !(fA && fB && Math.abs(fA - fB) > 1)
              && !live.some((C, n) => n !== i && n !== j && C.s[0] < B.s[0] && C.s[1] > A.s[1] && sameAge(C))) { if (join(A.k, B.k)) changed = true; }
          // a stint with another stable that sits in a break between A's runs, then back to A (Grantham -> Leek for a
          // Melbourne spring -> Grantham): A never raced while B did, and the ages agree -> same horse
          else if (nested(A.k, B.k) || nested(B.k, A.k) || turns(A.k, B.k)) { if (join(A.k, B.k)) changed = true; }
        }
      }
      // runs with no trainer go with the biggest group in that region
      [...set].filter(noTrainer).forEach((k) => {
        const others = [...new Set(roots.map(find))].filter((o) => !(bred[o] && bred[find(k)] && bred[o] !== bred[find(k)]));
        if (others.length) join(others.sort((a, b) => keys.filter((x) => find(x) === b).reduce((n, x) => n + units[x].length, 0) - keys.filter((x) => find(x) === a).reduce((n, x) => n + units[x].length, 0))[0], k);
      });
    });
    const groups = {};
    keys.forEach((k) => { const g = (groups[find(k)] ||= { regions: new Set(), runs: [] }); g.runs.push(...units[k]); g.regions.add(k.split("|")[0]); });
    const out = Object.values(groups).map((g) => {
      const n = {}; g.runs.forEach((r) => { const c = countryOf(r); n[c] = (n[c] || 0) + 1; });
      g.runs.sort((a, b) => b.date.localeCompare(a.date));
      return { ...g, country: Object.entries(n).sort((a, b) => b[1] - a[1])[0][0], latest: g.runs[0] };
    }).sort((a, b) => (b.regions.has("ANZ") - a.regions.has("ANZ")) || b.latest.date.localeCompare(a.latest.date));
    // horses that move country (an Irish import to Ciaron Maher, an Australian horse sold to Hong Kong):
    // one career ends before the other starts, within two years, and the ages agree -> the same horse
    const span2 = (g) => [g.runs[g.runs.length - 1].date, g.runs[0].date];
    const foaled = (g) => { const y = g.runs.map(foalYear).filter((x) => x > 1990).sort(); return !y.length || y[y.length - 1] - y[0] > 2 ? null : y[Math.floor(y.length / 2)]; };
    // where the horse was bred, from the name: "Beautiful You (NZ)" -> NZ (most common across the group's runs)
    const BRED = { GB: "GBR", UK: "GBR", IRE: "IRE", IRL: "IRE", NZ: "NZ", NZL: "NZ", USA: "USA", US: "USA", FR: "FR", FRA: "FR", JPN: "JPN", GER: "GER", AUS: "AUS", ARG: "ARG", BRZ: "BRZ", SAF: "SAF", CHI: "CHI", ITY: "ITY", HK: "HK" };
    const bredIn = (g) => { const n = {}; g.runs.forEach((r) => { const m = String(r.horse || "").match(/\(([A-Za-z]{2,4})\)\s*$/); if (m) { const c = BRED[m[1].toUpperCase()] || m[1].toUpperCase(); n[c] = (n[c] || 0) + 1; } });
      const e = Object.entries(n).sort((x, y) => y[1] - x[1])[0]; return e ? e[0] : null; };
    const homeOf = (g) => { const n = {}; g.runs.forEach((r) => { const c = countryOf(r); n[c] = (n[c] || 0) + 1; }); return Object.entries(n).sort((x, y) => y[1] - x[1])[0][0]; };
    // Hard checks before two careers can be joined, whatever else matches. Either one failing means two horses:
    //  1. no horse races in two countries within 14 days of each other (Saga on 7 Nov, Seymour on 12 Nov)
    //  2. a horse that has won can't then run in a maiden (won at Saga in January, a maiden at Mornington in November)
    const isMaiden = mdnRun;
    const consistent = (A, B) => {
      const ia = new Set(A.runs.map(breedId).filter(Boolean)), ib = new Set(B.runs.map(breedId).filter(Boolean));
      if (ia.size && ib.size && ![...ia].some((x) => ib.has(x))) return false;          // 3. different sire and dam
      for (const a of A.runs) for (const b of B.runs) {
        const ca = countryOf(a), cb = countryOf(b);
        if (ca !== cb && Math.abs(days(a.date, b.date)) < 14) return false;
      }
      const won = (G) => G.runs.filter((r) => pos(r) === 1).map((r) => r.date).sort()[0];
      const wa = won(A), wb = won(B);
      if (wa && B.runs.some((r) => isMaiden(r) && r.date > wa)) return false;
      if (wb && A.runs.some((r) => isMaiden(r) && r.date > wb)) return false;
      return true;
    };
    const fits = (A, B) => {
      if ([...A.regions].some((x) => B.regions.has(x))) return false;
      if (!consistent(A, B)) return false;
      // the bred-in country has to agree: (IRE) in Ireland and (IRE) in Australia is one horse;
      // a (NZ) horse here and a horse with no suffix racing in the USA are two (it would be "(NZ)" over there too)
      const ba = bredIn(A), bb = bredIn(B);
      if (ba && bb && ba !== bb) return false;
      if (ba && !bb && homeOf(B) !== ba) return false;
      if (bb && !ba && homeOf(A) !== bb) return false;
      // no suffix either side: each is a home-bred horse in its own country, so two horses (Crimson Flame at Greyville
      // and Crimson Flame at Warrnambool). An import would carry "(SAF)" here. Hong Kong, Singapore and Macau print
      // names without suffixes, so a horse that moved there can still join up
      const NOSFX = new Set(["HK", "HKG", "SIN", "SGP", "MAC", "MAL", "MYS"]);
      if (!ba && !bb && !NOSFX.has(homeOf(A)) && !NOSFX.has(homeOf(B))) return false;
      const [a0, a1] = span2(A), [b0, b1] = span2(B), first = a0 <= b0 ? [a1, b0] : [b1, a0], gap = days(first[0], first[1]);
      const fa = foaled(A), fb = foaled(B);
      // moving country takes time: quarantine at both ends, so 4+ weeks between the last run there and the first here
      return gap >= 28 && gap <= 730 && !(fa && fb && Math.abs(fa - fb) > 1);
    };
    // an overseas trip: a horse that goes away for a race or a few (a Hong Kong horse to Japan or Dubai, an Australian
    // horse to Hong Kong for December) and comes home again. Away, its trainer is often written differently ("K Mann" in
    // Japan for Manfred Man's Lucky Sweynesse), so the trainer can't be matched: instead, all the away runs fall in one
    // break in the home career, with a home run within 4 months before and 6 months after, and the ages agree
    const trip = (A, B) => {
      if (B.runs.length > 4 || A.runs.length < B.runs.length || [...A.regions].some((x) => B.regions.has(x))) return false;
      if (!consistent(A, B)) return false;
      const ba = bredIn(A), bb = bredIn(B);
      if (ba && bb && ba !== bb) return false;
      const [b0, b1] = span2(B), before = A.runs.filter((r) => r.date < b0).map((r) => r.date).sort().pop(), after = A.runs.filter((r) => r.date > b1).map((r) => r.date).sort()[0];
      if (A.runs.some((r) => r.date >= b0 && r.date <= b1)) return false;          // it can't be home and away at once
      // the trainer's name written almost the same way ("kman" / "kmann": same initial, surname one letter apart):
      // then the trip can be its latest run too (nothing at home since), and a summer break either side is fine
      const lev = (x, y) => { const d = Array.from({ length: y.length + 1 }, (_, j) => j);
        for (let i = 1; i <= x.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= y.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (x[i - 1] === y[j - 1] ? 0 : 1)); p = t; } }
        return d[y.length]; };
      const ka = [...new Set(A.runs.flatMap((r) => trainerKeys(r.trainer)))], kb = [...new Set(B.runs.flatMap((r) => trainerKeys(r.trainer)))];
      const close = ka.some((x) => kb.some((y) => x[0] === y[0] && Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x) || lev(x, y) <= 1)));
      if (!before || days(before, b0) > (close ? 365 : 240)) return false;
      if (after ? days(b1, after) > (close ? 365 : 240) : !close) return false;
      const fa = foaled(A), fb = foaled(B);
      return !(fa && fb && Math.abs(fa - fb) > 1);
    };
    for (let again = true; again && out.length > 1;) {
      again = false;
      for (const B of out) {
        const homes = out.filter((A) => A !== B && trip(A, B));
        if (homes.length === 1) {
          const A = homes[0];
          A.runs = [...A.runs, ...B.runs].sort((x, y) => y.date.localeCompare(x.date)); B.regions.forEach((x) => A.regions.add(x));
          A.latest = A.runs[0]; out.splice(out.indexOf(B), 1); again = true; break;
        }
      }
    }
    for (let again = true; again && out.length > 1;) {
      again = false;
      for (const A of out) {
        const cand = out.filter((B) => B !== A && fits(A, B));
        // only when it's clear-cut: A fits exactly one group, and that group fits only A
        if (cand.length === 1 && out.filter((C) => C !== cand[0] && fits(cand[0], C)).length === 1) {
          const B = cand[0], [keep, drop] = A.regions.has("ANZ") || A.runs.length >= B.runs.length ? [A, B] : [B, A];
          keep.runs = [...keep.runs, ...drop.runs].sort((x, y) => y.date.localeCompare(x.date)); drop.regions.forEach((x) => keep.regions.add(x));
          keep.latest = keep.runs[0]; out.splice(out.indexOf(drop), 1); again = true; break;
        }
      }
    }
    out.forEach((g) => { const n = {}; g.runs.forEach((r) => { const c = countryOf(r); n[c] = (n[c] || 0) + 1; }); g.country = g.regions.has("ANZ") ? "AUS" : Object.entries(n).sort((x, y) => y[1] - x[1])[0][0]; });
    const seen = {};
    out.forEach((g) => { seen[g.country] = (seen[g.country] || 0) + 1; g.id = g.country + (seen[g.country] > 1 ? "-" + seen[g.country] : ""); });
    return out;
  }
  // the runs that belong to the same horse as "ref" (a run or a field entry)
  // a horse's breeding: sire and dam (suffixes, case and punctuation left out). Name + sire + dam is one horse, always
  const breedId = (r) => { const t = (v) => String(v || "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]/g, "");
    const s = t(r && r.sire), d = t(r && r.dam); return s && d ? s + "|" + d : ""; };
  function sameHorse(runs, ref) {
    if (!runs || !runs.length || !ref) return runs || [];
    // a renamed horse (Arctic Ambition (NZ), late Sabatini (NZ)): its old-name runs are its own; anything else under the
    // name only counts with the same trainer (a namesake in Ireland is someone else)
    const ren = runs.filter((r) => r.aka && r.renamed);
    if (ren.length) { const tk = new Set(trainerKeys(ref.trainer)), rest = runs.filter((r) => !(r.aka && r.renamed));
      const mineToo = rest.filter((r) => trainerKeys(r.trainer).some((k) => tk.has(k)));
      return [...ren, ...mineToo].sort((a, b) => String(b.date).localeCompare(String(a.date))); }
    // a runner in Australia with a plain name is Australian-bred (imports always carry their birthplace here: "Sir Delius (GB)").
    // So a horse that has only ever raced in Europe, America, Japan etc. is a namesake, never this horse (Convincing, a
    // McEvoy first starter, is not Convincing the Irish jumper). Asia is the exception: Australian-breds race there and come home
    const sfx0 = (n) => { const m = String(n || "").match(/\(([A-Za-z]{2,4})\)\s*$/); return m ? m[1].toUpperCase() : ""; };
    if (track(ref.track, ref).aus && !sfx0(ref.horse)) {
      const ASIA = new Set(["ANZ", "HK", "HKG", "SIN", "SGP", "MAC", "MAL", "MAS", "KOR"]);
      const keep = horseGroups(runs).filter((g) => g.runs.some((r) => ASIA.has(regionOf(r))));
      runs = keep.flatMap((g) => g.runs).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      if (!runs.length) return [];
    }
    // breeding first: when we know whose foal this runner is, any run by a horse with a different sire and dam is another
    // horse, whatever the name, trainer or dates say. Runs with no breeding go on to the checks below
    const refId = breedId(ref) || (() => { const rg0 = regionOf(ref), own = runs.filter((r) => regionOf(r) === rg0 && breedId(r) && trainerKeys(r.trainer).some((k) => trainerKeys(ref.trainer).includes(k)));
      return own.length ? breedId(own[0]) : ""; })();
    // year of birth: a run by a horse born in a different year is another horse (Parvenu in Australia vs Parvenu in Japan)
    const fyOf = (r) => { try { return foalYear(r) || null; } catch (e) { return null; } };
    const fyRef = fyOf(ref);
    if (refId) {
      const mine = runs.filter((r) => breedId(r) === refId), rest = runs.filter((r) => !breedId(r));
      // runs with no breeding: only by a horse born the same year (a year's leeway for northern / southern birthdays)
      const fy = fyRef || (mine.map(fyOf).find(Boolean) || null);
      const restOk = rest.filter((r) => !fy || !fyOf(r) || Math.abs(fyOf(r) - fy) <= 1);
      if (!restOk.length) return mine;
      runs = [...mine, ...restOk].sort((a, b) => b.date.localeCompare(a.date));
    } else if (fyRef) {
      runs = runs.filter((r) => !fyOf(r) || Math.abs(fyOf(r) - fyRef) <= 1);
      if (!runs.length) return [];
    }
    const gs = horseGroups(runs);
    const tk = new Set(trainerKeys(ref.trainer)), rg = regionOf(ref), when = ref.date || todayISO();
    // same trainer: initial + surname is enough at home, but overseas it must be the full name, or any "J Williams"
    // in Ireland would claim Allan & Jason Williams' horse
    const fullT = (t) => String(t || "").toLowerCase().replace(/[^a-z&]/g, "");
    const byTrainer = gs.find((x) => x.runs.some((r) => regionOf(r) === rg ? trainerKeys(r.trainer).some((k) => tk.has(k)) : fullT(r.trainer) === fullT(ref.trainer)));
    if (byTrainer) return byTrainer.runs;
    // a horse here whose last start was also here; one that raced here once and went on overseas (Pen To Paper: NZ in
    // 2022, Ireland since) counts as an overseas horse and has to pass the import checks below
    const local = gs.filter((x) => regionOf(x.latest) === rg).sort((a, b) => Math.abs(days(a.latest.date, when)) - Math.abs(days(b.latest.date, when)))[0];
    // ...but a runner in Australia whose only "local" runs are all in New Zealand, under another trainer, has to look like
    // the same horse: time to cross the Tasman and change stables (2+ weeks), and the same age. Otherwise it's a namesake
    // (Katsu at Rotorua on 2 Dec is not the Katsu first-up in Melbourne on 9 Dec).
    const ausRef = track(ref.track, ref).aus;
    if (local && ausRef && !local.runs.some((x) => track(x.track, x).aus)) {
      const gapNZ = days(local.latest.date, when), a1 = foalYear(ref);
      const ys = local.runs.map(foalYear).filter((x) => x > 1990).sort(), b1 = ys.length ? ys[Math.floor(ys.length / 2)] : null;
      if (gapNZ < 14 || (a1 && b1 && Math.abs(a1 - b1) > 1)) return [];
    }
    if (local) return local.runs;
    if (gs.length > 1) return [];
    // only runs in another country under another trainer (a namesake at Woodbine, or a genuine import): it can only be
    // this horse if it had time to travel (4+ weeks: quarantine both ends) and the ages agree
    const g = gs[0], gap = days(g.latest.date, when);
    const fy = (rs) => { const y = rs.map(foalYear).filter((x) => x > 1990).sort(); return y.length ? y[Math.floor(y.length / 2)] : null; };
    const a = foalYear(ref), b = fy(g.runs);
    if (gap < 28 || (a && b && Math.abs(a - b) > 1)) return [];
    // an import racing here carries its birthplace in its name ("Marco Polo (NZ)", "Sir Delius (GB)"); a plain
    // name is Australian-bred, so the overseas horse is a namesake ("Pen To Paper" in Ireland, "Riveting" in South Africa)
    const sfx = (n) => { const m = String(n || "").match(/\(([A-Za-z]{2,4})\)\s*$/); return m ? m[1].toUpperCase().replace(/^GBR$/, "GB") : ""; };
    const sa = sfx(ref.horse), sb = g.runs.map((r) => sfx(r.horse)).find(Boolean);
    if (!sa || sa === "AUS" || sa === "AUST") return [];
    if (sb && sa !== sb) return [];
    // and imports race here within about 18 months of their last start overseas
    if (gap > 550) return [];
    return g.runs;
  }
  // after scratchings the barriers move in: drew 3 with 1 and 2 scratched -> jumps from 1. Done for results too (the
  // results list the drawn barrier: 24 drawn with 4 out still says 24); the drawn barrier is kept in barrier_drawn (not shown)
  const adjustBarriers = (card) => {
    const byRace = {}; (card.runs || []).forEach((r) => (byRace[r.race] ||= []).push(r));
    Object.values(byRace).forEach((runs) => {
      const live = runs.filter((r) => !isScr(r) && parseInt(r.barrier, 10) > 0);
      live.forEach((r) => {
        if (r.barrier_drawn == null) r.barrier_drawn = r.barrier;
        const b = parseInt(r.barrier_drawn, 10);
        r.barrier = String(1 + live.filter((o) => parseInt(o.barrier_drawn ?? o.barrier, 10) < b).length);
      });
    });
    return card;
  };
  const barTxt = (r) => dash(r && r.barrier);                                      // the barrier it jumps from now
  const fixHistory = (card) => {
    adjustBarriers(card);
    // oldest horse in each race of the card (3 = a 3yo-only race), for the age-matched averages
    const oldest = {}; (card.runs || []).forEach((r) => { const a = parseInt(r.horse_age, 10) || 0; oldest[r.race] = Math.max(oldest[r.race] || 0, a); });
    (card.runs || []).forEach((r) => { if (r.field_age == null && oldest[r.race]) r.field_age = oldest[r.race]; });
    (card.runs || []).forEach((r) => { const h = card.history && card.history[r.horse_key]; if (!h) return;
      // starts under its other name (Hong Kong renames) were matched on the server: keep them out of the namesake check
      const aka = h.filter((x) => x.aka), own = sameHorse(h.filter((x) => !x.aka), r);
      if (aka.length) AKA[r.horse_key] = [...new Set(aka.map((x) => x.horse_key))];
      // a rename (Arctic Ambition, late Sabatini) carries its old name in aka; a Hong Kong rename carries it as the horse
      if (aka.length) AKANAME[r.horse_key] = aka[0].renamed ? aka[0].aka : aka[0].horse;
      card.history[r.horse_key] = aka.length ? [...own, ...aka].sort((a, b) => b.date.localeCompare(a.date)) : own; }); return card; };
  const AKA = {}, AKANAME = {};
  // a Hong Kong track (Sha Tin, Happy Valley): raced on like an Australian meeting here, with rail and running positions
  const isJPTrack = (code, x) => { const t = track(code, x || {}); return /^(JPN|JAPAN|JP)$/i.test(String(t.state || (x && x.venue_country) || "")) || /-JPN$/i.test(String(code || "")); };
  const isHKTrack = (code, x) => { const t = track(code, x || {}); return /^(HK|HKG|HONG KONG)$/i.test(String(t.state || "")) || /sha tin|happy valley/i.test(t.name || ""); };
  // a Hong Kong horse's earlier (Australian / NZ) name, under its name in the field
  const wasLine = (r) => AKANAME[r.horse_key] ? `<div class="mini hkwas">was <a href="${horseURL(AKANAME[r.horse_key])}">${esc(AKANAME[r.horse_key])}</a></div>` : "";
  const personURL = (type, n) => `person.html?${type === "trainer" ? "trainer" : "jockey"}=${encodeURIComponent(fixName(n))}`;
  // people's names without middle initials: "Fred W Kersley" -> "Fred Kersley" (each partner in "A & B" on its own).
  // Only what's shown changes; links and lookups still use the full name.
  // names a feed spells wrong, shown (and linked) the right way
  const NAME_FIX = { "f graffal": "F Graffard" };
  const fixName = (n) => NAME_FIX[String(n || "").trim().toLowerCase().replace(/\s+/g, " ")] || n;
  // names shown in full where the feed only gives initials (display only: links and lookups keep the feed's name)
  const SHOW_FULL = { "c p lemaire": "Christophe Lemaire", "c lemaire": "Christophe Lemaire", "c-p lemaire": "Christophe Lemaire",
    "f goncalves": "Francisco Goncalves", "a sugawara": "Akira Sugawara" };
  const showFull = (n) => SHOW_FULL[String(n || "").trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ")] || n;
  const pname = (n) => juniorFix(String(showFull(fixName(n)) || "")).replace(/\b([A-Z][a-z]+)-([a-z])/g, (m, x, y) => x + "-" + y.toUpperCase()).split(/(\s*&\s*|\s*,\s*)/).map((part, i) => {
    if (i % 2) return part;
    const w = part.trim().split(/\s+/);
    return w.length < 3 ? part : [w[0], ...w.slice(1, -1).filter((x) => !/^[A-Za-z]\.?$/.test(x)), w[w.length - 1]].join(" ");
  }).join("");
  const personLink = (type, n) => { const t = String(n || "").trim(); return t && t !== "-" && t !== "—" ? `<a class="plink" href="${personURL(type, t)}">${esc(pname(t))}</a>` : "—"; };
  const horseURL = (n, r) => `horse.html?horse=${encodeURIComponent(n)}` + (r && r.track ? "&c=" + countryOf(r) : "")
    + (r && trainerKeys(r.trainer)[0] ? "&t=" + encodeURIComponent(trainerKeys(r.trainer)[0]) : "");
  // every silk the same size: trim the empty space around each picture (they come with different margins) and
  // centre what's left in a square, so the jacket fills the same box everywhere
  const SILK_TRIM = new Map();
  function trimSilk(img) {
    if (img.dataset.trimmed || !img.naturalWidth || /^data:/.test(img.src)) return;
    img.dataset.trimmed = "1";
    const src = img.src, done = SILK_TRIM.get(src);
    if (done) { if (done !== "x") img.src = done; return; }
    const work = (im) => {
      try {
        const w = im.naturalWidth, h = im.naturalHeight, c = document.createElement("canvas"); c.width = w; c.height = h;
        const x = c.getContext("2d"); x.drawImage(im, 0, 0);
        const d = x.getImageData(0, 0, w, h).data;
        // background: see-through, or a solid colour (usually white) that all four corners share
        const px = (i, y) => { const k = (y * w + i) * 4; return [d[k], d[k + 1], d[k + 2], d[k + 3]]; };
        const cs = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)];
        const near = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 40;
        const solid = cs.every((c) => c[3] > 200) && cs.every((c) => near(c, cs[0])) ? cs[0] : null;
        const isBg = (k) => d[k + 3] <= 16 || (solid && Math.abs(d[k] - solid[0]) + Math.abs(d[k + 1] - solid[1]) + Math.abs(d[k + 2] - solid[2]) < 40);
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { if (!isBg((y * w + i) * 4)) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
        if (x1 < 0 || (x0 <= 1 && y0 <= 1 && x1 >= w - 2 && y1 >= h - 2)) { SILK_TRIM.set(src, "x"); return; }   // nothing to trim
        const bw = x1 - x0 + 1, bh = y1 - y0 + 1, side = Math.max(bw, bh), o = document.createElement("canvas"); o.width = o.height = side;
        const ox = o.getContext("2d");
        if (solid) { ox.fillStyle = `rgba(${solid[0]},${solid[1]},${solid[2]},${solid[3] / 255})`; ox.fillRect(0, 0, side, side); }
        ox.drawImage(c, x0, y0, bw, bh, Math.round((side - bw) / 2), Math.round((side - bh) / 2), bw, bh);
        const url = o.toDataURL("image/png"); SILK_TRIM.set(src, url);
        document.querySelectorAll("img").forEach((el) => { if (el.src === src) { el.dataset.trimmed = "1"; el.src = url; } });
      } catch (e) { SILK_TRIM.set(src, "x"); }
    };
    const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => work(im); im.onerror = () => SILK_TRIM.set(src, "x"); im.src = src;
  }
  document.addEventListener("load", (e) => { const t = e.target; if (t && t.tagName === "IMG" && /\/silks\//.test(t.src || "")) trimSilk(t); }, true);
  const silk = (r, big) => r && r.silk ? `<img class="silk${big ? " big" : ""}" src="${esc(r.silk)}" alt="" loading="lazy">` : `<span class="silk none${big ? " big" : ""}"></span>`;
  const dropCell = (r) => `<span class="horsecell">${silk(r)}<a href="${horseURL(r.horse, r)}" data-drop="${esc(r.race + "|" + r.horse_key)}" title="Click for its form · Ctrl/⌘-click for the full page">${esc(r.horse)} <span class="dropcar">▾</span></a></span>`;
  const horseCell = (r) => `<span class="horsecell">${silk(r)}<a href="${horseURL(r.horse, r)}">${esc(r.horse)}</a></span>`;

  // records like "24: 5-3-4"
  // trainer + jockey combo line: "Gerald Egan + Brittany Button: 58 rides · 6 wins · 10.3% · ROI +12.0%"
  // trainer + jockey combo box: names, then rides / wins / strike rate / ROI ($1 on every ride at SP)
  function comboLine(el, trainer, jockey, nextStart) {
    if (!el || !trainer || !jockey || trainer === "—" || jockey === "—") return;
    const box = document.createElement("div"); box.className = "combo";
    const head = `<small>${nextStart ? "Next start" : "Last start"}</small><div class="combonames"><a class="plink" href="person.html?jockey=${encodeURIComponent(jockey)}&trainer=${encodeURIComponent(trainer)}">${esc(pname(trainer))} + ${esc(pname(jockey))}</a></div>`;
    box.innerHTML = head + `<div class="mini">Loading…</div>`; el.prepend(box);
    const stat = (v, l, cls = "") => `<div><b class="${cls}">${v}</b><span>${l}</span></div>`;
    get(`/api/combo?trainer=${encodeURIComponent(trainer)}&jockey=${encodeURIComponent(jockey)}`).then((c) => {
      if (!c.rides) { box.innerHTML = head + `<div class="mini">First time together.</div>`; return; }
      box.innerHTML = head + `<div class="combostats">${stat(c.rides, "Rides")}${stat(c.wins, "Wins")}${stat(c.strike.toFixed(1) + "%", "Strike")}${
        c.roi === null ? "" : stat((c.roi >= 0 ? "+" : "−") + Math.abs(c.roi).toFixed(1) + "%", "ROI", c.roi >= 0 ? "pos" : "neg")}</div>`;
      box.title = `All races in the database. Last 12 months: ${c.last12.rides} rides, ${c.last12.wins} wins. ROI = profit or loss from $1 on every ride at the starting price${c.priced < c.rides ? ` (${c.priced} of the rides had a price)` : ""}.`;
    }).catch(() => box.remove());
  }
  function record(runs) {
    let w = 0, s = 0, t = 0, n = 0;
    for (const r of runs) { const p = pos(r); if (p === null && !r.position) continue; n++; if (p === 1) w++; else if (p === 2) s++; else if (p === 3) t++; }
    return { n, w, s, t, text: n ? `${n}: ${w}-${s}-${t}` : "—", win: n ? (100 * w / n) : 0, place: n ? (100 * (w + s + t) / n) : 0 };
  }
  // last-N figure, newest last: "x21x3", 0 = 10th or worse, x = spell
  function figure(desc, n = 10) {
    const runs = desc.slice(0, n).reverse();
    let out = "";
    runs.forEach((r, i) => {
      if (i > 0 && days(runs[i - 1].date, r.date) >= SPELL_DAYS) out += "x";
      const p = pos(r); out += p === null ? "-" : p >= 10 ? "0" : String(p);
    });
    return out || "—";
  }
  // tag each run (oldest first) as first-up / second-up / third-up
  function upTags(desc) {
    const asc = [...desc].reverse(), tag = new Map();
    asc.forEach((r, i) => {
      if (i === 0 || days(asc[i - 1].date, r.date) >= SPELL_DAYS) tag.set(r, 1);
      else tag.set(r, (tag.get(asc[i - 1]) || 0) + 1);       // 2nd up, 3rd up, 4th up … for the whole preparation
    });
    return tag;
  }
  const near = (a, b, tol = 50) => a !== null && b !== null && Math.abs(a - b) <= tol;

  // a horse's stats from earlier runs (newest first), relative to a run "at"
  // on a finished race the form and records include that race, so a horse that just ran 2nd doesn't read 1: 1-0-0
  const withThisRun = (r, hist) => (parseInt(r.position, 10) > 0 && !isScr(r) ? [r, ...(hist || []).filter((h) => h !== r)] : (hist || []));
  // the class a race is run at, for "runs in this class": BM56, Class 3, Rating 0-58, Maiden, Restricted, G1-G3, Listed.
  // (Open, Handicap, Quality and the like say nothing about the level, so they don't match anything)
  function classKey(r) {
    const g = String(r.race_grade || "").toUpperCase(); if (/^(G[123]|LR)$/.test(g)) return g;
    const t = `${r.class || ""} ${r.race_name || ""}`;
    let m = t.match(/\b(?:BM|Benchmark)\s*(\d{2,3})\b/i); if (m) return "BM" + m[1];
    // Britain calls Group and Listed races "Class 1": the race name says which
    m = t.match(/\bGroup\s*([123])\b|\bG([123])\)/i); if (m) return "G" + (m[1] || m[2]);
    if (/\blisted\b/i.test(t)) return "LR";
    m = t.match(/\bClass\s*(\d)\b|\bCL\s*(\d)\b/i); if (m) return "C" + (m[1] || m[2]);
    m = t.match(/\b(?:Rating|RTG|Rated)\s*(\d+\s*-\s*\d+)/i); if (m) return "R" + m[1].replace(/\s+/g, "");
    m = String(r.class || "").match(/^\s*(\d{1,2})\s*-\s*(\d{2,3})\s*$/); if (m) return "R" + m[1] + "-" + m[2];
    m = t.match(/\bGroup\s*([123])\b/i); if (m) return "G" + m[1];
    if (/\blisted\b/i.test(t)) return "LR";
    if (/\bmaiden\b|\bmdn\b/i.test(t)) return "MDN";
    if (/\brestricted\b|\brst\b/i.test(t)) return "RST";
    return "";
  }
  function horseStats(prior, at) {
    const tags = upTags(prior.concat(at ? [] : []));
    const last = prior[0];
    const d = at ? dist(at) : null;
    return {
      career: record(prior),
      last10: figure(prior, 10), last5: figure(prior, 5),
      dist: at ? record(prior.filter((r) => near(dist(r), d))) : null,
      cls: at && classKey(at) ? record(prior.filter((r) => classKey(r) === classKey(at))) : null,
      going: at ? record(prior.filter((r) => going(r) === going(at))) : null,
      track: at ? record(prior.filter((r) => sameTrack(r.track, at.track))) : null,
      trackDist: at ? record(prior.filter((r) => sameTrack(r.track, at.track) && near(dist(r), d))) : null,
      jockey: at ? record(prior.filter((r) => r.jockey && r.jockey === at.jockey)) : null,
      firstUp: record(prior.filter((r) => tags.get(r) === 1)),
      secondUp: record(prior.filter((r) => tags.get(r) === 2)),
      thirdUp: record(prior.filter((r) => tags.get(r) === 3)),
      thirdUpPlus: record(prior.filter((r) => tags.get(r) >= 3)),
      daysSince: at && last ? days(last.date, at.date) : null,
      last,
    };
  }

  // ------------------------------------------------------------ accounts (email + password, kept on Cloudflare)
  const TOKEN = "tsa-token", EMAIL = "tsa-email";
  const store = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } },
                  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) { /* storage blocked */ } } };
  const loggedIn = () => !!store.get(TOKEN);
  async function api(path, method = "GET", body) {
    const r = await fetch(API + path, { method, headers: { authorization: "Bearer " + store.get(TOKEN), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    // a 401 only signs you out if the account itself says the sign-in has really gone (not a hiccup on one request)
    if (r.status === 401 && path.indexOf("/api/auth/") < 0 && store.get(TOKEN)) {
      const me = await fetch(API + "/api/auth/me", { headers: { authorization: "Bearer " + store.get(TOKEN) } }).catch(() => null);
      if (me && me.status === 401) { store.set(TOKEN, ""); store.set(EMAIL, ""); }
    }
    if (!r.ok) throw new Error(d.error || "Something went wrong (" + r.status + ")");
    return d;
  }  // ---- settings: which states and meeting types you want, kept in this browser and (signed in) with your account
  const PREFKEY = "tsa-prefs", AU_STATES = ["VIC", "NSW", "QLD", "SA", "WA", "TAS", "NT", "ACT"], MTYPES = ["Metro", "Provincial", "Country", "Picnic"];
  const getPrefs = () => { try { return { states: [], types: [], hk: true, intl: true, ...(JSON.parse(localStorage.getItem(PREFKEY) || "{}")) }; } catch (e) { return { states: [], types: [], hk: true, intl: true }; } };
  const prefsSet = (p) => !!(p.states.length || p.types.length || p.nz === false || !p.hk || !p.intl);
  async function savePrefs(p) { try { localStorage.setItem(PREFKEY, JSON.stringify(p)); } catch (e) {} if (loggedIn()) await api("/api/auth/prefs", "POST", p).catch(() => {}); }
  async function syncPrefs() {      // once per visit: the account's settings win over this browser's
    if (!loggedIn()) return; try { if (sessionStorage.getItem("tsa-prefs-sync")) return; sessionStorage.setItem("tsa-prefs-sync", "1"); } catch (e) {}
    const d = await api("/api/auth/prefs").catch(() => null);
    if (d && d.prefs && Object.keys(d.prefs).length) { try { localStorage.setItem(PREFKEY, JSON.stringify(d.prefs)); } catch (e) {} }
    else if (prefsSet(getPrefs())) await api("/api/auth/prefs", "POST", getPrefs()).catch(() => {}); }
  // is this meeting one of mine?
  const isMine = (m, P = getPrefs()) => m.t.aus ? ((!P.states.length || P.states.includes(m.t.state)) && (!P.types.length || P.types.includes(m.t.type)))
    : m.t.nz ? P.nz !== false : isHKTrack(m.track, m) ? P.hk !== false : P.intl !== false;
  // add a "My meetings" button to a page's state filter, and start on it when settings are set
  function myStatesButton() {
    const bar = $("#states"); if (!bar || !prefsSet(getPrefs())) return "ALL";
    const P = getPrefs(), lab = [P.states.length ? P.states.join(" ") : "All states", P.types.length ? P.types.join("/") : ""].filter(Boolean).join(" · ");
    bar.insertAdjacentHTML("afterbegin", `<button class="filter" data-state="MINE" title="From your Account settings: ${esc(lab)}">⭐ My meetings</button>`);
    $$("#states button").forEach((x) => x.classList.toggle("active", x.dataset.state === "MINE"));
    return "MINE";
  }


  // ------------------------------------------------------------ blackbook (this browser's copy; saved to your account when logged in)
  const BOOK = "tsa-blackbook";
  function book() { try { return JSON.parse(localStorage.getItem(BOOK) || "{}"); } catch (e) { return {}; } }
  function saveBook(b) {
    const old = book();
    try { localStorage.setItem(BOOK, JSON.stringify(b)); } catch (e) { /* storage blocked */ }
    if (!loggedIn()) return;
    // send only what changed to the account
    Object.keys(b).forEach((h) => { if (!old[h] || old[h].note !== b[h].note) api("/api/blackbook", "PUT", { horse: h, note: b[h].note || "", added: b[h].added || "" }).catch(() => {}); });
    Object.keys(old).forEach((h) => { if (!b[h]) api("/api/blackbook?horse=" + encodeURIComponent(h), "DELETE").catch(() => {}); });
  }
  // when logged in, the account's blackbook is the one shown
  async function syncBook() {
    if (!loggedIn()) return;
    try { const b = await api("/api/blackbook"); try { localStorage.setItem(BOOK, JSON.stringify(b)); } catch (e) { /* storage blocked */ } } catch (e) { /* offline: keep this browser's copy */ }
  }
  function toggleBook(name) { const b = book(); if (b[name]) delete b[name]; else b[name] = { note: "", added: todayISO() }; saveBook(b); return !!b[name]; }

  function accountUI() {
    const nav = $("header nav"); if (!nav) return;
    let el = $("#acct"); if (!el) { el = document.createElement("span"); el.id = "acct"; nav.after(el); }
    if (loggedIn()) {
      el.innerHTML = `<button class="acctbtn" id="acctmenu">${esc(store.get(EMAIL))} ▾</button><div class="acctdrop hidden" id="acctdrop">
        <a href="blackbook.html">My Blackbook</a><button data-alerts>Email alerts: …</button><button data-pw>Change password</button><button data-out>Log out</button></div>`;
      $("#acctmenu").onclick = (e) => { e.stopPropagation(); $("#acctdrop").classList.toggle("hidden"); };
      document.addEventListener("click", () => $("#acctdrop") && $("#acctdrop").classList.add("hidden"));
      $("[data-out]", el).onclick = async () => { await api("/api/auth/logout", "POST").catch(() => {}); store.set(TOKEN, ""); store.set(EMAIL, ""); store.set(BOOK, ""); location.reload(); };
      $("[data-pw]", el).onclick = () => signIn("password");
      const ab = $("[data-alerts]", el);
      const showA = (on) => ab.textContent = "Email alerts: " + (on ? "On ✓" : "Off");
      api("/api/alerts").then((a) => showA(a.email_alerts)).catch(() => ab.remove());
      ab.onclick = async (e) => { e.stopPropagation(); const now = /On/.test(ab.textContent); showA(!now);
        try { const r = await api("/api/alerts", "POST", { email_alerts: !now }); showA(r.email_alerts); const t = $("#alerton"); if (t) t.checked = r.email_alerts; } catch (x) { showA(now); } };
    } else {
      el.innerHTML = `<button class="acctbtn primary" id="acctlogin">Log in</button>`;
      $("#acctlogin").onclick = () => signIn("login");
    }
  }
  const resetToken = qs("reset");
  function signIn(mode) {
    const box = document.createElement("div");
    box.className = "modalback";
    const draw = () => {
      const pw = mode === "password", forgot = mode === "forgot", reset = mode === "reset";
      if (forgot || reset) {
        box.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><button class="x" title="Close">×</button>
          <h2>${forgot ? "Forgot your password?" : "Choose a new password"}</h2>
          <p class="note">${forgot ? "Enter your email and we'll send you a link to choose a new one." : "Pick a new password for your account (8+ characters)."}</p>
          <form>${forgot ? `<label>Email<input class="field" type="email" name="email" autocomplete="email" required></label>`
            : `<label>New password<input class="field" type="password" name="password" autocomplete="new-password" minlength="8" required></label>`}
            <p class="err hidden"></p><p class="ok hidden"></p><button class="primary" type="submit">${forgot ? "Email me a link" : "Save new password"}</button></form>
          <p class="note swap"><a href="#" data-m="login">Back to log in</a></p></div>`;
        $(".x", box).onclick = () => box.remove();
        $$("[data-m]", box).forEach((a) => a.onclick = (e) => { e.preventDefault(); mode = a.dataset.m; draw(); });
        $("form", box).onsubmit = async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.target)), err = $(".err", box), ok = $(".ok", box), btn = $("button[type=submit]", box);
          btn.disabled = true; err.classList.add("hidden");
          try {
            if (forgot) { const r = await api("/api/auth/forgot", "POST", f); ok.textContent = r.message; ok.classList.remove("hidden"); $("label", box).classList.add("hidden"); btn.classList.add("hidden"); return; }
            const r = await api("/api/auth/reset", "POST", { token: resetToken, password: f.password });
            store.set(TOKEN, r.token); store.set(EMAIL, r.email);
            const local = book(); if (Object.keys(local).length) await api("/api/blackbook", "POST", { book: local }).catch(() => {});
            await syncBook();
            history.replaceState(null, "", location.pathname); location.reload();
          } catch (x) { err.textContent = x.message; err.classList.remove("hidden"); btn.disabled = false; }
        };
        const f0 = $("input", box); if (f0) f0.focus();
        return;
      }
      box.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><button class="x" title="Close">×</button>
        <h2>${pw ? "Change password" : mode === "login" ? "Log in" : "Create an account"}</h2>
        <p class="note">${pw ? "Other devices will be logged out." : "Save your blackbook to your account and see it on any device."}</p>
        <form>${pw ? `<label>Current password<input class="field" type="password" name="old" autocomplete="current-password" required></label>
          <label>New password<input class="field" type="password" name="new" autocomplete="new-password" minlength="8" required></label>`
          : `<label>Email<input class="field" type="email" name="email" autocomplete="email" required></label>
          <label>Password${mode === "signup" ? " <span class='mini'>(8+ characters)</span>" : ""}<input class="field" type="password" name="password" autocomplete="${mode === "signup" ? "new-password" : "current-password"}" minlength="${mode === "signup" ? 8 : 1}" required></label>`}
          <p class="err hidden"></p><button class="primary" type="submit">${pw ? "Change password" : mode === "login" ? "Log in" : "Create account"}</button></form>
        ${pw ? "" : `<p class="note swap">${mode === "login" ? "<a href='#' data-m='forgot'>Forgot password?</a> · New here? <a href='#' data-m='signup'>Create an account</a>" : "Already have one? <a href='#' data-m='login'>Log in</a>"}</p>`}
        ${mode === "signup" ? `<p class="mini" style="margin:6px 0 0">We only use your email to sign you in and for the alerts you choose. <a href="privacy.html" target="_blank">Privacy</a></p>` : ""}</div>`;
      $(".x", box).onclick = () => box.remove();
      $$("[data-m]", box).forEach((a) => a.onclick = (e) => { e.preventDefault(); mode = a.dataset.m; draw(); });
      $("form", box).onsubmit = async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target)), err = $(".err", box), btn = $("button[type=submit]", box);
        btn.disabled = true; err.classList.add("hidden");
        try {
          const r = await api(pw ? "/api/auth/password" : "/api/auth/" + mode, "POST", f);
          store.set(TOKEN, r.token); store.set(EMAIL, r.email);
          if (!pw) {
            // bring the horses saved in this browser into the account
            const local = book(); if (Object.keys(local).length) await api("/api/blackbook", "POST", { book: local }).catch(() => {});
            await syncBook();
          }
          location.reload();
        } catch (x) { err.textContent = x.message; err.classList.remove("hidden"); btn.disabled = false; }
      };
      const first = $("input", box); if (first) first.focus();
    };
    draw();
    box.onclick = (e) => { if (e.target === box) box.remove(); };
    document.body.appendChild(box);
  }

  // ------------------------------------------------------------ shared UI
  function tabs(container) {
    const root = typeof container === "string" ? $(container) : container;
    if (!root) return;
    $$("button", root).forEach((b) => b.onclick = () => {
      $$("button", root).forEach((x) => x.classList.toggle("active", x === b));
      $$("[data-tabcontent]").forEach((p) => p.classList.toggle("hidden", p.dataset.tabcontent !== b.dataset.panel));
    });
  }
  const loading = (el) => { if (el) el.innerHTML = `<div class="loading">Loading…</div>`; };
  const fail = (el, e) => { if (el) el.innerHTML = `<div class="error">Couldn't load the data (${esc(e.message || e)}). Try refreshing.</div>`; };
  const groupBy = (arr, f) => arr.reduce((m, x) => { const k = f(x); (m[k] ||= []).push(x); return m; }, {});

  // ------------------------------------------------------------ interactive speed map
  // Starting positions: actual settling position (results) or predicted from the last 5 runs (upcoming).
  // You can drag horses between columns / reorder them, and choose the pace. Saved per race in this browser.
  const COLS = ["Leaders", "On pace", "Midfield", "Back"];
  const PACES = ["Slow", "Moderate", "Genuine", "Fast"];
  // how each pace treats each column: + helps, - hurts
  const PACE_FX = { Slow: [2, 1, -1, -2], Moderate: [1, 1, 0, -1], Genuine: [0, 1, 1, 0], Fast: [-2, -1, 1, 2] };
  const MAPKEY = "tsa-speedmaps";
  // which way they go round: NSW, QLD (and Hong Kong) race clockwise; VIC, SA, TAS, WA, NT anticlockwise.
  // Seen from the grandstand, clockwise runners pass right-to-left (leaders on the left), anticlockwise left-to-right.
  // Britain and Ireland go by the track (from geegeez.co.uk's course lists): R = right-handed (clockwise), L = left-handed
  // (anticlockwise), S = straight. France: the main tracks only.
  const EU_DIR = { aintree: "L", ascot: "R", ayr: "L", bangor: "L", bath: "L", beverley: "R", brighton: "L", carlisle: "R", cartmel: "L", catterick: "L",
    chelmsford: "L", cheltenham: "L", chepstow: "L", chester: "L", doncaster: "L", epsom: "L", exeter: "R", fakenham: "L", ffoslas: "L", fontwell: "L",
    goodwood: "R", hamilton: "R", haydock: "L", hereford: "R", hexham: "L", huntingdon: "R", kelso: "L", kempton: "R", leicester: "R", lingfield: "L",
    ludlow: "R", marketrasen: "R", musselburgh: "R", newbury: "L", newcastle: "L", newmarket: "R", newtonabbot: "L", nottingham: "L", perth: "R",
    plumpton: "L", pontefract: "L", redcar: "L", ripon: "R", salisbury: "R", sandown: "R", sedgefield: "L", southwell: "L", stratford: "L", taunton: "R",
    thirsk: "L", towcester: "R", uttoxeter: "L", warwick: "L", wetherby: "L", wincanton: "R", windsor: "R", wolverhampton: "L", worcester: "L",
    yarmouth: "L", greatyarmouth: "L", york: "L",
    ballinrobe: "R", bellewstown: "L", clonmel: "R", cork: "R", curragh: "R", thecurragh: "R", downroyal: "R", downpatrick: "R", dundalk: "L",
    fairyhouse: "R", galway: "R", gowranpark: "R", gowran: "R", kilbeggan: "R", killarney: "L", laytown: "S", leopardstown: "L", limerick: "R",
    listowel: "L", naas: "L", navan: "L", punchestown: "R", roscommon: "R", sligo: "R", thurles: "R", tipperary: "L", tramore: "R", wexford: "L",
    parislongchamp: "R", longchamp: "R", chantilly: "R", deauville: "R", saintcloud: "L", auteuil: "L" };
  const euDir = (r) => { const t = track((r || {}).track, r || {}); if (t.aus) return "";
    const k = String(t.name || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z]/g, "");
    if (EU_DIR[k]) return EU_DIR[k];
    const hit = Object.keys(EU_DIR).filter((x) => x.length >= 4 && k.startsWith(x)).sort((a, b) => b.length - a.length)[0];
    return hit ? EU_DIR[hit] : ""; };
  const isClockwise = (r) => { const t = track((r || {}).track, r || {}); const st = String(t.state || "").toUpperCase();
    const eu = euDir(r); if (eu) return eu === "R";
    return st === "NSW" || st === "QLD" || isHKTrack((r || {}).track, r || {}); };
  const loadMaps = () => { try { return JSON.parse(localStorage.getItem(MAPKEY) || "{}"); } catch (e) { return {}; } };
  const saveMaps = (m) => { try { localStorage.setItem(MAPKEY, JSON.stringify(m)); } catch (e) { /* storage blocked */ } };

  function initialPlacement(runs, history, upcoming) {
    const live = runs.filter((r) => !isScr(r));
    let est;
    if (upcoming) {
      est = live.map((r) => {
        const prior = ((history || {})[r.horse_key] || []).slice(0, 5)
          .map((h) => { const p = num(h.pos_800) ?? num(h.pos_400), n = num(h.starters); return p && n ? (p - 1) / Math.max(1, n - 1) : null; })
          .filter((x) => x !== null);
        return { r, v: prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : null };
      });
    } else {
      const n = live.length;
      est = live.map((r) => { const p = num(r.pos_800) ?? num(r.pos_400); return { r, v: p ? (p - 1) / Math.max(1, n - 1) : null }; });
    }
    const col = (v) => v === null ? 2 : v < .2 ? 0 : v < .45 ? 1 : v < .75 ? 2 : 3;   // no data: midfield
    const out = {};
    est.sort((a, b) => (a.v ?? .6) - (b.v ?? .6)).forEach((e, i) => out[e.r.horse_key] = { c: col(e.v), o: i, guess: e.v === null });
    if (upcoming) {   // within each column, horses sit in barrier order: lowest barrier on the rail (top)
      const bar = Object.fromEntries(live.map((r) => [r.horse_key, num(r.barrier) ?? 99]));
      [0, 1, 2, 3].forEach((c) => Object.keys(out).filter((k) => out[k].c === c)
        .sort((a, b) => bar[a] - bar[b] || out[a].o - out[b].o).forEach((k, i) => out[k].o = i));
    }
    return out;
  }
  function suggestPace(place) {
    const leaders = Object.values(place).filter((p) => p.c === 0).length, pace = Object.values(place).filter((p) => p.c <= 1).length;
    return leaders >= 4 || pace >= 7 ? "Fast" : leaders === 3 ? "Genuine" : leaders <= 1 ? "Slow" : "Moderate";
  }



  // ------------------------------------------------------------ finishing order: finishers 1st..last, then BD / F / FTF / LR etc.
  const byFinish = (runs) => [...runs].sort((a, b) => (isScr(a) - isScr(b)) || ((pos(a) || 999) - (pos(b) || 999)));
  // winners show what they won by: the second horse's margin (from the server, or from the race's own runners)
  const winBy = (r, all) => r.win_margin || ((all || []).find((x) => pos(x) === 2 && num(x.margin)) || {}).margin || "";
  const marginTxt = (r, all) => { const p = pos(r), m = num(r.margin);
    if (p === 1) { const w = winBy(r, all);
      // in a result the 2nd's margin already says how far it won: the winner's cell stays empty (the time is above the race)
      if (all && all.some((x) => pos(x) === 2)) { const pr = marginPair(all); return pr ? `<span class="winby" title="Won by ${esc(mgn(w) || "")} lengths${pr.includes("×") ? ", and the 2nd was " + esc(pr.split("× ")[1]) + " clear of the 3rd" : ""}">${esc(pr)}</span>` : `<span class="mini" title="The winner">—</span>`; }
      return w ? `<span class="winby" title="Won by ${esc(w)} lengths">${esc(w)}L</span>` : "—"; }
    return !p || !m ? "—" : mgn(r.margin) + "L"; };

  // ------------------------------------------------------------ above a race: where winners settle here, and winners out of the race
  const SETTLE = ["Leader", "On Pace", "Midfield", "Off Pace", "Backmarker"];
  const extrasCache = {};
  function sameTrackCodes(code, r) {
    const t = track(code, r), k = nameKey(t.name);
    return [...new Set([String(code).toUpperCase(), ...Object.keys(TRACKS).filter((c) => nameKey(TRACKS[c][0]) === k && AU.has(TRACKS[c][1]) === t.aus)])].slice(0, 6);
  }
  const ordinal = (n) => { const v = n % 100; return n + (v >= 11 && v <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"); };
  // where the first three settled in this race (and where they were at the 400m)
  function placedSettled(box, runs) {
    if (!box) return;
    const live = runs.filter((r) => !isScr(r)), field = live.length;
    const dist = num((runs[0] || {}).distance);
    const at = (v) => { const n = parseInt(v, 10); return n > 0 ? n : null; };
    const bucket = (s, n) => s === 1 ? "Leader" : n < 2 ? "" : (s - 1) / (n - 1) <= 0.25 ? "On Pace" : (s - 1) / (n - 1) <= 0.55 ? "Midfield" : (s - 1) / (n - 1) <= 0.8 ? "Off Pace" : "Backmarker";
    const top = [1, 2, 3].map((p) => live.find((r) => pos(r) === p)).filter(Boolean).map((r) => {
      const n = parseInt(r.starters, 10) || field, s = dist >= 1400 && at(r.pos_1200) ? at(r.pos_1200) : at(r.pos_800);
      return { r, n, s, p400: at(r.pos_400) };
    });
    if (!top.length || !top.some((x) => x.s || x.p400)) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="placed"><p class="settlehead mini"><b>Where the placegetters settled</b> · settled = position at the ${dist >= 1400 ? "1200m" : "800m"}</p>
      <div class="placedrow">${top.map((x) => `<div><span class="mini">${posLabel(x.r)}</span><span class="pname"><a href="${horseURL(x.r.horse, x.r)}"><b>${esc(x.r.horse)}</b></a>${num(x.r.barrier) ? ` <span class="pbar" title="Barrier">(${num(x.r.barrier)})</span>` : ""}</span>
        <span>${x.s ? `Settled <b>${ordinal(x.s)}</b> of ${x.n} · <b>${bucket(x.s, x.n)}</b>` : "Settled: not recorded"}</span>
        <small>${x.p400 ? `${ordinal(x.p400)} at the 400m` : ""}</small></div>`).join("")}</div></div>`;
  }
  // a meeting's results (winner, time, rating, placegetters, the meetings either side), fetched once per meeting
  const MRES = {};
  const meetingResults = (t, d) => MRES[String(t).toUpperCase() + "|" + d] ||= get(`/api/meeting-results?track=${encodeURIComponent(t)}&date=${d}`).catch(() => null);
  const goingShort = (g, n) => { const w = String(g || "").trim(); if (!w) return ""; const k = /^syn/i.test(w) ? "Syn" : w[0].toUpperCase(); return k + (n && k !== "Syn" ? n : ""); };
  // a run's going, short (G4, S5, H8, Syn) with the full rating on hover
  const goCode = (h) => { const full = goingLabel(h); if (!full) return "—"; const c = goingShort(going(h), h.track_condition_numeric && h.track_condition_numeric !== "0" ? h.track_condition_numeric : "");
    return `<span title="${esc(full)}">${esc(c || full)}</span>`; };
  // the gear changes that matter, in bold: blinkers / visors / winkers first time or again, gelded, bar plates or Equicast off
  const KEY_GEAR = /\b(blinkers?|visors?|winkers?)\b.*\b(first time|1st time|again|back on|re-?fitted)\b|\bgelded\b|\b(egg ?bar|half ?bar|bar) plates?\b.*\b(off|removed)\b|\bequicast\b.*\b(off|removed)\b/i;
  const gearHi = (g) => String(g || "").split(/\s*[,;]\s*/).filter(Boolean).map((x) => KEY_GEAR.test(x) ? `<b class="keygear">${esc(x)}</b>` : esc(x)).join(", ");
  // a line in a horse's form where it changed stables: the runs below it were for the old trainer
  const stableRow = (h, older, cols) => older && h.trainer && older.trainer && !sameStable(h.trainer, older.trainer)
    ? `<tr class="rbbreak stablebrk"><td colspan="${cols}"><span>New stable: ${esc(pname(h.trainer))} <small>(ex ${esc(pname(older.trainer))})</small></span></td></tr>` : "";
  // a person's name as a link to their page (jockey / trainer), short form for jockeys in the racebook
  const pLink = (type, n, short) => { const t = String(n || "").trim(); if (!t || t === "-" || t === "—") return "";
    return `<a class="rblink plink" href="${personURL(type, t)}">${esc(short ? shortJ(t) : pname(t))}</a>`; };
  // the winning time, how it compares with the other races over the trip today, and the track rating race by race
  async function raceTimeBox(box, r0, all) {
    if (!box) return;
    const M = await meetingResults(r0.track, r0.date); if (!M || !M.races) return;
    // each winner against the average winner of its class here (track, distance, going), and the day's average of those:
    // a track racing quick or slow
    const avgs = all ? await get("/api/avgtimes?tracks=" + encodeURIComponent(String(r0.track).toUpperCase())).catch(() => ({})) : {};
    const winOf = (n) => (all || []).find((r) => Number(r.race) === Number(n) && pos(r) === 1);
    const Lof = (n) => { const w = winOf(n); return w ? lengthsVsAvg(w, avgs) : null; };
    const Ls = M.races.map((x) => Lof(x.race)).filter((v) => v !== null), dayL = Ls.length >= 2 ? Math.round(Ls.reduce((a, b) => a + b, 0) / Ls.length * 10) / 10 : null;
    const Lt = (v) => v === null ? "" : `<span class="${v > 0 ? "pos" : v < 0 ? "neg" : ""}">${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}L</span>`;
    const me = M.races.find((x) => Number(x.race) === Number(r0.race)); if (!me) { box.innerHTML = ""; return; }
    const w = me.placed.find((p) => String(p.pos) === "1"); const t = w && timeSecs(w.time);
    const cls = (x) => esc(classLabel({ class: x.class, race_grade: x.race_grade, race_name: x.race_name }) || "");
    const same = M.races.filter((x) => x !== me && num(x.distance) === num(me.distance)).map((x) => ({ x, w: x.placed.find((p) => String(p.pos) === "1") }))
      .map((o) => ({ ...o, t: o.w && timeSecs(o.w.time) })).filter((o) => o.t);
    const diff = (a) => { if (!t) return ""; const d = a - t; return Math.abs(d) < 0.005 ? "same time" : `${d > 0 ? "−" : "+"}${(Math.abs(d) / SECS_PER_LENGTH).toFixed(1)}L, ${Math.abs(d).toFixed(2)}s ${d > 0 ? "slower" : "quicker"}`; };
    const myL = Lof(r0.race);
    const changed = new Set(M.races.map((x) => goingShort(x.going, x.rating))).size > 1;
    box.innerHTML = `<div class="rtime">
      <p><b>Winning time ${t ? runTime(w.time) : "—"}</b> <span class="mini">${cls(me)}</span>${myL !== null ? ` · ${Lt(myL)} <span class="mini">vs the average ${cls(me)} winner here</span>` : ""}${me.going ? ` · ${esc(goingShort(me.going, me.rating))}` : ""}${w && w.pir && (w.pir[0] || w.pir[1]) ? ` · winner's run ${esc(pirTxt({ pos_800: w.pir[0], pos_400: w.pir[1] }))}` : ""}</p>
      ${same.length ? `<p class="mini">Other ${num(me.distance)}m races today: ${same.map((o) => `<a href="${raceURL({ track: r0.track, date: r0.date, race: o.x.race })}">R${o.x.race}</a> ${cls(o.x)} <b>${runTime(o.w.time)}</b>${t ? ` <span class="mini">(${diff(o.t)})</span>` : ""}`).join(" · ")}</p>` : ""}
      ${Ls.length >= 2 ? `<p class="mini">Every race today against its class average: ${M.races.map((x) => ((v) => v === null ? "" : `<span class="${Number(x.race) === Number(r0.race) ? "rtnow" : ""}">R${x.race} ${cls(x)} ${Lt(v)}</span>`)(Lof(x.race))).filter(Boolean).join(" · ")} · <b>track average ${Lt(dayL)}</b>${dayL !== null && Math.abs(dayL) >= 1.5 ? ` <b>(racing ${dayL > 0 ? "quick" : "slow"})</b>` : ""}</p>` : ""}
      <p class="mini">Track through the day${changed ? " <b>(changed)</b>" : ""}: ${M.races.map((x) => `<span class="${Number(x.race) === Number(r0.race) ? "rtnow" : ""}">R${x.race} ${esc(goingShort(x.going, x.rating)) || "—"}</span>`).join(" · ")}</p></div>`;
  }
  // jockey & trainer stats for one race: the trainer's and jockey's last 50 / last 150 / last 12 months / at this track,
  // the jockey-trainer combination, and the jockey on this horse. One request per meeting.
  const jtCache = {};
  async function jtTable(host, trk, date, race) {
    if (!host) return;
    loading(host);
    const k = String(trk).toUpperCase() + "|" + date;
    let d; try { d = await (jtCache[k] ||= get(`/api/jt-stats?track=${encodeURIComponent(trk)}&date=${date}&v=3`)); } catch (e) { delete jtCache[k]; return fail(host, e); }
    const rs = d.runners.filter((r) => Number(r.race) === Number(race)).sort((a, b) => (parseInt(a.number) || 99) - (parseInt(b.number) || 99));
    if (!rs.length) { host.innerHTML = `<p class="pad mini">No runners for this race yet.</p>`; return; }
    const cell = (s, what) => {
      if (!s) return `<td class="jt none">—</td>`;
      const wp = Math.round(100 * s.w / s.r), pp = Math.round(100 * s.p / s.r), small = s.r < 5;
      const cls = (wp >= 20 ? "hot" : wp >= 14 ? "warm" : wp < 6 && !small ? "cold" : "") + (small ? " few" : "");
      return `<td class="jt ${cls}" title="${esc(what)}: ${s.w} win${s.w === 1 ? "" : "s"} and ${s.p} placing${s.p === 1 ? "" : "s"} from ${s.r} (${wp}% win, ${pp}% place)${s.pw ? ` · wins worth $${Math.round(s.pw / 1000)}k on average` : ""}"><b>${s.w}/${s.r}</b><small>${wp}%</small>${s.pw ? `<small class="pw">$${s.pw >= 1e6 ? (s.pw / 1e6).toFixed(1) + "m" : Math.round(s.pw / 1000) + "k"}/win</small>` : ""}</td>`;
    };
    const JTK = ["t50", "t150", "t12", "tTrk", "jt12", "jtTrk", "jh", "j50", "j150", "j12", "jTrk"];
    const greens = (r) => JTK.filter((k) => r[k] && r[k].r && 100 * r[k].w / r[k].r >= 14).length;
    host.innerHTML = `<div class="tablewrap"><table class="jttable"><thead><tr><th>No.</th><th class="name">Horse</th><th title="How many of the eleven figures are green (14%+ wins), small samples included">Greens</th><th class="name">Trainer</th>
        <th title="Trainer's last 50 runners">T 50</th><th title="Trainer's last 150 runners">T 150</th><th title="Trainer's last 12 months">T 12m</th><th title="Trainer at this track, last 12 months">T @ Trk</th>
        <th title="This jockey and trainer together, last 12 months, any track">J/T 12m</th><th title="This jockey and trainer together at this track, last 12 months">J/T @ Trk</th>
        <th class="name">Jockey</th><th title="This jockey on this horse, whole career">J/H</th><th title="Jockey's last 50 rides">J 50</th><th title="Jockey's last 150 rides">J 150</th><th title="Jockey's last 12 months">J 12m</th><th title="Jockey at this track, last 12 months">J @ Trk</th></tr></thead><tbody>
      ${rs.map((r) => `<tr><td>${esc(r.number || "")}</td><td class="name"><a href="${horseURL(r.horse)}"><b>${esc(r.horse)}</b></a></td><td class="jtg${greens(r) >= 6 ? " hot" : greens(r) >= 3 ? " warm" : ""}"><b>${greens(r)}</b></td>
        <td class="name">${r.trainer ? personLink("trainer", r.trainer) : "—"}</td>${cell(r.t50, "Trainer's last 50")}${cell(r.t150, "Trainer's last 150")}${cell(r.t12, "Trainer, last 12 months")}${cell(r.tTrk, "Trainer at this track, 12 months")}
        ${cell(r.jt12, "Jockey & trainer together, 12 months")}${cell(r.jtTrk, "Jockey & trainer together at this track, 12 months")}
        <td class="name">${r.jockey ? personLink("jockey", r.jockey) : "—"}</td>${cell(r.jh, "Jockey on this horse")}${cell(r.j50, "Jockey's last 50")}${cell(r.j150, "Jockey's last 150")}${cell(r.j12, "Jockey, last 12 months")}${cell(r.jTrk, "Jockey at this track, 12 months")}</tr>`).join("")}
      </tbody></table></div>
      <p class="note pad">Click any heading to sort: highest first, again for lowest, a third time for the usual order. Wins / runners, with the win % under it. Last 50 = current form, last 150 = the longer run, 12 months = the benchmark. Green = 14%+ wins, darker green = 20%+, whatever the sample: figures from fewer than 5 runners are in italics so you can judge them. Greens = how many green figures each runner has. Hover any figure for placings.</p>`;
  }
  // J & T Stats: click a heading to sort by it (win %, then wins; names A-Z)
  document.addEventListener("click", (e) => {
    const th = e.target.closest && e.target.closest(".jttable thead th"); if (!th) return;
    const table = th.closest("table"), tb = table.tBodies[0], i = th.cellIndex;
    const rows = [...tb.rows]; rows.forEach((r, k) => { if (r.dataset.ord === undefined) r.dataset.ord = String(k); });
    const cur = table.dataset.sortCol === String(i) ? Number(table.dataset.sortDir) : 0, dir = cur === 0 ? -1 : cur === -1 ? 1 : 0;
    table.dataset.sortCol = String(i); table.dataset.sortDir = String(dir);
    const val = (r) => { const c = r.cells[i]; if (!c) return null;
      if (c.classList.contains("jt")) { const b = c.querySelector("b"), m = b && b.textContent.match(/(\d+)\/(\d+)/); if (!m) return null;
        const w = +m[1], n = +m[2]; return n ? w / n + w / 1e4 : null; }               // win %, ties broken by wins
      const t = c.textContent.trim(); return /^\d+$/.test(t) ? Number(t) : t.toLowerCase(); };
    rows.sort((a, b) => {
      if (!dir) return a.dataset.ord - b.dataset.ord;
      const x = val(a), y = val(b);
      if (x === null || y === null) return (x === null) - (y === null) || a.dataset.ord - b.dataset.ord;
      if (typeof x === "string") return (dir < 0 ? 1 : -1) * x.localeCompare(y);       // names: A-Z first
      return (dir < 0 ? y - x : x - y) || a.dataset.ord - b.dataset.ord;               // ▾ highest first, ▴ lowest first
    }).forEach((r) => tb.appendChild(r));
    table.querySelectorAll("thead .rsind").forEach((x) => x.remove());
    if (dir) th.insertAdjacentHTML("beforeend", `<span class="rsind">${dir < 0 ? " ▾" : " ▴"}</span>`);
  });
  async function raceExtras(host, runs, allRuns, up) {
    const r0 = runs[0], d = r0.date, code = String(r0.track).toUpperCase(), tr = track(r0.track, r0), dist = num(r0.distance);
    host.innerHTML = `<div class="extras"><div data-settle><p class="mini">Loading where winners settle…</p></div>${up ? "" : `<div data-rtime></div><div data-placed></div><div data-wout></div>`}</div>`;
    if (!up) { placedSettled($("[data-placed]", host), runs); raceTimeBox($("[data-rtime]", host), r0, allRuns); }
    const key = code + "|" + d;
    const c = (extrasCache[key] ||= {
      settled: get(`/api/settled?tracks=${encodeURIComponent(sameTrackCodes(r0.track, r0).join(","))}&dists=${[...new Set(allRuns.map((r) => num(r.distance)).filter(Boolean))].join(",")}`).catch(() => ({})),
      wout: up ? Promise.resolve([]) : get(`/api/winners-out?track=${encodeURIComponent(r0.track)}&date=${d}`).catch(() => []),
    });
    const st = (await c.settled)[dist];
    const box = $("[data-settle]", host); if (!box) return;
    if (!st || st.races < 5) box.innerHTML = `<p class="mini settlehead">Where winners settle at ${esc(tr.name)} ${dist || ""}m: not enough races here yet${st && st.races ? ` (${st.races})` : ""}.</p>`;
    else {
      const best = Math.max(...SETTLE.map((k) => st[k]));
      box.innerHTML = `<p class="mini settlehead">Where winners settled · <b>${esc(tr.name)} ${dist}m</b> · ${st.races} races</p><div class="settle">${SETTLE.map((k) =>
        `<div class="${st[k] === best ? "top" : ""}"><span>${k}</span><b>${Math.round(100 * st[k] / st.races)}%</b><small>${st[k]} win${st[k] === 1 ? "" : "s"}</small></div>`).join("")}</div>`;
    }
    if (up) return;
    // winners out: each horse from this race that has won since, counted once
    const rows = (await c.wout).filter((x) => Number(x.race) === Number(r0.race));
    const wb = $("[data-wout]", host); if (!wb) return;
    const out = [];
    runs.forEach((r) => {
      const wins = rows.filter((x) => x.horse_key === r.horse_key).map((x) => ({ ...x, position: "1", race: x.wrace }));
      if (!wins.length) return;
      const mine = sameHorse([r, ...wins], r).filter((x) => x !== r && wins.includes(x));   // same name, different horse? leave its wins out
      if (mine.length) out.push({ r, first: mine.sort((a, b) => a.date.localeCompare(b.date))[0], n: mine.length });
    });
    out.sort((a, b) => a.first.date.localeCompare(b.first.date));
    const live = runs.filter((r) => !isScr(r)).length;
    wb.innerHTML = `<div class="wout"><p class="settlehead mini"><b>${out.length} winner${out.length === 1 ? "" : "s"} out of this race</b> · ${out.length} of ${live} runners have won since</p>
      ${out.length ? `<ul>${out.map((o) => `<li><a href="${horseURL(o.r.horse, o.r)}"><b>${esc(o.r.horse)}</b></a> <span class="mini">(${posLabel(o.r)} here)</span> — won ${fmtDate(o.first.date)} at
        <a href="${raceURL(o.first)}">${esc(track(o.first.track, o.first).name)}</a> <span class="mini">${esc(classLabel(o.first) || "")}${o.n > 1 ? ` · ${o.n} wins since` : ""}</span></li>`).join("")}</ul>`
        : `<p class="mini" style="margin:4px 0 0">None yet.</p>`}</div>`;
  }

  // ---- barrier trials and jump-outs (kept apart from race form): the horse page's Trials tab
  // ---- the season's top 100 earners (Australian racing from 1 August): everyone, 2yos, 3yos, 4yo+ (the horse page's front)
  async function topEarners(after) {
    if (!after) return;
    const box = document.createElement("section"); box.className = "panel"; box.id = "topearn"; after.insertAdjacentElement("afterend", box);
    box.innerHTML = `<div class="panelhead">Top 100 earners this season</div><p class="pad note">Adding up the season…</p>`;
    const today = todayISO(), y0 = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 8 ? 1 : 0);
    let season = y0, age = "all", sortK = "prize", D = {};
    const load = async () => D[season] ||= await get(`/api/top-earners?season=${season}`).catch(() => null);
    const draw = async () => {
      const X = await load();
      if (!X || !X.lists) { box.innerHTML = `<div class="panelhead">Top 100 earners</div><p class="pad note">Couldn't load that just now.</p>`; return; }
      const L = [...(X.lists[age] || [])].sort((a, b) => sortK === "prize" ? b.prize - a.prize : sortK === "w" ? b.w - a.w || b.prize - a.prize : sortK === "st" ? b.st - a.st : sortK === "sr" ? (b.w / b.st) - (a.w / a.st) : 0);
      const th = (k, l) => `<th class="sortth${sortK === k ? " on" : ""}" data-k="${k}">${l}${sortK === k ? " ▾" : ""}</th>`;
      const sexW = { C: "colt", F: "filly", G: "gelding", H: "horse", M: "mare", R: "rig" };
      box.innerHTML = `<div class="panelhead tkhead"><span>Top 100 earners · ${X.season}/${String(X.season + 1).slice(2)} season <span class="mini">(Australian racing, ${fmtDate(X.from)} to ${fmtDate(X.to)})</span></span>
        <span><span class="seg">${[["all", "All"], ["2", "2yo"], ["3", "3yo"], ["4", "4yo+"]].map(([k, l]) => `<button class="filter ${age === k ? "active" : ""}" data-age="${k}">${l}</button>`).join("")}</span>
        <select class="field" id="teseason">${Array.from({ length: Math.max(1, y0 - 2022) }, (_, i) => y0 - i).map((y) => `<option value="${y}" ${y === season ? "selected" : ""}>${y}/${String(y + 1).slice(2)}</option>`).join("")}</select></span></div>
        <div class="tablewrap"><table class="motab"><thead><tr><th>#</th><th class="name">Horse</th><th>Age / sex</th>${th("st", "Starts")}${th("w", "Record")}${th("sr", "Win %")}${th("prize", "Prize money")}<th class="name">Trainer</th><th class="name">Sire</th><th class="name">Dam (dam's sire)</th></tr></thead><tbody>
        ${L.map((x, i) => `<tr><td>${i + 1}</td><td class="name"><a href="${horseURL(x.horse)}"><b>${esc(x.horse)}</b></a></td><td>${x.age ? x.age + "yo" : ""} ${esc(sexW[x.sex] || "")}</td><td>${x.st}</td>
          <td>${x.w}-${x.s}-${x.t}</td><td>${Math.round(100 * x.w / x.st)}%</td><td><b>$${x.prize.toLocaleString()}</b></td><td class="name">${x.trainer ? personLink("trainer", x.trainer) : ""}</td>
          <td class="name">${esc(x.sire || "")}</td><td class="name">${esc(x.dam || "")}${x.damsire ? ` <span class="mini">(${esc(x.damsire)})</span>` : ""}</td></tr>`).join("") || `<tr><td colspan="10">No earners yet.</td></tr>`}</tbody></table></div>
        <p class="mini pad">Prize money from Australian races this season, as recorded in the results. Record = wins-seconds-thirds. Click a horse for its race record.</p>`;
      box.querySelectorAll("[data-age]").forEach((b) => b.onclick = () => { age = b.dataset.age; draw(); });
      box.querySelectorAll("th[data-k]").forEach((b) => b.onclick = () => { sortK = b.dataset.k; draw(); });
      $("#teseason").onchange = (e) => { season = Number(e.target.value); box.querySelector(".motab")?.classList.add("loading"); draw(); };
    };
    draw();
  }
  let HTRIALS = [];
  async function loadTrials(name, groupRuns, entries) {
    const box = $('[data-tabcontent="trials"]'); if (!box) return;
    let T = [];
    try { T = await get(`/api/trials?horse=${encodeURIComponent(name)}`); } catch (e) { return; }
    // several horses with this name: keep the trials from this one's stables (trials are Australian)
    if (groupRuns) {
      const ks = new Set([...groupRuns, ...entries].flatMap((r) => trainerKeys(r.trainer)));
      const anz = groupRuns.some((r) => regionOf(r) === "ANZ") || (!groupRuns.length && entries.length > 0);   // a newcomer: its own stable's trials
      T = anz ? T.filter((t) => trainerKeys(t.trainer).some((k) => ks.has(k))) : [];
    }
    const b = $('[data-panel="trials"]'); if (b) b.textContent = T.length ? `Trials (${T.length})` : "Trials";
    HTRIALS = T;
    if (!T.length) { box.innerHTML = `<h3>Trial History</h3><p class="note">No barrier trials or jump-outs on record (trials are kept from mid 2024).</p>`; return T; }
    const trs = [...new Set(T.map((t) => String(t.track).toUpperCase()))];
    const avgs = Object.assign({}, ...(await Promise.all(Array.from({ length: Math.ceil(trs.length / 60) }, (_, i) =>
      get("/api/avgtimes?table=trials&tracks=" + encodeURIComponent(trs.slice(i * 60, i * 60 + 60).join(","))).catch(() => ({}))))));
    const kind = (t) => /jump/i.test(t.race_name || "") ? "Jump-out" : "Trial";
    const topTxt = (t) => (t.top || []).filter((x) => x.horse_key !== horseKey(t.horse)).map((x) =>
      `${posLabel(x)} <a href="${horseURL(x.horse)}">${esc(x.horse)}</a>`).join(", ");
    box.innerHTML = `<h3>Trial History</h3><div class="tablewrap"><table><thead><tr><th>Date</th><th>Track</th><th class="name">Trial</th><th>Dist</th><th>Going</th>
      <th>Pos</th><th>Margin</th><th>Time</th><th title="Lengths faster (+) or slower (−) than the average trial winner over this track, distance and going">Average</th><th>Jockey</th><th class="name">Winner / 2nd</th></tr></thead><tbody>${T.map((t) => {
        const p = pos(t), won = p === 1;
        return `<tr><td><a href="trials.html?date=${t.date}&track=${encodeURIComponent(t.track)}" title="All the trials at this venue that day">${fmtDate(t.date)}</a></td><td>${esc(track(t.track, t).name)}</td>
          <td class="name">${esc(raceName(t.race_name) || kind(t))}${/tri?a?l|trl|jump/i.test(t.race_name || "") ? "" : ` <span class="mini">${kind(t)}</span>`}</td><td>${dash(t.distance)}</td><td>${esc(goingLabel(t)) || "—"}</td>
          <td><b>${p ? posLabel(t) : dash(t.position)}</b>${t.starters ? `<span class="mini">/${esc(t.starters)}</span>` : ""}</td>
          <td>${won ? "—" : t.margin ? esc(mgn(t.margin)) + "L" : "—"}</td><td>${runTime(t.finish_time) !== "—" ? (/time_estimated/.test(t.extra || "") ? `<span title="Worked out from the winner's time and the margin (0.17s a length)">≈${runTime(t.finish_time)}</span>` : runTime(t.finish_time)) : (t.top || [])[0] && runTime(t.top[0].finish_time) !== "—" ? `<span class="mini" title="Winner's time">${runTime(t.top[0].finish_time)} (w)</span>` : "—"}</td>${vsAverage(t, avgs, "trials")}
          <td>${personLink("jockey", t.jockey)}</td><td class="name">${topTxt(t) || "—"}</td></tr>`; }).join("")}</tbody></table></div>
      <p class="mini">Average = lengths faster (green) or slower (red) than the average trial winner at that track, distance and going (trials only, never mixed with race times). Trials and jump-outs never count in the horse's record, stats or speed figures. ≈ = worked out from the winner's time and the margin, where the horse's own time wasn't recorded.</p>`;
  }

  // ------------------------------------------------------------ track leaders: last 12 months at this track, jockeys and trainers
  async function trackLeaders(host, code, r0, runs) {
    if (!host) return;
    let L; try { L = await get(`/api/track-leaders?track=${encodeURIComponent(sameTrackCodes(code, r0).join(","))}`); } catch (e) { return; }
    if (!L || !L.runs) return;
    const live = runs.filter((r) => !isScr(r));
    const here = { jockey: new Set(live.map((r) => String(personName(r.jockey || "")).toLowerCase())), trainer: new Set(live.map((r) => stableKey(r.trainer))) };
    const isHere = (who, n) => who === "jockey" ? here.jockey.has(String(personName(n)).toLowerCase()) : here.trainer.has(stableKey(n));
    const roiTxt = (v) => v === null ? "—" : (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(1) + "%";
    const list = (who, rows, kind) => rows.length ? `<ol>${rows.map((x) => `<li class="${isHere(who, x.name) ? "here" : ""}"><span class="ln"><a class="plink" href="${personURL(who, x.name)}">${esc(personName(x.name))}</a>${isHere(who, x.name) ? ' <span class="heredot" title="Engaged at this meeting">●</span>' : ""}</span>
      <span class="lv">${kind === "wins" ? `<b>${x.wins}</b> wins <small>${x.rides} · ${x.strike.toFixed(0)}%</small>` : `<b class="${x.roi >= 0 ? "pos" : "neg"}">${roiTxt(x.roi)}</b> <small>${x.wins}/${x.priced}</small>`}</span></li>`).join("")}</ol>` : `<p class="mini">Not enough rides yet.</p>`;
    const tr = track(code, r0);
    host.innerHTML = `<div class="rowbetween"><h3 style="margin:0">${esc(tr.name)} leaders · last 12 months</h3><span class="mini"><span class="heredot">●</span> at this meeting · ROI = $1 on every ride at SP (min ${L.jockeys.minRides} rides) · ${L.runs.toLocaleString()} runners</span></div>
      <div class="leaders">
        <div><h4>Jockeys · most wins</h4>${list("jockey", L.jockeys.wins, "wins")}</div>
        <div><h4>Jockeys · best ROI</h4>${list("jockey", L.jockeys.roi, "roi")}</div>
        <div><h4>Trainers · most wins</h4>${list("trainer", L.trainers.wins, "wins")}</div>
        <div><h4>Trainers · best ROI</h4>${list("trainer", L.trainers.roi, "roi")}</div>
      </div>`;
    host.classList.remove("hidden");
  }

  // ------------------------------------------------------------ the whole meeting at a glance: every jockey and trainer riding /
  // running here today (sortable), the best combinations and current form, and where winners settle over today's distances
  async function meetingOverview(host, t, d, card) {
    if (!host) return;
    const live = card.runs.filter((r) => !isScr(r)); if (!live.length) return;
    // the bar shows straight away (the jockey / trainer figures take a few seconds)
    host.innerHTML = `<div class="panelhead mohead"><span><span class="mocaret">▸</span> The meeting at a glance <span class="mini">· loading…</span></span></div>`; host.classList.remove("hidden");
    let J; try { J = await get(`/api/jt-stats?track=${encodeURIComponent(t)}&date=${d}&v=3`); } catch (e) { J = null; }
    if (!J || !J.runners) { host.innerHTML = `<div class="panelhead mohead"><span><span class="mocaret">▸</span> The meeting at a glance <span class="mini">· couldn't load the figures just now, refresh to try again</span></span></div>`; return; }
    const R = (J && J.runners || []).filter((x) => live.some((r) => Number(r.race) === Number(x.race) && String(r.number) === String(x.number)));
    if (!R.length) { host.innerHTML = `<div class="panelhead mohead"><span><span class="mocaret">▸</span> The meeting at a glance <span class="mini">· no jockey / trainer figures for this meeting yet</span></span></div>`; return; }
    const g0 = going(card.runs[0] || {}), n0 = parseInt((card.runs[0] || {}).track_condition_numeric, 10);
    const gk = /^syn/i.test(g0) ? "syn" : n0 >= 6 || /heavy/i.test(g0) ? "wet" : n0 >= 1 ? "dry" : "";
    const dists = [...new Set(live.map((r) => num(r.distance)).filter(Boolean))].sort((a, b) => a - b);
    const codes = sameTrackCodes(t, card.runs[0]).join(",");
    const [S0, S1] = await Promise.all([get(`/api/settled?tracks=${encodeURIComponent(codes)}&dists=${dists.join(",")}`).catch(() => ({})),
      gk ? get(`/api/settled?tracks=${encodeURIComponent(codes)}&dists=${dists.join(",")}&g=${gk}`).catch(() => ({})) : Promise.resolve(null)]);
    const pc = (s) => s && s.r ? Math.round(100 * s.w / s.r) : -1;
    const st = (s) => s && s.r ? `<b>${s.w}/${s.r}</b> <span class="mini">${pc(s)}%${s.p != null ? " · pl " + Math.round(100 * s.p / s.r) + "%" : ""}</span>` : "–";
    // one row per person: the stats are the same on each of their rides, so take the first; races they ride / run in today
    const people = (who) => { const m = new Map();
      for (const x of R) { const n = who === "jockey" ? x.jockey : x.trainer; if (!n) continue; const k = who === "jockey" ? personName(n).toLowerCase() : stableKey(n);
        const o = m.get(k) || m.set(k, { name: n, races: [], x }).get(k); o.races.push(x.race); }
      return [...m.values()].map((o) => ({ ...o, races: [...new Set(o.races)].sort((a, b) => a - b),
        s: who === "jockey" ? { l50: o.x.j50, l150: o.x.j150, y: o.x.j12, trk: o.x.jTrk } : { l50: o.x.t50, l150: o.x.t150, y: o.x.t12, trk: o.x.tTrk } })); };
    const P = { jockey: people("jockey"), trainer: people("trainer") };
    let who = "jockey", sortK = "l50";
    const sv = (o, k) => k === "rides" ? o.races.length : k === "name" ? 0 : pc(o.s[k]);
    const peopleTab = () => { const L = [...P[who]].sort((a, b) => sortK === "name" ? String(a.name).localeCompare(b.name) : sv(b, sortK) - sv(a, sortK) || (b.s[sortK === "rides" ? "l50" : sortK]?.w || 0) - (a.s[sortK === "rides" ? "l50" : sortK]?.w || 0));
      const th = (k, l, tip) => `<th class="sortth${sortK === k ? " on" : ""}" data-k="${k}" title="${tip}">${l}${sortK === k ? " ▾" : ""}</th>`;
      return `<div class="pad mosub"><span class="seg"><button class="filter ${who === "jockey" ? "active" : ""}" data-who="jockey">Jockeys (${P.jockey.length})</button><button class="filter ${who === "trainer" ? "active" : ""}" data-who="trainer">Trainers (${P.trainer.length})</button></span> <span class="mini">Click a heading to sort, best first</span></div>
        <div class="tablewrap"><table class="motab"><thead><tr><th class="name sortth${sortK === "name" ? " on" : ""}" data-k="name">${who === "jockey" ? "Jockey" : "Trainer"}</th>${th("rides", who === "jockey" ? "Rides today" : "Runners today", "How many today, and in which races")}${th("l50", "Last 50", "Wins from the last 50, win and place strike rate")}${th("l150", "Last 150", "Wins from the last 150")}${th("y", "12 months", "The last 12 months")}${th("trk", "@ this track", "The last 12 months at this track")}</tr></thead><tbody>
        ${L.map((o) => `<tr><td class="name"><a class="plink" href="${personURL(who, o.name)}"><b>${esc(pname(o.name))}</b></a></td><td><b>${o.races.length}</b> <span class="mini">${o.races.map((n) => "R" + n).join(" ")}</span></td>
          ${["l50", "l150", "y", "trk"].map((k) => `<td class="${pc(o.s[k]) >= 20 && o.s[k].w >= 2 ? "mogood" : ""}">${st(o.s[k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`; };
    // the best today (2 or more wins in the sample; green at 20%+ strike rate)
    const top = (list, key, n = 5) => list.filter((x) => x[key] && x[key].w >= 2).sort((a, b) => pc(b[key]) - pc(a[key]) || b[key].w - a[key].w).slice(0, n);
    const uniq = (list, kf) => { const seen = new Set(); return list.filter((x) => { const k = kf(x); if (seen.has(k)) return false; seen.add(k); return true; }); };
    const jtList = uniq(R, (x) => personName(x.jockey).toLowerCase() + "|" + stableKey(x.trainer));
    const runsOf = (x, f) => R.filter(f).map((y) => `R${y.race}`).join(" ");
    const card5 = (title, tip, rows) => `<div class="mocard"><h4 title="${esc(tip)}">${title}</h4>${rows.length ? `<ol>${rows.join("")}</ol>` : `<p class="mini">Nothing with 2+ wins in the sample.</p>`}</div>`;
    const li = (main, sub, s) => `<li class="${pc(s) >= 20 ? "mogoodli" : ""}"><span>${main}${sub ? ` <span class="mini">${sub}</span>` : ""}</span><span>${st(s)}</span></li>`;
    const jtSame = (x) => (y) => personName(y.jockey) === personName(x.jockey) && stableKey(y.trainer) === stableKey(x.trainer);
    const best = `<div class="mocards">
      ${card5("Jockey & trainer · together", "This jockey and trainer together, last 12 months", top(jtList, "jt12").map((x) => li(`${esc(shortJ(x.jockey))} / ${esc(pname(x.trainer))}`, runsOf(x, jtSame(x)), x.jt12)))}
      ${card5("Jockey & trainer · at this track", "Together at this track, last 12 months", top(jtList, "jtTrk").map((x) => li(`${esc(shortJ(x.jockey))} / ${esc(pname(x.trainer))}`, runsOf(x, jtSame(x)), x.jtTrk)))}
      ${card5("Jockey on this horse", "The jockey's record on the horse they ride today", top(R, "jh").map((x) => li(`${esc(x.horse)}`, `R${x.race} · ${esc(shortJ(x.jockey))}`, x.jh)))}
      ${card5("Trainers · last 50", "Trainers here today in the best current form: their last 50 runners", top(uniq(R, (x) => stableKey(x.trainer)), "t50").map((x) => li(`<a class="plink" href="${personURL("trainer", x.trainer)}">${esc(pname(x.trainer))}</a>`, runsOf(x, (y) => stableKey(y.trainer) === stableKey(x.trainer)), x.t50)))}
      ${card5("Jockeys · last 50", "Jockeys here today in the best current form: their last 50 rides", top(uniq(R, (x) => personName(x.jockey).toLowerCase()), "j50").map((x) => li(`<a class="plink" href="${personURL("jockey", x.jockey)}">${esc(pname(x.jockey))}</a>`, runsOf(x, (y) => personName(y.jockey) === personName(x.jockey)), x.j50)))}
    </div><p class="mini pad" style="margin:0">Only records with 2 or more wins; shaded green at a 20%+ strike rate.</p>`;
    // where winners settle over each of today's distances, on today's kind of track and on any
    const settleRow = (dd, S, lab) => { const o = S && S[dd]; if (!o || o.races < 3) return `<td colspan="6" class="mini">${lab}: not enough races</td>`;
      const b = Math.max(...SETTLE.map((k) => o[k])); return SETTLE.map((k) => `<td class="${o[k] === b ? "mobest" : ""}">${Math.round(100 * o[k] / o.races)}%</td>`).join("") + `<td class="mini">${o.races}</td>`; };
    const gName = { dry: "Dry (F1–S5)", wet: "Wet (S5–H10)", syn: "Synthetic" }[gk] || "";
    const settle = `<div class="tablewrap"><table class="motab mosettle"><thead><tr><th>Distance</th><th class="name">Track</th>${SETTLE.map((k) => `<th>${k}</th>`).join("")}<th>Races</th></tr></thead><tbody>
      ${dists.map((dd) => `${S1 ? `<tr class="mogo"><td rowspan="2"><b>${dd}m</b><div class="mini">${live.filter((r) => num(r.distance) === dd).map((r) => r.race).filter((v, i, a) => a.indexOf(v) === i).map((n) => "R" + n).join(" ")}</div></td><td class="name"><b>${gName}</b> <span class="mini">today</span></td>${settleRow(dd, S1, gName)}</tr><tr><td class="name mini">Any track</td>${settleRow(dd, S0, "Any")}</tr>`
        : `<tr><td><b>${dd}m</b></td><td class="name mini">Any track</td>${settleRow(dd, S0, "Any")}</tr>`}`).join("")}</tbody></table></div>
      <p class="mini pad" style="margin:0">Where the winners were in the running here (at the 800m, or the 1200m in races of 1400m+), for each distance on today's card. Most common spot in bold.</p>`;
    // a dropdown: closed unless opened (and it stays the way it was left)
    let tab = "people", open = false;
    try { open = localStorage.getItem("fg_moopen") === "1"; } catch (e) {}
    const draw = () => {
      host.innerHTML = `<div class="panelhead mohead" role="button" tabindex="0" aria-expanded="${open}"><span><span class="mocaret">${open ? "▾" : "▸"}</span> The meeting at a glance <span class="mini">· all jockeys & trainers, best today, where winners settle</span></span>
        ${open ? `<span class="seg motabs">${[["people", "All jockeys & trainers"], ["best", "Best today"], ["settle", "Where winners settle"]].map(([k, l]) => `<button class="filter ${tab === k ? "active" : ""}" data-tab="${k}">${l}</button>`).join("")}</span>` : ""}</div>
        ${!open ? "" : tab === "people" ? peopleTab() : tab === "best" ? best : settle}`;
      const hd = host.querySelector(".mohead");
      hd.onclick = (e) => { if (e.target.closest("[data-tab]")) return; open = !open; try { localStorage.setItem("fg_moopen", open ? "1" : "0"); } catch (x) {} draw(); };
      hd.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); hd.onclick(e); } };
      host.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; draw(); });
      host.querySelectorAll("[data-who]").forEach((b) => b.onclick = () => { who = b.dataset.who; draw(); });
      host.querySelectorAll(".motab th[data-k]").forEach((b) => b.onclick = () => { sortK = b.dataset.k; draw(); });
    };
    draw(); host.classList.remove("hidden");
  }
  // ------------------------------------------------------------ rail history: last 5 meetings here, and where the winners came from
  // weather at an Australian track: rain in the last 24 and 48 hours (before now, or before a past race day), now and race day
  const WX = (c) => c === 0 ? ["☀️", "Clear"] : c <= 2 ? ["🌤", "Partly cloudy"] : c === 3 ? ["☁️", "Overcast"] : c <= 48 ? ["🌫", "Fog"] : c <= 57 ? ["🌦", "Drizzle"]
    : c <= 67 ? ["🌧", "Rain"] : c <= 77 ? ["🌨", "Snow"] : c <= 82 ? ["🌦", "Showers"] : c <= 86 ? ["🌨", "Snow showers"] : ["⛈", "Storms"];
  // track map: the course outline from OpenStreetMap, drawn as a picture (main course thick, inner tracks thin)
  async function trackMap(after, code, dists, r0, d) {
    let m; try { m = await get(`/api/track-maps?track=${encodeURIComponent(code)}`); } catch (e) { return; }
    // only maps checked by hand on the track-maps check page (right shape, finish post set) are shown
    if (!m || m.ok !== 1 || !m.finish) return;
    const shapes = (m.shapes || []).filter((x, i) => !(m.hide || []).includes(i));
    if (!shapes.length) return;
    const rings = (x) => [...x.outer, ...(x.inner || [])];
    const all = shapes.flatMap((x) => rings(x).flat()), lat0 = all.reduce((a, p) => a + p[0], 0) / all.length, k = Math.cos(lat0 * Math.PI / 180);
    const xy = (p) => [p[1] * k, -p[0]];
    // fit the main course (others can run off the edge a little)
    const fitPts = rings(shapes[0]).flat().concat(shapes.slice(1).flatMap((x) => rings(x).flat())).map(xy);
    const minX = Math.min(...fitPts.map((p) => p[0])), maxX = Math.max(...fitPts.map((p) => p[0])), minY = Math.min(...fitPts.map((p) => p[1])), maxY = Math.max(...fitPts.map((p) => p[1]));
    const W = 560, H = 320, pad = 14, sc = Math.min((W - 2 * pad) / (maxX - minX || 1), (H - 2 * pad) / (maxY - minY || 1));
    const ox = (W - (maxX - minX) * sc) / 2, oy = (H - (maxY - minY) * sc) / 2;
    const ring = (g, close) => g.map((p, i) => { const [x, y] = xy(p); return `${i ? "L" : "M"}${((x - minX) * sc + ox).toFixed(1)},${((y - minY) * sc + oy).toFixed(1)}`; }).join("") + (close ? "Z" : "");
    const draw = (x, main) => x.kind === "band"
      ? `<path d="${rings(x).map((g) => ring(g, true)).join("")}" fill-rule="evenodd" class="${main ? "tmband" : "tmband2"} ${/gravel|sand|dirt|synth|poly|tapeta/i.test(x.surface) ? "tmsyn" : ""}"/>`
      : `<path d="${ring(x.outer[0], false)}" class="${main ? "tmline" : "tmline2"}"/>`;
    const main = shapes[0], others = shapes.slice(1);
    // starts: walk back from the finish post along the inside rail. The post is set by hand (--track-map-set) or guessed
    // opposite the grandstand; NSW and Queensland race clockwise, everywhere else anticlockwise, unless set
    const sv = (p) => { const [x, y] = xy(p); return [(x - minX) * sc + ox, (y - minY) * sc + oy]; };
    let marks = "", note = "", HOME = null;
    const rail = (main.inner && main.inner.length ? main.inner.reduce((a, g) => (g.length > a.length ? g : a)) : main.outer[0]).slice();
    if (rail.length > 3 && Math.abs(rail[0][0] - rail[rail.length - 1][0]) < 1e-6 && Math.abs(rail[0][1] - rail[rail.length - 1][1]) < 1e-6) rail.pop();
    const mPt = (p) => [p[1] * k * 111320, p[0] * 110540];
    const R = rail.map(mPt), n = R.length, cum = [0];
    for (let i = 0; i < n; i++) { const a = R[i], b = R[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const lap = cum[n], post = m.finish || m.stand;
    if (post && n > 3 && (dists || []).length) {
      const P = mPt(post); let best = 1e18, sF = 0;
      for (let i = 0; i < n; i++) { const a = R[i], b = R[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((P[0] - a[0]) * dx + (P[1] - a[1]) * dy) / L2)), qx = a[0] + t * dx, qy = a[1] + t * dy, dd = (qx - P[0]) ** 2 + (qy - P[1]) ** 2;
        if (dd < best) { best = dd; sF = cum[i] + t * (cum[i + 1] - cum[i]); } }
      let area = 0; for (let i = 0; i < n; i++) { const a = R[i], b = R[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
      const cw = typeof m.clockwise === "boolean" ? m.clockwise : ["NSW", "QLD"].includes(String(m.state || "").toUpperCase());
      const dir = (area > 0) === !cw ? 1 : -1;            // +1: horses travel the way the rail's points run
      const at = (sArc) => { let s0 = ((sArc % lap) + lap) % lap, i = 0; while (i < n - 1 && cum[i + 1] < s0) i++;
        const t = (s0 - cum[i]) / ((cum[i + 1] - cum[i]) || 1), a = rail[i], b = rail[(i + 1) % n]; return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; };
      const [fx, fy] = sv(at(sF)), [ax, ay] = sv(at(sF + dir * 60));
      // distance to go every 200m, back from the winning post
      for (let g = 200; g < lap - 60; g += 200) { const [x, y] = sv(at(sF - dir * g)); marks += `<circle cx="${x}" cy="${y}" r="2.2" class="tmtick"/><text x="${x}" y="${y - 6}" class="tmtog">${g}</text>`; }
      marks += `<line x1="${fx}" y1="${fy}" x2="${ax}" y2="${ay}" class="tmarrow" marker-end="url(#tmhead)"/><circle cx="${fx}" cy="${fy}" r="6" class="tmfin"/><text x="${fx + 8}" y="${fy - 8}" class="tmlab tmfinlab">Winning post</text>`;
      // the way they run down the straight (last 200m), for the wind
      const [s1x, s1y] = mPt(at(sF - dir * 200)), [s2x, s2y] = mPt(at(sF));
      HOME = [s2x - s1x, s2y - s1y];
      // a start set by hand (chutes) is used as is; otherwise measured back along the rail, unless that lands on a bend,
      // where a real start would be on a chute: those aren't guessed
      const heading = (sArc) => { const [a1, b1] = mPt(at(sArc - 25)), [a2, b2] = mPt(at(sArc + 25)); return Math.atan2(b2 - b1, a2 - a1); };
      const onBend = (sArc) => { let dA = Math.abs(heading(sArc - 40) - heading(sArc + 40)); if (dA > Math.PI) dA = 2 * Math.PI - dA; return dA > 0.35; };
      const hand = m.starts || {}, missing = [];
      [...new Set(dists.map((d) => parseInt(d, 10)).filter((d) => d >= 700 && d <= 4000))].sort((a, b) => a - b).forEach((d, j) => {
        let p = hand[d] ? sv(hand[d]) : null;
        if (!p) { const sA = sF - dir * d; if (onBend(sA)) { missing.push(d); return; } p = sv(at(sA)); }
        const [x, y] = p;
        marks += `<circle cx="${x}" cy="${y}" r="5" class="tmstart"/><text x="${x + 7}" y="${y + (j % 2 ? 14 : -6)}" class="tmlab">${d}m</text>`; });
      note = `Starts measured back along the inside rail from the winning post, racing ${cw ? "clockwise" : "anticlockwise"}${missing.length ? `; not marked (start on a chute, not set yet): ${missing.map((d) => d + "m").join(", ")}` : ""}. `;
    } else if ((dists || []).length) note = "Finish post not known for this track yet, so starts aren't marked. ";
    let windHtml = "", WIND = "";
    try {
      const t = track(code, r0 || {});
      if (t.anz && t.state && d) {
        const w = await get(`/api/weather?track=${encodeURIComponent(code)}&name=${encodeURIComponent(t.name)}&state=${encodeURIComponent(t.state)}&date=${d}`);
        const r = w && w.racing, A = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 }[r && r.from];
        if (r && A !== undefined) {
          const to = (A + 180) * Math.PI / 180, vx = Math.sin(to), vy = Math.cos(to);   // the way the wind blows (x east, y north)
          WIND = `<span class="tmwindb" title="Racing-hours wind"><span class="tmwarr" style="transform:rotate(${A + 180}deg)">↑</span> ${r.wind}km/h ${esc(r.from)}</span>`;
          let feel = "";
          if (HOME) { const hl = Math.hypot(HOME[0], HOME[1]) || 1, c = (HOME[0] * vx + HOME[1] * vy) / hl;
            feel = c > 0.5 ? "behind them in the straight" : c < -0.5 ? "into their faces in the straight" : "across the straight"; }
          windHtml = `Wind in racing hours: <b>${r.wind}km/h from the ${esc(r.from)}</b>${r.gust ? ` (gusts ${r.gust})` : ""}${feel ? `, <b>${feel}</b>` : ""}. `;
        }
      }
    } catch (e) {}
    const svg = `<svg viewBox="0 0 ${W} ${H}" class="tmapsvg" role="img" aria-label="Track map"><defs><marker id="tmwhead" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#1e3a8a"/></marker><marker id="tmhead" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#b91c1c"/></marker></defs>${
      shapes.slice(1).map((x) => draw(x, false)).join("")}${draw(shapes[0], true)}${marks}</svg>`;
    const box = document.createElement("div"); box.className = "tmap";
    box.innerHTML = `<div class="tmaphead">🗺️ Track map · ${esc(m.name || "")} · about ${(Math.round(main.len / 10) * 10).toLocaleString()}m around ${WIND}</div>
      ${svg}<div class="mini">${windHtml}${note}Outline from <a href="https://www.openstreetmap.org/?mlat=${m.lat}&mlon=${m.lon}#map=16/${m.lat}/${m.lon}" target="_blank" rel="noopener">© OpenStreetMap contributors</a>. North is up.</div>`;
    after.insertAdjacentElement("afterend", box);
  }
  async function weatherStrip(after, code, r0, d) {
    if (!after) return;
    const t = track(code, r0 || {}); if (!t.anz || !t.state) return;
    const old = after.parentNode.querySelector(".wxstrip"); if (old) old.remove();
    let w; try { w = await get(`/api/weather?track=${encodeURIComponent(code)}&name=${encodeURIComponent(t.name)}&state=${encodeURIComponent(t.state)}&date=${d}`); } catch (e) { return; }
    if (!w || w.none) return;
    const mm = (v) => (v === null || v === undefined) ? "—" : `${v}mm`;
    const wet = (v) => v >= 10 ? "wxwet" : v >= 2 ? "wxdamp" : "";
    const parts = [];
    if (w.now) { const [ic, tx] = WX(w.now.code); parts.push(`${ic} <b>${tx}</b> ${Math.round(w.now.temp)}° now${w.now.wind ? `, wind ${Math.round(w.now.wind)}km/h` : ""}`); }
    parts.push(`Rain <span class="${wet(w.rain24)}"><b>${mm(w.rain24)}</b> last 24h</span> · <span class="${wet(w.rain48)}"><b>${mm(w.rain48)}</b> last 48h</span>${w.upcoming ? "" : ' <span class="mini">(to 11am race day)</span>'}`);
    if (w.racing) { const r = w.racing, nm = { N: "northerly", S: "southerly", E: "easterly", W: "westerly", NE: "north-easterly", NW: "north-westerly", SE: "south-easterly", SW: "south-westerly" }[r.from] || r.from;
      parts.push(`Racing hours: <b>${r.wind}km/h ${esc(nm)}</b>${r.gust ? ` <span class="mini">(gusts ${r.gust})</span>` : ""}`); }
    if (w.day) { const [ic, tx] = WX(w.day.code);
      parts.push(`${w.upcoming ? "Race day forecast" : "Race day"}: ${ic} ${tx}, ${Math.round(w.day.max)}°${w.day.rain ? `, ${mm(Math.round(w.day.rain * 10) / 10)}` : ""}${w.upcoming && w.day.chance !== null && w.day.chance !== undefined ? ` (${w.day.chance}% chance)` : ""}${w.day.wind ? `, wind to ${Math.round(w.day.wind)}km/h` : ""}`); }
    after.insertAdjacentHTML("afterend", `<div class="wxstrip" title="Weather near ${esc(w.place || t.name)}. ${esc(w.credit || "")}">${parts.join(' <span class="wxsep">|</span> ')} <a class="mini wxcredit" href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a></div>`);
  }
  async function railHistory(host, code, r0, d, mode) {
    if (!host) return;
    const aus = track(code, r0).anz || isHKTrack(code, r0);   // overseas meetings: no rail or running positions, just the barriers (Hong Kong and NZ have both)
    let today = aus ? String(r0.rail || "").trim() : "";
    if (!today && aus) {        // results days: the rail isn't on the runners, so look it up
      const x = await get(`/api/rail-of?tracks=${encodeURIComponent(sameTrackCodes(code, r0).join(","))}&date=${d}`).catch(() => null);
      today = String((x && x.rail) || "").trim();
      if (today) { r0 = { ...r0, rail: today }; const m = $("#meta"); if (m && !/Rail:/.test(m.textContent)) m.textContent += " · Rail: " + today; }
    }
    const rk = (x) => { const t = String(x || "").toLowerCase().trim(), m = t.match(/(\d+(?:\.\d+)?)/);   // "+9m" = "Out 9m Entire Circuit"
      return m ? (Number(m[1]) === 0 ? "true" : Number(m[1]) + "m") : /true/.test(t) ? "true" : t.replace(/[^a-z0-9]/g, ""); };
    mode = aus ? (mode || (today ? "same" : "last")) : "last";
    const codes = encodeURIComponent(sameTrackCodes(code, r0).join(","));
    let H; try { H = await get(`/api/rail-history?tracks=${codes}&before=${d}&n=5${mode === "same" ? "&same=" + encodeURIComponent(today) : ""}`); } catch (e) { return; }
    if (!H) return;
    if (!H.length && mode === "same") return railHistory(host, code, r0, d, "last");   // never been on this rail: show the last 5
    if (!H.length) return;
    const tr = track(code, r0);
    const cell = (m, k) => { const top = Math.max(...SETTLE.map((x) => m[x])); return `<td class="${m[k] && m[k] === top ? "railtop" : ""}">${m[k] || "·"}</td>`; };
    const bcell = (m, k) => { const top = Math.max(...Object.values(m.bar)); return `<td class="${m.bar[k] && m.bar[k] === top ? "railtop" : ""}">${m.bar[k] || "·"}</td>`; };
    const showGoing = H.some((m) => m.going);
    const title = !aus ? `Winners' barriers · last ${H.length} meeting${H.length === 1 ? "" : "s"} at ${esc(tr.name)}` : mode === "same" ? `Rail positions · last ${H.length} meeting${H.length === 1 ? "" : "s"} at ${esc(tr.name)} with the rail ${esc(today)}`
      : `Rail positions · last ${H.length} meetings at ${esc(tr.name)}`;
    const toggle = today ? `<span class="railtoggle"><button class="filter ${mode === "same" ? "active" : ""}" data-mode="same">Same rail as ${d < todayISO() ? "this meeting" : "today"}</button><button class="filter ${mode === "last" ? "active" : ""}" data-mode="last">Last 5 meetings</button></span>` : "";
    host.innerHTML = `<div class="rowbetween"><h3 style="margin:0">${title}</h3>${aus ? `<span class="mini">${d < todayISO() ? "This meeting's rail" : "Today's rail"}: <b>${esc(today || "not listed yet")}</b> ${toggle}</span>` : ""}</div>
      ${mode === "same" && H.length < 5 ? `<p class="mini" style="margin:4px 0 0">Only ${H.length} earlier meeting${H.length === 1 ? "" : "s"} here on this rail.</p>` : ""}
      <div class="tablewrap"><table class="railhist"><thead>
        <tr><th rowspan="2" class="name">Meeting</th>${aus ? '<th rowspan="2" class="name">Rail</th>' : ""}${aus || showGoing ? '<th rowspan="2">Going</th>' : ""}<th rowspan="2">Races</th>${aus ? '<th colspan="5">Where the winners were at the 400m</th>' : ""}<th colspan="3">Winners' barriers (share of field)</th></tr>
        <tr>${aus ? SETTLE.map((k) => `<th>${k}</th>`).join("") : ""}<th>Inside</th><th>Middle</th><th>Outside</th></tr></thead><tbody>
        ${H.map((m) => `<tr><td class="name"><a href="${meetingURL(code, m.date)}">${esc(fmtDate(m.date))}</a></td>
          ${aus ? `<td class="name">${esc(m.rail || "—")}${mode === "last" && today && m.rail && rk(m.rail) === rk(today) ? ' <span class="pill sameRail">same as today</span>' : ""}</td>` : ""}
          ${aus || showGoing ? `<td>${esc(m.going || "—")}</td>` : ""}<td title="${esc(m.winners.map((w) => `R${w.race}: barrier ${w.barrier || "?"}${w.field ? " of " + w.field : ""}`).join("\n"))}">${m.races}</td>${aus ? SETTLE.map((k) => cell(m, k)).join("") : ""}${["Inside", "Middle", "Outside"].map((k) => bcell(m, k)).join("")}</tr>`).join("")}
      </tbody></table></div>
      <p class="mini" style="margin:6px 0 0">${aus ? "Position at the 400m as a share of the field (1st = Leader). " : ""}Barriers are split into thirds of each race's field (barrier 8 of 8 = outside, 8 of 15 = middle). Shaded = where most winners came from that day.</p>`;
    host.classList.remove("hidden");
    $$("[data-mode]", host).forEach((b) => b.onclick = () => railHistory(host, code, r0, d, b.dataset.mode));
  }

  // ------------------------------------------------------------ virtual race
  // Each horse gets a rating in lengths from its recent runs (class of race + how far it was beaten), adjusted for
  // today's distance/going/track record, weight, first-up, barrier, where you've put it on the speed map, the pace
  // you've chosen and any track bias. The race is then run 1,000 times with some luck added to each horse.
  const CLASS_PTS = { G1: 12, G2: 10, G3: 8, LR: 6, High: 4, Mid: 2, Low: 0, Other: 1 };
  const BIAS_STRENGTH = { slight: 0.75, moderate: 1.5, strong: 2.5 };
  const PATTERN_FX = { none: [0, 0, 0, 0], leaders: [1, 0.5, -0.25, -0.6], back: [-0.6, -0.25, 0.4, 1] };
  const LANE_FX = { none: [0, 0, 0, 0], rail: [1, 0.5, 0, -0.5], railoff: [-1, -0.6, -0.1, 0.4], wide: [-0.6, -0.2, 0.3, 0.8] };   // by column: leaders hug the rail, backmarkers come wide
  function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  const placeRate = (list) => list.length ? list.filter((r) => { const p = pos(r); return p && p <= 3; }).length / list.length : null;

  // the weightings (tuned by sim-test.html against past races)
  const SIM = { classScale: 1, suitScale: 1, weightScale: 1, paceL: 0.9, recency: 0.82 };
  function horseModel(r, prior, today, field, o = SIM) {
    const notes = [];
    const recent = (prior || []).slice(0, 8);
    let sum = 0, wsum = 0;
    recent.forEach((h, i) => {
      const p = pos(h); if (!p) return;
      let beaten = num(h.margin);
      if (p === 1) beaten = -1;                                   // a win counts a length better than a narrow second
      else if (beaten === null) beaten = (p - 1) * 1.2;
      const perf = CLASS_PTS[classBand(h)] * o.classScale - Math.min(beaten, 15), w = Math.pow(o.recency, i);
      sum += perf * w; wsum += w;
    });
    const nEff = wsum, raw = wsum ? sum / wsum : null;
    let adj = 0;
    const add = (v, why) => { if (Math.abs(v) >= 0.3) notes.push((v > 0 ? "+" : "−") + Math.abs(v).toFixed(1) + "L " + why); adj += v; };
    if (recent.length) {
      const career = placeRate(prior);
      const suit = (list, why) => { if (list.length >= 2 && career !== null) add(o.suitScale * Math.max(-1.5, Math.min(1.5, 3 * (placeRate(list) - career))), why); };
      suit(prior.filter((h) => near(dist(h), today.dist, 150)), "at the distance");
      suit(prior.filter((h) => going(h) && going(h) === today.going), "on the going");
      suit(prior.filter((h) => sameTrack(h.track, today.track)), "at the track");
      const last = prior[0], gap = last ? days(last.date, today.date) : 0;
      if (gap >= SPELL_DAYS) {
        const tags = upTags(prior), fu = prior.filter((h) => tags.get(h) === 1);
        if (fu.length >= 2 && career !== null) add(Math.max(-2, Math.min(1.5, 3 * (placeRate(fu) - career))), "first-up record");
        else add(-0.8, "first-up");
      }
      const best = Math.max(...prior.filter((h) => pos(h) && pos(h) <= 3).map(dist).filter(Boolean), 0);
      if (today.dist && best && today.dist > best + 400) add(-1, "untried this far");
    } else notes.push("no race form");
    const w = num(r.weight) - (num(r.claim) || 0);
    // about 0.3L a kilo in sprints up to 0.45L over 2400m, capped at 2L: in handicaps the weights already reflect ability
    if (w && field.avgWeight) add(Math.max(-2, Math.min(2, -o.weightScale * (w - field.avgWeight) * (0.15 + (today.dist || 1400) / 8000))), "weight");
    return { raw, nEff, adj, notes, unknown: !recent.length };
  }

  function runVirtualRace(live, place, pace, history, today, bias, opts) {
    const o = { ...SIM, ...(opts || {}) }, N = o.N || 1000;
    const ws = live.map((r) => num(r.weight) - (num(r.claim) || 0)).filter((x) => x);
    const field = { avgWeight: ws.length ? ws.reduce((a, b) => a + b, 0) / ws.length : null };
    const models = live.map((r) => ({ r, ...horseModel(r, (history || {})[r.horse_key] || [], today, field, o) }));
    const known = models.filter((m) => m.raw !== null), mean = known.length ? known.reduce((a, m) => a + m.raw, 0) / known.length : 0;
    const S = BIAS_STRENGTH[bias.strength] || 3, fx = PACE_FX[pace];
    models.forEach((m) => {
      // little form -> pulled towards the field average; no form -> a bit below it
      m.base = m.raw === null ? mean - 2.5 : (m.nEff * m.raw + 1.5 * mean) / (m.nEff + 1.5);
      const p = place[m.r.horse_key] || { c: 2, o: 0 }, c = p.c;
      const add = (v, why) => { if (Math.abs(v) >= 0.3) m.notes.push((v > 0 ? "+" : "−") + Math.abs(v).toFixed(1) + "L " + why); m.adj += v; };
      add(fx[c] * o.paceL, COLS[c].toLowerCase() + " in a " + pace.toLowerCase() + " pace");
      const b = num(m.r.barrier);
      if (b && b > 8 && c >= 1 && (today.dist || 0) < 1600) add(-0.15 * (b - 8), "wide barrier");
      if (b && b > 8 && c === 0) add(-0.1 * (b - 8), "crossing from wide");
      add(PATTERN_FX[bias.pattern][c] * S, "track pattern");
      add(LANE_FX[bias.lane][c] * S, "lane bias");
      m.score = m.base + m.adj;
      m.sd = m.unknown ? 3.8 : 2.8 + 3 / (1 + m.nEff);   // racing luck: keeps the top pick nearer a realistic 30-45%
      m.wins = 0; m.top3 = 0; m.posSum = 0;
    });
    for (let i = 0; i < N; i++) {
      const out = models.map((m) => ({ m, v: m.score + gauss() * m.sd })).sort((a, b) => b.v - a.v);
      out.forEach((o, j) => { if (j === 0) o.m.wins++; if (j < 3) o.m.top3++; o.m.posSum += j + 1; });
    }
    models.forEach((m) => { m.winPct = 100 * m.wins / N; m.top3Pct = 100 * m.top3 / N; m.avgPos = m.posSum / N; });
    const order = [...models].sort((a, b) => b.score - a.score);
    order.forEach((m) => { m.margin = Math.max(0, order[0].score - m.score); });
    return order;
  }

  // ------------------------------------------------------------ speed map v2
  // Our Map: where each horse should be, from where it has settled (last 10 runs, allowing for barriers), placed in lengths
  // off the leader and how wide. My Map: start from ours and move horses where you think they'll be. Either can be run:
  // the virtual race starts from our ratings (weight counted), then the map, pace, ground lost wide, and how the track and
  // distance have actually raced (last 3 years). Your map, pace and track read are saved per race in this browser.
  // lanes by barrier (after scratchings): 1-5 on the fence, 6-10 outside them, 11+ outside those. Across is still where it
  // settles, so a leader from barrier 9 sits up front in the outside lane, and you can see the work it has to do to cross
  const LANES = ["Rail (barriers 1–5)", "Outside (6–10)", "Wide (11+)"], NL = LANES.length;
  const RUNL = ["On the fence", "2 wide", "3 wide", "4 wide", "5 wide +"];   // the rows on Our Map / actual
  const laneOfBar = (b) => !(b > 0) ? 1 : b <= 5 ? 0 : b <= 10 ? 1 : 2;
  const settleQ = (h) => { const d = num(h.distance) || 0, p12 = num(h.pos_1200), p8 = num(h.pos_800) ?? num(h.pos_400), n = num(h.starters);
    const s = d >= 1400 && p12 > 0 ? p12 : p8; return s > 0 && n >= 4 && s <= n ? (s - 1) / (n - 1) : null; };
  // early speed: where it settles, 0 = always leads, 1 = always last. Recent runs count most; a wide barrier in a sprint
  // pushes a horse back, so each run is given back what its barrier cost it
  function earlySpeed(r, prior) {
    const L = (prior || []).filter((h) => !r.date || h.date < r.date).slice(0, 10).map((h) => ({ h, q: settleQ(h) })).filter((x) => x.q !== null);
    if (!L.length) return null;
    let s = 0, w = 0;
    L.forEach((x, i) => { let q = x.q; const b = num(x.h.barrier), n = num(x.h.starters);
      if (b && n && (num(x.h.distance) || 0) < 1600) q -= 0.015 * (b - (n + 1) / 2);
      const wt = Math.pow(0.85, i); s += Math.max(0, Math.min(1, q)) * wt; w += wt; });
    return { q: s / w, n: L.length, list: L };
  }
  const SETTLE_B = ["Leader", "On pace", "Midfield", "Off pace", "Back"];
  const bucketOf = (f) => f <= 0.02 ? 0 : f <= 0.25 ? 1 : f <= 0.55 ? 2 : f <= 0.8 ? 3 : 4;
  const barGroup = (b) => !b ? null : b <= 3 ? "1-3" : b <= 6 ? "4-6" : b <= 9 ? "7-9" : "10+";
  // lengths between settling spots, and the ground lost per horse-width out (none on a straight course)
  const lenPerSpot = (d) => d <= 1200 ? 0.8 : d <= 1600 ? 1 : 1.2;
  const laneCost = (d, straight) => straight ? 0 : d <= 1100 ? 0.45 : d <= 1400 ? 0.65 : d <= 2000 ? 0.9 : 1.1;
  // a map: { key: { x: lengths off the leader, lane: 0 rail .. 3, guess } }. Rows of horses within a length of each other
  // sit side by side, lowest barrier on the rail
  function laneUp(items) {
    const out = {}, rows = [];
    [...items].sort((a, b) => a.x - b.x).forEach((it) => { const row = rows[rows.length - 1];
      if (row && it.x - row[0].x < 0.8 && row.length < 4) row.push(it); else rows.push([it]); });
    rows.forEach((row) => { const x0 = row[0].x;
      row.sort((a, b) => (a.bar || 99) - (b.bar || 99)).forEach((it, i) => out[it.k] = { x: Math.round((i ? Math.max(x0, it.x) : x0) * 4) / 4, lane: laneOfBar(it.bar), guess: !!it.guess }); });
    return out;
  }
  // gear changes for the map: blinkers / visors / winkers / tongue tie first time (1) or again (AG) are the positive ones;
  // nose bands, a Norton bit or pacifiers going on are there to settle a horse that over-raced
  function mapGear(r) {
    const tags = [], lines = [];
    String(r.gear || "").split(/\s*[,;]\s*/).map((x) => x.trim()).filter(Boolean).forEach((g) => {
      const first = /FIRST TIME/i.test(g), again = /AGAIN|first run since|RE-?FITTED/i.test(g), off = /\bOFF\b|REMOVED/i.test(g);
      const k = /blink/i.test(g) ? "B" : /visor/i.test(g) ? "V" : /winker/i.test(g) ? "W" : /tongue/i.test(g) ? "T" : "";
      if (k && (first || again)) { tags.push([k + (first ? "1" : "AG"), "pos"]); lines.push(`${k}${first ? "1" : "AG"} (${g})`); return; }
      if (k && off) { tags.push([k + " off", ""]); lines.push(g); return; }
      if (/cross.?over|kyneton|hanoverian|figure.?(8|eight)|norton|pacifier|ear muff|nose band/i.test(g) && !off) { tags.push(["Ctrl", "ctl"]); lines.push(`${g} - to settle a keen horse`); return; }
      lines.push(g);
    });
    return { tags: tags.filter((t, i) => tags.findIndex((x) => x[0] === t[0]) === i), lines };
  }
  // up or back in trip by 300m or more from its last start
  function tripChange(r, prior) {
    const last = (prior || []).find((h) => !r.date || h.date < r.date), d0 = num(r.distance), d1 = last ? num(last.distance) : null;
    return d0 && d1 && Math.abs(d0 - d1) >= 300 ? { up: d0 > d1, d: d0 - d1, last: d1 } : null;
  }
  function ourMap(live, history, today) {
    const N = live.length, d = today.dist || 1200, lp = lenPerSpot(d);
    const est = live.map((r) => { const es = earlySpeed(r, (history || {})[r.horse_key]), b = num(r.barrier);
      let q = es ? es.q : 0.55;
      if (b && d < 1600) q += 0.015 * (b - (N + 1) / 2);            // today's barrier, the other way round
      return { r, es, q: Math.max(0, Math.min(1, q)) }; });
    est.sort((a, b) => a.q - b.q).forEach((e, i) => e.x = (0.5 * e.q * (N - 1) + 0.5 * i) * lp);
    const x0 = Math.min(...est.map((e) => e.x));
    return { map: laneUp(est.map((e) => ({ k: e.r.horse_key, x: e.x - x0, bar: num(e.r.barrier), guess: !e.es }))),
      es: Object.fromEntries(est.map((e) => [e.r.horse_key, e.es])) };
  }
  function actualMap(live) {
    const N = live.length, lp = lenPerSpot(num((live[0] || {}).distance) || 1200);
    const items = live.map((r) => { const p = num(r.pos_800) ?? num(r.pos_400); return { k: r.horse_key, x: p ? (p - 1) * lp : (N - 1) * lp, bar: num(r.barrier), guess: !p }; });
    return laneUp(items);
  }
  // pace from the map: horses up on the speed (within a length of the lead) and those close behind them
  function mapPace(map) {
    const v = Object.values(map), lead = v.filter((p) => p.x <= 1).length, near = v.filter((p) => p.x <= 2.5).length;
    return lead >= 4 || near >= 6 ? "Fast" : lead === 3 || near >= 5 ? "Genuine" : lead <= 1 && near <= 2 ? "Slow" : "Moderate";
  }
  // what the pace does to a horse, in lengths, by how far back it is (0 = leading, 1 = last)
  const PACE_L = { Slow: [1.6, -1.6], Moderate: [0.7, -0.7], Genuine: [0, 0.3], Fast: [-1.4, 1.2] };
  const paceL = (pace, f) => { const [a, b] = PACE_L[pace] || [0, 0]; return a + (b - a) * f; };
  // the punter's read of the track today, in lengths by spot (leader .. back) and by lane (rail .. 3 wide)
  const DAY_SPOT = { none: [0, 0, 0, 0, 0], leaders: [1.5, 1, 0, -0.8, -1.5], back: [-1.2, -0.6, 0.3, 0.9, 1.2] };
  const DAY_LANE = { none: [0, 0, 0], rail: [0.8, 0, -0.5], railoff: [-1.2, 0.2, 0.6], wide: [-0.8, 0, 0.9] };
  // how the track and distance have raced: a spot or barrier group that wins more than its share is worth up to 1.5L
  const patL = (cell, base) => { if (!cell || !cell.n || !base) return 0; const sh = cell.n / (cell.n + 150);
    return Math.max(-1.5, Math.min(1.5, Math.log(Math.max(0.2, (cell.w + 1) / (cell.n * base + 1))) * 1.6 * sh)); };

  // track ratings: 1 Firm .. 10 Heavy, or "syn". Grouped Good 1-4, Soft 5-7, Heavy 8-10, Synthetic
  const tcGroup = (v) => v === "syn" ? "syn" : !(v >= 1) ? "" : v <= 4 ? "good" : v <= 7 ? "soft" : "heavy";
  const TC_NAME = { good: "Good", soft: "Soft", heavy: "Heavy", syn: "Synthetic" };
  const tcOfRun = (h) => { const n = parseInt(h.track_condition_numeric, 10), g = going(h);
    if (g === "Synthetic") return "syn"; if (n >= 1 && n <= 10) return n; return { Firm: 2, Good: 4, Soft: 6, Heavy: 9 }[g] || null; };
  const tcLabel = (v) => v === "syn" ? "Synthetic" : v >= 1 ? `${["", "Firm", "Firm", "Good", "Good", "Soft", "Soft", "Soft", "Heavy", "Heavy", "Heavy"][v]} ${v}` : "not rated yet";
  // how a horse goes on this kind of track: its ratings on it against all its ratings (last 3 years), shrunk when there
  // are few runs, in rating points; plus its record there for the note
  function goingForm(prior, date, grp) {
    const cut = new Date(Date.parse(date) - 3 * 365 * 864e5).toISOString().slice(0, 10);
    const runs = (prior || []).filter((h) => h.date < date && h.date >= cut), rated = runs.filter((h) => rtgOf(h));
    const on = runs.filter((h) => tcGroup(tcOfRun(h)) === grp), onR = on.filter((h) => rtgOf(h));
    const rec = { n: on.filter((h) => pos(h)).length, w: on.filter((h) => pos(h) === 1).length };
    if (!onR.length || rated.length < 2) return { pts: 0, rec, tried: on.length > 0 };
    const avg = (l) => l.reduce((a, h) => a + rtgOf(h).v, 0) / l.length;
    const pts = Math.max(-10, Math.min(10, (avg(onR) - avg(rated)) * onR.length / (onR.length + 2)));
    return { pts, rec, tried: true };
  }

  function runMapRace(live, map, pace, history, today, pat, day, N = 2000) {
    const d = today.dist || 1200, kgl = d <= 1000 ? 1.25 : d <= 1200 ? 1.5 : d <= 1600 ? 1.75 : d <= 2000 ? 2 : 2.25, ptsL = 2 * kgl;
    const F = fieldRatings(live, history || {});
    const known = live.filter((r) => F[r.horse_key]);
    const useRatings = known.length >= Math.max(2, live.length * 0.5);
    let models;
    if (useRatings) {
      const mean = known.reduce((a, r) => a + F[r.horse_key].adj, 0) / known.length;
      models = live.map((r) => { const f = F[r.horse_key];
        return { r, base: (f ? f.adj : mean - 6) / ptsL, unknown: !f, thin: f && (f.n || 0) < 2,
          notes: [f ? `rated ${f.mark}${f.trial ? " (from a trial)" : ""}, ${Math.round(f.adj)} at ${carried(r) || "?"}kg` : "no rating yet"] }; });
    } else {
      // too few rated: fall back to recent form (class and margins)
      const ws = live.map((r) => num(r.weight) - (num(r.claim) || 0)).filter((x) => x), fld = { avgWeight: ws.length ? ws.reduce((a, b) => a + b, 0) / ws.length : null };
      const hm = live.map((r) => ({ r, ...horseModel(r, (history || {})[r.horse_key] || [], today, fld) })), kn = hm.filter((m) => m.raw !== null);
      const mean = kn.length ? kn.reduce((a, m) => a + m.raw, 0) / kn.length : 0;
      models = hm.map((m) => ({ r: m.r, base: (m.raw === null ? mean - 2.5 : (m.nEff * m.raw + 1.5 * mean) / (m.nEff + 1.5)) + m.adj, unknown: m.unknown, thin: m.nEff < 1.5, notes: ["form (not enough ratings)"] }));
    }
    const maxX = Math.max(1, ...Object.values(map).map((p) => p.x)), straight = euDir(live[0]) === "S" || /straight/i.test(String((live[0] || {}).race_name || ""));
    const sBase = pat && pat.runners ? pat.wins / pat.runners : 0, bTot = pat && pat.barrier ? Object.values(pat.barrier).reduce((a, c) => [a[0] + c.n, a[1] + c.w], [0, 0]) : [0, 0];
    const bBase = bTot[0] ? bTot[1] / bTot[0] : 0;
    models.forEach((m) => {
      const p = map[m.r.horse_key] || { x: maxX / 2, lane: 1 }, f = p.x / maxX, spot = bucketOf(f);
      const add = (v, why) => { if (Math.abs(v) >= 0.25) m.notes.push((v > 0 ? "+" : "−") + Math.abs(v).toFixed(1) + "L " + why); m.score += v; };
      m.score = m.base;
      add(paceL(pace, f), `${SETTLE_B[spot].toLowerCase()} in a ${pace.toLowerCase()} pace`);
      const ln = Math.min(NL - 1, p.lane || 0);
      add(-ln * 0.6 * laneCost(d, straight), ["", "drawn outside (ground lost)", "drawn wide (ground lost)"][ln]);
      if (pat) { add(patL(pat.settle && pat.settle[SETTLE_B[spot]], sBase), `how ${SETTLE_B[spot].toLowerCase()} goes here`);
        const g = barGroup(num(m.r.barrier)); if (g) add(0.5 * patL(pat.barrier[g], bBase), `barrier ${g} here`); }
      if (today.grp && today.grp !== "good") {
        const gf = goingForm((history || {})[m.r.horse_key], today.date, today.grp), nm = TC_NAME[today.grp];
        if (gf.pts) add(gf.pts / ptsL, `${nm.toLowerCase()} form (${gf.rec.n}: ${gf.rec.w} win${gf.rec.w === 1 ? "" : "s"})`);
        else if (!gf.tried && !m.unknown) { m.notes.push(`untried on ${nm.toLowerCase()}`); m.wet = 0.5; }
      }
      add(DAY_SPOT[day.spot || "none"][spot] * (day.k || 1), "your track read");
      add(DAY_LANE[day.lane || "none"][ln] * (day.k || 1), "your lane read");
      m.sd = (2.3 + (m.unknown ? 1.3 : m.thin ? 0.6 : 0) + (f > 0.6 ? 0.3 : 0) + (m.wet || 0))   // back markers need luck in the run
        * (today.grp === "heavy" ? 1.25 : today.grp === "soft" ? 1.1 : 1);                       // wet tracks: bigger margins, more upsets
      m.wins = 0; m.top3 = 0; m.posSum = 0;
    });
    for (let i = 0; i < N; i++) {
      const o = models.map((m) => ({ m, v: m.score + gauss() * m.sd })).sort((a, b) => b.v - a.v);
      o.forEach((x, j) => { if (j === 0) x.m.wins++; if (j < 3) x.m.top3++; x.m.posSum += j + 1; });
    }
    models.forEach((m) => { m.winPct = 100 * m.wins / N; m.top3Pct = 100 * m.top3 / N; m.avgPos = m.posSum / N; });
    const order = [...models].sort((a, b) => b.score - a.score);
    const top = Math.max(...models.map((m) => m.score)); order.forEach((m) => m.margin = Math.max(0, top - m.score));
    return { order, useRatings };
  }

  function speedMapEditor(el, runs, history, upcoming, key) {
    const live = runs.filter((r) => !isScr(r));
    if (!live.length) { el.innerHTML = `<p class="pad note">No runners.</p>`; return; }
    const byKey = Object.fromEntries(live.map((r) => [r.horse_key, r]));
    const r0 = live[0];
    const today = { dist: dist(r0), going: going(r0), track: r0.track, date: r0.date || todayISO() };
    const cw = isClockwise(r0), straight = euDir(r0) === "S";
    const OUR = ourMap(live, history, today), ACT = upcoming ? null : actualMap(live);
    // first starters: no race form to place them by, so they sit under Our Map (and start in My Map's box) rather than on it
    const FS = new Set(live.filter((r) => !((history || {})[r.horse_key] || []).length).map((r) => r.horse_key));
    const ourNoFS = () => Object.fromEntries(Object.entries(OUR.map).filter(([k]) => !FS.has(k)));
    const fsMark = (k) => FS.has(k) ? `<span class="fsmark" title="First starter">FS</span>` : "";
    const saved = loadMaps()[key] || {};
    // My Map starts as a copy of Our Map: move the ones you see differently (Clear empties it to place every horse yourself)
    let mine = saved.v2 && saved.map && Object.keys(saved.map).length ? JSON.parse(JSON.stringify(saved.map)) : JSON.parse(JSON.stringify(ourNoFS()));
    Object.keys(mine).forEach((k) => { if (!byKey[k]) delete mine[k]; });
    let myPace = saved.v2 && saved.pace || "", day = saved.v2 && saved.day || { spot: "none", lane: "none", k: 1 };
    let view = saved.v2 && saved.view || "our", pat, lastRun = {}, pats = {};
    // today's track rating: the official one, unless you've set your own (e.g. rated Heavy 8, but you see it as Soft 7)
    const offTC = tcOfRun(r0);
    let myTC = saved.v2 && saved.tc !== undefined ? saved.tc : null;
    const curTC = () => myTC !== null ? myTC : offTC;
    const setGrp = () => { today.grp = tcGroup(curTC()); };
    setGrp();
    if (view === "act" && upcoming) view = "our";
    el.innerHTML = `<div data-top></div><div data-pat></div><div data-map></div><div data-sim class="simwrap"></div>`;
    const topEl = $("[data-top]", el), patEl = $("[data-pat]", el), mapEl = $("[data-map]", el), simEl = $("[data-sim]", el);
    const mapOf = (v) => v === "act" ? ACT : v === "my" ? mine : OUR.map;
    const paceOf = (v) => v === "my" ? (myPace || (Object.keys(mine).length >= 2 ? mapPace(mine) : mapPace(OUR.map))) : mapPace(mapOf(v));
    // the map a race is run from: on My Map, a horse still in the box runs from its Our Map spot
    const runMap = (v) => v === "my" ? { ...OUR.map, ...mine } : mapOf(v);
    const persist = () => { const m = loadMaps(); m[key] = { v2: 1, map: mine, pace: myPace, day, view, tc: myTC, at: Date.now() };
      const ks = Object.keys(m); if (ks.length > 300) ks.sort((a, b) => m[a].at - m[b].at).slice(0, ks.length - 300).forEach((k) => delete m[k]); saveMaps(m); };

    // the track pattern, loaded once
    // the track pattern for today's rating group (on that going when there's enough of it, else all goings)
    const loadPat = () => { const g = today.grp || "";
      if (pats[g] !== undefined) { pat = pats[g]; drawPat(); return Promise.resolve(); }
      pat = undefined; drawPat();
      return get(`/api/map-pattern?tracks=${encodeURIComponent(sameTrackCodes(r0.track, r0).join(","))}&dist=${today.dist || 0}${g ? "&g=" + g : ""}`)
        .then((p) => { let use = p && p.runners >= 40 ? { ...p, all: true } : null;
          if (use && p.on && p.on.runners >= 150) use = { ...p, ...p.on, all: false };
          pats[g] = pat = use; drawPat(); }).catch(() => { pats[g] = pat = null; drawPat(); }); };
    loadPat();
    function drawPat() {
      if (pat === undefined) { patEl.innerHTML = `<p class="pad mini" style="padding-bottom:0">Loading how the track plays…</p>`; return; }
      if (!pat) { patEl.innerHTML = `<p class="pad mini" style="padding-bottom:0">Not enough races here at ${today.dist || "this"}m to show how the track plays.</p>`; return; }
      const base = pat.wins / pat.runners, idx = (c) => c && c.n ? (c.w / c.n) / base : null;
      const cell = (lab, c) => { const i = idx(c); const cls = i === null ? "" : i >= 1.25 ? "good" : i <= 0.8 ? "bad" : "";
        return `<span class="patcell ${cls}" title="${c ? `${c.w} wins from ${c.n} runners (${(100 * c.w / Math.max(1, c.n)).toFixed(1)}%)` : ""}"><small>${lab}</small><b>${i === null ? "—" : i.toFixed(1) + "×"}</b></span>`; };
      patEl.innerHTML = `<div class="patbar"><span class="mini"><b>${esc(track(r0.track, r0).name)} ${pat.dist}m</b>, last 3 years, ${pat.all ? (today.grp && today.grp !== "good" ? `all track ratings (not enough ${TC_NAME[today.grp].toLowerCase()} races here yet)` : "all track ratings") : `<b>${TC_NAME[today.grp].toLowerCase()} tracks only</b>`} (${pat.runners.toLocaleString()} runners): how often each spot wins against its share. 1.0× = its fair share</span>
        <div class="patrow"><span class="mini">Settled</span>${SETTLE_B.map((b) => cell(b, pat.settle[b])).join("")}</div>
        <div class="patrow"><span class="mini">Barrier</span>${Object.keys(pat.barrier).map((g) => cell(g, pat.barrier[g])).join("")}</div></div>`;
    }

    function drawTop() {
      const pace = paceOf(view), m = mapOf(view);
      const leaders = Object.entries(m).filter(([, p]) => p.x <= 1).map(([k]) => byKey[k]).filter(Boolean);
      const opt = (name, cur, list) => `<select class="field" data-day="${name}">${list.map(([v, t]) => `<option value="${v}" ${v === cur ? "selected" : ""}>${t}</option>`).join("")}</select>`;
      topEl.innerHTML = `<div class="maptools">
          <span class="seg">${[["our", "Our Map"], ...(upcoming ? [] : [["act", "Actual"]]), ["my", "My Map"]].map(([v, t]) => `<button class="filter ${v === view ? "active" : ""}" data-view="${v}">${t}</button>`).join("")}</span>
          <span class="pacechip pace-${pace.toLowerCase()}">Pace: <b>${pace}</b></span>
          <label class="mini tcpick" title="The track rating the map and the race use. Set your own if you read the track differently from the official rating">Track: <select class="field" data-tc>
            <option value="">${offTC ? "Official " + tcLabel(offTC) : "Official (not rated yet)"}</option>
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, "syn"].map((v) => `<option value="${v}"${myTC !== null && String(myTC) === String(v) ? " selected" : ""}>My rating: ${tcLabel(v)}</option>`).join("")}</select></label>
          <span class="mini">${leaders.length ? `on the speed: ${leaders.map((r) => esc((r.number ? r.number + ". " : "") + r.horse)).join(", ")}` : ""}</span>
          <span style="flex:1"></span>
          ${view === "my" ? `<span class="mini">Pace:</span>${PACES.map((x) => `<button class="filter small ${x === myPace ? "active" : ""}" data-pace="${x}">${x}</button>`).join("")}<button data-copy title="Put every horse back where Our Map has it">Reset to Our Map</button><button data-reset title="Every horse back in the box, to place them all yourself">Clear</button>` : ""}
        </div>
        ${view === "my" ? `<div class="maptools mini">Your read of the track today:
          ${opt("spot", day.spot, [["none", "Playing fair"], ["leaders", "Leaders favoured"], ["back", "Swoopers favoured"]])}
          ${opt("lane", day.lane, [["none", "No lane bias"], ["rail", "Rail fast"], ["railoff", "Rail off (inside slow)"], ["wide", "Out wide favoured"]])}
          ${opt("k", String(day.k), [["0.5", "Slight"], ["1", "Moderate"], ["1.7", "Strong"]])}</div>` : ""}`;
      $$("[data-view]", topEl).forEach((b) => b.onclick = () => { view = b.dataset.view; persist(); drawAll(); });
      const tsel = $("[data-tc]", topEl);
      if (tsel) tsel.onchange = () => { const v = tsel.value; myTC = v === "" ? null : v === "syn" ? "syn" : Number(v); setGrp(); lastRun = {}; persist(); loadPat().then(drawAll); drawAll(); };
      $$("[data-pace]", topEl).forEach((b) => b.onclick = () => { myPace = b.dataset.pace; persist(); drawAll(); });
      $$("[data-day]", topEl).forEach((s) => s.onchange = () => { day[s.dataset.day] = s.dataset.day === "k" ? Number(s.value) : s.value; persist(); drawAll(); });
      const rs = $("[data-reset]", topEl); if (rs) rs.onclick = () => { mine = {}; myPace = ""; day = { spot: "none", lane: "none", k: 1 }; persist(); drawAll(); };
      const cp = $("[data-copy]", topEl); if (cp) cp.onclick = () => { mine = JSON.parse(JSON.stringify(ourNoFS())); persist(); drawAll(); };
    }

    // the map: lanes top (rail) to bottom, lengths off the leader across; leaders on the side they'd be passing the stands
    function drawMap() {
      const m0 = mapOf(view), edit = view === "my";
      const m = view === "our" ? Object.fromEntries(Object.entries(m0).filter(([k]) => !FS.has(k))) : m0;
      const maxL = Math.max(8, Math.ceil(Math.max(...Object.values(m).map((p) => p.x)) + 2));
      const pct = (x) => (cw ? x / maxL : 1 - x / maxL), L = (x) => `calc(70px + (100% - 140px) * ${pct(x).toFixed(4)})`;
      // two rows per lane, so horses close together in a lane don't cover each other
      const used = {}, chips = Object.entries(m).sort((a, b) => a[1].x - b[1].x).map(([k, p]) => { const r = byKey[k]; if (!r) return "";
        const ln = Math.min(NL - 1, p.lane || 0), u = (used[ln] ||= [[], [], []]);
        let sub = u.findIndex((row) => !row.some((x) => Math.abs(x - p.x) < 1.6)); if (sub < 0) sub = 0;
        u[sub].push(p.x);
        const es = OUR.es[k], hist = es ? es.list.map((x) => { const h = x.h, s = Math.round(x.q * ((num(h.starters) || 2) - 1)) + 1;
          return `${fmtDate(h.date)} ${track(h.track, h).name} ${num(h.distance) || ""}m: settled ${s}/${num(h.starters)} from b${num(h.barrier) || "?"}`; }).join("\n") : "No settling data yet: placed midfield";
        const fin = !upcoming && pos(r) ? ` → ${posLabel(r)}` : "";
        const gx = mapGear(r), tc = tripChange(r, (history || {})[k]);
        const tip = `${r.number ? r.number + ". " : ""}${r.horse} (barrier ${barTxt(r)})${fin}\n${es ? `Early speed ${Math.round(100 * (1 - es.q))}/100 from ${es.n} run${es.n === 1 ? "" : "s"}` : ""}`
          + (tc ? `\n${tc.up ? "Up" : "Back"} ${Math.abs(tc.d)}m in trip (last start ${tc.last}m)` : "") + (gx.lines.length ? `\nGear: ${gx.lines.join(" · ")}` : "") + `\n${hist}`;
        return `<div class="mchip ${p.guess ? "guess" : ""} ${edit ? "edit" : ""}" data-k="${esc(k)}" data-ln="${ln}" data-x="${p.x}" data-bar="${num(r.barrier) || 99}" style="left:${L(p.x)};top:${ln * (100 / NL) + sub * (100 / NL / 3)}%" title="${esc(tip)}">
          ${silk(r)}<span class="mno">${esc(r.number || "")}</span><span class="mnm">${esc(r.horse)}${fsMark(k)}${tc ? `<span class="mtrip ${tc.up ? "up" : "back"}">${tc.up ? "+" : "−"}${Math.abs(tc.d)}</span>` : ""}${gx.tags.map((t) => `<span class="mgear ${t[1]}">${esc(t[0])}</span>`).join("")}${fin ? `<small>${esc(fin)}</small>` : ""}</span></div>`; }).join("");
      const ticks = Array.from({ length: Math.floor(maxL / 2) + 1 }, (_, i) => i * 2).map((x) => `<span style="left:${L(x)}">${x ? x + "L" : "Lead"}</span>`).join("");
      mapEl.innerHTML = `<div class="mapdir mini">${straight ? "A straight course: no ground lost wide." : cw ? `◀ ${euDir(r0) ? "Right-handed (clockwise)" : "Racing clockwise"}: leaders on the left` : `${euDir(r0) ? "Left-handed (anticlockwise)" : "Racing anticlockwise"}: leaders on the right ▶`}</div>
        <div class="smap ${cw ? "cw" : "acw"}"><div class="slanes" data-smap>${(edit ? LANES : RUNL).map((l, i, A) => `<div class="slane" style="top:${i * (100 / A.length)}%;height:${100 / A.length}%"><span>${l}</span></div>`).join("")}${chips}</div><div class="sticks">${ticks}</div></div>
        <p class="pad note" style="padding-top:0">${view === "our" ? "Our Map: from where each horse has settled in its last 10 runs (allowing for its barrier each time) and today's barrier. Rows are how wide they run: a horse drawn inside sits inside any horse drawn outside it that's with it, and a wider-drawn horse only crosses in if it's 2 lengths clear. Faded = no settling data yet. Hover a horse for its settling history."
          : view === "act" ? "Where they actually were at the 800m (or 400m), and where they finished. Rows are how wide, by the same rule: the inside draw stays inside unless 2 lengths clear."
          : "My Map: it starts as a copy of Our Map, so just drag the horses you see differently: across = lengths off the lead, down = how wide. First starters wait in the box below for you to slot in. Reset to Our Map puts them all back; Clear empties it to place every horse yourself. Saved in this browser."}</p>`;
      layChips(mapEl, !edit);
      // Our Map: the first starters listed underneath, not guessed onto the map
      const fsl = live.filter((r) => FS.has(r.horse_key)).sort((a, b) => (num(a.number) || 99) - (num(b.number) || 99));
      if (view === "our" && fsl.length) mapEl.insertAdjacentHTML("beforeend", `<div class="mpool fsrow"><div class="mini"><b>First starter${fsl.length === 1 ? "" : "s"}</b>: no race form to place ${fsl.length === 1 ? "it" : "them"} by. In the race ${fsl.length === 1 ? "it runs" : "they run"} from midfield; on My Map you can slot ${fsl.length === 1 ? "it" : "them"} in where you like.</div>
        ${fsl.map((r) => `<span class="pchip static" title="${esc(r.horse)} (barrier ${barTxt(r)}): first starter">${silk(r)}<span class="mno">${esc(r.number || "")}</span><span class="mnm">${esc(r.horse)}${fsMark(r.horse_key)}</span><small>b${esc(barTxt(r))}</small></span>`).join("")}</div>`);
      if (edit) {
        // the box: horses not on the map yet, in number order
        const left = live.filter((r) => !mine[r.horse_key]).sort((a, b) => (num(a.number) || 99) - (num(b.number) || 99));
        mapEl.insertAdjacentHTML("beforeend", `<div class="mpool" data-pool><div class="mini">${left.length ? `Drag each horse onto the map (${left.length} to place). Any left here run from Our Map's spot.` : "All placed. Drag a horse back here to take it off the map."}</div>
          ${left.map((r) => `<span class="pchip" data-k="${esc(r.horse_key)}" title="${esc(r.horse)} (barrier ${barTxt(r)})${FS.has(r.horse_key) ? ": first starter" : ""}">${silk(r)}<span class="mno">${esc(r.number || "")}</span><span class="mnm">${esc(r.horse)}${fsMark(r.horse_key)}</span><small>b${esc(barTxt(r))}</small></span>`).join("")}</div>`);
        bindDrag($("[data-smap]", mapEl), $("[data-pool]", mapEl), maxL);
      }
    }
    // within a lane, the lower barrier is always inside: horses within 2 lengths of each other sit side by side with the
    // inside draw on the inner row (a wider horse can only take the inner row if it's 2+ lengths clear, as in a race).
    // Uses each chip's real width, so a long name doesn't sit on top of its neighbour.
    // Our Map / actual: rows are where they run - on the fence, 2 wide, 3 wide... Placed in barrier order, so a horse
    // drawn inside is always inside a horse drawn outside it when they're together. A wider-drawn horse only gets in
    // (to the fence, or any lane) if it's 2+ lengths clear of the inside-drawn horses there - as in a race, it can't cut
    // across them. Each chip's real width counts too, so a long name doesn't sit on its neighbour.
    // My Map keeps the barrier lanes you drag between (two or three rows inside each).
    function layChips(el, run) {
      const box = $("[data-smap]", el); if (!box) return;
      if (!box.__ro && window.ResizeObserver) { let w0 = box.clientWidth; box.__ro = new ResizeObserver(() => { if (box.clientWidth && box.clientWidth !== w0) { w0 = box.clientWidth; layChips(el, run); } }); box.__ro.observe(box); }
      if (!box.clientWidth) return;
      const cs = $$(".mchip", box), ord = (a, b) => (+a.dataset.bar) - (+b.dataset.bar) || (+a.dataset.x) - (+b.dataset.x);
      const put = (list, nrows, topOf) => { const rows = Array.from({ length: nrows }, () => []);
        for (const c of list.sort(ord)) {
          const o = { x: +c.dataset.x, cx: c.offsetLeft, w: c.offsetWidth };
          const hits = (row) => row.filter((q) => Math.abs(q.cx - o.cx) < (q.w + o.w) / 2 + 4 || Math.abs(q.x - o.x) < 2).length;
          let sub = rows.findIndex((row) => !hits(row));
          if (sub < 0) sub = nrows - 1;
          rows[sub].push(o); c.style.top = topOf(sub);
        } };
      if (run) { put(cs, RUNL.length, (i) => `${i * (100 / RUNL.length)}%`); return; }
      const by = {}; cs.forEach((c) => (by[c.dataset.ln] ||= []).push(c));
      for (const [ln, list] of Object.entries(by)) put(list, 3, (i) => `${(+ln) * (100 / NL) + i * (100 / NL / 3)}%`);
    }
    // drag a horse from the box onto the map, around the map, or back into the box (mouse or finger)
    function bindDrag(lanes, pool, maxL) {
      $$(".mchip.edit, .pchip", mapEl).forEach((c) => {
        c.onpointerdown = (e) => {
          e.preventDefault();
          const k = c.dataset.k, ghost = c.cloneNode(true);
          ghost.className = "mghost"; document.body.appendChild(ghost); c.classList.add("dragging");
          const follow = (ev) => { ghost.style.left = ev.clientX + "px"; ghost.style.top = ev.clientY + "px"; };
          follow(e);
          const inside = (el, ev) => { const R = el.getBoundingClientRect(); return ev.clientX >= R.left && ev.clientX <= R.right && ev.clientY >= R.top && ev.clientY <= R.bottom; };
          const move = (ev) => { follow(ev); lanes.classList.toggle("over", inside(lanes, ev)); pool.classList.toggle("over", inside(pool, ev)); };
          const up = (ev) => {
            window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); ghost.remove();
            if (inside(lanes, ev)) {
              const R = lanes.getBoundingClientRect(); let fx = (ev.clientX - R.left - 70) / Math.max(1, R.width - 140); fx = Math.max(0, Math.min(1, fx));
              mine[k] = { x: Math.max(0, Math.round((cw ? fx : 1 - fx) * maxL * 4) / 4), lane: Math.max(0, Math.min(NL - 1, Math.floor((ev.clientY - R.top) / R.height * NL))), guess: false };
              const x0 = Math.min(...Object.values(mine).map((q) => q.x));
              if (x0 > 0) Object.values(mine).forEach((q) => q.x = Math.round((q.x - x0) * 4) / 4);     // someone always leads
            } else if (inside(pool, ev)) delete mine[k];
            persist(); drawAll();
          };
          window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
        };
      });
    }
    function drawSim() {
      const can = view !== "act";
      simEl.innerHTML = can ? `<div class="simtools"><button class="primary" data-run>▶ Run ${view === "my" ? "My Map" : "Our Map"}</button>
        <span class="mini">2,000 runs from our ratings on a ${esc(tcLabel(curTC()))} track${myTC !== null ? " (your rating)" : ""}, with this map, the pace, ground lost wide${pat ? " and how the track plays" : ""}${view === "my" ? " and your track read" : ""}</span></div><div data-simout></div>`
        : `<p class="pad mini">Switch to Our Map or My Map to run the race.</p>`;
      if (!can) return;
      $("[data-run]", simEl).onclick = async () => { $("[data-run]", simEl).disabled = true; await loadRatings(live.map((r) => r.horse_key)).catch(() => {}); simulate(true); };
      if (lastRun[view]) simulate(false);
    }
    function simulate(animate) {
      const m = runMap(view), { order, useRatings } = runMapRace(live, m, paceOf(view), history, today, pat, view === "my" ? day : {});
      lastRun[view] = Object.fromEntries(order.map((x) => [x.r.horse_key, x.winPct]));
      const other = view === "my" ? lastRun.our : null, actual = !upcoming && live.some((r) => pos(r));
      const out = $("[data-simout]", simEl); if (!out) return;
      const fair = (p) => p >= 0.5 ? "$" + (100 / p >= 10 ? Math.round(100 / p) : (100 / p).toFixed(2)) : "—";
      out.innerHTML = `<div class="simtrack ${cw ? "cw" : ""}" data-anim></div>
        <div class="tablewrap"><table><thead><tr><th>Projected</th><th class="name">Horse</th><th>Margin</th><th>Win %</th><th title="100 ÷ win %: the price that's fair if the map is right">Fair price</th>${other ? "<th title='Win % on Our Map'>vs Our Map</th>" : ""}<th>Top 3 %</th><th>Avg finish</th>${actual ? "<th>Actual</th><th>SP</th>" : ""}</tr></thead><tbody>
        ${order.map((x, i) => { const dv = other && other[x.r.horse_key] !== undefined ? x.winPct - other[x.r.horse_key] : null;
          return `<tr class="${i === 0 ? "win" : ""}"><td><b>${posLabel({ position: String(i + 1) })}</b></td><td class="name"><span class="horsecell">${silk(x.r)}${x.r.number ? esc(x.r.number) + ". " : ""}${esc(x.r.horse)}</span></td>
          <td>${i ? x.margin.toFixed(1) + "L" : "—"}</td><td><b>${x.winPct.toFixed(0)}%</b></td><td>${fair(x.winPct)}</td>
          ${other ? `<td class="${dv > 1 ? "up" : dv < -1 ? "down" : ""}">${dv === null ? "—" : (dv > 0 ? "+" : "") + dv.toFixed(0)}</td>` : ""}
          <td>${x.top3Pct.toFixed(0)}%</td><td>${x.avgPos.toFixed(1)}</td>${actual ? `<td>${posLabel(x.r)}</td><td>${dash(x.r.starting_odds)}</td>` : ""}</tr>`; }).join("")}</tbody></table></div>
        <p class="pad note" style="padding-top:6px">A guide, not a tip. ${useRatings ? "Each horse starts from its Sporting Almanac rating at today's weight" : "Too few of this field have ratings yet, so each horse starts from its recent form"}, then gains or loses lengths for its spot in the run and the pace,
          the ground it covers wide, ${pat ? "how that spot and barrier have gone here, " : ""}${today.grp && today.grp !== "good" ? `how it goes on ${TC_NAME[today.grp].toLowerCase()} tracks against its other runs (wet tracks also widen the spread of results), ` : ""}and some racing luck. Win % = how often it won the 2,000 runs. ${view === "our" ? "Build your own in My Map to see what changes." : ""}
          <button data-replay class="filter">↻ Replay</button></p>`;
      $("[data-replay]", out).onclick = () => animate2($("[data-anim]", out), order, m);
      animate2($("[data-anim]", out), order, m, !animate);
    }
    // they jump in map order, the field closes up, then it finishes the way the run projects
    function animate2(box, order, m, still) {
      const byNo = [...order].sort((a, b) => (num(a.r.number) || 99) - (num(b.r.number) || 99) || a.r.horse.localeCompare(b.r.horse));
      const early = (x) => ((m[x.r.horse_key] || {}).x ?? 5), fin = (x) => Math.min(x.margin, 18);
      box.innerHTML = `<div class="simfinish"></div><div class="simlabels">${(cw ? ["Finish", "400m", "800m", "Start"] : ["Start", "800m", "400m", "Finish"]).map((x) => `<span>${x}</span>`).join("")}</div>` + byNo.map((x) =>
        `<div class="simlane"><span class="simhorse" data-h="${esc(x.r.horse_key)}">${silk(x.r)}${x.r.number ? `<span class="simno">${esc(x.r.number)}</span>` : ""}<span class="simname">${esc(x.r.horse)}</span></span></div>`).join("");
      const els = byNo.map((x) => [x, $(`[data-h="${CSS.escape(x.r.horse_key)}"]`, box)]);
      const W = () => box.clientWidth - 190, L = () => W() / 60;
      const at = (x, t) => { const e = Math.min(1, t / 0.55), late = Math.max(0, (t - 0.55) / 0.45), sm = late * late * (3 - 2 * late);
        const gap = early(x) * (1 - 0.35 * e) * (1 - sm) + fin(x) * sm; return Math.max(0, t * W() - gap * L()); };
      const line = $(".simfinish", box); if (cw) line.style.right = (12 + W() + 12) + "px"; else line.style.left = (12 + W() + 12) + "px";
      $(".simlabels", box).style.width = (W() + 40) + "px";
      const paint = (t) => els.forEach(([x, dd]) => { if (dd) dd.style.transform = `translateX(${cw ? -at(x, t) : at(x, t)}px)`; });
      if (still) return paint(1);
      const T = 7000, t0 = performance.now();
      const step = (now) => { const t = Math.min(1, (now - t0) / T); paint(t); if (t < 1 && box.isConnected) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
    function drawAll() { drawTop(); drawMap(); drawSim(); }
    drawPat(); drawAll();
  }
  const mapKey = (r) => `${r.track}|${r.date}|${r.race}`;

  // upcoming field table (shared by meeting and race pages)
  const FIELD_HEAD = `<tr class="fieldhead"><th>No.</th><th class="name">Horse</th><th title="Last 5 starts, most recent on the right (x = a spell, 0 = 10th or worse)">Last 5</th><th>Barrier</th><th>Weight</th><th title="Sporting Almanac rating: the average of its best two from its last four runs (past 12 months). 1 point = 0.5kg, so it reads like a benchmark: 64 is about a BM64 horse. Top / #2 / #3 rank the field after adjusting for the weight each carries today. Hover for more">Rating</th><th>Jockey</th><th>Trainer</th><th title="Form out of each runner's last start: winners from the horses that have run since (1 from 6 = six have run again, one won). Click to sort, most winners first; hover it for every runner's next run">Form Out</th><th title="Its starting price at its last start (after its opening price where we have the market: ▼ firmed, ▲ drifted). Click the heading to sort, shortest first; click a price to open that race">Last SP</th><th>Career</th><th>At Dist</th><th title="Each runner's fastest time at today's track and distance (its own time; ≈ worked out from the winner's time and its margin), with that day's track rating. The gap is to the quickest in this field. Times on different track ratings aren't like for like. Click to sort, fastest first">Best Here</th><th title="Its record in races of the same class as today's (e.g. BM56 races for a BM56)">This Class</th><th title="Record on each track rating it has raced on. Today's rating is first, in bold (F Firm, G Good, S Soft, H Heavy, Syn Synthetic)">Going</th><th>Days</th><th title="Your own rated price for each runner. Saved in this browser. The % under it is the chance that price means (100 ÷ price); the total is at the bottom">My Price</th><th>Blackbook</th></tr>`;
  // ---- "My Price": your own rated market. 100 ÷ price = the chance it means; all runners added up = your market %
  // (a bookmaker's market adds up to more than 100% - that's their margin; a fair market of your own is 100%)
  const MYP = "tsa-myprices";
  const mypAll = () => { try { return JSON.parse(store.get(MYP) || "{}"); } catch (e) { return {}; } };
  const mypKey = (r) => `${String(r.track).toUpperCase()}|${r.date}|${r.race}|${r.horse_key || nameKey(r.horse)}`;
  function parsePrice(v) {
    const t = String(v || "").replace(/[$\s]/g, "");
    const f = t.match(/^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);                    // 9/2 -> $5.50
    const p = f ? 1 + Number(f[1]) / Number(f[2]) : Number(t);
    return p > 1 ? p : null;
  }
  const pctTxt = (p) => p ? (100 / p).toFixed(1) + "%" : "";
  function mypCell(r, scr) {
    const v = mypAll()[mypKey(r)] || "";
    return `<td class="myp"><input class="mypin" inputmode="decimal" placeholder="$" value="${esc(v)}" data-k="${esc(mypKey(r))}" ${scr ? "disabled" : ""}
      aria-label="My price for ${esc(r.horse)}"><div class="mini myppct">${scr ? "" : pctTxt(parsePrice(v))}</div></td>`;
  }
  function mypTotal(tbody) {
    const ins = $$("input.mypin:not([disabled])", tbody), ps = ins.map((i) => parsePrice(i.value)).filter(Boolean);
    const tot = ps.reduce((a, p) => a + 100 / p, 0), row = $("tr.myprow", tbody);
    if (!row) return;
    const cls = !ps.length ? "" : Math.abs(tot - 100) < 0.5 ? "mypok" : tot > 100 ? "mypover" : "mypunder";
    $("td.myptot", row).innerHTML = !ps.length ? `<span class="mini">Type your own price for each runner (e.g. 4.50 or 7/2) to frame your market.</span>`
      : `<b>Your market: <span class="${cls}">${tot.toFixed(1)}%</span></b> <span class="mini">· ${ps.length} of ${ins.length} runners priced${ps.length < ins.length ? " (fill them all in for the full market)" : ""}
         · 100% = a fair market; over 100% = you've priced runners too short overall, under 100% = too long</span> <button class="filter mypclear">Clear</button>`;
  }
  document.addEventListener("input", (e) => {
    const i = e.target; if (!i.classList || !i.classList.contains("mypin")) return;
    const all = mypAll(); if (i.value.trim()) all[i.dataset.k] = i.value.trim(); else delete all[i.dataset.k];
    store.set(MYP, JSON.stringify(all));
    const pc = i.parentElement.querySelector(".myppct"); if (pc) pc.textContent = pctTxt(parsePrice(i.value));
    mypTotal(i.closest("tbody"));
  });
  document.addEventListener("click", (e) => {
    if (!e.target.classList || !e.target.classList.contains("mypclear")) return;
    const tb = e.target.closest("tbody"), all = mypAll();
    $$("input.mypin", tb).forEach((i) => { delete all[i.dataset.k]; i.value = ""; i.parentElement.querySelector(".myppct").textContent = ""; });
    store.set(MYP, JSON.stringify(all)); mypTotal(tb);
  });
  // tidy: forget prices for races more than 60 days old
  { const all = mypAll(), cut = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10); let ch = false;
    for (const k of Object.keys(all)) if ((k.split("|")[1] || "") < cut) { delete all[k]; ch = true; }
    if (ch) store.set(MYP, JSON.stringify(all)); }

  // prize money is in the country's own money: £ for Britain, € for Ireland and France…
  const curSym = (code, x) => { if (!code) return "$"; const t = track(code, x || {}); if (t.aus) return "$";
    return ({ GBR: "£", IRE: "€", FR: "€", FRA: "€", GER: "€", ITY: "€", JPN: "¥", USA: "US$", HK: "HK$", NZ: "NZ$", SAF: "R", ARE: "US$", UAE: "US$", CAN: "C$", SGP: "S$" })[countryOf({ track: code, ...(x || {}) })] || "$"; };
  // "Winners out": how many from each runner's last race have won since. Cells are filled in once the page is up.
  function lswCell(prior, r) {
    const l = prior[0];
    if (!l) return `<td class="mini">1st start</td>`;
    setTimeout(fillLSW, 0);
    return `<td class="lsw" data-k="${esc(String(l.track).toUpperCase() + "|" + l.date + "|" + l.race)}" data-before="${esc(r.date || "")}" data-self="${esc(nameKey(r.horse || ""))}" data-pos="${esc(posLabel(l) || l.position || "")}"
      data-where="${esc(fmtDate(l.date) + " " + track(l.track, l).name)}" data-trk="${esc(track(l.track, l).name)}"><span class="mini">…</span></td>`;
  }
  // its starting price last start (after its opening price where we have the market), linked to that race
  function lastSpCell(prior) {
    const l = prior[0]; if (!l) return `<td class="mini">—</td>`;
    const p = priceOf(l), fl = p && p[0] ? p[0].split("/").map((x) => parseFloat(x.replace("$", ""))).filter((x) => x > 0) : [];
    const n = fl.length ? fl[fl.length - 1] : num(l.starting_odds), op = fl.length > 1 ? fl[0] : null;
    const sp = n > 1 ? pmoney(n) : "—", move = op && n > 1 ? (n < op * 0.9 ? " ▼" : n > op * 1.1 ? " ▲" : "") : "";
    const fav = /F\s*$/i.test(String(l.starting_odds || ""));
    return `<td class="lastsp ${move === " ▼" ? "firm" : move === " ▲" ? "drift" : ""}"${n > 1 ? ` data-sp="${n}"` : ""}><a href="${raceURL(l)}" title="${esc(`Last start: ${posLabel(l) || l.position || ""} at ${track(l.track, l).name}, ${fmtDate(l.date)}${op ? ` · opened ${pmoney(op)}` : ""} · click to open that race`)}">${op ? `<span class="mini">${pmoney(op)} →</span> ` : ""}<b>${sp}</b>${fav ? "F" : ""}${move}</a></td>`;
  }
  // the same for any race in a horse's form: the other runners from that race that have won since
  function raceWOCell(r) {
    setTimeout(fillLSW, 0);
    return `<td class="lsw" data-k="${esc(String(r.track).toUpperCase() + "|" + r.date + "|" + r.race)}" data-before="9999-12-31" data-self="${esc(nameKey(r.horse || ""))}"
      data-label="Form out of this race" data-pos="${esc(posLabel(r) || r.position || "")}" data-where="${esc(fmtDate(r.date) + " " + track(r.track, r).name)}" data-trk="${esc(track(r.track, r).name)}"><span class="mini">…</span></td>`;
  }
  let lswBusy = false;
  const LSW_CACHE = {};
  // ---- live through the day: every 2 minutes the day's results are checked; when a race has been run anywhere, every
  // Form Out figure on the page is worked out again (a horse that won R1 counts straight away), and a page for today's
  // meeting is redrawn when one of its own races comes in, so its times and results fill in as the day goes
  function shiftDate(d, n) { return new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10); }
  const LIVE = { ver: String(Math.floor(Date.now() / 6e5)), sig: "", on: false };
  function liveWatch(t, d, redraw, any = false) {
    if (LIVE.on) { LIVE.redraw = redraw; LIVE.t = t; LIVE.d = d; LIVE.any = any; return; }
    Object.assign(LIVE, { on: true, redraw, t, d, any });
    if (d === todayISO() && $("h1") && !$("#livenote")) $("h1").insertAdjacentHTML("beforeend", ` <span id="livenote" class="livenote" title="Results, times and Form Out update by themselves every 2 minutes">● Live</span>`);
    const tick = async () => {
      if (document.hidden) return;
      let data; try { data = await get(`/api/latest-results?date=${todayISO()}&m=${Math.floor(Date.now() / 6e4)}`); } catch (e) { return; }
      const races = (data && data.races) || [], sig = races.map((x) => x.track + "|" + x.race + "|" + (x.placed[0] || {}).horse).sort().join(",");
      if (!LIVE.sig) { LIVE.sig = sig; return; }                  // the first look: what's already in
      // a redraw held back while a horse's form was open: done once it's closed
      if (sig === LIVE.sig) { if (LIVE.pending && LIVE.redraw && !document.querySelector("tr.hdroprow")) { LIVE.pending = false; const y = window.scrollY; await LIVE.redraw(); window.scrollTo(0, y); } return; }
      const before = new Set(LIVE.sig.split(",")), fresh = races.filter((x) => !before.has(x.track + "|" + x.race + "|" + (x.placed[0] || {}).horse));
      LIVE.sig = sig; LIVE.ver = String(Date.now());
      // this meeting's own race came in: redraw (keeping the place on the page); otherwise just the Form Out figures
      const mine = LIVE.d === todayISO() && LIVE.any || LIVE.d === todayISO() && fresh.some((x) => sameTrackCodes(LIVE.t, {}).map((c) => String(c).toUpperCase()).includes(String(x.track).toUpperCase()));
      if (mine && LIVE.redraw) {
        if (document.querySelector("tr.hdroprow")) LIVE.pending = true;           // someone's reading a horse's form: not now
        else { LIVE.pending = false; const y = window.scrollY; await LIVE.redraw(); window.scrollTo(0, y); }
      }
      for (const k of Object.keys(LSW_CACHE)) delete LSW_CACHE[k];
      $$("td.lsw").forEach((c) => { delete c.dataset.done; });
      fillLSW();
      const note = $("#livenote"); if (note) note.textContent = `Live · updated ${new Date().toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })}`;
    };
    tick(); setInterval(tick, 120000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  }
  async function fillLSW() {
    if (lswBusy) return; lswBusy = true;
    await new Promise((res) => setTimeout(res, 50));
    const cells = $$("td.lsw:not([data-done])"); lswBusy = false;
    if (!cells.length) return;
    const groups = groupBy(cells, (c) => c.dataset.before);
    for (const [before, cs] of Object.entries(groups)) {
      const keys = [...new Set(cs.map((c) => c.dataset.k))], need = keys.filter((k) => !((before + "|" + k) in LSW_CACHE));
      for (let i = 0; i < need.length; i += 40) {
        const part = need.slice(i, i + 40), races = part.map((k) => { const [t, d, rc] = k.split("|"); return [t, d, Number(rc)]; });
        let R = {};
        try { R = await get(`/api/last-start-winners?races=${encodeURIComponent(JSON.stringify(races))}&before=${before}&v=${LIVE.ver}`); } catch (e) {}
        part.forEach((k) => LSW_CACHE[before + "|" + k] = R[k] || null);
      }
      {
        $$("td.lsw:not([data-done])").filter((c) => c.dataset.before === before && (before + "|" + c.dataset.k) in LSW_CACHE).forEach((c) => {
          c.dataset.done = "1";
          const x = LSW_CACHE[before + "|" + c.dataset.k];
          if (!x) { c.innerHTML = "—"; return; }
          const w = (x.winners || []).filter((h) => !c.dataset.self || nameKey(h.horse || "") !== c.dataset.self);
          // the figure: how many of the rest of that field have run since; winners among them alongside
          const others = (x.field || []).filter((h) => !c.dataset.self || nameKey(h.horse || "") !== c.dataset.self);
          const ran = others.filter((h) => h.next).length, of = others.length || Math.max(0, (x.starters || 1) - 1);
          // "1 from 6": winners from the horses that have run since
          c.innerHTML = `<b class="${w.length ? "lswyes" : ""}">${w.length}</b><span class="mini"> from ${ran}</span>`;
          c.dataset.ran = String(ran); c.dataset.won = String(w.length);
          c.classList.add("lswhover"); c.removeAttribute("title");

        });
      }
    }
  }
  // the Winners Out hover card: who has won out of the race (with class, trip and time), and every winning time at that
  // meeting over the same distance, so the race's own time can be judged
  const tSec = (v) => { const t = String(v || "").trim(); let m = t.match(/^(\d+)[:\-.](\d{1,2})[.:](\d{1,2})$/); if (m) return +m[1] * 60 + +m[2] + +("0." + m[3]);
    m = t.match(/^(\d+)[:\-](\d{1,2}(?:\.\d+)?)$/); if (m) return +m[1] * 60 + +m[2]; const x = parseFloat(t); return isFinite(x) && x > 20 ? x : null; };
  // class labels written out: Cl1 -> Class 1, Mdn -> Maiden, Rst -> Restricted (BM64, G1, LR stay as they are)
  const longClass = (c) => String(c || "").replace(/^Cl(\d)$/, "Class $1").replace(/^Mdn$/, "Maiden").replace(/^Rst$/, "Restricted").replace(/^Hcp$/, "Handicap");
  function lswCard(c) {
    const x = LSW_CACHE[c.dataset.before + "|" + c.dataset.k]; if (!x) return "";
    const self = c.dataset.self || "", me = (n) => self && nameKey(n || "") === self;
    const w = (x.winners || []).filter((h) => !me(h.horse)).sort((a, b) => a.first_win.localeCompare(b.first_win));
    const won = new Set(w.map((h) => nameKey(h.horse)));
    const kTxt = (v, t) => { const n = num(v), c = curSym(t); return !n ? "" : n >= 1e6 ? c + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : c + Math.round(n / 1000) + "K"; };
    const spTxt = (v) => { const n = parseFloat(String(v || "").replace(/[^0-9.]/g, "")); return n > 1 ? "$" + (n >= 10 ? Math.round(n) : n.toFixed(2)) : ""; };
    const ord = (p) => { const n = parseInt(p, 10); return n > 0 ? n + (["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]) : "—"; };
    const cells = (r) => `<td class="${parseInt(r.position, 10) === 1 ? "pos" : ""}"><b>${parseInt(r.position, 10) === 1 ? "Won" : ord(r.position)}</b>${r.field ? `<span>/${r.field}</span>` : ""}</td>
      <td>${parseInt(r.position, 10) === 1 ? "" : r.margin ? esc(String(r.margin).replace(/L$/i, "")) + "L" : ""}</td><td>${r.track && r.date && r.race ? `<a href="${raceURL(r)}" title="Open that race">${esc(track(r.track).name)}</a>` : esc(r.track ? track(r.track).name : "")}</td>
      <td>${r.distance ? parseInt(r.distance, 10) + "m" : ""}</td><td>${esc(longClass(r.cls) || "")}</td><td>${kTxt(r.prize, r.track)}</td><td>${spTxt(r.sp)}</td><td><span>${r.date && r.track && r.race ? `<a href="${raceURL(r)}" title="Open that race">${fmtDate(r.date)}</a>` : r.date ? fmtDate(r.date) : ""}</span></td>`;
    // winners first (their first win since), then everyone else by how they went next time; not run since at the end
    const rows = w.map((h) => ({ horse: h.horse, ran: h.position, run: { position: "1", track: h.track, race: h.race, distance: h.distance, cls: h.cls, prize: h.prize, sp: h.sp, field: h.field, date: h.first_win }, wins: h.wins }));
    const rest = (x.field || []).filter((h) => !me(h.horse) && !won.has(nameKey(h.horse)))
      .sort((a, b) => (a.next ? parseInt(a.next.position, 10) || 99 : 999) - (b.next ? parseInt(b.next.position, 10) || 99 : 999) || (parseInt(a.position, 10) || 99) - (parseInt(b.position, 10) || 99));
    const line = (r, run, extra) => `<tr><td class="n"><b>${esc(r.horse)}</b> <span>(${esc(ord(r.ran ?? r.position))})</span>${extra || ""}</td>${run ? cells(run) : `<td colspan="8"><span>yet to run again</span></td>`}</tr>`;
    const [kt, kd, kr] = String(c.dataset.k || "").split("|");
    return `<div class="lswsec first">${w.length ? `<b>${w.length} winner${w.length === 1 ? "" : "s"} out</b> of ${x.starters}` : `<b>No winners out yet</b> from ${x.starters}`}${kt && kd && kr ? ` · <a href="${raceURL({ track: kt, date: kd, race: Number(kr) })}">open this race →</a>` : ""}</div>
      <table class="lswtab"><thead><tr><th class="n">Horse <span>(ran)</span></th><th>Next</th><th>Mgn</th><th>Venue</th><th>Dist</th><th>Class</th><th>Prize</th><th>SP</th><th>Date</th></tr></thead><tbody>
      ${rows.map((r) => line(r, r.run, r.wins > 1 ? ` <span class="pos">· ${r.wins} wins since</span>` : "")).join("")}
      ${rows.length && rest.length ? `<tr class="lswsep"><td colspan="9"></td></tr>` : ""}
      ${rest.map((h) => line(h, h.next)).join("")}</tbody></table>
      <div class="lswfoot">Winners show their first win since; everyone else their next run. Click a venue or date to open that race.</div>`;
  }
  (function lswHover() {
    let pop = null, cur = null;
    const hide = () => { if (pop) pop.style.display = "none"; cur = null; };
    const show = (c) => {
      const html = lswCard(c); if (!html) return;
      if (!pop) { pop = document.createElement("div"); pop.className = "lswpop"; document.body.appendChild(pop); pop.addEventListener("mouseleave", hide); }
      pop.innerHTML = html; pop.style.display = "block"; cur = c;
      const r = c.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
      let left = r.left + window.scrollX - w + r.width, top = r.bottom + window.scrollY + 6;
      if (left < 8) left = 8;
      if (r.bottom + h + 12 > window.innerHeight && r.top > h + 12) top = r.top + window.scrollY - h - 6;
      pop.style.left = left + "px"; pop.style.top = top + "px";
    };
    document.addEventListener("mouseover", (e) => { const c = e.target.closest && e.target.closest("td.lswhover"); if (c && c !== cur) show(c);
      else if (!c && cur && !(e.target.closest && e.target.closest(".lswpop"))) hide(); });
    document.addEventListener("click", (e) => { const c = e.target.closest && e.target.closest("td.lswhover"); if (c) { cur === c ? hide() : show(c); } else if (!(e.target.closest && e.target.closest(".lswpop"))) hide(); });
    window.addEventListener("scroll", hide, { passive: true });
  })();

  // dual acceptances: the same horse (same stable) accepted in another race that day
  const DUALP = {}, DUALR = {};
  const loadDual = (d) => (DUALP[d] ||= get(`/api/dual?date=${d}`).catch(() => ({})).then((x) => (DUALR[d] = x || {})));
  const dualOthers = (r) => ((DUALR[r.date] || {})[r.horse_key] || []).filter((x) =>
    !(String(x.track).toUpperCase() === String(r.track).toUpperCase() && Number(x.race) === Number(r.race)) && (!x.trainer || !r.trainer || sameStable(x.trainer, r.trainer)));
  // a horse lining up in Australia for the first time: it has raced, but only overseas (or it carries an overseas
  // suffix like (GB) and has no Australian starts with us)
  // (the same for a horse's first start in New Zealand, when the race is in NZ)
  function firstInAus(r, prior) {
    const tr = track(r.track, r); if (!tr.anz) return null;
    const home = (h) => { const t = track(h.track, h); return tr.nz ? t.nz : t.aus; };
    prior = prior || [];
    if (prior.some(home)) return null;
    const away = prior.filter((h) => !home(h));
    const m = String(r.horse || "").match(/\(([A-Z]{2,3})\)\s*$/), from = m && !["AUS", "NZ"].includes(m[1]) ? m[1] : "";   // NZ-breds often debut here unraced, so only their overseas starts count
    if (!away.length && !from) return null;
    return { n: away.length, from, last: away[0] || null, where: tr.nz ? "New Zealand" : "Australia" };
  }
  const firstAusNote = (f) => f ? `<div class="mini firstaus"><b>First start in ${f.where || "Australia"}</b>${f.n ? ` · ${f.n} start${f.n === 1 ? "" : "s"} overseas, last ${esc(fmtDate(f.last.date))} at ${esc(track(f.last.track, f.last).name)}` : f.from ? ` · imported (${esc(f.from)})` : ""}</div>` : "";
  // jockey with an initial: "Jamie Kah" -> "J Kah"
  const shortJ = (j) => { const w = pname(j).trim().split(/\s+/); return w.length < 2 ? (j || "") : w[0][0] + " " + w.slice(1).join(" "); };

  // record on every track rating, not just today's: punters who think the track is better or worse than rated can
  // see the horse on each. Today's rating first and in bold; others only when it has raced on them.
  const GOINGS = ["Firm", "Good", "Soft", "Heavy", "Synthetic"];
  const goingAll = (prior, at) => {
    const today = going(at || {});
    const rows = GOINGS.map((g) => ({ g, rec: record((prior || []).filter((h) => going(h) === g)) }))
      .filter((x) => x.g === today || x.rec.n);
    return rows.length ? rows.sort((a, b) => (b.g === today) - (a.g === today))
      .map((x) => `<div class="goall${x.g === today ? " today" : ""}" title="${x.g}${x.g === today ? " (today's rating)" : ""}">${x.g === "Synthetic" ? "Syn" : x.g[0]} ${x.rec.n ? x.rec.text : "–"}</div>`).join("") : "—";
  };
  // where it settled, the same rule as everywhere else
  const settledWord = (h) => { const at = (v) => { const n = parseInt(v, 10); return n > 0 ? n : null; };
    const st = num(h.distance) >= 1400 && at(h.pos_1200) ? at(h.pos_1200) : at(h.pos_800), n = parseInt(h.starters, 10);
    if (!st || !n) return "";
    const f = n < 2 ? 0 : (st - 1) / (n - 1);
    return st === 1 ? "Leader" : n < 2 ? "" : f <= 0.25 ? "On Pace" : f <= 0.55 ? "Midfield" : f <= 0.8 ? "Off Pace" : "Backmarker"; };
  // ---- betting moves on past Australian runs (Racing Australia's form: opening price first, starting price last) and the
  // race's last 600m. Loaded for the horses on the page; until they're in, the plain starting price shows
  const PRICES = {}, priceAsked = {};
  function loadPrices(keys) {
    const want = [...new Set((keys || []).filter((k) => k && !priceAsked[k]))];
    if (!want.length) return Promise.resolve();
    want.forEach((k) => { priceAsked[k] = 1; });
    return Promise.all(Array.from({ length: Math.ceil(want.length / 150) }, (_, i) => get(`/api/prices?keys=${encodeURIComponent(JSON.stringify(want.slice(i * 150, i * 150 + 150)))}`)
      .then((d) => { Object.entries(d || {}).forEach(([k, v]) => PRICES[k] = v); }).catch(() => {}))).then(() => {});
  }
  const priceOf = (h) => (PRICES[h.horse_key] || {})[h.date] || null;
  const pmoney = (v) => { const n = parseFloat(v); return !(n > 0) ? "" : "$" + (n >= 10 || Number.isInteger(n) ? String(Math.round(n * 100) / 100) : n.toFixed(2)); };
  // "$8 → $4.60 ▼" (firmed) / "$3 → $5.50 ▲" (drifted); hover for every move
  function spCell(h) {
    const p = priceOf(h), fl = p && p[0] ? p[0].split("/").map((x) => parseFloat(x.replace("$", ""))).filter((x) => x > 0) : [];
    if (fl.length < 2) return `<td>${dash(h.starting_odds)}</td>`;
    const o = fl[0], sp = fl[fl.length - 1], firm = sp < o * 0.9, drift = sp > o * 1.1;
    const title = `Opening ${pmoney(o)}${fl.length > 2 ? " · then " + fl.slice(1, -1).map(money).join(", ") : ""} · SP ${pmoney(sp)}`;
    return `<td class="spfl ${firm ? "firm" : drift ? "drift" : ""}" title="${esc(title)}"><span class="mini">${pmoney(o)} →</span> <b>${pmoney(sp)}</b>${firm ? " ▼" : drift ? " ▲" : ""}</td>`;
  }
  // France Galop tracking (Longines / McLloyd) on a French run: its own last 600m, with every 200m split on hover
  const fgOf = (h) => { const v = h && (h.fg || (/"fg_track"/.test(h.extra || "") ? h.extra : null)); if (!v) return null;
    if (typeof v === "object") return v; try { const x = JSON.parse(v); return x.fg_track ? x : null; } catch (e) { return null; } };
  const fgTxt = (h) => { const x = fgOf(h); if (!x || !x.l600) return "";
    const secs = (x.secs || []).map(([to, t]) => `${to === "ARR" ? "finish" : to + "m"} ${Number(t).toFixed(2)}`).join(", ");
    const pos = (x.fg_pos || []).map(([to, p]) => p).join("-");
    const last = (x.secs || []).slice(-1)[0];
    const tip = [`Own last 600m ${Number(x.l600).toFixed(2)}`, last ? `last 200m ${Number(last[1]).toFixed(2)}` : "", x.vmax ? `top speed ${Number(x.vmax).toFixed(1)} km/h` : "",
      x.ground ? `covered ${x.ground > 0 ? x.ground.toFixed(1) + "m more" : (-x.ground).toFixed(1) + "m less"} ground than the winner` : "",
      secs ? `200m splits: ${secs}` : "", pos ? `positions every 200m: ${pos}` : "", x.lead600 ? `race's last 600m ${Number(x.lead600).toFixed(2)}` : "", x.fg_track === "clocker" ? "clocked from the race replay" : "France Galop tracking (Longines)"].filter(Boolean).join(" · ");
    return `<span class="mini fgsec" title="${esc(tip)}"> · L600 <b>${Number(x.l600).toFixed(2)}</b>${x.ground ? ` · ${x.ground > 0 ? "+" : "−"}${Math.abs(x.ground).toFixed(1)}m` : ""}</span>`; };
  // a runner's own last 600m, estimated: the race's last 600 (the leader's), plus how far it was behind at the 800/400
  // (about 0.75 lengths a place), less what it was beaten by at the finish, at 0.17s a length. An estimate, not tracking.
  const estL600 = (h) => { const p = priceOf(h), f = fgOf(h);
    // tracked (France / replay timing): its real last 600 against the race's
    if (f && f.l600 > 25 && f.l600 < 50) { const rl = num(f.lead600) || (p && num(p[1])); if (rl > 25 && rl < 50) return { race: rl, est: f.l600, vs: Math.round((f.l600 - rl) * 100) / 100, real: 1 }; }
    const l = p && num(p[1]); if (!(l > 25 && l < 50)) return null;
    const ps = [num(h.pos_800), num(h.pos_400)].filter((x) => x > 0); if (!ps.length || !pos(h)) return null;
    const behind = (ps.reduce((a, b) => a + b, 0) / ps.length - 1) * 0.75, beat = pos(h) === 1 ? 0 : Math.max(0, parseFloat(mgn(h.margin)) || 0);
    const est = l + (beat - behind) * SECS_PER_LENGTH;
    return { race: l, est: Math.round(est * 100) / 100, vs: Math.round((est - l) * 100) / 100 }; };
  const l600Txt = (h) => { if (fgOf(h)) return fgTxt(h); const p = priceOf(h); if (!(p && p[1])) return "";
    const e = estL600(h), own = e && Math.abs(e.vs) >= 0.05;
    return `<span class="mini" title="The race's last 600m (the leader's, Racing Australia)${e ? `. This runner's own, estimated from where it was at the 800/400 and what it was beaten by: ${e.est.toFixed(2)} (${e.vs <= 0 ? Math.abs(e.vs).toFixed(2) + "s quicker" : e.vs.toFixed(2) + "s slower"} than the leader)` : ""}"> · L600 ${Number(p[1]).toFixed(2)}${own ? ` <span class="${e.vs < 0 ? "cl-fast" : ""}">(≈${e.est.toFixed(2)})</span>` : ""}</span>`; };
  // ---- click a horse in the field: its form drops down under the row
  const DROP = new Map();
  // a horse's trials and jump-outs for its dropdown form (asked when the dropdown is first opened)
  const DTRI = {};
  // ⏱ on a trial or jump-out run 3+ lengths quicker than the average trial-winning time at that venue and distance
  const triFast = (t) => t && t.L >= FAST_MIN ? ` <span class="fastic" title="${esc(`Fast ${/jump/i.test(t.race_name || "") ? "jump-out" : "trial"}: +${t.L.toFixed(1)}L quicker than the average trial-winning time at ${track(t.track, t).name} over ${parseInt(t.distance, 10)}m (${t.avgN} trials, ${t.avg}s)${t.est ? " · its time worked out from the winner's and its margin" : ""}`)}">⏱</span>` : "";
  const dtriRow = (t) => { const jo = /jump/i.test(t.race_name || ""), p = parseInt(t.position, 10), other = p === 1 ? t.second : t.first;
    const tm = p !== 1 && t.first && t.first.time ? t.first.time : t.finish_time;
    const wn = other && other.wins != null ? ` (${other.wins ? other.wins + " win" + (other.wins > 1 ? "s" : "") : "maiden"} at the time)` : "";
    return `<tr class="hdtrial" title="${jo ? "Jump-out" : "Barrier trial"}${other ? ` · ${p === 1 ? "2nd" : "won by"} ${esc(other.horse)}${wn}` : ""}${t.heatRank ? ` · heat ${t.heatRank === 1 ? "fastest" : "ranked " + t.heatRank} of ${t.heats} over ${parseInt(t.distance, 10)}m that morning` : ""}"><td>${esc(fmtDate(t.date))}</td><td></td><td class="name">${esc(track(t.track, t).name)}</td><td>${dash(t.distance)}</td>
      <td>${esc(goingLabel(t)) || "—"}</td><td><i>${jo ? "Jump-out" : "Trial"}</i></td><td><b>T ${esc(posLabel(t) || t.position || "")}</b>${t.starters ? `<span class="mini">/${esc(t.starters)}</span>` : ""}${triFast(t)}${t.heatRank ? ` <span class="${t.heatRank === 1 ? "pos" : "mini"}" title="This heat's winning time ranked ${t.heatRank} of ${t.heats} heats over the distance that morning">R${t.heatRank}/${t.heats}</span>` : ""}${other && other.wins ? ` <span class="mini" title="${esc(other.horse)} had ${other.wins} win${other.wins > 1 ? "s" : ""} at the time">${p === 1 ? "2nd" : "wnr"} ${other.wins}w</span>` : ""}</td>
      <td>${p === 1 ? "" : t.margin ? esc(mgn(t.margin)) + "L" : ""}</td><td></td><td>${t.barrier && t.barrier !== "0" ? esc(t.barrier) : ""}</td><td></td><td class="name">${esc(pname(t.jockey) || "")}</td><td></td><td></td><td></td>
      <td class="tchover" data-tc="${esc(JSON.stringify([t.track, t.date, num(t.distance), String(t.race)]))}" title="Hover or tap: every heat's time that morning">${tm ? `${runTime(tm)}${p !== 1 && other ? ` <span class="mini">(winner)</span>` : ""}` : ""}</td></tr>`; };
  function horseDrop(r, prior) {
    prior = prior || [];
    const s = horseStats(prior, r), last = prior.slice(0, 10);
    // trials between (and since) the runs shown, faded, in date order; all of them if the whole record is shown
    const tri = (DTRI[r.date + "|" + r.horse_key] || []).filter((t) => t.date >= (prior.length > 10 && last.length ? last[last.length - 1].date : "0000"));
    const rowsOf = [...last.map((h) => ({ h })), ...tri.map((t) => ({ t }))].sort((a, b) => String((b.h || b.t).date).localeCompare(String((a.h || a.t).date)));
    const chip = (label, rec) => `<span class="hdchip"><small>${label}</small> ${rec && rec.n ? rec.text : "–"}</span>`;
    const goings = GOINGS.map((g) => ({ g, rec: record(prior.filter((h) => going(h) === g)) })).filter((x) => x.rec.n || x.g === going(r));
    // a race already run: its form is as it stood going into that race, so say so (later runs aren't in it)
    const past = r.date && r.date < todayISO();
    return `<div class="hdrop">
      ${past ? `<div class="mini hdasat">Form going into this race (${fmtDate(r.date)}). Runs since then are on the horse's page.</div>` : ""}
      <div class="hdchips">${chip("Career", s.career)}${chip("Track", s.track)}${chip("Dist", s.dist)}${chip("Trk/Dist", s.trackDist)}
        ${goings.map((x) => chip(x.g + (x.g === going(r) ? (past ? " (this race)" : " (today)") : ""), x.rec)).join("")}
        ${chip("1st up", s.firstUp)}${chip("2nd up", s.secondUp)}${chip("3rd up", s.thirdUp)}${r.jockey ? chip(esc(pname(r.jockey)) + " on it", s.jockey) : ""}</div>
      ${rowsOf.length ? `<div class="tablewrap"><table class="hdform"><thead><tr><th>Date</th><th title="Days since its previous run: 28-59 freshened, 60+ first up, over 180 a long spell, 7 or fewer backing up">Days</th><th class="name">Track</th><th>Dist</th><th>Going</th><th>Class</th><th>Finish</th><th>Margin</th><th title="Sporting Almanac rating for the run">Rtg</th><th>Bar</th><th>Wt</th><th class="name">Jockey</th><th>Settled</th><th title="Positions in running: at the 800m, then the 400m">PIR</th><th>SP</th><th>Time</th></tr></thead><tbody>
        ${rowsOf.map(({ h, t }) => t ? dtriRow(t) : `<tr class="${pos(h) === 1 ? "win" : ""}"><td><a href="${meetingURL(h.track, h.date)}" title="Every result at this meeting">${esc(fmtDate(h.date))}</a></td>${gapTd(prior[prior.indexOf(h) + 1] ? daysBetween(h.date, prior[prior.indexOf(h) + 1].date) : null)}<td class="name">${esc(track(h.track, h).name)}${h.aka ? ` <span class="akatag" title="Raced under its other name">as ${esc(h.aka)}</span>` : ""}</td><td>${dash(h.distance)}</td>
          <td>${esc(goingLabel(h)) || "—"}</td><td>${esc(classLabel(h) || "")}</td><td><a href="${raceURL(h)}" title="Open the race"><b>${posLabel(h)}</b>${h.starters ? `<span class="mini">/${esc(h.starters)}</span>` : ""}</a>${formBadges(h, prior[prior.indexOf(h) + 1] || null)}</td>
          <td>${marginTxt(h)}</td>${rtgTd(h)}<td>${dash(h.barrier)}</td><td>${dash(h.weight)}</td><td class="name">${esc(pname(h.jockey) || "—")}</td><td>${settledWord(h) || "—"}</td><td>${pirCell(h) || "—"}</td>${spCell(h)}<td class="mtpick" data-i="${last.indexOf(h)}">${goldTime(h, timeCell(h))}${l600Txt(h)}</td></tr>${stableRow(h, prior[prior.indexOf(h) + 1], 18)}`).join("")}
      </tbody></table></div><div class="mtimes" data-mt="${esc(JSON.stringify(last.map((h) => [h.track, h.date, num(h.distance), h.race, posLabel(h) || ""])))}" data-sel="0"><p class="mini">Loading winning times…</p></div>` : `<p class="note">First starter — no race record yet.</p>`}${vetNotes(r)}
      <p class="mini" style="margin:6px 0 0"><a href="${horseURL(r.horse, r)}">Full profile for ${esc(r.horse)} →</a></p></div>`;
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[data-drop]");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;        // cmd/ctrl-click still opens the horse's page
    const tr = a.closest("tr"), x = DROP.get(a.dataset.drop); if (!tr || !x) return;
    e.preventDefault();
    const at = tr.nextElementSibling && tr.nextElementSibling.classList.contains("fieldstew") ? tr.nextElementSibling : tr;   // under its stewards' line
    const open = at.nextElementSibling && at.nextElementSibling.classList.contains("hdroprow") ? at.nextElementSibling : null;
    if (open) { open.remove(); tr.classList.remove("dropped"); return; }
    const row = document.createElement("tr"); row.className = "hdroprow";
    row.innerHTML = `<td colspan="${tr.children.length}">${horseDrop(x.r, x.prior)}</td>`;
    at.after(row); tr.classList.add("dropped");
    meetTimes(row.querySelector(".mtimes"));
    { const L = (x.prior || []).slice(0, 10); if (L.some((h) => !FASTRACE.has(fastKey(h)))) loadFastRaces(L).then(() => { if (row.isConnected && L.some((h) => FASTRACE.has(fastKey(h)))) { row.innerHTML = `<td colspan="${tr.children.length}">${horseDrop(x.r, x.prior)}</td>`; meetTimes(row.querySelector(".mtimes")); } }); }
    // its trials and jump-outs arrive a moment later too
    const tk = x.r.date + "|" + x.r.horse_key;
    if (!(tk in DTRI)) { DTRI[tk] = [];
      fetch(API + "/api/trials-many", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ keys: [x.r.horse_key], before: x.r.date }) })
        .then((res) => res.json()).then((j) => { DTRI[tk] = j[x.r.horse_key] || [];
          if (DTRI[tk].length && row.isConnected) { row.innerHTML = `<td colspan="${tr.children.length}">${horseDrop(x.r, x.prior)}</td>`; meetTimes(row.querySelector(".mtimes")); } }).catch(() => {}); }
    // prices arrive a moment later: redraw the dropdown once they're in
    const ks = [x.r.horse_key, ...x.prior.map((h) => h.horse_key)];
    if (ks.some((k) => k && !priceAsked[k])) loadPrices(ks).then(() => { if (row.isConnected && x.prior.some(priceOf)) { row.innerHTML = `<td colspan="${tr.children.length}">${horseDrop(x.r, x.prior)}</td>`; meetTimes(row.querySelector(".mtimes")); } });
  });
  // the winning times at the meeting of one of the runs in the dropdown, over that run's distance: class, track
  // rating and time, gap to the fastest, its own race marked. Click any time in the form to switch to that run.
  const MT = {};
  // the table for one run: [track, date, distance, race, ran]
  async function mtHTML(h, more) {
    const [tk, d, dist, race, ran] = h, k = String(tk).toUpperCase() + "|" + d;
    if (!(k in MT)) { try { const r = await get(`/api/meet-times?m=${encodeURIComponent(JSON.stringify([[tk, d]]))}`); MT[k] = r[k] || []; } catch (e) { MT[k] = []; } }
    const all = MT[k].filter((x) => num(x.distance) === dist).map((x) => ({ ...x, s: timeSecs(x.finish_time) }));
    const best = Math.min(...all.map((x) => x.s).filter((v) => v));
    return all.length ? `<div class="mthead"><b>Winning times at ${esc(track(tk).name)} over ${dist}m</b> <span class="mini">· ${esc(fmtDate(d))}${more ? " · hover or click a time above for another run" : ""}</span></div>
      <table class="mttable"><thead><tr><th>Race</th><th class="name">Class</th><th>Track</th><th>Time</th><th></th><th class="name">Winner</th></tr></thead><tbody>${all.map((x) => `<tr class="${Number(x.race) === Number(race) ? "me" : ""}">
        <td><a href="${raceURL(x)}">R${x.race}</a></td><td class="name">${esc(classLabel(x) || "—")}</td><td>${esc(goingLabel(x)) || "—"}</td><td><b>${runTime(x.finish_time)}</b></td>
        <td>${x.s && isFinite(best) ? (x.s - best < 0.005 ? `<span class="pos">fastest</span>` : `<span class="mini">+${(x.s - best).toFixed(2)}</span>`) : ""}</td>
        <td class="name">${esc(x.horse || "")}${Number(x.race) === Number(race) ? ` <span class="mini">← its race${ran ? ", ran " + esc(ran) : ""}</span>` : ""}</td></tr>`).join("")}</tbody></table>`
      : `<p class="mini">No winning times recorded at ${esc(track(tk).name)} over ${dist}m that day.</p>`;
  }
  const mtRuns = (box) => { try { return JSON.parse(box.dataset.mt || "[]"); } catch (e) { return []; } };
  { let tip = null, cur = null;
    const hide = () => { if (tip) tip.remove(); tip = null; cur = null; };
    const show = async (td) => { if (cur === td) return; hide(); cur = td; let h; try { h = JSON.parse(td.dataset.mt); } catch (e) { return; }
      tip = document.createElement("div"); tip.className = "mttip"; tip.innerHTML = `<p class="mini">Loading the day's times…</p>`; document.body.appendChild(tip);
      const place = () => { if (!tip) return; const b = td.getBoundingClientRect(), w = tip.offsetWidth, hh = tip.offsetHeight;
        tip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, b.left + b.width / 2 - w / 2)) + "px";
        tip.style.top = (b.bottom + hh + 8 < window.innerHeight ? b.bottom + 6 : Math.max(8, b.top - hh - 6)) + "px"; };
      place(); const html = await mtHTML(h); if (cur !== td || !tip) return; tip.innerHTML = html; place(); };
    document.addEventListener("mouseover", (e) => { const td = e.target.closest && e.target.closest("td.mthover"); if (td) show(td); else if (cur && !(e.target.closest && e.target.closest(".mttip"))) hide(); });
    document.addEventListener("click", (e) => { const td = e.target.closest && e.target.closest("td.mthover"); if (td && !e.target.closest("a")) { cur === td ? hide() : show(td); } });
    window.addEventListener("scroll", hide, { passive: true }); }
  async function meetTimes(box) {
    if (!box) return;
    const runs = mtRuns(box), h = runs[Number(box.dataset.sel) || 0]; if (!h) { box.innerHTML = ""; return; }
    box.innerHTML = `<p class="mini">Loading winning times…</p>`;
    box.innerHTML = await mtHTML(h, runs.length > 1);
  }
  const MT_REG = [];     // runs whose time cells can pop up their meeting's winning times (the Racebook)
  // hover a time in the dropdown's form: that meeting's winning times pop up beside it
  (function mtHover() {
    let pop = null, cur = null;
    const hide = () => { if (pop) pop.style.display = "none"; cur = null; };
    document.addEventListener("mouseover", async (e) => {
      const td = e.target.closest && e.target.closest("td.mtpick");
      if (!td) { if (cur && !(e.target.closest && e.target.closest(".mtpop"))) hide(); return; }
      if (td === cur) return;
      let h = null;
      if (td.dataset.reg) h = MT_REG[Number(td.dataset.reg)];                 // the Racebook's form
      else { const box = td.closest(".hdrop") && td.closest(".hdrop").querySelector(".mtimes"); if (!box) return; h = mtRuns(box)[Number(td.dataset.i)]; }
      if (!h) return;
      cur = td;
      if (!pop) { pop = document.createElement("div"); pop.className = "lswpop mtpop"; document.body.appendChild(pop); pop.addEventListener("mouseleave", hide); }
      pop.innerHTML = `<p class="mini">Loading winning times…</p>`; pop.style.display = "block";
      const place = () => { const r = td.getBoundingClientRect(), w = pop.offsetWidth, hh = pop.offsetHeight;
        let left = r.right + window.scrollX - w, top = r.bottom + window.scrollY + 6; if (left < 8) left = 8;
        if (r.bottom + hh + 12 > window.innerHeight && r.top > hh + 12) top = r.top + window.scrollY - hh - 6;
        pop.style.left = left + "px"; pop.style.top = top + "px"; };
      place();
      const html = await mtHTML(h, false);
      if (cur === td) { pop.innerHTML = html; place(); }
    });
    window.addEventListener("scroll", hide, { passive: true });
  })();
  document.addEventListener("click", (e) => {
    const td = e.target.closest && e.target.closest("td.mtpick"); if (!td) return;
    const box = td.closest(".hdrop") && td.closest(".hdrop").querySelector(".mtimes"); if (!box) return;
    box.dataset.sel = td.dataset.i;
    td.closest("tbody").querySelectorAll("tr").forEach((r) => r.classList.toggle("mtsel", r === td.closest("tr")));
    meetTimes(box);
  });

  // ⏱ ran the fastest time of the day over its trip last start (or, for a first starter, in its last trial / jump-out)
  const FAST = {}, fastAsked = {}, FAST_MIN = 3;          // lengths quicker than the average winning time there
  // the line for a fast run, by what it was and where (set from the --fast-study figures); races only count from 1st to 5th
  // study (Dec 2026, 3 yrs): race strike rates level off from 2-3L, so raising the line only shrinks the list; QLD trials keep improving to 5L.
  // 10L+ quicker does worse than 5-10L (mostly odd times / wrong averages), so those aren't flagged
  const FAST_TH = { race: { Metro: 3, other: 3 }, trial: { QLD: 5, NSW: 3, other: 3 } }, FAST_MAX = 10;
  const fastMin = (v) => { const tr = track(v.track, v);
    if (v.kind === "run") return tr.type === "Metro" ? FAST_TH.race.Metro : FAST_TH.race.other;
    return FAST_TH.trial[tr.state] ?? FAST_TH.trial.other; };
  // health flags from the stewards' reports (bled / heart / lame / breathing / must trial / heat stress / lost a plate)
  const VET = {}, vetAsked = {};
  const VET_KIND = { bled: ["🩸", "Bled"], eiph: ["🔬", "EIPH"], heart: ["❤️", "Heart"], lame: ["🦵", "Lame"], breathing: ["🫁", "Breathing"], trial: ["📋", "Must trial / vet cert"], heat: ["🌡", "Heat stress"], plate: ["🧲", "Lost a plate"],
    cut: ["🩹", "Cuts / abrasions"], galloped: ["🐾", "Galloped on"], headx: ["🤕", "Head trauma"], action: ["🦿", "Action not right"] };
  // the vet hub on a meeting page, in this order
  const VET_HUB = ["lame", "cut", "galloped", "bled", "eiph", "headx", "action", "heart", "breathing"];
  function loadVet(d, runs) {
    const keys = [...new Set(runs.map((r) => r.horse_key).filter((k) => k && !vetAsked[d + "|" + k]))];
    if (!keys.length) return Promise.resolve();
    keys.forEach((k) => vetAsked[d + "|" + k] = 1);
    return Promise.all(Array.from({ length: Math.ceil(keys.length / 100) }, (_, i) =>
      get(`/api/vet-flags?before=${d}&keys=${encodeURIComponent(keys.slice(i * 100, i * 100 + 100).join(","))}`).then((f) => {
        keys.slice(i * 100, i * 100 + 100).forEach((k) => VET[d + "|" + k] = (f && f[k]) || []); }).catch(() => {})));
  }
  // what to flag: every bleed (with how many), and anything else from the last 12 months (lost a plate: last start only)
  function vetFlags(r, prior) {
    const l = VET[r.date + "|" + r.horse_key] || []; if (!l.length) return [];
    // only a problem at its last start (the full history is in the dropdown)
    const ls = (prior || []).find((h) => h.date < r.date && parseInt(h.position, 10) > 0) || (prior || [])[0];
    if (!ls) return [];
    const atLast = (x) => x.date === ls.date;
    const yr = new Date(Date.parse(r.date) - 365 * 864e5).toISOString().slice(0, 10), lastDate = l.reduce((a, x) => x.date > a ? x.date : a, "");
    const out = [];
    for (const k of Object.keys(VET_KIND)) {
      const xs = l.filter((x) => x.kind === k); if (!xs.length) continue;
      if (!atLast(xs[0])) continue;
      out.push({ k, n: xs.length, last: xs[0] });
    }
    return out;
  }
  // the dropdown's list: one line per stewards' comment, with everything it flags
  const vetNotes = (r) => {
    const by = new Map(); for (const x of VET[r.date + "|" + r.horse_key] || []) { const k = `${x.date}|${x.track}|${x.race}`; if (!by.has(k)) by.set(k, { ...x, kinds: [] }); by.get(k).kinds.push(x.kind); }
    return by.size ? `<div class="vetnotes"><b>Health notes from the stewards</b>${[...by.values()].map((x) => `<div>${x.kinds.map((k) => `<span class="vetchip v-${k}">${VET_KIND[k][0]} ${VET_KIND[k][1]}</span>`).join(" ")}
      <span class="mini">${fmtDate(x.date)} ${esc(track(x.track).name)} R${x.race}</span> · ${esc(x.text)}</div>`).join("")}</div>` : "";
  };
  const vetChips = (r, prior) => vetFlags(r, prior).map((f) => `<span class="vetchip v-${f.k}" title="${esc(`Last start, ${fmtDate(f.last.date)} ${track(f.last.track).name} R${f.last.race}: ${f.last.text}`)}">${VET_KIND[f.k][0]} ${VET_KIND[f.k][1]} last start${f.k === "bled" && f.n > 1 ? ` (bled ${f.n} times)` : ""}</span>`).join("");
  const fastWait = {};               // requests still on their way: a second caller waits for them rather than drawing too soon
  function loadFast(d, runs) {
    const mine = [...new Set(runs.filter((r) => !isScr(r)).map((r) => r.horse_key).filter(Boolean))];
    const keys = mine.filter((k) => !(d + "|" + k in fastAsked));
    // the race-morning locked ratings for these meetings come with it (every page that rates a field loads this)
    const pre = [...new Set(runs.map((r) => String(r.track || "").toUpperCase()).filter(Boolean))].map((t) => loadPre(t, d));
    const waiting = [...new Set(mine.filter((k) => fastWait[d + "|" + k]).map((k) => fastWait[d + "|" + k])), ...pre];
    if (!keys.length) return Promise.all(waiting).then(() => {});
    keys.forEach((k) => fastAsked[d + "|" + k] = 1);
    const p = loadFastNow(d, keys).finally(() => keys.forEach((k) => delete fastWait[d + "|" + k]));
    keys.forEach((k) => fastWait[d + "|" + k] = p);
    return Promise.all([p, ...waiting]).then(() => {});
  }
  function loadFastNow(d, keys) {
    // every runner's last start (or trial), win or lose, rated against the average winning time there: the same
    // "vs average" figure as the form tables. +3 lengths or better is a fast run, whatever its finishing position.
    return get(`/api/fast-flags?date=${d}&keys=${encodeURIComponent(JSON.stringify(keys))}`).then(async (f) => {
      const L = Object.entries(f || {});
      const avgFor = async (table, recs) => { const trs = [...new Set(recs.map((x) => String(x.track).toUpperCase()))]; if (!trs.length) return {};
        return Object.assign({}, ...(await Promise.all(Array.from({ length: Math.ceil(trs.length / 60) }, (_, i) =>
          get(`/api/avgtimes?${table === "trials" ? "table=trials&" : ""}tracks=${encodeURIComponent(trs.slice(i * 60, i * 60 + 60).join(","))}`).catch(() => ({})))))); };
      const trialsOf = L.flatMap(([, v]) => [v.kind === "trial" ? v : null, v.trial || null]).filter(Boolean);
      const [AR, AT] = await Promise.all([avgFor("runs", L.filter(([, v]) => v.kind === "run").map(([, v]) => v)), avgFor("trials", trialsOf)]);
      const rate = (v) => {
        // a trial runner without its own time: the winner's time plus its margin (0.17s a length), as on the trials page
        let t = timeSecs(v.time);
        if (t === null && v.kind === "trial") { const w = timeSecs(v.winner_time), m = parseFloat(String(v.margin || "").replace(/[^\d.]/g, ""));
          if (w !== null && parseInt(v.position, 10) > 1 && m >= 0 && m <= 4) { t = Math.round((w + m * SECS_PER_LENGTH) * 100) / 100; v.est = true; } }
        const B = bestAvg(v, v.kind === "trial" ? AT : AR, v.kind === "run");
        v.L = B.a && B.a.n >= 3 && t !== null ? Math.round((B.a.avg - t) / SECS_PER_LENGTH * 10) / 10 : null;
        v.avg = B.a ? B.a.avg : null; v.avgN = B.a ? B.a.n : 0;
        v.flagged = v.L !== null && v.L >= fastMin(v) && v.L <= FAST_MAX && (v.kind !== "run" || (parseInt(v.position, 10) || 99) <= 5);
        // the winner's figure, for a horse with no time of its own (trials often only time the winner)
        const wt = timeSecs(v.winner_time || (parseInt(v.position, 10) === 1 ? v.time : ""));
        v.LW = B.a && B.a.n >= 3 && wt !== null ? Math.round((B.a.avg - wt) / SECS_PER_LENGTH * 10) / 10 : null;
        return v;
      };
      L.forEach(([k, v]) => {
        rate(v);
        // a quick trial or jump-out since its last start shows instead (it's the newer run); the race stays on it as .run
        if (v.trial) { const tv = rate(v.trial); if (tv.flagged) { tv.run = v; delete v.trial; v = tv; } }
        FAST[d + "|" + k] = v;
      });
    }).catch(() => {});
  }
  // the meeting's fast-time runners, by the Racebook / Silks buttons: horses whose last start was a win in the fastest time
  // of the day over its distance, or whose last trial / jump-out was the fastest heat of the morning over the trip
  async function fastTimesButton(card, t, d, goRace, where = { anchor: "#skbtn", after: "#meta", pos: "afterend" }) {
    const runs = card.runs.filter((r) => !isScr(r));
    await loadFast(d, runs);
    // fast races and fast trials / jump-outs kept apart: each runner's last race, and its trial or jump-out since
    const pick = (kind) => runs.map((r) => { const F = FAST[d + "|" + r.horse_key]; if (!F) return null;
        const f = kind === "race" ? (F.kind === "run" ? F : F.run) : (F.kind === "trial" ? F : F.trial);
        return f && f.flagged ? { r, f } : null; }).filter(Boolean)
      .sort((a, b) => a.r.race - b.r.race || (parseInt(a.r.number || a.r.horse_number) || 99) - (parseInt(b.r.number || b.r.horse_number) || 99));
    const HR = pick("race"), HT = pick("trial");
    $("#fastbtn")?.remove(); $("#fastbtn2")?.remove(); $("#fastpanel")?.remove();
    const anchor = $(where.anchor); if (!anchor) return;
    anchor.insertAdjacentHTML(where.pos || "afterend", ` <button id="fastbtn" class="btn fastbtn${HR.length ? "" : " none"}" type="button" title="Runners whose last race was run quicker than the average winning time there (finished 1st to 5th)">⏱ Fast races (${HR.length})</button>`
      + ` <button id="fastbtn2" class="btn fastbtn${HT.length ? "" : " none"}" type="button" title="Runners whose trial or jump-out since their last race was run quicker than the average there">⏱ Fast trials & jump-outs (${HT.length})</button>`);
    if (where.anchor === "#skbtn") stewHubButtons(card, t, d, goRace, "#fastbtn2", where.after).then(() => vetHubButton(card, t, d, goRace, where.after)).catch(() => {});
    const fin = (r) => { const p = parseInt(r.position, 10); return p > 0 ? `<b class="${p === 1 ? "pos" : ""}">${p === 1 ? "Won" : p + ["th", "st", "nd", "rd"][(p % 100 > 10 && p % 100 < 14) || p % 10 > 3 ? 0 : p % 10]}</b>${r.starting_odds ? ` <span class="mini">${esc(String(r.starting_odds).startsWith("$") ? r.starting_odds : "$" + r.starting_odds)}</span>` : ""}` : ""; };
    const show = (kind, hits) => {
      const open = $("#fastpanel"); $(".stewpanel")?.remove();
      if (open) { open.remove(); if (open.dataset.kind === kind) return; }
      const won = hits.filter((x) => parseInt(x.r.position, 10) === 1).length, ran = hits.filter((x) => parseInt(x.r.position, 10) > 0).length;
      const html = `<section class="panel" id="fastpanel" data-kind="${kind}"><div class="panelhead">⏱ Fast ${kind === "race" ? "races" : "trials & jump-outs"} at ${esc(track(t, card.runs[0]).name)}${ran ? ` <span class="mini">· ${won} of ${ran} won today</span>` : ""}<button class="btn small fastx" type="button">Close</button></div>
        ${hits.length ? `<div class="tablewrap"><table class="rtable"><thead><tr><th>Race</th><th>No.</th><th class="name">Horse</th><th class="name">Fast time</th><th class="name">Where</th>${ran ? "<th>Today</th>" : ""}</tr></thead><tbody>
        ${hits.map(({ r, f }) => `<tr><td><a href="javascript:void 0" data-race="${r.race}">R${r.race}</a></td><td>${esc(r.number || r.horse_number || "")}</td>
          <td class="name"><a href="${horseURL(r.horse, r)}"><b>${esc(r.horse)}</b></a></td>
          <td class="name">${f.kind === "trial" ? `<span class="fasttag t">${/jump/i.test(f.race_name || "") ? "Jump-out" : "Trial"}</span>` : `<span class="fasttag">Race</span>`} <b class="pos">+${f.L.toFixed(1)}L</b> <span class="mini">vs average</span>
            · <b>${fastFin(f)}</b> @ ${parseInt(f.distance, 10)}m · ${esc(fTime(f))}${f.cls || f.going ? ` <span class="mini">(${esc([f.cls, f.going].filter(Boolean).join(", "))})</span>` : ""}${f.fastest ? ` <span class="fasttag best">fastest race of the day</span>` : ""}
            ${(f.others || []).length ? `<div class="mini fastothers">${f.others.map((o) => `${f.kind === "trial" ? "Heat " + o.race : "R" + o.race}${o.cls ? " " + esc(o.cls) : ""}${o.going ? ` <span class="fastgo">${esc(o.going)}</span>` : ""} ${esc(o.time)}${o.vs !== null ? ` <span class="${o.vs > 0 ? "neg" : "pos"}">${o.vs > 0 ? "+" : "−"}${Math.abs(o.vs).toFixed(2)}</span>` : ""}`).join(" · ")}</div>` : ""}</td>
          <td class="name">${esc(track(f.track, f).name)} <span class="mini">${fmtDate(f.date)}</span></td>${ran ? `<td>${fin(r)}</td>` : ""}</tr>`).join("")}</tbody></table></div>`
        : `<p class="pad">No runners here had their last start or trial in the fastest time over the trip.</p>`}
        <p class="note pad">Each runner's last start, or its trial or jump-out since then (for a first-up horse, or one without a race in 2 years, its last trial or jump-out) where its own time was quicker than the average winning time for that track, distance, going and class by at least ${kind === "race" ? `${FAST_TH.race.Metro} lengths at a metro track or ${FAST_TH.race.other} elsewhere, finishing 1st to 5th` : `${FAST_TH.trial.other} lengths (QLD ${FAST_TH.trial.QLD}, NSW ${FAST_TH.trial.NSW})`}. Under each: the other winners over the trip that day, with class, track rating, time and the gap to its race. The track can change through the day, so check the ratings match before comparing times.</p></section>`;
      const host = $(where.after); host.insertAdjacentHTML("afterend", html);
      $(".fastx").onclick = () => $("#fastpanel")?.remove();
      $$("#fastpanel [data-race]").forEach((a) => a.onclick = () => goRace(+a.dataset.race));
    };
    $("#fastbtn").onclick = () => show("race", HR);
    $("#fastbtn2").onclick = () => show("trial", HT);
  }
  // the stewards' hub, next to the fast-time buttons: runners whose last start brought an Unlucky, Bad start or Keen comment
  async function stewHubButtons(card, t, d, goRace, after, hostSel) {
    $$(".stewbtn").forEach((b) => b.remove()); $(".stewpanel")?.remove();
    const runs = card.runs.filter((r) => !isScr(r));
    await loadLastStewards(runs);
    // only the comment from its LAST race (when we know which that was)
    const lastDate = (r) => { const F = FAST[d + "|" + r.horse_key]; const f = F && (F.kind === "run" ? F : F.run); return f ? f.date : null; };
    const by = {};
    runs.forEach((r) => { const s = STEW_LAST[r.horse_key]; if (!s || !s.comment || s.date >= d) return; const ld = lastDate(r); if (ld && s.date !== ld) return;
      STEW_KW.forEach(([k, , re]) => { re.lastIndex = 0; if (re.test(String(s.comment))) (by[k] ||= []).push({ r, s }); }); });
    const a = $(after); if (!a) return;
    a.insertAdjacentHTML("afterend", STEW_KW.map(([k, l]) => ` <button class="btn stewbtn fastbtn${(by[k] || []).length ? "" : " none"}" data-k="${k}" type="button" title="Runners whose last start brought a stewards' comment: ${l.toLowerCase()}">🗒 ${l} (${(by[k] || []).length})</button>`).join(""));
    $$(".stewbtn").forEach((b) => b.onclick = () => {
      const k = b.dataset.k, open = $(".stewpanel"); $("#fastpanel")?.remove();
      if (open) { open.remove(); if (open.dataset.k === k) return; }
      const L = (by[k] || []).sort((x, y) => x.r.race - y.r.race || (parseInt(x.r.number) || 99) - (parseInt(y.r.number) || 99)), lab = STEW_KW.find((x) => x[0] === k)[1];
      const ran = L.filter((x) => parseInt(x.r.position, 10) > 0).length, won = L.filter((x) => parseInt(x.r.position, 10) === 1).length;
      const html = `<section class="panel stewpanel" data-k="${k}"><div class="panelhead">🗒 ${esc(lab)} last start at ${esc(track(t, card.runs[0]).name)}${ran ? ` <span class="mini">· ${won} of ${ran} won today</span>` : ""}<button class="btn small stewx" type="button">Close</button></div>
        ${L.length ? `<div class="tablewrap"><table class="rtable"><thead><tr><th>Race</th><th>No.</th><th class="name">Horse</th><th class="name">From</th><th class="name">Stewards' comment</th>${ran ? "<th>Today</th>" : ""}</tr></thead><tbody>
        ${L.map(({ r, s }) => `<tr><td><a href="javascript:void 0" data-race="${r.race}">R${r.race}</a></td><td>${esc(r.number || "")}</td><td class="name"><a href="${horseURL(r.horse, r)}"><b>${esc(r.horse)}</b></a></td>
          <td class="name mini"><a href="${raceURL(s)}">${fmtDate(s.date)} ${esc(track(s.track).name)} R${s.race}</a></td><td class="name stewtext">${stewHi(s.comment)}</td>${ran ? `<td>${parseInt(r.position, 10) > 0 ? (parseInt(r.position, 10) === 1 ? "<b class=\"pos\">Won</b>" : ordinal(parseInt(r.position, 10))) : ""}</td>` : ""}</tr>`).join("")}</tbody></table></div>`
        : `<p class="pad">No runners here had that at their last start.</p>`}</section>`;
      const host = $(hostSel) || a; host.insertAdjacentHTML("afterend", html);
      $(".stewx").onclick = () => $(".stewpanel")?.remove();
      $$(".stewpanel [data-race]").forEach((x) => x.onclick = () => goRace(+x.dataset.race));
    });
  }
  // the vet hub, after the stewards' buttons: runners whose LAST start brought a vet finding (lame, cuts, galloped on, bled...)
  async function vetHubButton(card, t, d, goRace, hostSel) {
    $("#vetbtn")?.remove(); $(".vetpanel")?.remove();
    const runs = card.runs.filter((r) => !isScr(r));
    await loadVet(d, runs);
    const lastDate = (r) => { const F = FAST[d + "|" + r.horse_key]; const f = F && (F.kind === "run" ? F : F.run); return f ? f.date : (STEW_LAST[r.horse_key] || {}).date || null; };
    const hits = [];
    runs.forEach((r) => { const l = (VET[d + "|" + r.horse_key] || []).filter((x) => VET_HUB.includes(x.kind)); if (!l.length) return;
      const ld = lastDate(r) || l[0].date, at = l.filter((x) => x.date === ld); if (!at.length) return;
      hits.push({ r, kinds: [...new Set(at.map((x) => x.kind))].sort((a, b) => VET_HUB.indexOf(a) - VET_HUB.indexOf(b)), x: at[0] }); });
    hits.sort((a, b) => a.r.race - b.r.race || (parseInt(a.r.number) || 99) - (parseInt(b.r.number) || 99));
    const after = [...$$(".stewbtn")].pop() || $("#fastbtn2"); if (!after) return;
    after.insertAdjacentHTML("afterend", ` <button id="vetbtn" class="btn fastbtn${hits.length ? "" : " none"}" type="button" title="Runners whose last start brought a vet finding from the stewards: lame, cuts / abrasions, galloped on, bled, EIPH, head trauma, action not right">🩺 Vet (${hits.length})</button>`);
    let only = "";
    const draw = () => {
      const L = only ? hits.filter((h) => h.kinds.includes(only)) : hits;
      const cnt = (k) => hits.filter((h) => h.kinds.includes(k)).length;
      const ran = L.filter((x) => parseInt(x.r.position, 10) > 0).length, won = L.filter((x) => parseInt(x.r.position, 10) === 1).length;
      return `<section class="panel vetpanel stewpanel" data-k="vet"><div class="panelhead">🩺 Vet findings last start at ${esc(track(t, card.runs[0]).name)}${ran ? ` <span class="mini">· ${won} of ${ran} won today</span>` : ""}<button class="btn small vetx" type="button">Close</button></div>
        <div class="pad"><span class="seg"><button class="filter ${only ? "" : "active"}" data-vk="">All (${hits.length})</button>${VET_HUB.filter((k) => cnt(k)).map((k) => `<button class="filter ${only === k ? "active" : ""}" data-vk="${k}">${VET_KIND[k][0]} ${VET_KIND[k][1]} (${cnt(k)})</button>`).join("")}</span></div>
        ${L.length ? `<div class="tablewrap"><table class="rtable"><thead><tr><th>Race</th><th>No.</th><th class="name">Horse</th><th class="name">Finding</th><th class="name">From</th><th class="name">Stewards' comment</th>${ran ? "<th>Today</th>" : ""}</tr></thead><tbody>
        ${L.map(({ r, kinds, x }) => `<tr><td><a href="javascript:void 0" data-race="${r.race}">R${r.race}</a></td><td>${esc(r.number || "")}</td><td class="name"><a href="${horseURL(r.horse, r)}"><b>${esc(r.horse)}</b></a></td>
          <td class="name">${kinds.map((k) => `<span class="vetchip v-${k}">${VET_KIND[k][0]} ${VET_KIND[k][1]}</span>`).join(" ")}</td>
          <td class="name mini"><a href="${raceURL(x)}">${fmtDate(x.date)} ${esc(track(x.track).name)} R${x.race}</a></td><td class="name stewtext">${esc(x.text || "")}</td>${ran ? `<td>${parseInt(r.position, 10) > 0 ? (parseInt(r.position, 10) === 1 ? "<b class=\"pos\">Won</b>" : ordinal(parseInt(r.position, 10))) : ""}</td>` : ""}</tr>`).join("")}</tbody></table></div>`
        : `<p class="pad">No runners here had a vet finding at their last start.</p>`}</section>`; };
    const open = () => { $(".vetpanel")?.remove(); const host = $(hostSel) || after; host.insertAdjacentHTML("afterend", draw());
      $(".vetx").onclick = () => $(".vetpanel")?.remove();
      $$(".vetpanel [data-vk]").forEach((b) => b.onclick = () => { only = b.dataset.vk; open(); });
      $$(".vetpanel [data-race]").forEach((x) => x.onclick = () => goRace(+x.dataset.race)); };
    $("#vetbtn").onclick = () => { const was = $(".vetpanel"); $(".stewpanel")?.remove(); $("#fastpanel")?.remove(); if (was) return; open(); };
  }
  // positions in running: where it was at the 800m and the 400m ("12-12" got back and stayed there, "1-1" led all the way)
  // days between runs: backing up (7 or fewer), freshened (28-59), first up (60+), long spell (more than 180)
  const gapKind = (n) => n <= 7 ? ["backup", "Backing up"] : n > 180 ? ["spell", "Long spell"] : n >= 60 ? ["firstup", "First up"] : n >= 28 ? ["fresh", "Freshened"] : null;
  const daysBetween = (a, b) => (a && b) ? Math.round((Date.parse(a) - Date.parse(b)) / 864e5) : null;
  const gapTd = (n, when) => { if (n === null || n === undefined || isNaN(n)) return `<td class="mini">1st</td>`;
    const k = gapKind(n); return k ? `<td class="gap ${k[0]}" title="${k[1]}: ${n} days since its previous run${when === "today" ? "" : ""}">${n}<div class="gapl">${k[1]}</div></td>` : `<td class="gap" title="${n} days since its previous run">${n}</td>`; };
  // young horses against their elders: a 2 or 3yo winning (or close up) in a race open to older horses. Most telling
  // for 3yos early in the season (Aug-Dec) and for 2yos at any time. And a debut win.
  // a race only for young horses: "2YO", "2-Y-O", "3yo" (not "& up"), "2 & 3YO", or nobody in the field older than this horse
  const youngRestricted = (r) => ["2YO", "3YO"].includes(ageTag(r))
    || /\b(?:2|3)\s*-?\s*Y[.\-]?\s*O\.?\b(?!\s*(?:\+|&\s*U|AND\s*U|&\s*O|PLUS))|\b2\s*&\s*3\s*Y/i.test(String(r.class || "") + " " + String(r.race_name || ""))
    || (Number(r.field_age) > 0 && Number(r.field_age) <= (parseInt(r.horse_age, 10) || 0));
  const formBadges = (r, p) => {
    const out = [], a = parseInt(r.horse_age, 10), ps = pos(r), mg = num(mgn(r.margin)), m = parseInt(String(r.date).slice(5, 7), 10);
    if ((a === 2 || a === 3) && ps && !youngRestricted(r) && (ps === 1 || (ps <= 3 && mg && mg <= 1.5))) {
      const early = a === 2 || (m >= 8 && m <= 12);
      out.push(`<span class="ybadge${early ? " early" : ""}" title="A ${a}yo ${ps === 1 ? "won" : "ran " + ordinal(ps) + ", beaten " + mg + "L,"} in a race open to older horses${a === 3 ? (early ? ", early in the season" : "") : ""}">${a}yo ${ps === 1 ? "beat" : "v"} older</span>`);
    }
    if (!p && ps === 1) { const w = num(mgn(r.margin)); out.push(`<span class="ybadge debut" title="Won on debut${w ? " by " + w + " lengths" : ""}">Debut win${w >= 2 ? " " + w + "L" : ""}</span>`); }
    return out.join("");
  };
  // Average Earnings Index: prize money won in the last 12 months / starts in the last 12 months
  const aeiOf = (prior, r) => { const to = r && r.date ? r.date : todayISO(), from = new Date(Date.parse(to) - 365 * 864e5).toISOString().slice(0, 10);
    const L = (prior || []).filter((h) => h.date >= from && h.date < to && pos(h)); if (!L.length) return null;
    const won = L.reduce((a, h) => a + (Number(String(h.prize_money || "").replace(/[$,]/g, "")) || 0), 0); return { v: Math.round(won / L.length), n: L.length, won }; };
  const aeiTd = (prior, r) => { const a = aeiOf(prior, r); return a ? `<td data-aei="${a.v}" title="$${a.won.toLocaleString()} from ${a.n} start${a.n === 1 ? "" : "s"} in the last 12 months ($ thousands per start)">$${(a.v / 1000).toFixed(a.v >= 10000 ? 0 : a.v >= 1000 ? 1 : 2)}k</td>` : `<td data-aei="-1" class="mini">—</td>`; };
  // race book: click AEI to sort the field high to low (again for low to high)
  document.addEventListener("click", (e) => { const th = e.target.closest && e.target.closest("th.aeith"); if (!th) return;
    const tb = th.closest("table").tBodies[0], col = [...th.parentNode.children].indexOf(th), dir = th.dataset.d === "1" ? -1 : 1; th.dataset.d = dir === 1 ? "1" : "-1";
    const rows = [...tb.rows], live = rows.filter((x) => !x.classList.contains("scr")), scr = rows.filter((x) => x.classList.contains("scr"));
    const v = (x) => { const c = x.children[col]; return c ? Number(c.dataset.aei || -1) : -1; };
    live.sort((a, b) => dir * (v(b) - v(a))); [...live, ...scr].forEach((x) => tb.appendChild(x)); });
  // hovers: a horse's recent form (who it beat / who beat it), and every heat's time at a trial morning
  { let tip = null, cur = null; const C = {};
    const hide = () => { if (tip) tip.remove(); tip = null; cur = null; };
    const place = (el) => { if (!tip) return; const b = el.getBoundingClientRect(), w = tip.offsetWidth, hh = tip.offsetHeight;
      tip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, b.left + b.width / 2 - w / 2)) + "px";
      tip.style.top = (b.bottom + hh + 8 < window.innerHeight ? b.bottom + 6 : Math.max(8, b.top - hh - 6)) + "px"; };
    const formHTML = async (name) => { const runs = C["h" + name] ||= (await get(`/api/runs?horse=${encodeURIComponent(name)}&limit=8`).then((x) => x.runs || []).catch(() => []));
      if (!runs.length) return `<p class="mini">No form found for ${esc(name)}.</p>`;
      return `<b>${esc(name)}</b> <span class="mini">last ${Math.min(8, runs.length)} starts</span><table class="mttab"><tbody>${runs.slice(0, 8).map((h) => `<tr class="${pos(h) === 1 ? "win" : ""}"><td>${esc(fmtDate(h.date))}</td><td>${esc(track(h.track, h).name)}</td><td>${dash(h.distance)}m</td><td>${esc(goingLabel(h)) || ""}</td><td>${esc(classLabel(h) || "")}</td><td><b>${posLabel(h)}</b>${h.starters ? "/" + esc(h.starters) : ""}</td><td>${marginTxt(h)}</td><td>${timeCell(h)}</td></tr>`).join("")}</tbody></table>`; };
    const heatsHTML = async (tc) => { const [trk, date, dist, race] = tc, k = "t" + trk + date;
      const runs = C[k] ||= (await get(`/api/trial-card?track=${encodeURIComponent(trk)}&date=${encodeURIComponent(date)}`).then((x) => Array.isArray(x) ? x : x.runs || []).catch(() => []));
      const H = {}; for (const x of runs) { if (String(x.position).trim() !== "1") continue; H[x.race] = x; }
      const L = Object.values(H).map((x) => ({ x, t: timeSecs(x.finish_time), d: num(x.distance) })).filter((o) => o.t);
      if (!L.length) return `<p class="mini">No heat times found for that morning.</p>`;
      const best = {}; for (const o of L) if (!best[o.d] || o.t < best[o.d]) best[o.d] = o.t;
      L.sort((a, b) => a.d - b.d || a.t - b.t);
      return `<b>${esc(track(trk).name)} ${esc(fmtDate(date))}</b> <span class="mini">every heat's winning time</span><table class="mttab"><tbody>${L.map((o) => `<tr class="${String(o.x.race) === String(race) ? "me" : ""}"><td>Heat ${esc(o.x.race)}</td><td>${o.d}m</td><td>${esc(o.x.horse)}</td><td><b>${esc(o.x.finish_time)}</b></td><td class="mini">${o.t === best[o.d] ? "fastest" : "+" + (o.t - best[o.d]).toFixed(2) + "s"}</td></tr>`).join("")}</tbody></table>`; };
    const show = async (el) => { if (cur === el) return; hide(); cur = el; tip = document.createElement("div"); tip.className = "mttip"; tip.innerHTML = `<p class="mini">Loading…</p>`; document.body.appendChild(tip); place(el);
      let html = ""; try { html = el.dataset.hf ? await formHTML(el.dataset.hf) : await heatsHTML(JSON.parse(el.dataset.tc)); } catch (e) { html = `<p class="mini">Couldn't load that.</p>`; }
      if (cur !== el || !tip) return; tip.innerHTML = html; place(el); };
    const pick = (t) => t.closest && t.closest("[data-hf],[data-tc]");
    document.addEventListener("mouseover", (e) => { const el = pick(e.target); if (el) show(el); else if (cur && !(e.target.closest && e.target.closest(".mttip"))) hide(); });
    document.addEventListener("click", (e) => { const el = pick(e.target); if (el && !e.target.closest("a")) { cur === el ? hide() : show(el); } });
    window.addEventListener("scroll", hide, { passive: true }); }
  const pirTxt = (h) => { const a = parseInt(h.pos_800, 10), b = parseInt(h.pos_400, 10), c = parseInt(h.pos_1200, 10);
    if (!(a > 0 || b > 0)) return "";
    return `${c > 0 && num(h.distance) >= 1600 ? c + "-" : ""}${a > 0 ? a : "–"}-${b > 0 ? b : "–"}`; };   // 1600m+: the 1200m too (1200-800-400)
  // on the pace: in the first four at both the 800m and the 400m - coloured so you can see how the race was run
  const onPace = (h) => { const a = parseInt(h.pos_800, 10), b = parseInt(h.pos_400, 10); return a >= 1 && a <= 4 && b >= 1 && b <= 4; };
  const pirCell = (h) => { const t = pirTxt(h); return !t ? "" : onPace(h) ? `<span class="onpace" title="On the pace: in the first four at the 800m and the 400m">${t}</span>` : t; };
  // what the first two did to the rest: "0.2L × 7L" = won by 0.2 lengths, and the 2nd was 7 lengths clear of the 3rd
  const marginPair = (all) => { const m = (p) => { const x = (all || []).find((r) => pos(r) === p); return x ? num(mgn(x.margin)) : null; };
    const a = m(2), b = m(3); if (!a) return ""; return b && b > a ? `${a}L × ${Math.round((b - a) * 10) / 10}L` : `${a}L`; };
  // races that were the fastest of two or more over the same trip at their meeting (filled in from the day's winning times)
  const FASTRACE = new Set();
  const fastKey = (r) => String(r.track).toUpperCase() + "|" + r.date + "|" + Number(r.race);
  async function loadFastRaces(rs) {
    const ms = [...new Map(rs.filter((r) => r.track && r.date).map((r) => [String(r.track).toUpperCase() + "|" + r.date, [r.track, r.date]])).values()];
    for (let i = 0; i < ms.length; i += 20) {
      let j = {}; try { j = await get(`/api/meet-times?m=${encodeURIComponent(JSON.stringify(ms.slice(i, i + 20)))}`); } catch (e) { continue; }
      for (const L of Object.values(j || {})) { const by = {};
        for (const x of L || []) { const d = num(x.distance), t = timeSecs(x.finish_time); if (d && t) (by[d] ||= []).push({ x, t }); }
        for (const g of Object.values(by)) if (g.length >= 2) { g.sort((a, b) => a.t - b.t); FASTRACE.add(fastKey(g[0].x)); } }
    }
  }
  const goldTime = (r, html) => FASTRACE.has(fastKey(r)) ? `<span class="goldtime" title="Fastest of the races over ${num(r.distance)}m at this meeting">${html}</span>` : html;
  // "Won", or "2nd to Power Of Time 0.3L"
  const fastFin = (f) => { const p = parseInt(f.position, 10); if (p === 1) return "Won";
    return `${p}${["th", "st", "nd", "rd"][(p % 100 > 10 && p % 100 < 14) || p % 10 > 3 ? 0 : p % 10]}${f.winner ? " to " + esc(f.winner) : ""}${f.margin ? " " + esc(mgn(f.margin)) + "L" : ""}`; };
  // a fast run's time: its own, or "≈" the winner's plus its margin for a trial runner that wasn't timed
  const fTime = (f) => f.time || (f.est && f.winner_time ? `≈${(timeSecs(f.winner_time) + (parseFloat(String(f.margin || "").replace(/[^\d.]/g, "")) || 0) * SECS_PER_LENGTH).toFixed(2)}s (winner ${f.winner_time})` : "");
  const fastIcon = (r) => { const f = FAST[r.date + "|" + r.horse_key]; if (!f || !f.flagged) return "";
    const where = `${track(f.track, f).name} ${fmtDate(f.date)}`, what = f.kind === "trial" ? (/jump/i.test(f.race_name || "") ? "jump-out" : "trial") : "start";
    return ` <span class="fastic" title="${esc(`Fast last ${what}: +${f.L.toFixed(1)}L quicker than the average winning time there – ${fastFin(f).replace(/<[^>]+>/g, "")} at ${where}, ${parseInt(f.distance, 10)}m in ${fTime(f)}${f.going ? " (" + f.going + ")" : ""}`)}">⏱️${f.kind === "trial" ? "<small>T</small>" : ""}</span>`; };

  // Sporting Almanac ratings: a number for every Australian flat run (1 point = 0.5kg, about the benchmark scale)
  const RATE = {}, rateAsked = {}, OFFICIAL = {};
  // a horse's official handicap rating going into a race on this date: the field's figure for that day, else its latest before
  // official ratings: Racing Australia's, or HKJC's for a Hong Kong race (kept apart, so a namesake can't borrow the other's)
  const officialOf = (k, date, hk) => { const L = (OFFICIAL[k] || []).filter((o) => (o[2] === "hk") === !!hk);
    const i = L.findIndex((o) => o[0] === date), j = i >= 0 ? i : L.findIndex((o) => o[0] < (date || "9999")), x = L[j];
    const prev = x ? L.slice(j + 1).find((o) => o[1] !== x[1]) || null : null;
    return x ? { v: x[1], date: x[0], hk: !!hk, ch: prev && L[j + 1] && L[j + 1][1] !== x[1] ? x[1] - L[j + 1][1] : 0 } : null; };
  const rateKey = (h) => `${String(h.track || "").toUpperCase()}|${h.date}|${h.race}|${h.horse_key || horseKey(h.horse)}`;
  function loadRatings(keys) {
    keys = [...new Set(keys.flatMap((k) => [k, ...(AKA[k] || [])]).filter((k) => k && (!(k in rateAsked) || rateAsked[k] === -1)))];
    if (!keys.length) return Promise.resolve();
    keys.forEach((k) => rateAsked[k] = 0);
    const parts = []; for (let i = 0; i < keys.length; i += 60) parts.push(keys.slice(i, i + 60));
    // a failed load is tried once more; if it still fails those horses are marked failed (-1), never "loaded", so a
    // half-loaded field is never shown as rated or locked
    const one = (p) => get(`/api/ratings?keys=${encodeURIComponent(JSON.stringify(p))}`).then((x) => {
      ((x && x.rows) || []).forEach(([t, d, n, k, v, l]) => RATE[`${String(t).toUpperCase()}|${d}|${n}|${k}`] = { v, l }); return true; });
    return Promise.all(parts.map((p) => Promise.all([one(p).catch(() => new Promise((ok) => setTimeout(ok, 1500)).then(() => one(p))).catch(() => false),
      // official handicap ratings (Racing Australia), newest first
      get(`/api/official?keys=${encodeURIComponent(JSON.stringify(p))}`).then((x) => Object.assign(OFFICIAL, x || {})).catch(() => {})])
      .then(([ok]) => p.forEach((k) => rateAsked[k] = ok ? 1 : -1)))).then(() => {});
  }
  const rtgOf = (h) => RATE[rateKey(h)] || null;
  const rtgTxt = (h) => { const x = rtgOf(h); return x ? String(x.v) : "—"; };
  const rtgTd = (h) => { const x = rtgOf(h);
    return x ? `<td class="rtg" title="Sporting Almanac rating for this run${x.l < 2 ? " (few runners in the race had a rating yet, so it's a rough one)" : ""}">${x.v}${x.l < 2 ? "<small>?</small>" : ""}</td>` : "<td>—</td>"; };
  // a horse's rating going into a race: the average of its best two from its last four runs in the past year
  function markOf(prior, date) {
    const cut = new Date(Date.parse(date) - 365 * 864e5).toISOString().slice(0, 10);
    const rs = (prior || []).filter((h) => h.date < date && h.date >= cut && rtgOf(h)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
    if (!rs.length) return null;
    const v = rs.map((h) => rtgOf(h).v), top = [...v].sort((a, b) => b - a).slice(0, 2);
    const best = Math.max(...(prior || []).filter((h) => h.date < date && h.date >= cut && rtgOf(h)).map((h) => rtgOf(h).v));
    return { mark: Math.round(top.reduce((a, b) => a + b, 0) / top.length), last: v[0], best, n: rs.length };
  }
  // carrying 1kg more costs 2 points: the horse's rating adjusted for what it carries today (claims taken off)
  const carried = (r) => { const w = num(r.weight); return w ? w - (num(r.claim) || 0) : null; };
  // a horse with no rated run yet (first starter, or form only overseas): a rough rating from its last trial or jump-out
  // (past 6 months), from how quick it was against the average trial winner there. The average trial winner reads as
  // about a 58 (a fair maiden); each length quicker is worth 1.3 points (half a race length: nobody's flat out in a trial).
  // A horse without a time of its own: the winner's figure less its margin (or, with no margin, 1.5 lengths a place).
  function trialMark(r) {
    const f = FAST[r.date + "|" + r.horse_key];
    if (!f || f.kind !== "trial") return null;
    const p = parseInt(f.position, 10), mg = parseFloat(String(f.margin || "").replace(/[^\d.]/g, ""));
    let L = f.L, how = "its own time";
    if (L === null || L === undefined) {
      if (f.LW === null || f.LW === undefined || !(p >= 1)) return null;
      L = p === 1 ? f.LW : f.LW - (mg >= 0 ? mg : Math.min(8, 1.5 * (p - 1)));
      how = p === 1 ? "its winning time" : mg >= 0 ? `the winner's time less its ${mg}L margin` : `the winner's time less about ${Math.min(8, 1.5 * (p - 1))}L for finishing ${posLabel({ position: p })}`;
    }
    const v = Math.max(35, Math.min(85, Math.round(58 + 1.3 * L)));
    return { mark: v, last: v, best: v, n: 0, trial: { L: Math.round(L * 10) / 10, how, where: `${/jump/i.test(f.race_name || "") ? "jump-out" : "trial"} at ${track(f.track, f).name} ${fmtDate(f.date)}`, pos: p } };
  }
  // a 2yo race where most of the field hasn't raced: ratings would be mostly trial guesses, so none are shown for it
  function fewRaced(runs, history) {
    const live = runs.filter((r) => !isScr(r)); if (live.length < 2) return false;
    const r0 = live[0], txt = `${r0.class || ""} ${r0.race_name || ""}`;
    const two = /\b2\s*-?\s*y\s*-?\s*o\b|\b2yo\b|two.?year/i.test(txt) || live.every((r) => parseInt(r.horse_age, 10) === 2);
    if (!two) return false;
    const unraced = live.filter((r) => !((history || {})[r.horse_key] || []).some((h) => h.date < (r.date || "9999") && pos(h))).length;
    return unraced > live.length / 2;
  }
  // a horse still a maiden after 10 starts rarely wins: its rating comes down 3, then half a point for each start past 10 (up to 8)
  function maidenPen(hist, date) {
    const prior = (hist || []).filter((h) => (!date || h.date < date) && pos(h));
    if (prior.length < 10 || prior.some((h) => pos(h) === 1)) return 0;
    return Math.min(8, 3 + (prior.length - 10) * 0.5);
  }
  // ---- the lock: the first time a race's ratings are fully worked out once the final field is out (before it starts) they're
  // saved, and from then on every page shows that saved version - before the race, in the results and in the record.
  // Only a scratching changes the order (the rest move up).
  const PRE = {}, preAsked = {}, prePosted = {};
  function loadPre(t, d) {
    const k = t + "|" + d; if (k in preAsked) return preAsked[k];
    return preAsked[k] = get(`/api/pre-ratings?track=${encodeURIComponent(t)}&date=${d}`).then((x) => { PRE[k] = x && typeof x === "object" ? x : {}; })
      .catch(() => { PRE[k] = {}; });
  }
  function lockRace(pk, race, out, r0) {
    const id = pk + "|" + race; if (prePosted[id]) return; prePosted[id] = 1;
    const rows = Object.fromEntries(Object.entries(out).sort((a, b) => (a[1].rank || 99) - (b[1].rank || 99)).map(([k, x]) => [k, { mark: x.mark, raw: x.raw, pen: x.pen, adj: x.adj, last: x.last, best: x.best, n: x.n, ...(x.trial ? { trial: x.trial } : {}) }]));
    fetch(API + "/api/pre-ratings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ track: String(r0.track).toUpperCase(), date: r0.date, race: Number(race), rows }) })
      .then((x) => x.json()).then((j) => { if (j && j.saved) (PRE[pk] ||= {})[race] = rows; else if (j && j.ok) { delete preAsked[pk]; loadPre(String(r0.track).toUpperCase(), r0.date); } })
      .catch(() => { delete prePosted[id]; });
  }
  function fieldRatings(runs, history) {
    const out = {};
    const live0 = runs.filter((r) => !isScr(r)), r0 = live0[0] || runs[0];
    const pk = r0 ? String(r0.track || "").toUpperCase() + "|" + r0.date : "", L = pk && PRE[pk] ? PRE[pk][r0.race] : null;
    if (L) {   // locked on race morning: shown as saved; ranks over the runners still in it
      live0.forEach((r) => { const x = L[r.horse_key]; if (x && isFinite(+x.adj)) out[r.horse_key] = { ...x }; });
      const li = Object.keys(L);   // a tie goes to the one listed first when it was locked (the record does the same)
      Object.entries(out).sort((a, b) => b[1].adj - a[1].adj || li.indexOf(a[0]) - li.indexOf(b[0])).forEach(([k, x], i, A) => { x.rank = i + 1; x.of = A.length; });
      Object.defineProperty(out, "locked", { value: true, enumerable: false });
      return out;
    }
    if (fewRaced(runs, history)) { Object.defineProperty(out, "few", { value: true, enumerable: false }); return out; }
    runs.filter((r) => !isScr(r)).forEach((r) => { const m = markOf(history[r.horse_key], r.date) || trialMark(r); if (!m) return;
      const w = carried(r), pen = maidenPen(history[r.horse_key], r.date);
      out[r.horse_key] = { ...m, raw: m.mark, pen, mark: m.mark - pen, adj: m.mark - pen - (w ? 2 * (w - 58) : 0) }; });
    const numOf = Object.fromEntries(runs.map((r) => [r.horse_key, num(r.number) || 99]));
    const order = Object.entries(out).sort((a, b) => b[1].adj - a[1].adj || numOf[a[0]] - numOf[b[0]]);   // a tie: lower saddlecloth first
    order.forEach(([k, x], i) => { x.rank = i + 1; x.of = order.length; });
    // final field out (barriers drawn), before the jump, everything loaded (ratings, trial times, no lock yet): lock it
    // (today's races already run that were never locked are locked as shown, so the record counts the same horse)
    const runAlready = (r0 && r0.start_time && Date.parse(r0.start_time) <= Date.now()) || (r0 && pos(r0));
    if (r0 && order.length && r0.date >= todayISO() && (!runAlready || r0.date === todayISO()) && runs.every((r) => isScr(r) || num(r.barrier) > 0) && pk in PRE
        && live0.every((r) => rateAsked[r.horse_key] === 1 && (r.date + "|" + r.horse_key) in fastAsked && !fastWait[r.date + "|" + r.horse_key]))
      lockRace(pk, r0.race, out, r0);
    return out;
  }
  function rtgFieldCell(r, F, loaded) {
    if (isScr(r)) return "<td></td>";
    if (F.few) return `<td class="mini" title="Not rated: a 2yo race where more than half the field hasn't raced yet">—</td>`;
    const hk = isHKTrack(r.track, r), x = F[r.horse_key], off = officialOf(r.horse_key, r.date, hk);
    const offLine = off ? `<div class="mini offrtg" title="Official handicap rating (${hk ? "HKJC" : "Racing Australia"})${off.date === r.date ? " in today's field" : ", as at " + fmtDate(off.date)}${off.ch ? ` - ${off.ch > 0 ? "up" : "down"} ${Math.abs(off.ch)} from the run before` : ""}">${hk ? "HKJC" : "Official"} ${off.v}${off.ch ? ` <span class="${off.ch < 0 ? "pos" : "neg"}">${off.ch > 0 ? "▲" : "▼"}${Math.abs(off.ch)}</span>` : ""}</div>` : "";
    if (!x) return `<td class="mini" title="${loaded ? "No rated run in the last 12 months (first starter, or none in Australia)" : "Loading ratings…"}">${loaded ? "—" : "…"}${offLine}</td>`;
    const w = carried(r);
    if (x.trial) return `<td class="rtgcell rtgtrial${x.rank === 1 ? " rtgbest" : ""}" title="Trial rating ${x.mark}: no rated race yet, so this comes from its last ${esc(x.trial.where)} (${posLabel({ position: x.trial.pos })}, ${x.trial.L > 0 ? "+" : ""}${x.trial.L}L against the average trial winner there, from ${esc(x.trial.how)}). A rough guide until it races.${w ? ` Adjusted for today's ${w}kg: ${Math.round(x.adj)}.` : ""}">
      <b>${x.mark}</b> <span class="rtgrank t">Trial</span>${x.rank <= 3 && x.of >= 3 ? ` <span class="rtgrank r${x.rank}">${x.rank === 1 ? "Top" : "#" + x.rank}</span>` : ""}${offLine}</td>`;
    return `<td class="rtgcell${x.rank === 1 ? " rtgbest" : ""}" title="Rating ${x.mark}: the average of its best two from its last ${x.n} run${x.n === 1 ? "" : "s"} (last start ${x.last}, best this past year ${x.best}).${x.pen ? ` Includes −${x.pen} for still being a maiden after 10+ starts (rated ${x.raw} before that).` : ""}${w ? ` Adjusted for today's ${w}kg: ${Math.round(x.adj)}, ${x.rank === 1 ? "the best in the race" : "ranked " + x.rank + " of " + x.of}.` : ""}">
      <b>${x.mark}</b>${x.rank <= 3 && x.of >= 3 ? ` <span class="rtgrank r${x.rank}">${x.rank === 1 ? "Top" : "#" + x.rank}</span>` : ""}${w ? `<div class="mini atwt" title="Rating adjusted for today's weight (2 points a kilo either side of 58kg, after any claim): this is the figure the field is ranked on">at ${w}kg: <b>${Math.round(x.adj)}</b></div>` : ""}<div class="mini">last ${x.last}${x.pen ? ` · <span title="Still a maiden after 10+ starts">mdn −${x.pen}</span>` : ""}</div>${offLine}</td>`;
  }

  // "Best Here": each runner's fastest time at today's track and distance (within 25m), from its form, and the gap to the
  // quickest runner in the field
  function bestHere(runs, history) {
    const out = {}, r0 = runs[0] || {}, d0 = dist(r0);
    runs.filter((r) => !isScr(r)).forEach((r) => {
      let best = null;
      (history[r.horse_key] || []).forEach((h) => {
        if (h.date >= (r.date || "9999") || !sameTrack(h.track, r.track) || !(d0 && Math.abs((dist(h) || 0) - d0) <= 25)) return;
        const t = timeSecs(h.finish_time); if (t === null || !pos(h)) return;
        if (!best || t < best.t) best = { t, h, est: /time_estimated/.test(h.extra || "") };
      });
      if (best) out[r.horse_key] = best;
    });
    const ts = Object.values(out).map((x) => x.t);
    out.__min = ts.length ? Math.min(...ts) : null; out.__n = ts.length;
    return out;
  }
  function bestHereTd(r, BH) {
    if (isScr(r)) return "<td></td>";
    const x = BH[r.horse_key];
    if (!x) return `<td class="mini" title="No run with a time at this track and distance">—</td>`;
    const gap = x.t - BH.__min, top = gap < 0.005 && BH.__n > 1, h = x.h;
    const fmt = (v) => v < 60 ? v.toFixed(2) : Math.floor(v / 60) + ":" + (v % 60).toFixed(2).padStart(5, "0");
    const gs = goingShort(h.track_condition, h.track_condition_numeric);
    return `<td class="bhcell${top ? " bhbest" : ""}" data-secs="${x.t.toFixed(2)}" title="${esc(`${fmtDate(h.date)}: ${posLabel(h)} at ${track(h.track, h).name} ${dist(h)}m in ${fmt(x.t)}${x.est ? " (worked out from the winner's time and its margin)" : ""}${gs ? ", " + gs : ""}`)}">
      <b>${x.est ? "≈" : ""}${fmt(x.t)}</b><div class="mini">${gs ? esc(gs) : ""}${BH.__n > 1 ? `${gs ? " · " : ""}${top ? "Best" : "+" + gap.toFixed(2) + "s"}` : ""}</div></td>`;
  }
  // days since its last run; a spell of 180+ days is highlighted
  const daysTd = (n) => gapTd(n, "today");
  function fieldRows(runs, history) {
    const b = book(), F = fieldRatings(runs, history), loaded = runs.every((r) => rateAsked[r.horse_key] === 1), BH = bestHere(runs, history);
    return (runs.length && !runs.some((r) => Number(r.barrier) > 0) ? `<tr class="nomrow"><td colspan="18"><b>Nominations</b> · this isn't the final field: barriers, weights and the final list come with acceptances, usually 2–4 days before the race.</td></tr>` : "")
      + runs.map((r) => {
      const s = horseStats(history[r.horse_key] || [], r), scr = isScr(r), dual = scr ? [] : dualOthers(r);
      return `<tr class="${dual.length ? "dualrow" : ""}" style="${scr ? "opacity:.45;text-decoration:line-through" : ""}"><td><b>${dash(r.number)}</b>${Number(r.emergency) === 1 ? ' <span class="pill">EM</span>' : ""}</td>
        <td class="name">${(DROP.set(r.race + "|" + r.horse_key, { r, prior: history[r.horse_key] || [] }), dropCell(r))}${noteIcon(r)}${fastIcon(r)}${wasLine(r)}${((c) => c ? `<div class="vetchips">${c}</div>` : "")(vetChips(r, history[r.horse_key]))}${firstAusNote(firstInAus(r, history[r.horse_key]))}${dual.length ? `<div class="mini dualnote"><b>Dual accepted</b> · also ${dual.map((x) =>
          `<a href="${raceURL({ track: x.track, date: r.date, race: x.race })}">${esc(track(x.track).name)} R${x.race}</a>${x.start_time ? ` <span>${esc(fmtTime(x.start_time))}</span>` : ""}`).join(", ")}</div>` : ""}${r.gear ? `<div class="mini">Gear: ${gearHi(r.gear)}</div>` : ""}</td><td class="l5">${scr ? "" : s.last5 || "—"}</td><td>${barTxt(r)}</td><td>${wt(r)}</td>${rtgFieldCell(r, F, loaded)}
        <td>${personLink("jockey", r.jockey)}</td><td>${personLink("trainer", r.trainer)}${((st) => st && st.n < 3
          ? `<div class="mini newstable" title="Previously trained by ${esc(pname(st.from))}"><b>New stable</b> · ${ordStart(st.n + 1)} start<br>was ${esc(pname(st.from))}</div>` : "")(stableStint(r.trainer, history[r.horse_key]))}</td>${lswCell(history[r.horse_key] || [], r)}${lastSpCell(history[r.horse_key] || [])}<td>${s.career.text}</td><td>${s.dist.text}</td>${bestHereTd(r, BH)}<td title="${esc(classKey(r) ? "Record in " + classKey(r).replace(/^C(\d)$/, "Class $1").replace(/^R/, "Rating ").replace(/^MDN$/, "Maiden").replace(/^RST$/, "Restricted") + " races" : "Today's class isn't a graded level (Open, Handicap...)")}">${s.cls ? s.cls.text : "—"}</td><td class="gocell">${goingAll(history[r.horse_key], r)}</td>
        ${daysTd(s.daysSince)}${mypCell(r, scr)}<td><button class="star ${b[r.horse] ? "on" : ""}" data-h="${esc(r.horse)}" title="Blackbook">${b[r.horse] ? "★" : "☆"}</button></td></tr>${scr ? "" : stewRow(lastStew(r, history), 17)}`;
    }).join("") + `<tr class="myprow"><td colspan="17" class="myptot"></td></tr>`

      + (setTimeout(() => $$("tr.myprow").forEach((x) => mypTotal(x.closest("tbody"))), 0), "");
  }
  function fieldStats(runs, history) {
    const live = runs.filter((r) => !isScr(r)).map((r) => ({ r, s: horseStats(history[r.horse_key] || [], r) }));
    const top = (label, f, fmt) => { const x = [...live].filter((e) => f(e) !== null).sort((a, b) => f(b) - f(a))[0];
      return `<div class="stat"><small>${label}</small><b style="font-size:16px">${x ? esc(x.r.horse) : "—"}</b><div class="mini">${x ? fmt(x) : ""}</div></div>`; };
    return `<div class="grid pad" style="margin:0">
      ${((F) => top("Top rated (for today's weight)", (e) => F[e.r.horse_key] ? F[e.r.horse_key].adj : null, (e) => `Rating ${F[e.r.horse_key].mark} · ${Math.round(F[e.r.horse_key].adj)} at ${carried(e.r) || "?"}kg`))(fieldRatings(runs, history))}
      ${top("Most career wins", (e) => e.s.career.w, (e) => e.s.career.text)}
      ${top("Best win % (3+ starts)", (e) => e.s.career.n >= 3 ? e.s.career.win : null, (e) => e.s.career.win.toFixed(0) + "% · " + e.s.career.text)}
      ${top("Best at this distance", (e) => e.s.dist.n ? e.s.dist.w * 10 + e.s.dist.s * 3 + e.s.dist.t : null, (e) => e.s.dist.text)}
      ${top("Best on this going", (e) => e.s.going.n ? e.s.going.w * 10 + e.s.going.s * 3 + e.s.going.t : null, (e) => e.s.going.text)}
      ${top("Best at this track", (e) => e.s.track.n ? e.s.track.w * 10 + e.s.track.s * 3 + e.s.track.t : null, (e) => e.s.track.text)}
      ${top("Freshest (fewest days since run)", (e) => e.s.daysSince !== null ? -e.s.daysSince : null, (e) => e.s.daysSince + " days")}
    </div>`;
  }
  // a little blackbook star beside a horse anywhere (trials, jump-outs): click to add / remove, no page redraw
  const tStar = (h) => { const on = !!book()[h]; return ` <button class="star tstar ${on ? "on" : ""}" data-th="${esc(h)}" title="${on ? "In your blackbook" : "Add to your blackbook"}">${on ? "★" : "☆"}</button>`; };
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("button[data-th]"); if (!b) return;
    e.preventDefault(); toggleBook(b.dataset.th);
    const on = !!book()[b.dataset.th];
    $$(`button[data-th="${CSS.escape(b.dataset.th)}"]`).forEach((x) => { x.textContent = on ? "★" : "☆"; x.classList.toggle("on", on); x.title = on ? "In your blackbook" : "Add to your blackbook"; });
  });
  function bindStars(root, rerender) { $$(".star[data-h]", root).forEach((x) => x.onclick = () => { toggleBook(x.dataset.h); rerender(); }); }

  function raceSummary(runs) {
    const win = runs.find((r) => pos(r) === 1);
    const fav = [...runs].sort((a, b) => (num(a.starting_odds) ?? 999) - (num(b.starting_odds) ?? 999))[0];
    if (!win) return `<div class="pad note">No result recorded.</div>`;
    return `<div class="grid pad" style="margin:0">
      <div class="stat"><small>Winner</small><b style="font-size:17px">${esc(win.horse)}</b></div>
      <div class="stat"><small>Winning barrier</small><b>${dash(win.barrier)}</b></div>
      <div class="stat"><small>Winner's SP</small><b>${dash(win.starting_odds)}</b></div>
      <div class="stat"><small>Winning time</small><b>${runTime(win.finish_time) === "—" ? '<span class="mini">Not recorded</span>' : runTime(win.finish_time)}</b></div>
      <div class="stat"><small>Favourite</small><b style="font-size:17px">${fav ? esc(fav.horse) + " (" + posLabel(fav) + ")" : "—"}</b></div>
      <div class="stat"><small>Second's margin</small><b>${dash((runs.find((r) => pos(r) === 2) || {}).margin)}${(runs.find((r) => pos(r) === 2) || {}).margin ? "L" : ""}</b></div>
    </div>`;
  }

  async function raceHistory(el, r) {
    if (!el) return;
    loading(el);
    try {
      const d = await get(`/api/runs?track=${encodeURIComponent(r.track)}&race_name=${encodeURIComponent(r.race_name)}&limit=2000`);
      const byDate = groupBy(d.runs.filter((x) => x.date !== r.date), (x) => x.date);
      const rows = Object.keys(byDate).sort().reverse().map((dt) => {
        const w = byDate[dt].find((x) => pos(x) === 1) || byDate[dt][0];
        return `<tr><td>${fmtDate(dt)}</td><td class="name">${horseCell(w)}</td><td>${dash(w.barrier)}</td><td>${personLink("jockey", w.jockey)}</td><td>${personLink("trainer", w.trainer)}</td><td>${dash(w.starting_odds)}</td><td>${timeCell(w)}</td><td><a href="${raceURL(w)}">Race →</a></td></tr>`;
      });
      el.innerHTML = rows.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th class="name">Winner</th><th>Barrier</th><th>Jockey</th><th>Trainer</th><th>SP</th><th>Time</th><th></th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`
        : `<div class="pad note">No earlier runnings of "${esc(raceName(r.race_name))}" at ${esc(track(r.track).name)} in the database.</div>`;
    } catch (e) { fail(el, e); }
  }

  // horse name search box with suggestions; onPick(name)
  function horseSearch(input, box, onPick) {
    let timer, items = [], sel = -1;
    const close = () => { box.classList.add("hidden"); sel = -1; };
    const show = () => {
      box.innerHTML = items.map((h, i) => `<div data-i="${i}" class="${i === sel ? "on" : ""}"><span class="horsecell">${h.silk ? silk(h) : ""}${esc(h.horse)}</span><span class="mini">${h.starts ? `${h.starts} start${h.starts === 1 ? "" : "s"} · last ${fmtDate(h.last_date)}` : "first starter"}</span></div>`).join("")
        || `<div class="mini">No horses found</div>`;
      box.classList.remove("hidden");
      $$("[data-i]", box).forEach((x) => x.onmousedown = (e) => { e.preventDefault(); const h = items[Number(x.dataset.i)]; close(); onPick(h.horse); });
    };
    input.oninput = () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) { close(); return; }
      timer = setTimeout(async () => { try { items = await get("/api/horses?q=" + encodeURIComponent(q)); sel = -1; show(); } catch (e) { close(); } }, 200);
    };
    input.onkeydown = (e) => {
      if (box.classList.contains("hidden") && e.key !== "Enter") return;
      if (e.key === "ArrowDown") { sel = Math.min(items.length - 1, sel + 1); show(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); show(); e.preventDefault(); }
      else if (e.key === "Enter") { const h = items[sel >= 0 ? sel : 0]; if (h) { close(); onPick(h.horse); } else if (input.value.trim()) onPick(input.value.trim()); e.preventDefault(); }
      else if (e.key === "Escape") close();
    };
    input.onblur = () => setTimeout(close, 150);
  }

  // ============================================================ PAGES
  const pages = {};

  // ---------------------------------------------- 1. Form Guide homepage
  // ---------------------------------------------- Trials: a day's trial venues, and every heat at one venue
  pages["trials"] = async function () {
    let state = "ALL", data = null;
    const rows = $("#rows"), cardBox = $("#tcard");
    async function load(date) {
      loading(rows);
      try {
        data = await get("/api/trial-meetings" + (date ? "?date=" + date : ""));
        $("#date").value = data.date || "";
        const tk = qs("track");
        history.replaceState(null, "", "?date=" + data.date + (tk && date === qs("date") ? "&track=" + encodeURIComponent(tk) : ""));
        render();
        if (tk && data.meetings.some((m) => String(m.track).toUpperCase() === tk.toUpperCase())) { showCard(tk); $("#tbestday").classList.add("hidden"); }
        else { cardBox.innerHTML = ""; $("#tlist").classList.remove("hidden"); setHead(); bestOfDay(data.date, "#tbestday", "trials"); }
      } catch (e) { fail(rows, e); }
    }
    function setHead(m) {
      $("#ttitle").textContent = m ? `${m.t.name} Trials` : "Barrier Trials";
      $("#tcrumbs").innerHTML = m ? `<a href="trials.html?date=${data.date}">Trials</a> / ${esc(m.t.name)}` : `<a href="trials.html">Trials</a>`;
      $("#tsub").textContent = m ? [fmtDate(data.date, true), m.t.state, goingLabel(m), m.heats + " heats", m.runners + " runners"].filter(Boolean).join(" · ")
        : "Barrier trials and jump-outs — pick a date and a venue to see every heat. Kept apart from race form.";
      document.title = (m ? m.t.name + " Trials " + fmtDate(data.date) : "Trials") + " | The Sporting Almanac";
    }
    function list() {
      const q = $("#q").value.toLowerCase();
      return data.meetings.map((m) => ({ ...m, t: track(m.track, m) }))
        .filter((m) => state === "ALL" || (state === "MINE" ? isMine(m) : m.t.state === state))
        .filter((m) => (m.t.name + " " + m.track).toLowerCase().includes(q))
        .sort((a, b) => (TYPE_ORDER.indexOf(a.t.type) - TYPE_ORDER.indexOf(b.t.type)) || a.t.name.localeCompare(b.t.name));
    }
    function render() {
      const L = list();
      $("#count").textContent = L.length + " venues · " + fmtDate(data.date, true);
      rows.innerHTML = L.map((m) => `<tr><td class="name"><a href="?date=${data.date}&track=${encodeURIComponent(m.track)}" data-t="${esc(m.track)}">${esc(m.t.name)}</a></td>
        <td>${esc(m.t.state) || "—"}</td><td>${m.heats}${m.jumpouts ? ' <span class="mini">incl. jump-outs</span>' : ""}</td><td>${m.runners}</td><td>${esc(goingLabel(m)) || "—"}</td>
        <td><a class="btn" href="?date=${data.date}&track=${encodeURIComponent(m.track)}" data-t="${esc(m.track)}">Results →</a></td></tr>`).join("")
        || `<tr><td colspan="6">No trials${data.meetings.length ? " match" : " on this date"}.${!data.meetings.length && data.prev ? ` <a href="#" id="tprevlink">See the latest trials (${esc(fmtDate(data.prev, true))}) →</a>` : ""}</td></tr>`;
      const pl = $("#tprevlink"); if (pl) pl.onclick = (e) => { e.preventDefault(); load(data.prev); };
    }
    async function showCard(code) {
      const m = list().find((x) => String(x.track).toUpperCase() === code.toUpperCase()) || { ...data.meetings.find((x) => String(x.track).toUpperCase() === code.toUpperCase()) };
      m.t = m.t || track(m.track, m);
      history.replaceState(null, "", `?date=${data.date}&track=${encodeURIComponent(m.track)}`);
      setHead(m); $("#tlist").classList.add("hidden"); const tb = $("#tbestday"); if (tb) tb.classList.add("hidden"); loading(cardBox);
      let runs, avgs = {};
      try { runs = await get(`/api/trial-card?track=${encodeURIComponent(m.track)}&date=${data.date}`); } catch (e) { return fail(cardBox, e); }
      let WO = { wins: [], raced: [] };
      [avgs, WO] = await Promise.all([get(`/api/avgtimes?table=trials&tracks=${encodeURIComponent(m.track)}`).catch(() => ({})),
        get(`/api/trial-winners-out?track=${encodeURIComponent(m.track)}&date=${data.date}`).catch(() => WO)]);
      const heats = groupBy(runs, (r) => r.race), nums = Object.keys(heats).map(Number).sort((a, b) => a - b);
      // age and sex after each name: "3yo Filly" (age at the trial; sex from the horse details the helper saves)
      const HI = {}; const hk = [...new Set(runs.map((r) => r.horse_key).filter(Boolean))];
      await Promise.all(Array.from({ length: Math.ceil(hk.length / 150) }, (_, i) => get(`/api/horse-info?keys=${encodeURIComponent(JSON.stringify(hk.slice(i * 150, i * 150 + 150)))}`)
        .then((x) => Object.assign(HI, x || {})).catch(() => {})));
      // each horse's race record going into the trial ("unraced" for a horse yet to start)
      const CR = {};
      await Promise.all(Array.from({ length: Math.ceil(hk.length / 150) }, (_, i) => get(`/api/careers?before=${data.date}&keys=${encodeURIComponent(JSON.stringify(hk.slice(i * 150, i * 150 + 150)))}`)
        .then((x) => Object.assign(CR, x || {})).catch(() => {})));
      const careerTxt = (r) => { const c = CR[r.horse_key]; return c && c[0] ? `${c[0]}: ${c[1]}-${c[2]}-${c[3]}` : "unraced"; };
      const seasonOf = (iso) => +iso.slice(5, 7) >= 8 ? +iso.slice(0, 4) : +iso.slice(0, 4) - 1;
      // age at the trial: its own, else from the foaling date, else from its age at another run (a year added each 1 August)
      const ageAt = (r) => { const i = HI[r.horse_key] || {}, c = CR[r.horse_key];
        return parseInt(r.horse_age, 10) || (i.foaled ? seasonOf(r.date) - seasonOf(i.foaled) : 0) || (c && c[4] > 0 && c[5] ? c[4] + seasonOf(r.date) - seasonOf(c[5]) : 0); };
      const ageSex = (r) => { const i = HI[r.horse_key] || {}, a = ageAt(r), sx = SEX_NAME[String(i.sex || "").toUpperCase()];
        const t = [a > 0 && a < 30 ? a + "yo" : "", sx ? sx.toLowerCase() : ""].filter(Boolean).join(" ");
        const all = [t, careerTxt(r)].filter(Boolean).join(" · ");
        return all ? ` <span class="agesx" title="Age and sex at the trial · race record going into it (starts: wins-seconds-thirds)">${esc(all)}</span>` : ""; };
      // winners out of each heat: the trial runner's later race wins (same-name horses left out), first win shown
      const wonSince = new Map();
      runs.forEach((r) => {
        const wins = WO.wins.filter((x) => x.horse_key === r.horse_key && Number(x.race) === Number(r.race)).map((x) => ({ ...x, position: "1", race: x.wrace }));
        if (!wins.length) return;
        const mine = sameHorse([r, ...wins], r).filter((x) => x !== r && wins.includes(x));
        if (mine.length) wonSince.set(r, { first: mine.sort((a, b) => a.date.localeCompare(b.date))[0], n: mine.length });
      });
      const racedSince = (r) => WO.raced.some((x) => x.horse_key === r.horse_key && Number(x.race) === Number(r.race));
      // every run since for each trial runner (same-name horses left out): where, class, finish, SP
      const sinceOf = (r) => { const l = (WO.since || []).filter((x) => x.horse_key === r.horse_key && Number(x.race) === Number(r.race)).map((x) => ({ ...x, race: x.rrace }));
        return l.length ? sameHorse([r, ...l], r).filter((x) => x !== r && l.includes(x)).sort((p, q) => p.date.localeCompare(q.date)) : []; };
      const spT = (v) => { const n = parseFloat(String(v || "").replace(/[^0-9.]/g, "")); return n > 1 ? "$" + (n >= 10 ? Math.round(n) : n.toFixed(2)) : ""; };
      const runTxt = (x) => { const won = String(x.position).trim() === "1", fin = pos(x) ? posLabel(x) + (num(x.starters) ? "/" + num(x.starters) : "") : dash(x.position);
        return `<span class="tsr${won ? " won" : ""}">${fmtDate(x.date)} <a href="${raceURL(x)}">${esc(track(x.track, x).name)}</a> <span class="mini">${esc(classLabel(x) || "")}${num(x.distance) ? " " + num(x.distance) + "m" : ""}</span>
          · <b>${fin}</b>${spT(x.starting_odds) ? ` <span class="mini">${spT(x.starting_odds)}</span>` : ""}</span>`; };
      const woBox = (H) => {
        const out = H.filter((r) => wonSince.has(r));
        const sinceL = WO.since ? H.map((r) => ({ r, l: sinceOf(r) })).filter((o) => o.l.length) : null;
        const ran = sinceL ? sinceL.length : H.filter(racedSince).length;
        return `<div class="wout" style="margin:0 12px 10px"><p class="settlehead mini"><b>${out.length} winner${out.length === 1 ? "" : "s"} out of this ${/jump/i.test(H[0].race_name || "") ? "jump-out" : "trial"}</b> · ${ran} of ${H.length} have raced since</p>
          ${sinceL && sinceL.length ? `<ul class="tsince">${sinceL.map((o) => `<li><a href="${horseURL(o.r.horse)}"><b>${esc(o.r.horse)}</b></a> <span class="mini">(${posLabel(o.r)} here)</span> — ${o.l.slice(0, 4).map(runTxt).join("; ")}${o.l.length > 4 ? ` <span class="mini">+${o.l.length - 4} more</span>` : ""}</li>`).join("")}</ul>`
          : out.length ? `<ul>${out.map((r) => ({ r, ...wonSince.get(r) })).map((o) => `<li><a href="${horseURL(o.r.horse)}"><b>${esc(o.r.horse)}</b></a> <span class="mini">(${posLabel(o.r)} here)</span> — won ${fmtDate(o.first.date)} at
            <a href="${raceURL(o.first)}">${esc(track(o.first.track, o.first).name)}</a> <span class="mini">${esc(classLabel(o.first) || "")}${o.n > 1 ? ` · ${o.n} wins since` : ""}</span></li>`).join("")}</ul>` : ""}</div>`;
      };
      // best of the morning: the fastest runners over each distance, across all the heats
      const tShow = (r) => /time_estimated/.test(r.extra || "") ? `<span title="Worked out from the winner's time and the margin (0.17s a length)">≈${runTime(r.finish_time)}</span>` : runTime(r.finish_time);
      const byDist = groupBy(runs.filter((r) => timeSecs(r.finish_time) !== null && num(r.distance)), (r) => num(r.distance));
      const dists = Object.keys(byDist).map(Number).sort((a, b) => a - b);
      const best = dists.length ? `<section class="panel"><div class="panelhead"><span>Best of the morning</span><span class="mini">fastest 3 over each distance, all heats</span></div>
        ${dists.map((dd) => { const L = byDist[dd].sort((a, b) => timeSecs(a.finish_time) - timeSecs(b.finish_time)).slice(0, 3), nh = new Set(byDist[dd].map((r) => r.race)).size;
          return `<div class="bestdist"><h4>${dd}m <span class="mini">· ${nh} heat${nh === 1 ? "" : "s"}, ${byDist[dd].length} runners</span></h4>
            <div class="tablewrap"><table><thead><tr><th></th><th class="name">Horse</th><th>Heat</th><th>Time</th><th title="Lengths faster (+) or slower (−) than the average trial winner over this track, distance and going">Average</th><th class="name">Trainer</th></tr></thead><tbody>
            ${L.map((r, i) => `<tr class="${i === 0 ? "winner" : ""}"><td><b>${i + 1}</b></td><td class="name">${r.silk ? `<img class="silk" src="${esc(r.silk)}" alt="" loading="lazy">` : ""}<a href="${horseURL(r.horse)}">${esc(r.horse)}</a>${ageSex(r)}${tStar(r.horse)}</td>
              <td><a href="#heat${r.race}">Heat ${r.race}</a> <span class="mini">${pos(r) ? posLabel(r) : ""}</span></td><td><b>${tShow(r)}</b></td>${vsAverage(r, avgs, "trials")}<td class="name">${personLink("trainer", r.trainer)}</td></tr>`).join("")}
            </tbody></table></div></div>`; }).join("")}</section>` : "";
      cardBox.innerHTML = `<p><a href="?date=${data.date}" id="tback">← All trial venues on ${esc(fmtDate(data.date, true))}</a></p>` + best + nums.map((n) => {
        const H = heats[n], h0 = H[0], kind = /jump/i.test(h0.race_name || "") ? "Jump-out" : "Trial";
        // the heat's time (the winner's), and in brackets the fastest heat of the day of the same kind (Open, Maiden,
        // 2yo, Jump-out...) over the same distance: "Open Trial · 54.23 (Best 54.12 – Heat 3)"
        const kindOf = (G) => (raceName(G[0].race_name) || (/jump/i.test(G[0].race_name || "") ? "Jump-out" : "Trial")).toLowerCase() + "|" + num(G[0].distance);
        const heatT = (G) => { const w = G.find((r) => pos(r) === 1); return w ? timeSecs(w.finish_time) : null; };
        const fmtS = (x) => x < 60 ? x.toFixed(2) : Math.floor(x / 60) + ":" + (x % 60).toFixed(2).padStart(5, "0");
        const wt = heatT(H), same = nums.filter((k) => kindOf(heats[k]) === kindOf(H) && heatT(heats[k]) !== null);
        const bestN = same.sort((x, y) => heatT(heats[x]) - heatT(heats[y]) || x - y)[0];
        // fastest heat over this distance across every kind of trial that morning
        const allD = nums.filter((k) => num(heats[k][0].distance) === num(h0.distance) && heatT(heats[k]) !== null).sort((x, y) => heatT(heats[x]) - heatT(heats[y]) || x - y);
        const morningBest = allD.length >= 2 && allD[0] === n, hRank = allD.indexOf(n) + 1;
        const heatTime = wt === null ? "" : ` · ${fmtS(wt)} <span class="heatbest">${morningBest ? "(Best of the morning)" : same.length < 2 ? "" : bestN === n ? "(Best of the day)" : `(Best ${fmtS(heatT(heats[bestN]))} – <a href="#heat${bestN}">Heat ${bestN}</a>)`}</span>`;
        return `<section class="panel" id="heat${n}"><div class="panelhead"><span>Heat ${n} · ${esc(raceName(h0.race_name) || kind)}${heatTime}${allD.length >= 2 && hRank ? ` <span class="heatrank${hRank === 1 ? " top" : ""}" title="Its winning time against every heat over ${num(h0.distance)}m that morning">Rank ${hRank}/${allD.length}</span>` : ""}</span>
          <span class="mini">${[num(h0.distance) ? num(h0.distance) + "m" : "", goingLabel(h0), H.length + " runners"].filter(Boolean).join(" · ")}</span></div>
          ${woBox(H)}
          <div class="tablewrap"><table><thead><tr><th>Pos</th><th class="name">Horse</th><th>Margin</th><th>Time</th>
          <th title="Lengths faster (+) or slower (−) than the average trial winner over this track, distance and going">Average</th><th>Jockey</th><th>Trainer</th></tr></thead><tbody>
          ${H.map((r) => { const p = pos(r);
            return `<tr class="${p === 1 ? "winner" : ""}"><td><b>${p ? posLabel(r) : dash(r.position)}</b></td>
              <td class="name">${r.silk ? `<img class="silk" src="${esc(r.silk)}" alt="" loading="lazy">` : ""}<a href="${horseURL(r.horse)}">${esc(r.horse)}</a>${ageSex(r)}${tStar(r.horse)}${wonSince.has(r) ? ` <span class="pill wonsince" title="Won ${wonSince.get(r).n} race${wonSince.get(r).n > 1 ? "s" : ""} since">W since</span>` : ""}</td>
              <td>${p === 1 ? "—" : r.margin ? esc(mgn(r.margin)) + "L" : "—"}</td>
              <td>${runTime(r.finish_time) === "—" ? "—" : /time_estimated/.test(r.extra || "") ? `<span title="Worked out from the winner's time and the margin (0.17s a length)">≈${runTime(r.finish_time)}</span>` : runTime(r.finish_time)}</td>
              ${vsAverage(r, avgs, "trials")}<td>${personLink("jockey", r.jockey)}</td><td>${personLink("trainer", r.trainer)}</td></tr>`; }).join("")}
          </tbody></table></div></section>`; }).join("") +
        `<p class="mini">Average = lengths faster (green) or slower (red) than the average trial winner at ${esc(m.t.name)} over that distance and going. ≈ = worked out from the winner's time and the margin.</p>`;
      $("#tback").onclick = (e) => { e.preventDefault(); cardBox.innerHTML = ""; $("#tlist").classList.remove("hidden"); setHead(); history.replaceState(null, "", "?date=" + data.date); };
    }
    rows.addEventListener("click", (e) => { const a = e.target.closest("[data-t]"); if (!a) return; e.preventDefault(); showCard(a.dataset.t); });
    // find a venue: type its name, pick it, then pick one of its trial days
    let venues = [];
    get("/api/trial-venues").then((v) => {
      venues = v.map((x) => ({ ...x, t: track(x.track, x) }));
      $("#venuelist").innerHTML = [...new Map(venues.map((x) => [x.t.name, x])).values()].sort((a, b) => a.t.name.localeCompare(b.t.name))
        .map((x) => `<option value="${esc(x.t.name)}">${esc(x.t.state || "")} · ${x.days} trial days</option>`).join("");
    }).catch(() => {});
    async function showVenue(name) {
      const hits = venues.filter((x) => nameKey(x.t.name) === nameKey(name) || String(x.track).toUpperCase() === String(name).toUpperCase());
      if (!hits.length) return;
      const box = $("#vdates"); box.classList.remove("hidden"); $("#vtitle").textContent = `Trial days at ${hits[0].t.name}`; loading($("#vrows"));
      let D = [];
      try { D = (await Promise.all(hits.map((x) => get(`/api/trial-dates?track=${encodeURIComponent(x.track)}`).then((r) => r.map((d) => ({ ...d, track: x.track })))))).flat(); } catch (e) { return fail($("#vrows"), e); }
      D.sort((a, b) => b.date.localeCompare(a.date));
      $("#vcount").textContent = D.length + " days";
      $("#vrows").innerHTML = D.map((d) => `<tr><td class="name"><a href="?date=${d.date}&track=${encodeURIComponent(d.track)}">${esc(fmtDate(d.date, true))}</a></td>
        <td>${d.heats}${d.jumpouts ? ' <span class="mini">incl. jump-outs</span>' : ""}</td><td>${d.runners}</td><td>${esc(goingLabel(d)) || "—"}</td>
        <td><a class="btn" href="?date=${d.date}&track=${encodeURIComponent(d.track)}">Results →</a></td></tr>`).join("") || `<tr><td colspan="5">No trials found.</td></tr>`;
    }
    $("#venue").addEventListener("change", () => showVenue($("#venue").value.trim()));
    $("#venue").addEventListener("keydown", (e) => { if (e.key === "Enter") showVenue($("#venue").value.trim()); });
    state = myStatesButton();
    $$("#states button").forEach((b) => b.onclick = () => { $$("#states button").forEach((x) => x.classList.toggle("active", x === b)); state = b.dataset.state; render(); bestFilter(state); });
    $("#q").oninput = () => data && render();
    $("#date").onchange = () => load($("#date").value);
    $("#prev").onclick = () => data && data.prev && load(data.prev);
    $("#next").onclick = () => data && data.next && load(data.next);
    load(qs("date") || todayISO());
  };

  // where an upcoming field is up to: nominations -> weights -> acceptances (barriers drawn: the final field)
  const STAGES = {
    nominations: ["Nominations", "nompill", "Nominations: horses entered. Weights and barriers aren't out yet, and many won't accept."],
    weights: ["Weights", "wtpill", "Weights are out. The field isn't final until acceptances, when barriers are drawn."],
    acceptances: ["Acceptances", "accpill", "Acceptances: the final field, with barriers drawn. Scratchings can still happen."],
  };
  const stagePill = (st, d) => { const x = STAGES[st]; if (!x || (st === "acceptances" && d <= todayISO())) return "";
    return ` <span class="pill ${x[1]}" title="${esc(x[2])}">${x[0]}</span>`; };
  const fieldStage = (runs) => { const live = (runs || []).filter((r) => !isScr(r));
    return live.some((r) => parseInt(r.barrier, 10) > 0) ? "acceptances" : live.some((r) => num(r.weight) > 0) ? "weights" : "nominations"; };

  // best of the day, meeting by meeting: at each track, the fastest winning time at each distance (1000m to 2400m, every
  // 100m) and the next best over the same trip there. Times are only compared within a meeting (same track, same day).
  let BEST_STATE = "ALL";
  function bestFilter(state) {
    BEST_STATE = state || "ALL";
    const P = getPrefs();
    $$(".bestday tbody[data-st]").forEach((tb) => tb.hidden = !(BEST_STATE === "ALL" || tb.dataset.st === BEST_STATE || (BEST_STATE === "MINE" && (!P.states.length || P.states.includes(tb.dataset.st)))));
    $$(".bestday").forEach((t) => { const any = [...t.querySelectorAll("tbody[data-st]")].some((tb) => !tb.hidden);
      const e = t.parentNode.parentNode.querySelector(".bestnone"); if (e) e.hidden = any; });
  }
  async function bestOfDay(d, sel = "#bestday", kind = "") {
    const box = $(sel); if (!box) return;
    box.classList.add("hidden"); box.innerHTML = "";
    if (!d || d > todayISO()) return;
    let data; try { data = await get(`/api/best-of-day?date=${d}${kind ? "&kind=" + kind : ""}`); } catch (e) { return; }
    if ($("#date") && $("#date").value && $("#date").value !== d) return;           // moved to another day meanwhile
    const rows = (data && data.distances) || [];
    if (!rows.length || (kind === "trials" && data.kind !== "trials")) return;      // an older worker sends race times: show nothing rather than races
    const cls = (x) => esc(classLabel({ class: x.class, race_grade: x.race_grade, race_name: x.race_name }) || "");
    const gap = (a, b) => b ? `${(b.secs - a.secs).toFixed(2)}s` : "";
    const trials = kind === "trials", jo = (x) => /jump/i.test(String(x.race_type || x.race_name || ""));
    const byTrack = groupBy(rows, (r) => r.track || r.best.track);
    const order = Object.keys(byTrack).sort((a, b) => track(a, byTrack[a][0].best).name.localeCompare(track(b, byTrack[b][0].best).name));
    const line = (r) => { const b = r.best, n = r.next;
      return `<tr><td><b>${r.distance}m</b>${b.distance !== r.distance ? `<span class="mini"> (${b.distance})</span>` : ""}</td><td><b>${runTime(b.time)}</b></td>
        <td class="name">${b.silk ? `<img class="silk" src="${esc(b.silk)}" alt="" loading="lazy">` : ""}<a href="${horseURL(b.horse, b)}">${esc(b.horse)}</a> <span class="mini">${dash(b.sp)}</span></td>
        <td class="name">${trials ? `<a href="trials.html?date=${d}&track=${encodeURIComponent(b.track)}#heat${b.race}">Heat ${b.race}</a>${jo(b) ? ' <span class="pill">Jump-out</span>' : ""}` : `<a href="${raceURL({ track: b.track, date: d, race: b.race })}">R${b.race}</a>`}</td>
        <td>${trials ? (jo(b) ? "Jump-out" : esc(raceName(b.race_name) || "Trial")) : cls(b) || "—"}</td><td>${esc(goingShort(b.going, b.rating)) || "—"}</td>
        <td class="name mini">${n ? `${trials ? "Heat " : "R"}${n.race} ${runTime(n.time)} <span>(+${gap(b, n)})</span>` : "—"}</td><td>${r.races}</td></tr>`; };
    box.innerHTML = `<div class="panelhead"><span>${trials ? "Best of the morning · fastest heat at each distance, track by track" : "Best of the day · fastest winning time at each distance, track by track"}</span><span class="mini">${fmtDate(d, true)}</span></div>
      <div class="tablewrap"><table class="bestday"><thead><tr><th>Distance</th><th>Time</th><th class="name">Winner</th><th class="name">${trials ? "Heat" : "Race"}</th><th>${trials ? "Type" : "Class"}</th><th>Going</th><th class="name">Next best here</th><th>${trials ? "Heats" : "Races"}</th></tr></thead>
      ${order.map((k) => { const L = byTrack[k].sort((a, b) => a.distance - b.distance), t = track(k, L[0].best);
        return `<tbody data-st="${esc(String(t.state || L[0].best.state || "").toUpperCase())}"><tr class="besttrack"><td colspan="8"><b>${esc(t.name)}</b> <span class="mini">${esc(t.state || "")}</span></td></tr>${L.map(line).join("")}</tbody>`; }).join("")}
      </table></div>
      <p class="mini bestnone pad" hidden>No ${trials ? "trials" : "races"} with times in this state on this day.</p>
      <p class="mini" style="margin:6px 12px 10px">Each time is compared only with the other ${trials ? "heats" : "races"} over the same trip at the same meeting. ${trials ? "Heats" : "Races"} within 25m count for a distance (1203m goes with 1200m).</p>`;
    box.classList.remove("hidden");
    bestFilter(BEST_STATE);
  }

  pages["form-guide"] = async function () {
    let state = "ALL", data = null;
    const rows = $("#rows");
    async function load(date) {
      loading(rows);
      try {
        data = await get("/api/meetings" + (date ? "?date=" + date : ""));
        $("#date").value = data.date || "";
        history.replaceState(null, "", "?date=" + data.date);
        render();
        bestOfDay(data.date);
      } catch (e) { fail(rows, e); }
    }
    function render() {
      const q = $("#q").value.toLowerCase();
      // results and upcoming fields for the same meeting can arrive under two names (WANG / Wangaratta): keep the results
      const all = data.meetings.map((m) => ({ ...m, t: track(m.track, m) }));
      const done = all.filter((m) => !m.upcoming);
      const same = (u, r) => nameKey(u.t.name) === nameKey(r.t.name)
        || (!TRACKS[String(r.track).toUpperCase()] && r.track.length >= 3 && nameKey(u.t.name).startsWith(String(r.track).toLowerCase().replace(/[^a-z]/g, "")));
      const list = all.filter((m) => !m.upcoming || !done.some((r) => r.t.aus === m.t.aus && same(m, r)))
        .filter((m) => state === "ALL" || (state === "MINE" ? isMine(m) : state === "HK" ? isHKTrack(m.track, m) : state === "JPN" ? isJPTrack(m.track, m) : state === "NZ" ? m.t.nz : state === "INT" ? !m.t.anz && !isHKTrack(m.track, m) && !isJPTrack(m.track, m) : m.t.state === state))
        .filter((m) => (m.t.name + " " + m.track).toLowerCase().includes(q))
        .sort((a, b) => (b.t.aus - a.t.aus) || (b.t.nz - a.t.nz) || (TYPE_ORDER.indexOf(a.t.type) - TYPE_ORDER.indexOf(b.t.type)) || a.t.name.localeCompare(b.t.name));
      $("#count").textContent = list.length + " meetings · " + fmtDate(data.date, true) + (data.date === data.today ? " (today)" : "");
      shown = list; nextUp();
      dayTabs();
      rows.innerHTML = list.map((m) => `<tr><td class="name"><a href="${meetingURL(m.track, data.date)}">${esc(m.t.name)}</a>${stagePill(m.stage || (m.noms ? "nominations" : ""), data.date)}</td>
        <td>${esc(({ GBR: "GB", UK: "GB", IRL: "IRE" })[m.t.state] || m.t.state) || "—"}</td><td>${m.races}</td><td>${m.runners}</td>
        <td>${esc(goingLabel(m)) || "—"}</td><td>${m.upcoming ? esc(fmtTime(m.first_race)) || "—" : '<span class="pill">Results</span>'}</td>
        <td><a class="btn" href="${meetingURL(m.track, data.date)}">${m.upcoming ? "Form Guide →" : "View Meeting →"}</a></td></tr>`).join("")
        || `<tr><td colspan="7">No meetings${data.meetings.length ? " match" : " on this date"}.</td></tr>`;
    }
    // day tabs: today and every coming day that has fields or nominations
    function dayTabs() {
      const box = $("#daytabs"); if (!box || !data.days) return;
      const days = data.days.slice(0, 10);
      const yd = new Date(Date.parse(data.today + "T12:00:00Z") - 864e5).toISOString().slice(0, 10);
      if (!days.some((x) => x.date === yd)) days.push({ date: yd, meetings: 0, past: 1 });
      if (!days.some((x) => x.date === data.date) && data.date >= data.today) days.push({ date: data.date, meetings: 0 });
      const tmr = new Date(Date.parse(data.today + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
      const lab = (d) => d === data.today ? "Today" : d === tmr ? "Tomorrow" : d === yd ? "Yesterday"
        : new Date(d + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
      box.innerHTML = days.sort((a, b) => a.date.localeCompare(b.date)).map((x) => `<button class="daytab ${x.date === data.date ? "active" : ""}" data-d="${x.date}">
        <b>${esc(lab(x.date))}</b><small>${x.past ? "results" : x.meetings ? x.meetings + " meeting" + (x.meetings === 1 ? "" : "s") : ""}${x.noms ? " · noms" : ""}</small></button>`).join("");
      $$(".daytab", box).forEach((b) => b.onclick = () => load(b.dataset.d));
    }
    // "Next up": the next few races still to jump today (follows the state filter and search), counting down
    let shown = [];
    function nextUp() {
      const box = $("#nextup"); if (!box) return;
      const now = Date.now(), keep = new Map(shown.map((m) => [String(m.track).toUpperCase(), m]));
      const next = data && data.date === data.today ? (data.schedule || [])
        .filter((x) => keep.has(String(x.track).toUpperCase()) && new Date(x.start_time).getTime() > now - 60000)
        .sort((a, b) => new Date(a.start_time) - new Date(b.start_time)).slice(0, 4) : [];
      if (!next.length) { box.classList.add("hidden"); return; }
      const until = (iso) => { const m = Math.round((new Date(iso).getTime() - now) / 60000);
        return m <= 0 ? "jumping now" : m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
      box.innerHTML = `<div class="rowbetween"><h3 style="margin:0">Next up</h3><span class="mini">It's ${new Date(now).toLocaleTimeString("en-AU", { timeZone: "Australia/Melbourne", hour: "numeric", minute: "2-digit" })} in Melbourne</span></div>
        <div class="nextup">${next.map((x, i) => { const m = keep.get(String(x.track).toUpperCase());
          return `<a class="nu${i === 0 ? " first" : ""}" href="${meetingURL(m.track, data.date)}&race=${x.race}">
            <span class="nut">${esc(fmtTime(x.start_time))} <small>${until(x.start_time)}</small></span>
            <span class="nun">${esc(m.t.name)} R${x.race}</span>
            <span class="nur">${esc(raceName(x.race_name) || "")}${num(x.distance) ? ` · ${num(x.distance)}m` : ""}</span></a>`; }).join("")}</div>`;
      box.classList.remove("hidden");
    }
    setInterval(() => data && nextUp(), 20000);
    state = myStatesButton();
    $$("#states button").forEach((b) => b.onclick = () => { $$("#states button").forEach((x) => x.classList.toggle("active", x === b)); state = b.dataset.state; render(); bestFilter(state); });
    $("#q").oninput = () => data && render();
    $("#date").onchange = () => load($("#date").value);
    $("#prev").onclick = () => data && data.prev && load(data.prev);
    $("#next").onclick = () => data && data.next && load(data.next);
    load(qs("date") || todayISO());
  };

  // ---------------------------------------------- 2. Meeting

  // ------------------------------------------------------------ jockey / trainer page (last 12 months)
  // where their winners came from: settled position, same groups as "where winners settled" for a track
  function settledPanel(S, type) {
    if (!S) return "";
    const ks = ["Leader", "On Pace", "Midfield", "Off Pace", "Backmarker"], W = ks.reduce((a, k) => a + S[k].wins, 0), R = ks.reduce((a, k) => a + S[k].rides, 0);
    if (!W) return "";
    const most = Math.max(...ks.map((k) => S[k].wins));
    return `<section class="panel"><div class="panelhead"><span>Where their winners came from</span><span class="mini">settled position · ${W} wins with a position recorded</span></div>
      <div class="pad settlebars">${ks.map((k) => { const x = S[k], pc = W ? x.wins / W * 100 : 0;
        return `<div class="sbrow${x.wins === most ? " top" : ""}"><span class="sblabel">${k}</span><div class="sbtrack"><div class="sbfill" style="width:${Math.max(pc, x.wins ? 2 : 0).toFixed(1)}%"></div></div>
          <span class="sbval"><b>${Math.round(pc)}%</b> <span class="mini">${x.wins} win${x.wins === 1 ? "" : "s"}</span></span>
          <span class="mini sbsr">${x.rides ? `${(x.wins / x.rides * 100).toFixed(1)}% strike from ${x.rides} ${type === "jockey" ? "rides" : "runners"} settled here` : ""}</span></div>`; }).join("")}
        <p class="mini" style="margin:8px 0 0">Settled = position at the 1200m in races of 1400m or more, otherwise at the 800m, against the size of the field (Leader = 1st; On Pace = front quarter; Midfield; Off Pace; Backmarker = last fifth).</p></div></section>`;
  }
  function arrivalsPanel(A) {
    const rec = (t) => t.starts ? `<b>${t.starts}: ${t.wins}-${t.seconds}-${t.thirds}</b>` : "—";
    const roi = (v) => v === null || v === undefined ? "—" : `<span class="${v >= 0 ? "pos" : "neg"}">${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%</span>`;
    const res = (x) => x ? `<a href="${raceURL(x)}">${fmtDate(x.date)} ${esc(track(x.track).name)}</a> <b>${posLabel(x)}</b>${x.starting_odds ? ` <span class="mini">${esc(x.starting_odds)}</span>` : ""}` : `<span class="mini">—</span>`;
    return `<section class="panel"><div class="panelhead">Horses new to the stable</div>
      <p class="pad mini" style="margin:0">How their horses go in their first three starts after coming from another trainer (starts: wins-seconds-thirds).</p>
      <div class="tablewrap"><table><thead><tr><th class="name"></th><th>Last 12 months</th><th>Strike</th><th>ROI</th><th>All years</th><th>Strike</th><th>ROI</th></tr></thead><tbody>
      ${[1, 2, 3].map((k) => { const y = A.summary[k].year, a = A.summary[k].all;
        return `<tr><td class="name"><b>${ordStart(k)} start for the stable</b></td><td>${rec(y)}</td><td>${y.starts ? y.strike.toFixed(1) + "%" : "—"}</td><td>${roi(y.roi)}</td>
          <td>${rec(a)}</td><td>${a.starts ? a.strike.toFixed(1) + "%" : "—"}</td><td>${roi(a.roi)}</td></tr>`; }).join("")}</tbody></table></div>
      ${A.recent.length ? `<details class="pad"><summary><b>${A.recent.length} arrival${A.recent.length === 1 ? "" : "s"} in the last 12 months</b> · where they came from and how they went</summary>
        <div class="tablewrap"><table><thead><tr><th class="name">Horse</th><th class="name">Came from</th><th class="name">1st start</th><th class="name">2nd start</th><th class="name">3rd start</th></tr></thead><tbody>
        ${A.recent.map((a) => `<tr><td class="name"><a href="${horseURL(a.horse)}">${esc(a.horse)}</a></td><td class="name">${personLink("trainer", a.from)}</td>
          <td class="name">${res(a.starts[0])}</td><td class="name">${res(a.starts[1])}</td><td class="name">${res(a.starts[2])}</td></tr>`).join("")}</tbody></table></div></details>` : ""}
    </section>`;
  }
  // ---------------------------------------------- Apprentices (Australia)
  pages["apprentices"] = async function () {
    loading($("#abody"));
    let data; try { data = await get("/api/apprentices?v=5"); } catch (e) { return fail($("#abody"), e); }
    const all = (data && data.apprentices) || [];
    const SET = ["Leader", "On Pace", "Midfield", "Off Pace", "Backmarker"];
    const pct = (w, n) => n ? Math.round(1000 * w / n) / 10 : null;
    const states = [...new Set(all.map((a) => a.state).filter(Boolean))].sort();
    let st = qs("state") || "", sortK = "W-2-3", dir = -1;
    $("#astates").innerHTML = ["", ...states].map((x) => `<button data-s="${x}" class="${x === st ? "active" : ""}">${x || "All"}</button>`).join("");
    $$("#astates button").forEach((b) => b.onclick = () => { st = b.dataset.s; $$("#astates button").forEach((x) => x.classList.toggle("active", x === b)); draw(); });
    ["#amin", "#aclaim", "#aview", "#awhere"].forEach((id) => $(id).onchange = draw);
    const roiTxt = (v) => v === null || v === undefined ? "—" : `<span class="${v >= 0 ? "pos" : "neg"}">${v > 0 ? "+" : ""}${v}%</span>`;
    const aeTxt = (v) => v === null || v === undefined ? "—" : `<span class="${v >= 1 ? "pos" : ""}">${v.toFixed(2)}</span>`;
    const wp = (x) => x.rides ? `${x.wins}/${x.rides} <span class="mini">${pct(x.wins, x.rides)}%</span>` : "—";
    const name = (a) => `<a href="${personURL("jockey", a.name)}"><b>${esc(a.name)}</b></a>`;
    const COLS = {
      main: [["Rider", (a) => a.name, name, "name"], ["State", (a) => a.state, (a) => esc(a.state || "—")], ["Claim", (a) => a.claim, (a) => a.claim + "kg"],
        ["Rides", (a) => a.rides, (a) => a.rides], ["W-2-3", (a) => a.wins, (a) => `${a.wins}-${a.seconds}-${a.thirds}`], ["Win %", (a) => a.strike, (a) => a.strike + "%"],
        ["Place %", (a) => a.place, (a) => a.place + "%"], ["ROI", (a) => a.roi ?? -999, (a) => roiTxt(a.roi)], ["A/E", (a) => a.ae ?? -1, (a) => aeTxt(a.ae)],
        ["Metro", (a) => a.metro ? (a.metro.rides ? a.metro.strike : -1) : -1, (a) => a.metro && a.metro.rides ? `${a.metro.wins}/${a.metro.rides} <span class="mini">${a.metro.strike}%</span>` : "—", "", "all"],
        ["Last 50", (a) => a.last50.strike, (a) => `${a.last50.wins} wins <span class="mini">${a.last50.strike}%</span>`],
        ["Wet tracks", (a) => a.wet && a.wet.rides >= 5 ? a.wet.strike : -1, (a) => a.wet && a.wet.rides ? `<span title="Soft 5 to heavy 10: wins / rides, place ${a.wet.place}%">${a.wet.wins}/${a.wet.rides} <span class="mini">${a.wet.strike}%</span></span>` : "—"],
        ["Rides most for", (a) => a.trainers[0] ? a.trainers[0].rides : 0, (a) => a.trainers.map((t) => `${personLink("trainer", t.name)} <span class="mini">${t.wins}/${t.rides}</span>`).join("<br>") || "—", "name"],
        ["Rides to come", (a) => a.upcoming, (a) => a.upcoming || "—"]],
      settle: [["Rider", (a) => a.name, name, "name"], ["State", (a) => a.state, (a) => esc(a.state || "—")], ["Claim", (a) => a.claim, (a) => a.claim + "kg"], ["Rides", (a) => a.rides, (a) => a.rides],
        ...SET.map((b) => [b, (a) => pct(a.settled[b].wins, a.settled[b].rides) ?? -1, (a) => wp(a.settled[b])])],
      dist: [["Rider", (a) => a.name, name, "name"], ["State", (a) => a.state, (a) => esc(a.state || "—")], ["Claim", (a) => a.claim, (a) => a.claim + "kg"], ["Rides", (a) => a.rides, (a) => a.rides],
        ...[0, 1, 2, 3, 4].map((i) => [all[0] ? all[0].dists[i].label : "", (a) => pct(a.dists[i].wins, a.dists[i].rides) ?? -1, (a) => wp(a.dists[i])])],
    };
    function draw() {
      const where = $("#awhere").value, min = Number($("#amin").value), cl = $("#aclaim").value, view = $("#aview").value;
      const cols = COLS[view].filter((c) => !c[4] || (c[4] === "all" && !where));
      // metro only / provincial & country only: that part of each rider's record
      const list = all.map((a) => where && a[where] ? { ...a, ...a[where] } : a).filter((a) => (!st || a.state === st) && a.rides >= min && (!cl || Number(a.claim) === Number(cl)));
      let col = cols.find((c) => c[0] === sortK);
      if (!col) { sortK = "Rides"; dir = -1; col = cols.find((c) => c[0] === "Rides"); }
      const sorted = [...list].sort((p, q) => { const a = col[1](p), b = col[1](q); return (typeof a === "string" ? String(a).localeCompare(b) : a - b) * dir; });
      $("#ahead").innerHTML = `<tr><th>#</th>${cols.map((c) => `<th class="${c[3] || ""} sortable${c[0] === col[0] ? " sorted" : ""}" data-k="${esc(c[0])}">${esc(c[0])}${c[0] === col[0] ? (dir < 0 ? " ▾" : " ▴") : ""}</th>`).join("")}</tr>`;
      $$("#ahead th[data-k]").forEach((th) => th.onclick = () => { const k = th.dataset.k; dir = k === sortK ? -dir : (k === "Rider" || k === "State" ? 1 : -1); sortK = k; draw(); });
      $("#abody").innerHTML = sorted.map((a, i) => `<tr><td class="mini">${i + 1}</td>${cols.map((c) => `<td class="${c[3] || ""}">${c[2](a)}</td>`).join("")}</tr>`).join("")
        || `<tr><td colspan="${cols.length + 1}">No apprentices match.</td></tr>`;
      // the best in each spot the horse settled (at least 15 rides there), and the best A/E
      const best = (lab, val, txt, minN) => { const xs = list.map((a) => ({ a, v: val(a), n: minN(a) })).filter((x) => x.v !== null && x.n >= 15).sort((p, q) => q.v - p.v).slice(0, 5);
        return `<div class="abox"><h3>${lab}</h3>${xs.length ? `<ol>${xs.map((x) => `<li>${name(x.a)} <span class="mini">${txt(x.a)}</span></li>`).join("")}</ol>` : `<p class="mini">Not enough rides yet.</p>`}</div>`; };
      $("#abest").innerHTML = `<div class="panelhead">Best apprentices${st ? " in " + esc(st) : ""}${where === "metro" ? " · metro" : where === "other" ? " · provincial &amp; country" : ""} · win % from at least 15 rides there</div><div class="abest">${
        SET.map((b) => best(b === "Leader" ? "On leaders" : b === "Backmarker" ? "On backmarkers" : b === "Midfield" ? "In midfield" : b, (a) => pct(a.settled[b].wins, a.settled[b].rides), (a) => `${a.settled[b].wins}/${a.settled[b].rides} · ${pct(a.settled[b].wins, a.settled[b].rides)}%`, (a) => a.settled[b].rides)).join("")
        }${best("Beating the market (A/E)", (a) => a.ae, (a) => `${a.ae.toFixed(2)} · ${a.wins} wins`, (a) => a.rides)}</div>`;
    }
    draw();
  };

  // ---------------------------------------------- Hong Kong hub
  // ---------------------------------------------- Hong Kong: tabs
  pages["hongkong"] = async function () {
    const TABS = [["overview", "Overview"], ["form", "Form guide"], ["people", "Jockeys & trainers"], ["bias", "Track bias"], ["secs", "Sectionals"]];
    let tab = TABS.some((t) => t[0] === qs("tab")) ? qs("tab") : "overview";
    $("#hktabs").innerHTML = TABS.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? "active" : ""}">${l}</button>`).join("");
    const show = () => { $$("#hktabs button").forEach((b) => b.classList.toggle("active", b.dataset.t === tab));
      try { history.replaceState(null, "", tab === "overview" ? location.pathname : `?tab=${tab}`); } catch (e) { /* file:// */ }
      const box = $("#hkbody"); loading(box);
      (tab === "overview" ? hkOverview(box) : tab === "form" ? hkFormTab(box) : tab === "people" ? hkPeopleTab(box) : tab === "bias" ? hkBiasTab(box) : hkSecsTab(box)).catch((e) => fail(box, e)); };
    $$("#hktabs button").forEach((b) => b.onclick = () => { tab = b.dataset.t; show(); });
    show();
  };
  // ---------------------------------------------- Japan: JRA and NAR, turf and dirt apart
  pages["japan"] = async function () {
    const TABS = [["overview", "Overview"], ["people", "Jockeys & trainers"], ["bias", "Draw bias"], ["settle", "Where winners settle"], ["secs", "Sectionals"], ["sires", "Sires"]];
    let tab = TABS.some((t) => t[0] === qs("tab")) ? qs("tab") : "overview", org = qs("org") === "nar" ? "nar" : "jra", surf = qs("surf") || "all", per = "365", who = "jockeys";
    $("#jptabs").innerHTML = TABS.map(([k, l]) => `<button data-t="${k}">${l}</button>`).join("");
    const pc = (a, b) => b ? (100 * a / b).toFixed(1) + "%" : "—";
    const roi = (x) => x.b >= 20 ? `<span class="${x.r - x.b >= 0 ? "pos" : "neg"}">${(100 * (x.r - x.b) / x.b).toFixed(0)}%</span>` : "—";
    const ae = (x) => x.e ? (x.w / x.e).toFixed(2) : "—";
    const controls = (withWho) => `<div class="pad qscope"><span class="seg">${[["jra", "JRA"], ["nar", "NAR (local)"]].map(([v, t]) => `<button class="filter ${v === org ? "active" : ""}" data-o="${v}">${t}</button>`).join("")}</span>
        <span class="seg">${[["all", "Turf & dirt"], ["Turf", "Turf"], ["Dirt", "Dirt"]].map(([v, t]) => `<button class="filter ${v === surf ? "active" : ""}" data-s="${v}">${t}</button>`).join("")}</span>
        <span class="seg">${[["365", "12 months"], ["730", "2 years"]].map(([v, t]) => `<button class="filter ${v === per ? "active" : ""}" data-p="${v}">${t}</button>`).join("")}</span>
        ${withWho ? `<span class="seg">${[["jockeys", "Jockeys"], ["trainers", "Trainers"]].map(([v, t]) => `<button class="filter ${v === who ? "active" : ""}" data-w="${v}">${t}</button>`).join("")}</span>` : ""}</div>`;
    const bind = (box) => {
      box.querySelectorAll("[data-o]").forEach((b) => b.onclick = () => { org = b.dataset.o; show(); });
      box.querySelectorAll("[data-s]").forEach((b) => b.onclick = () => { surf = b.dataset.s; show(); });
      box.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => { per = b.dataset.p; show(); });
      box.querySelectorAll("[data-w]").forEach((b) => b.onclick = () => { who = b.dataset.w; show(); });
      qSortable(box);
    };
    // the monthly tables are built a couple of months at a time the first time: keep asking until they're ready
    const fetchView = async (box, q) => {
      for (let i = 0; i < 40; i++) {
        const d = await get(`/api/jp?${q}`);
        if (!d.building) return d;
        box.innerHTML = `<p class="pad note">Adding up Japan's results for the first time: ${d.done} of ${d.of} months done…</p>`;
        await new Promise((r) => setTimeout(r, 800));
      }
      throw new Error("Still adding up - try again in a minute");
    };
    const surfNote = `<p class="pad note">Turf / dirt comes from each race's surface. Races whose surface isn't in yet count under "Turf &amp; dirt" only.</p>`;
    // Overview: the same meetings list as the Australian form guide (day tabs, Form Guide buttons), Japan only
    let day = qs("date") || todayISO();
    const overview = async (box) => {
      const data = await get("/api/meetings?date=" + day);
      const JRA = ["CHUK", "FKMA", "HAKO", "HSN.", "KOKU", "KYTO", "NAKA", "NGTA", "SAPO", "TOK."];
      const all = data.meetings.map((m) => ({ ...m, t: track(m.track, m) })).filter((m) => isJPTrack(m.track, m) && !/obihiro|banei/i.test(m.t.name + m.track));
      const done = all.filter((m) => !m.upcoming), same = (u, r) => nameKey(u.t.name) === nameKey(r.t.name);
      const list = all.filter((m) => !m.upcoming || !done.some((r) => same(m, r))).map((m) => ({ ...m, jra: JRA.includes(String(m.track).toUpperCase()) }))
        .sort((a, b) => (b.jra - a.jra) || a.t.name.localeCompare(b.t.name));
      const tmr = shiftDate(data.today, 1), yd = shiftDate(data.today, -1);
      const lab = (d) => d === data.today ? "Today" : d === tmr ? "Tomorrow" : d === yd ? "Yesterday" : new Date(d + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
      const days = [...new Set([yd, data.today, ...(data.days || []).slice(0, 10).map((x) => x.date), data.date])].filter(Boolean).sort();
      box.innerHTML = `<div class="daytabs">${days.map((d) => `<button class="daytab ${d === data.date ? "active" : ""}" data-d="${d}"><b>${esc(lab(d))}</b><small>${d < data.today ? "results" : ""}</small></button>`).join("")}</div>
        <section class="panel"><div class="panelhead">${list.length} Japanese meeting${list.length === 1 ? "" : "s"} · ${fmtDate(data.date, true)}${data.date === data.today ? " (today)" : ""}</div>
        <div class="tablewrap"><table><thead><tr><th class="name">Track</th><th>Location</th><th>Races</th><th>Runners</th><th>Going</th><th>First Race</th><th></th></tr></thead><tbody>
        ${list.map((m) => `<tr><td class="name"><a href="${meetingURL(m.track, data.date)}">${esc(m.t.name)}</a>${stagePill(m.stage || (m.noms ? "nominations" : ""), data.date)}</td>
          <td>${m.jra ? "JRA" : "NAR"}</td><td>${m.races}</td><td>${m.runners}</td><td>${esc(goingLabel(m)) || "—"}</td>
          <td>${m.upcoming ? esc(fmtTime(m.first_race)) || "—" : '<span class="pill">Results</span>'}</td>
          <td><a class="btn" href="${meetingURL(m.track, data.date)}">${m.upcoming ? "Form Guide →" : "View Meeting →"}</a></td></tr>`).join("")
          || `<tr><td colspan="7">No Japanese meetings on this date.</td></tr>`}</tbody></table></div></section>`;
      box.querySelectorAll(".daytab").forEach((b) => b.onclick = () => { day = b.dataset.d; show(); });
    };
    const people = async (box) => {
      const d = await fetchView(box, `view=people&org=${org}&surf=${surf}&period=${per}&who=${who}`);
      box.innerHTML = controls(true) + `<section class="panel"><div class="panelhead">${org === "jra" ? "JRA" : "NAR"} ${who} · ${surf === "all" ? "turf & dirt" : surf.toLowerCase()} · since ${fmtDate(d.since + "-01")}</div>
        <div class="tablewrap"><table class="qtable"><thead><tr><th class="name">${who === "jockeys" ? "Jockey" : "Trainer"}</th><th>Rides</th><th>Wins</th><th>Win %</th><th>Place %</th><th title="$1 on every one at SP">ROI</th><th title="Wins against the wins expected from field sizes alone (1.00 = average)">A/E</th></tr></thead><tbody>
        ${d.rows.map((x) => `<tr><td class="name">${who === "jockeys" ? personLink("jockey", x.who) : esc(x.who)}</td><td>${x.n}</td><td>${x.w}</td><td>${pc(x.w, x.n)}</td><td>${pc(x.p, x.n)}</td><td>${roi(x)}</td><td>${ae(x)}</td></tr>`).join("")}</tbody></table></div>
        <p class="pad note">At least 30 rides. Click a heading to sort; the top 25 show.</p></section>` + surfNote;
      bind(box);
    };
    const bias = async (box) => {
      const d = await fetchView(box, `view=bias&org=${org}&surf=${surf}&period=${per}`);
      const G = ["1-4", "5-8", "9-12", "13+"], by = {};
      d.rows.forEach((r) => { const [band, g] = r.band.split("|"); ((by[r.track] ||= {})[band] ||= {})[g] = r; });
      const cell = (r) => { if (!r || r.n < 40) return `<td class="mini">—</td>`; const v = r.w / r.e, k = Math.min(1, Math.abs(v - 1) * 2);
        return `<td style="background:${v >= 1 ? `rgba(22,163,74,${(0.06 + 0.34 * k).toFixed(2)})` : `rgba(220,38,38,${(0.06 + 0.34 * k).toFixed(2)})`}" title="${r.w} wins from ${r.n} runners (${pc(r.w, r.n)}); ${r.e.toFixed(1)} expected from field sizes">${v.toFixed(2)}</td>`; };
      const tracks = Object.keys(by).sort((a, b) => String(track(a).name).localeCompare(String(track(b).name)));
      box.innerHTML = controls(false) + `<section class="panel"><div class="panelhead">Draw bias · ${org === "jra" ? "JRA" : "NAR"} · ${surf === "all" ? "turf & dirt" : surf.toLowerCase()} · since ${fmtDate(d.since + "-01")}</div>
        <div class="tablewrap"><table><thead><tr><th class="name">Track</th><th class="name">Trip</th>${G.map((g) => `<th>Gates ${g}</th>`).join("")}</tr></thead><tbody>
        ${tracks.map((t) => Object.keys(by[t]).sort().map((band, i) => `<tr><td class="name">${i ? "" : `<b>${esc(track(t).name || t)}</b>`}</td><td class="name">${esc(band)}m</td>${G.map((g) => cell(by[t][band][g])).join("")}</tr>`).join("")).join("")}</tbody></table></div>
        <p class="pad note">Wins against the wins expected from field sizes alone: 1.00 is a fair draw, above 1 (green) the gates win more than their share, below 1 (red) less. Fields of 8 or more; a cell needs 40 runners.</p></section>` + surfNote;
      bind(box);
    };
    // where winners settle: first-corner position (leader / on pace / midfield / back) by course and trip, from Umanity
    const settle = async (box) => {
      const d = await fetchView(box, `view=settle&org=${org}&surf=${surf}&period=${per}`);
      const G = ["Leader", "On pace", "Midfield", "Back"], by = {};
      d.rows.forEach((r) => { const [band, g] = r.band.split("|"); ((by[r.track] ||= {})[band] ||= {})[g] = r; });
      const cell = (r) => { if (!r || r.n < 30) return `<td class="mini">—</td>`; const v = r.w / r.e, k = Math.min(1, Math.abs(v - 1) * 1.5);
        return `<td style="background:${v >= 1 ? `rgba(22,163,74,${(0.06 + 0.34 * k).toFixed(2)})` : `rgba(220,38,38,${(0.06 + 0.34 * k).toFixed(2)})`}" title="${r.w} wins from ${r.n} runners (${pc(r.w, r.n)})">${pc(r.w, r.n)}<div class="mini">${v.toFixed(2)}</div></td>`; };
      const tracks = Object.keys(by).sort((a, b) => String(track(a).name).localeCompare(String(track(b).name)));
      box.innerHTML = controls(false) + `<section class="panel"><div class="panelhead">Where winners settle · ${org === "jra" ? "JRA" : "NAR"} · ${surf === "all" ? "turf & dirt" : surf.toLowerCase()} · since ${fmtDate(d.since + "-01")}</div>
        ${tracks.length ? `<div class="tablewrap"><table><thead><tr><th class="name">Track</th><th class="name">Trip</th>${G.map((g) => `<th>${g}</th>`).join("")}</tr></thead><tbody>
        ${tracks.map((t) => Object.keys(by[t]).sort().map((band, i) => `<tr><td class="name">${i ? "" : `<b>${esc(track(t).name || t)}</b>`}</td><td class="name">${esc(band)}m</td>${G.map((g) => cell(by[t][band][g])).join("")}</tr>`).join("")).join("")}</tbody></table></div>`
        : `<p class="pad">Settling positions are still being read in from Umanity (newest meetings first) - this fills in as they arrive.</p>`}
        <p class="pad note">Position at the first corner: the leader, on the pace (front quarter), midfield, or back. Each cell: win % from there, and below it wins against their fair share (1.00 = fair; green more, red fewer). JRA only - the local NAR tracks have no running positions.</p></section>`;
      bind(box);
    };
    // sectionals: each recent JRA race's fastest last 600m and where it finished, and where the winner settled
    const secs = async (box) => {
      const d = await get("/api/jp?view=secs");
      const R = d.races || [], won = R.filter((r) => r.fpos === 1).length, top3 = R.filter((r) => r.fpos && r.fpos <= 3).length;
      const ord = (n) => n ? (n === 1 ? "<b>Won</b>" : ordinal(n)) : "—";
      box.innerHTML = `<section class="panel"><div class="panelhead">Sectionals · JRA · last 3 weeks</div>
        ${R.length ? `<p class="pad">The fastest last 600m won <b>${won}</b> of ${R.length} races (${pc(won, R.length)}) and ran 1st–3rd in ${pc(top3, R.length)}.</p>
        <div class="tablewrap"><table class="qtable"><thead><tr><th>Date</th><th class="name">Race</th><th class="name">Winner</th><th>Settled</th><th>Last 600</th><th class="name">Fastest last 600</th><th>Time</th><th>Finished</th></tr></thead><tbody>
        ${R.map((r) => `<tr><td class="mini">${fmtDate(r.date)}</td><td class="name"><a href="${raceURL(r)}">${esc(track(r.track).name)} R${r.race}</a> <span class="mini">${r.distance}m ${esc(r.going || "")}</span></td>
          <td class="name"><a href="${horseURL(r.winner, r)}">${esc(r.winner)}</a></td><td>${r.wset ? `${r.wset}/${r.fs}` : "—"}</td><td>${r.wl6 ? r.wl6.toFixed(1) : "—"}</td>
          <td class="name">${r.fast ? `<a href="${horseURL(r.fast, r)}">${esc(r.fast)}</a>` : "—"}</td><td>${r.fl6 ? r.fl6.toFixed(1) : "—"}</td><td>${ord(r.fpos)}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="pad">No sectionals yet - they come in from Umanity as each meeting is read.</p>`}
        <p class="pad note">Last 600m is each runner's own time for the final 3 furlongs (Japan's standard closing sectional). Settled: position at the first corner / field size.</p></section>`;
      qSortable(box);
    };
    const sires = async (box) => {
      const d = await fetchView(box, `view=sires&org=${org}&surf=${surf}&period=${per}`);
      const tbl = (rows, nm) => `<div class="tablewrap"><table class="qtable"><thead><tr><th class="name">Sire</th><th>Runners</th><th>Wins</th><th>Win %</th><th>Place %</th><th>ROI</th><th>A/E</th></tr></thead><tbody>
        ${rows.map((x) => `<tr><td class="name">${esc(x.sire)}</td><td>${x.n}</td><td>${x.w}</td><td>${pc(x.w, x.n)}</td><td>${pc(x.p, x.n)}</td><td>${roi(x)}</td><td>${ae(x)}</td></tr>`).join("")}</tbody></table></div>`;
      box.innerHTML = controls(false) + `<section class="panel"><div class="panelhead">Sires in Japan · ${org === "jra" ? "JRA" : "NAR"} · ${surf === "all" ? "turf & dirt" : surf.toLowerCase()}</div>${tbl(d.rows)}</section>
        <section class="panel"><div class="panelhead">The same sires' runners in Australia</div>${d.aus.length ? tbl(d.aus) : `<p class="pad">None of these sires has 10 or more runners in Australia in this time.</p>`}
        <p class="pad note">Sires with runners in Japan (and any marked "(JPN)") whose progeny race here, matched by name. Runs in Australia, all surfaces.</p></section>` + surfNote;
      bind(box);
    };
    const show = () => { $$("#jptabs button").forEach((b) => b.classList.toggle("active", b.dataset.t === tab));
      try { history.replaceState(null, "", tab === "overview" ? location.pathname : `?tab=${tab}`); } catch (e) { /* file:// */ }
      const box = $("#jpbody"); loading(box);
      ({ overview, people, bias, settle, secs, sires }[tab] || overview)(box).catch((e) => fail(box, e)); };
    $$("#jptabs button").forEach((b) => b.onclick = () => { tab = b.dataset.t; show(); });
    show();
  };
  // ---------------------------------------------- Europe: Britain, Ireland and France
  // ------------------------------------------------------------ month in review (Australia / Hong Kong / International)
  // The last 30 days: quick times (3+ lengths better than the average winner of that class at the track, distance and
  // going), races whose runners keep winning, our best-rated runs and hard-luck runs. Every horse shows where it's entered
  // next, and "Ones to watch" pulls the entered ones to the top for time-poor punters.
  pages["review"] = async function () {
    const REG = [["aus", "Australia"], ["hk", "Hong Kong"], ["intl", "International"]];
    let region = REG.some((r) => r[0] === qs("region")) ? qs("region") : "aus", st = "ALL", minWins = 4;
    $("#rvtabs").innerHTML = REG.map(([k, l]) => `<button data-g="${k}">${l}</button>`).join("");
    const show = async () => {
      $$("#rvtabs button").forEach((b) => b.classList.toggle("active", b.dataset.g === region));
      try { history.replaceState(null, "", region === "aus" ? location.pathname : `?region=${region}`); } catch (e) { /* file:// */ }
      const box = $("#rvbody"); loading(box);
      try { await drawReview(box, await get(`/api/month-review?region=${region}`)); } catch (e) { fail(box, e); }
    };
    $$("#rvtabs button").forEach((b) => b.onclick = () => { region = b.dataset.g; st = "ALL"; show(); });

    async function drawReview(box, R) {
      { const pic = (x) => x && isPicnic(x.track, x);
        R = { ...R, timed: (R.timed || []).filter((x) => !pic(x)), hot: (R.hot || []).filter((x) => !pic(x)), top: (R.top || []).filter((x) => !pic(x)),
          luck: (R.luck || []).filter((x) => !pic(x)), next: Object.fromEntries(Object.entries(R.next || {}).filter(([, n]) => !pic(n))) }; }
      // quick times: each timed run against the average winning time there (same figure as the form tables)
      const trs = [...new Set((R.timed || []).map((x) => String(x.track).toUpperCase()))];
      const A = Object.assign({}, ...(await Promise.all(Array.from({ length: Math.ceil(trs.length / 60) }, (_, i) =>
        get(`/api/avgtimes?tracks=${encodeURIComponent(trs.slice(i * 60, i * 60 + 60).join(","))}`).catch(() => ({}))))));
      const fast = (R.timed || []).map((x) => { const B = bestAvg(x, A, true), t = timeSecs(x.finish_time);
        return { ...x, L: B.a && B.a.n >= 3 && t !== null ? Math.round((B.a.avg - t) / SECS_PER_LENGTH * 10) / 10 : null, avg: B.a ? B.a.avg : null, avgN: B.a ? B.a.n : 0 }; })
        .filter((x) => x.L !== null && x.L >= FAST_MIN).sort((a, b) => b.L - a.L);
      // trials and jump-outs: each runner's time (its own, or the winner's plus its margin) against the average trial
      // winner at that venue and distance
      const TR = (R.trials || []).map((a) => ({ track: a[0], date: a[1], race: a[2], kind: a[3], distance: a[4], horse: a[5], horse_key: a[6], position: a[7], margin: a[8],
        t: Number(a[9]), own: a[10], state: a[11], trainer: a[12], track_condition: String(a[13] || "").split(" ")[0], track_condition_numeric: String(a[13] || "").split(" ")[1] || "" }));
      const ttrs = [...new Set(TR.map((x) => String(x.track).toUpperCase()))];
      const AT = Object.assign({}, ...(await Promise.all(Array.from({ length: Math.ceil(ttrs.length / 60) }, (_, i) =>
        get(`/api/avgtimes?table=trials&tracks=${encodeURIComponent(ttrs.slice(i * 60, i * 60 + 60).join(","))}`).catch(() => ({}))))));
      // the worker sends each one's lengths against the average trial winner there (a[14]); the page's own sum is the fallback
      TR.forEach((x, i) => { const a = (R.trials || [])[i];
        if (a && a.length > 14 && a[14] !== null) { x.L = a[14]; x.avgN = a[15]; x.avg = a[16]; return; }
        const B = bestAvg(x, AT, false); x.L = B.a && B.a.n >= 3 ? Math.round((B.a.avg - x.t) / SECS_PER_LENGTH * 10) / 10 : null; x.avg = B.a ? B.a.avg : null; x.avgN = B.a ? B.a.n : 0; });
      const trialFast = TR.filter((x) => x.L !== null).sort((a, b) => b.L - a.L);
      const NEXT = R.next || {};
      const nextTxt = (k) => { const n = NEXT[k]; if (!n) return `<span class="mini">—</span>`;
        return `<a class="nextchip" href="${raceURL(n)}" title="Entered to run next">${esc(fmtDate(n.date))} ${esc(n.venue || track(n.track).name)} R${n.race}${n.distance ? ` <small>${esc(n.distance)}m</small>` : ""}</a>`; };
      const runTxt = (x) => `<a href="${raceURL(x)}">${esc(fmtDate(x.date))} ${esc(track(x.track, x).name)} R${x.race}</a>`;
      const inSt = (x) => st === "ALL" || String(x.state || "").toUpperCase() === st;
      const fin = (x) => `${posLabel(x)}${pos(x) > 1 && x.margin ? ` <span class="mini">${esc(String(x.margin).replace(/L$/i, ""))}L</span>` : ""}`;
      const cls = (x) => esc(classLabel(x) || "");
      const gs = (x) => esc(goingShort(x.track_condition, x.track_condition_numeric) || "");

      // which lists each horse is on (quick times, a winners-out race it hasn't run from yet, best rated, hard luck):
      // on two or more, it gets a * beside its name everywhere on the page
      const lists = {};
      const onList = (k, l) => (lists[k] ||= new Set()).add(l);
      fast.forEach((x) => onList(x.horse_key, "fast")); trialFast.filter((x) => x.L >= FAST_MIN).forEach((x) => onList(x.horse_key, "trial")); (R.hot || []).forEach((h) => h.yet.forEach((y) => onList(y.horse_key, "hot")));
      (R.top || []).forEach((x) => onList(x.horse_key, "top")); (R.luck || []).forEach((x) => onList(x.horse_key, "luck"));
      const star = (k) => (lists[k] && lists[k].size >= 2 ? `<sup class="rvstar" title="On ${lists[k].size} of this page's lists">*</sup>` : "");
      const bestL = {}; fast.forEach((x) => { if (!(bestL[x.horse_key] >= x.L)) bestL[x.horse_key] = x.L; });
      // ones to watch: one line per reason for every horse that is entered to run, fastest horses first (the freaks rise
      // to the top), then the rest by soonest race
      const rows = [];
      const at = (x) => `<a href="${x.kind ? `trials.html?date=${x.date}&track=${encodeURIComponent(x.track)}#heat${x.race}` : raceURL(x)}">${esc(track(x.track, x).name)} ${x.kind ? "Heat " : "R"}${x.race}, ${esc(fmtDate(x.date))}</a>${x.position ? ` <span class="mini">(${posLabel(x)})</span>` : ""}`;
      const addRow = (k, horse, kind, cls, txt, x, val) => { if (!NEXT[k]) return;
        rows.push({ k, horse, kind, val, n: NEXT[k], why: `<span class="tag ${cls}">${txt}</span>`, where: at(x),
          sts: new Set([track(NEXT[k].track).state, String(x.state || track(x.track, x).state || "").toUpperCase()]) }); };
      fast.forEach((x) => addRow(x.horse_key, x.horse, 0, "t-fast", `⏱ Quick time +${x.L.toFixed(1)}L`, x, x.L));
      (R.top || []).forEach((x) => addRow(x.horse_key, x.horse, 1, "t-top", `★ Rated ${Math.round(x.rating)}`, x, x.rating));
      { const seen = new Set(); trialFast.filter((x) => x.L >= FAST_MIN && !seen.has(x.horse_key) && seen.add(x.horse_key)).forEach((x) =>
        addRow(x.horse_key, x.horse, 1.5, "t-trial", `${x.kind === "J" ? "⚡ Jump-out" : "⚡ Trial"} +${x.L.toFixed(1)}L`, { ...x, race_name: "" }, x.L)); }
      (R.hot || []).forEach((h) => h.yet.forEach((y) => addRow(y.horse_key, y.horse, 2, "t-hot", `🔥 Race with ${h.winners} winners out`, { ...h, position: y.position }, h.winners)));
      (R.luck || []).forEach((x) => addRow(x.horse_key, x.horse, 3, "t-luck", `⚠ Hard luck${x.trouble && x.trouble.length ? ": " + esc(x.trouble.slice(0, 2).join(", ")) : ""}`, x, x.trouble.length));
      const bl = (r) => bestL[r.k] ?? -99;
      const watch = rows.sort((a, b) => bl(b) - bl(a) || a.kind - b.kind || (b.val || 0) - (a.val || 0)
        || a.n.date.localeCompare(b.n.date) || String(a.n.start_time || "").localeCompare(String(b.n.start_time || "")));

      const stBar = region !== "aus" ? "" : `<div class="filters rvstates"><span class="mini">State:</span>${["ALL", "VIC", "NSW", "QLD", "SA", "WA", "TAS"].map((s) => `<button class="filter${s === st ? " active" : ""}" data-st="${s}">${s === "ALL" ? "All states" : s}</button>`).join("")}</div>`;
      const sec = (id, title, sub, inner) => `<section class="panel rvsec" id="${id}"><div class="panelhead"><h2>${title}</h2><span class="mini">${sub}</span></div>${inner}</section>`;
      const empty = (t) => `<p class="pad mini">${t}</p>`;
      const draw = () => {
        const W = watch.filter((w) => st === "ALL" || w.sts.has(st));
        const F = fast.filter(inSt).slice(0, 50), H = (R.hot || []).filter(inSt).filter((h) => h.winners >= minWins).slice(0, 50);
        const T = (R.top || []).filter(inSt).slice(0, 50), L = (R.luck || []).filter(inSt).slice(0, 50);
        box.innerHTML = `<p class="sub">${esc(fmtDate(R.since))} to ${esc(fmtDate(R.until))} · ${(R.races || 0).toLocaleString()} races, ${(R.runs || 0).toLocaleString()} runners</p>
          ${stBar}
          <nav class="rvjump mini"><a href="#rv-watch">Coming up (${new Set(W.map((w) => w.k)).size} horses)</a> · <a href="#rv-fast">Quick times (${fast.filter(inSt).length})</a> · ${region === "aus" ? `<a href="#rv-trials">Trials & jump-outs</a> · ` : ""}<a href="#rv-hot">Races producing winners</a> · <a href="#rv-top">Best rated runs</a> · <a href="#rv-luck">Hard luck</a></nav>
          ${sec("rv-watch", "Coming up: horses from this month's lists", `every meeting ahead with a horse from the lists below, state by state · click a venue for its runners · one line per reason · * = on two or more lists`, (() => {
            if (!W.length) return empty(st === "ALL" ? "None of this month's horses are in a field yet. Fields usually go up 2–4 days out." : `None for ${st} yet. Fields usually go up 2–4 days out.`);
            // meetings ahead (date + track), soonest first; Australian meetings under their state
            const meets = {};
            W.forEach((w) => { const n = w.n, key = n.date + "|" + n.track; (meets[key] ||= { n, rows: [], first: n.start_time || "" }).rows.push(w);
              if (n.start_time && (!meets[key].first || n.start_time < meets[key].first)) meets[key].first = n.start_time; });
            const ML = Object.values(meets).sort((a, b) => a.n.date.localeCompare(b.n.date) || String(a.first).localeCompare(String(b.first)));
            const stOf = (m) => region === "aus" ? (track(m.n.track).state || "Other") : "";
            const ORDER = ["VIC", "NSW", "QLD", "SA", "WA", "TAS", "ACT", "NT"];
            const groups = {}; ML.forEach((m) => (groups[stOf(m)] ||= []).push(m));
            const gk = Object.keys(groups).sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
            const meetBox = (m) => { const horses = new Set(m.rows.map((w) => w.k)).size, q = new Set(m.rows.filter((w) => /⏱|⚡/.test(w.why)).map((w) => w.k)).size;
              const rows = [...m.rows].sort((a, b) => (num(a.n.race) || 99) - (num(b.n.race) || 99) || (num(a.n.number) || 99) - (num(b.n.number) || 99) || a.horse.localeCompare(b.horse) || a.kind - b.kind);
              return `<details class="tvenue"><summary><b>${esc((m.n.venue || track(m.n.track).name).toUpperCase())}</b> <span class="mini">${esc(fmtDate(m.n.date))} · ${horses} horse${horses === 1 ? "" : "s"}${q ? ` · <b class="lswyes">${q} quick</b>` : ""}</span></summary>
                <div class="tablewrap"><table><thead><tr><th>Race</th><th>No.</th><th class="name">Horse</th><th class="name">Why</th><th class="name">Where</th></tr></thead><tbody>
                ${rows.map((w, i) => { const again = i && rows[i - 1].k === w.k;     // a horse's second reason: race, number and name once only
                  return `<tr class="${again ? "again" : "first"}">${again ? `<td></td><td></td><td></td>` : `<td><a href="${raceURL(w.n)}">R${w.n.race}</a>${w.n.start_time ? ` <span class="mini">${esc(fmtTime(w.n.start_time))}</span>` : ""}</td><td>${w.n.number ? `<b>${esc(w.n.number)}</b>` : "—"}</td><td class="name"><a href="${horseURL(w.horse)}"><b>${esc(w.horse)}</b></a>${star(w.k)}</td>`}<td class="name">${w.why}</td><td class="name">${w.where}</td></tr>`; }).join("")}</tbody></table></div></details>`; };
            return `<div class="tvenues">${gk.map((g) => `${g ? `<h3 class="rvstate">${esc(g)}</h3>` : ""}${groups[g].map(meetBox).join("")}`).join("")}</div>`; })())}
          ${sec("rv-fast", "Quick times", `ran ${FAST_MIN}+ lengths quicker than the average winner of that class at the track, distance and going (win or lose)`, F.length ? `<div class="tablewrap"><table><thead><tr><th>vs average</th><th class="name">Horse</th><th class="name">Race</th><th>Dist</th><th>Going</th><th>Class</th><th>Finish</th><th>Time</th><th>SP</th><th>Runs next</th></tr></thead><tbody>
            ${F.map((x) => `<tr><td><b class="lswyes">+${x.L.toFixed(1)}L</b></td><td class="name"><a href="${horseURL(x.horse, x)}"><b>${esc(x.horse)}</b></a>${star(x.horse_key)}</td><td class="name">${runTxt(x)}</td><td>${esc(x.distance || "")}m</td><td>${gs(x)}</td><td>${cls(x)}</td><td>${fin(x)}</td>
              <td title="Average winner here: ${x.avg ? Math.floor(x.avg / 60) + ":" + (x.avg % 60).toFixed(2).padStart(5, "0") : "?"} from ${x.avgN} races">${esc(runTime(x.finish_time))}</td><td>${dash(x.starting_odds)}</td><td>${nextTxt(x.horse_key)}</td></tr>`).join("")}</tbody></table></div>`
            : empty("No quick times this month" + (st === "ALL" ? "." : " in " + st + ".")))}
          ${region !== "aus" ? "" : sec("rv-trials", "Trials & jump-outs: best of the month", `every trial and jump-out in the last 30 days (${(R.trialRows || 0).toLocaleString()} runners read, ${TR.length.toLocaleString()} timed and close to the winner, ${trialFast.length.toLocaleString()} with an average to compare)${R.trialNote ? " · " + esc(R.trialNote) : ""} · venue by venue · ⚡ = ${FAST_MIN}+ lengths quicker than the average trial winner there`, (() => {
            const T = trialFast.filter(inSt); if (!T.length) return empty("No timed trials or jump-outs this month" + (st === "ALL" ? "." : " in " + st + "."));
            const byV = {}; T.forEach((x) => (byV[x.track] ||= []).push(x));
            const vs = Object.entries(byV).sort((a, b) => track(a[0]).name.localeCompare(track(b[0]).name));
            return `<div class="tvenues">${vs.map(([t, l]) => { const q = l.filter((x) => x.L >= FAST_MIN).length, days = new Set(l.map((x) => x.date)).size;
              return `<details class="tvenue"><summary><b>${esc(track(t, l[0]).name.toUpperCase())}</b> <span class="mini">${days} meeting${days === 1 ? "" : "s"} · ${q ? `<b class="lswyes">${q} ⚡</b> · ` : ""}best ${l[0].L > 0 ? "+" : ""}${l[0].L.toFixed(1)}L ${esc(l[0].horse)}</span></summary>
                <div class="tablewrap"><table><thead><tr><th>vs average</th><th class="name">Horse</th><th class="name">Heat</th><th>Dist</th><th>Finish</th><th>Time</th><th>Runs next</th></tr></thead><tbody>
                ${l.slice(0, 40).map((x) => `<tr><td><b class="${x.L >= FAST_MIN ? "lswyes" : ""}">${x.L >= FAST_MIN ? "⚡ " : ""}${x.L > 0 ? "+" : ""}${x.L.toFixed(1)}L</b></td>
                  <td class="name"><a href="${horseURL(x.horse)}"><b>${esc(x.horse)}</b></a>${star(x.horse_key)}</td>
                  <td class="name"><a href="trials.html?date=${x.date}&track=${encodeURIComponent(x.track)}#heat${x.race}">${esc(fmtDate(x.date))} Heat ${x.race}</a>${x.kind === "J" ? ' <span class="pill">Jump-out</span>' : ""}</td>
                  <td>${esc(x.distance || "")}m</td><td>${fin(x)}</td><td title="${x.own ? "Its own time" : "Worked out from the winner's time and its margin (0.17s a length)"}">${x.own ? "" : "≈"}${x.t.toFixed(2)}</td><td>${nextTxt(x.horse_key)}</td></tr>`).join("")}</tbody></table></div></details>`; }).join("")}</div>`; })())}
          ${sec("rv-hot", "Races producing winners", `races this month whose runners have since won, ${minWins}+ winners
            <span class="seg">${[3, 4, 5].map((n) => `<button class="filter small${n === minWins ? " active" : ""}" data-mw="${n}">${n}+</button>`).join("")}</span>`, H.length ? `<div class="hotlist">
            ${H.map((h) => `<div class="hotrace"><div class="hothead"><a href="${raceURL(h)}"><b>${esc(fmtDate(h.date))} ${esc(track(h.track, h).name)} R${h.race}</b></a>
                <span class="mini">${esc(h.distance || "")}m · ${cls(h)} · ${gs(h)}</span><span class="hotcount"><b>${h.winners}</b> winners from ${h.ran} to run again (field ${h.field})</span></div>
              <div class="mini"><b>Won since:</b> ${h.won.map((w) => `<a href="${horseURL(w.horse)}">${esc(w.horse)}</a>${star(w.horse_key)} (${posLabel(w)} here → won ${esc(fmtDate(w.first.date))} ${esc(track(w.first.track).name)}${w.wins > 1 ? `, ${w.wins} wins` : ""})`).join(" · ")}</div>
              ${h.yet.length ? `<div class="mini"><b>Yet to run again:</b> ${h.yet.map((y) => `<a href="${horseURL(y.horse)}">${esc(y.horse)}</a>${star(y.horse_key)} (${posLabel(y)})${NEXT[y.horse_key] ? " " + nextTxt(y.horse_key) : ""}`).join(" · ")}</div>` : ""}</div>`).join("")}</div>`
            : empty(`No race this month has produced ${minWins} winners yet${st === "ALL" ? "" : " in " + st}.${minWins > 3 ? " Try 3+." : ""}`))}
          ${sec("rv-top", "Best rated runs", "our highest ratings this month, win or lose", T.length ? `<div class="tablewrap"><table><thead><tr><th>Rating</th><th class="name">Horse</th><th class="name">Race</th><th>Dist</th><th>Going</th><th>Class</th><th>Finish</th><th>SP</th><th>Runs next</th></tr></thead><tbody>
            ${T.map((x) => `<tr><td><b>${Math.round(x.rating)}</b></td><td class="name"><a href="${horseURL(x.horse, x)}"><b>${esc(x.horse)}</b></a>${star(x.horse_key)}</td><td class="name">${runTxt(x)}</td><td>${esc(x.distance || "")}m</td><td>${gs(x)}</td><td>${cls(x)}</td><td>${fin(x)}</td><td>${dash(x.starting_odds)}</td><td>${nextTxt(x.horse_key)}</td></tr>`).join("")}</tbody></table></div>`
            : empty("No ratings for this month here yet."))}
          ${sec("rv-luck", "Hard luck", "beaten 4 lengths or less with trouble in the stewards' report", L.length ? `<div class="tablewrap"><table><thead><tr><th class="name">Horse</th><th class="name">Race</th><th>Finish</th><th>SP</th><th class="name">Stewards</th><th>Runs next</th></tr></thead><tbody>
            ${L.map((x) => `<tr><td class="name"><a href="${horseURL(x.horse, x)}"><b>${esc(x.horse)}</b></a>${star(x.horse_key)}</td><td class="name">${runTxt(x)} <span class="mini">${esc(x.distance || "")}m ${cls(x)}</span></td><td>${fin(x)}</td><td>${dash(x.starting_odds)}</td>
              <td class="name mini stewcell">${x.trouble.map((t) => `<span class="tag t-luck">${esc(t)}</span>`).join(" ")} <span title="${esc(x.comment)}">${esc(x.comment.length > 160 ? x.comment.slice(0, 157) + "…" : x.comment)}</span></td><td>${nextTxt(x.horse_key)}</td></tr>`).join("")}</tbody></table></div>`
            : empty(region === "aus" ? "No hard-luck runs found in the stewards' reports this month." : "Stewards' reports are mostly Australian, so there may be few or none here."))}`;
        $$("[data-st]", box).forEach((b) => b.onclick = () => { st = b.dataset.st; draw(); });
        $$("[data-mw]", box).forEach((b) => b.onclick = () => { minWins = Number(b.dataset.mw); draw(); });
      };
      draw();
    }
    show();
  };
  pages["europe"] = async function () {
    const TABS = [["next", "Next 2 days"], ["people", "Jockeys & trainers"], ["draw", "Draw bias"]];
    let tab = TABS.some((t) => t[0] === qs("tab")) ? qs("tab") : "next";
    $("#eutabs").innerHTML = TABS.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? "active" : ""}">${l}</button>`).join("");
    const show = () => { $$("#eutabs button").forEach((b) => b.classList.toggle("active", b.dataset.t === tab));
      try { history.replaceState(null, "", tab === "next" ? location.pathname : `?tab=${tab}`); } catch (e) { /* file:// */ }
      const box = $("#eubody"); loading(box);
      (tab === "next" ? euNext(box) : tab === "people" ? euPeople(box) : euDraw(box)).catch((e) => fail(box, e)); };
    $$("#eutabs button").forEach((b) => b.onclick = () => { tab = b.dataset.t; show(); });
    show();
  };
  const EU_FLAG = { GBR: "🇬🇧", GB: "🇬🇧", IRL: "🇮🇪", IRE: "🇮🇪", FRA: "🇫🇷", FR: "🇫🇷" };
  const dirTxt = (code) => { const d = euDir({ track: code }); return d === "R" ? "right-handed" : d === "L" ? "left-handed" : d === "S" ? "straight" : ""; };
  async function euNext(box) {
    const d = await get("/api/eu-hub");
    if (!d.races || !d.races.length) { box.innerHTML = `<section class="panel pad">No British, Irish or French fields are in yet for the next two days.</section>`; return; }
    const meets = {}; d.races.forEach((r) => { const k = r.date + "|" + r.track; (meets[k] ||= { date: r.date, track: r.track, venue: r.venue, country: r.country, races: [] }).races.push(r); });
    const list = Object.values(meets).sort((a, b) => String(a.races[0].start || "").localeCompare(String(b.races[0].start || "")));
    const byDay = {}; list.forEach((m) => (byDay[m.date] ||= []).push(m));
    box.innerHTML = Object.entries(byDay).map(([day, ms]) => `<section class="panel"><div class="panelhead">${day === d.today ? "Tonight" : "Tomorrow night"} · ${fmtDate(day, true)} <span class="mini">· Melbourne times · ${ms.length} meeting${ms.length === 1 ? "" : "s"}</span></div>
      <div class="eumeets">${ms.map((m) => { const t = track(m.track, { venue_name: m.venue, venue_country: m.country }), dir = dirTxt(m.track);
        return `<div class="eumeet"><div class="eumh"><span>${EU_FLAG[String(m.country).toUpperCase()] || ""} <b>${esc(t.name || m.venue || m.track)}</b></span>
          <a class="btn primary" href="${meetingURL(m.track, m.date)}">Form Guide →</a></div>
          <div class="mini">${[m.races[0].going, dir && dir[0].toUpperCase() + dir.slice(1), `${m.races.length} races`, m.races[0].start && "first " + fmtTime(m.races[0].start)].filter(Boolean).map(esc).join(" · ")}</div>
          <table class="eurtab"><tbody>${m.races.map((r) => `<tr><td><a href="${raceURL({ track: m.track, date: m.date, race: r.race })}"><b>R${r.race}</b></a></td><td>${esc(fmtTime(r.start) || "—")}</td>
            <td class="name">${esc(raceName(r.name) || "")}<div class="mini">${[r.distance && parseInt(r.distance, 10) + "m", r.class, r.runners && r.runners + " runners"].filter(Boolean).map(esc).join(" · ")}</div></td></tr>`).join("")}</tbody></table></div>`; }).join("")}</div></section>`).join("")
      + `<p class="note pad">Times are Melbourne time. Every race opens in the full form guide: ratings, speed maps (the right way round for each track), J &amp; T stats, Form Out and form from Sporting Life for horses that raced elsewhere in Europe.</p>`;
  }
  async function euPeople(box) {
    const [J, T] = await Promise.all(["jockey", "trainer"].map((w) => get(`/api/jt-leaders?v=4&who=${w}&state=EUR&region=all`)));
    const pct = (w, r) => r ? Math.round(1000 * w / r) / 10 : 0;
    const tbl = (D, who) => { const rows = (D.rows || []).filter((x) => x.y.r >= 50).sort((a, b) => b.y.w - a.y.w).slice(0, 20);
      return `<section class="panel"><div class="panelhead rowbetween"><span>Leading ${who}s · Britain, Ireland &amp; France · 12 months</span><a class="btn" href="person.html?who=${who}&state=EUR&board=hot">Full boards →</a></div>
        <div class="tablewrap"><table class="rtable"><thead><tr><th>#</th><th class="name">${who === "jockey" ? "Jockey" : "Trainer"}</th><th>Wins</th><th>${who === "jockey" ? "Rides" : "Runners"}</th><th>Win %</th><th>Last 50</th><th>ROI</th></tr></thead><tbody>
        ${rows.map((x, i) => `<tr><td class="mini">${i + 1}</td><td class="name"><a href="${personURL(who, x.name)}"><b>${esc(pname(x.name))}</b></a></td><td><b>${x.y.w}</b></td><td>${x.y.r}</td>
          <td>${pct(x.y.w, x.y.r)}%</td><td>${x.l50.r ? `${x.l50.w}/${x.l50.r} <span class="mini">${pct(x.l50.w, x.l50.r)}%</span>` : "—"}</td>
          <td>${x.y.roi === null || x.y.roi === undefined ? "—" : `<span class="${x.y.roi >= 0 ? "pos" : "neg"}">${x.y.roi > 0 ? "+" : ""}${x.y.roi.toFixed(1)}%</span>`}</td></tr>`).join("") || `<tr><td colspan="7">Nothing yet.</td></tr>`}</tbody></table></div></section>`; };
    box.innerHTML = `<div class="eutwo">${tbl(J, "jockey")}${tbl(T, "trainer")}</div><p class="note pad">Sorted by wins over 12 months (50+ rides or runners). The full boards have GB, IRE and FR on their own, last 50 / 150, combinations and first-up trainers.</p>`;
  }
  async function euDraw(box) {
    let D = null;
    for (let k = 0; k < 20 && !D; k++) { const r = await get("/api/eu-hub?draw=1");
      if (r.building) { box.innerHTML = `<section class="panel pad mini">Adding up 12 months of flat races, a month at a time… ${r.done} of ${r.of} months done.</section>`; await new Promise((ok) => setTimeout(ok, 1500)); continue; }
      D = r; }
    if (!D) { box.innerHTML = `<section class="panel pad">Still adding up. Try again in a minute.</section>`; return; }
    const g = {}; D.rows.forEach((x) => { const k = x.track + "|" + x.band; (g[k] ||= { track: x.track, band: x.band, parts: {}, races: 0 }).parts[x.part] = x; g[k].races = Math.max(g[k].races, x.tr); });
    const BANDS = [["all", "All trips"], ["sprint", "Sprints (to 1300m)"], ["mile", "1301–1800m"], ["middle", "1800m+"]];
    let band = "all", minR = 20;
    const draw = () => {
      const rows = Object.values(g).filter((x) => (band === "all" || x.band === band) && x.races >= minR).map((x) => {
        const tot = ["low", "middle", "high"].reduce((a, p) => ({ n: a.n + (x.parts[p]?.tn || 0), w: a.w + (x.parts[p]?.tw || 0) }), { n: 0, w: 0 });
        const base = tot.n ? tot.w / tot.n : 0;
        const iv = (p) => { const z = x.parts[p]; return z && z.tn && base ? (z.tw / z.tn) / base : null; };
        const ivs = { low: iv("low"), middle: iv("middle"), high: iv("high") };
        const best = Object.entries(ivs).filter(([, v]) => v !== null).sort((a, b) => b[1] - a[1])[0];
        return { ...x, ivs, best, spread: Math.max(...Object.values(ivs).filter((v) => v !== null)) - Math.min(...Object.values(ivs).filter((v) => v !== null)) };
      }).sort((a, b) => b.spread - a.spread);
      const cell = (x, p) => { const z = x.parts[p], v = x.ivs[p]; if (!z) return "<td>—</td>";
        const bg = v >= 1.25 ? "rgba(22,163,74,.22)" : v <= 0.75 ? "rgba(220,38,38,.16)" : "transparent";
        return `<td style="background:${bg}"><b>${v === null ? "—" : v.toFixed(2)}</b><div class="mini">${z.tw}/${z.tn} · ${Math.round(1000 * z.tw / z.tn) / 10}%</div></td>`; };
      $("#eudrawb").innerHTML = rows.map((x) => { const t = track(x.track), dir = dirTxt(x.track);
        return `<tr><td class="name"><b>${esc(t.name || x.track)}</b>${dir ? ` <span class="mini">${dir}</span>` : ""}</td><td>${esc(BANDS.find((b) => b[0] === x.band)[1])}</td><td>${x.races}</td>
          ${cell(x, "low")}${cell(x, "middle")}${cell(x, "high")}<td>${x.best && x.best[1] >= 1.2 ? `<b class="pos">${x.best[0] === "low" ? "Low" : x.best[0] === "high" ? "High" : "Middle"}</b>` : `<span class="mini">None</span>`}</td></tr>`; }).join("")
        || `<tr><td colspan="7">No track with ${minR}+ races here.</td></tr>`;
    };
    box.innerHTML = `<section class="panel"><div class="panelhead rowbetween"><span>Draw bias · flat races, 8+ runners · since ${fmtDate(D.since + "-01", true)}</span><span class="mini">strongest first</span></div>
      <div class="pad jtctl"><div class="filters" id="euband">${BANDS.map(([k, l]) => `<button class="filter${k === band ? " active" : ""}" data-v="${k}">${l}</button>`).join("")}</div>
        <label class="mini">at least <select id="eumin">${[10, 20, 40, 80].map((n) => `<option${n === minR ? " selected" : ""}>${n}</option>`).join("")}</select> races</label></div>
      <div class="tablewrap"><table class="rtable"><thead><tr><th class="name">Track</th><th>Trip</th><th>Races</th><th title="Stalls in the lowest third of the field">Low draw</th><th>Middle</th><th title="Stalls in the highest third">High draw</th><th>Favoured</th></tr></thead><tbody id="eudrawb"></tbody></table></div>
      <p class="note pad">Each figure is an impact value: how often that third of the draw won compared with its fair share (1.00 = fair, 1.30 = 30% more winners than its share). Green = 1.25 or more, red = 0.75 or less. Under the figure: wins / runners and win %. Small samples swing a lot, so lean on the tracks with plenty of races.</p></section>`;
    $$("#euband .filter").forEach((b) => b.onclick = () => { band = b.dataset.v; $$("#euband .filter").forEach((x) => x.classList.toggle("active", x === b)); draw(); });
    $("#eumin").onchange = () => { minR = Number($("#eumin").value); draw(); };
    draw();
  }
  const hkName = (t) => /^(HV|HVLY|happy)/i.test(t || "") ? "Happy Valley" : /^(ST|SHTN|sha)/i.test(t || "") ? "Sha Tin" : track(t).name;
  const hkTrip = (x) => `${x.course === "HV" ? "HV" : "ST"}${x.surf === "AWT" ? " AWT" : ""} ${x.dist || ""}m`;
  const hkPct = (v) => v === null || v === undefined ? "—" : `${v}%`;
  const hkAE = (v) => v === null || v === undefined ? "—" : `<span class="${v >= 1.1 ? "pos" : v <= 0.85 ? "neg" : ""}">${v.toFixed(2)}</span>`;
  const hkROI = (v) => v === null || v === undefined ? "—" : `<span class="${v >= 0 ? "pos" : "neg"}">${v > 0 ? "+" : ""}${v}%</span>`;
  const hkOrd = (p, f) => !p ? "—" : `${p === 1 ? `<b class="pos">1st</b>` : p + ["th", "st", "nd", "rd"][(p % 100 > 10 && p % 100 < 14) || p % 10 > 3 ? 0 : p % 10]}${f ? `<span class="mini">/${f}</span>` : ""}`;
  const hkPar = (v) => v === null || v === undefined ? "" : `<span class="mini ${v >= 0.2 ? "pos" : v <= -0.2 ? "neg" : ""}">${v > 0 ? "−" : "+"}${Math.abs(v).toFixed(2)}</span>`;
  const hkSP = (v) => v ? "$" + Number(v).toFixed(v >= 10 ? 0 : 1) : "—";
  const hkHorse = (x) => `<a href="${horseURL(x.horse, { track: x.track || "SHTN" })}"><b>${esc(x.horse)}</b></a>`;
  const hkRace = (x, txt) => x.track && x.date ? `<a href="${raceURL(x)}">${txt}</a>` : txt;
  const hkPeriods = (cur, on) => `<div class="tabs hkper">${[["season", "This season"], ["365", "12 months"], ["730", "2 years"]].map(([k, l]) => `<button data-p="${k}" class="${k === cur ? "active" : ""}">${l}</button>`).join("")}</div>`;
  const hkPerWire = (on) => $$(".hkper button").forEach((b) => b.onclick = () => on(b.dataset.p));

  // the form guide: the next Hong Kong meeting's races (each opens the standard form guide) and the angles worth knowing
  async function hkFormTab(box) {
    const d = await get("/api/hk?view=form");
    if (!d.date || !d.races.length) { box.innerHTML = `<section class="panel pad">No Hong Kong fields are in yet. They usually land two days before the meeting.</section>`; return; }
    const tk = d.races[0].track, name = hkName(tk);
    const angles = d.races.flatMap((r) => r.runners.filter((x) => !x.scratched && (x.flags.length || x.former)).map((x) => ({ r, x })));
    const pill = (f) => `<span class="hkflag${/Down|winner|Eye/.test(f) ? " good" : /Up in/.test(f) ? " warn" : ""}">${esc(f)}</span>`;
    box.innerHTML = `<section class="panel"><div class="panelhead rowbetween"><span>${esc(name)} · ${fmtDate(d.date, true)}</span>
        <a class="btn primary" href="${meetingURL(tk, d.date)}">Form Guide →</a></div>
      <div class="tablewrap"><table><thead><tr><th>Race</th><th>Time</th><th class="name">Race</th><th>Distance</th><th>Class</th><th>Runners</th><th></th></tr></thead><tbody>
      ${d.races.map((r) => `<tr><td><b>R${r.race}</b></td><td>${r.start ? hkTime(r.start).replace(/^ · /, "") : "—"}</td><td class="name">${esc(r.name || "")}</td>
        <td>${r.dist ? r.dist + "m" : "—"}${r.surf === "AWT" ? ` <span class="mini">AWT</span>` : ""}</td><td>${esc(r.cls || r.class || "—")}</td><td>${r.runners.filter((x) => !x.scratched).length}</td>
        <td><a class="btn" href="${raceURL({ track: tk, date: d.date, race: r.race })}">Form Guide →</a></td></tr>`).join("")}</tbody></table></div></section>
      <section class="panel"><div class="panelhead">Angles at ${esc(name)} <span class="mini">· ${angles.length} runner${angles.length === 1 ? "" : "s"}</span></div>
      <div class="tablewrap"><table><thead><tr><th>Race</th><th>No.</th><th class="name">Horse</th><th class="name">Angles</th><th>Barrier</th><th>Days</th><th title="Best last 400m in its last 4 starts, vs the usual for the course, surface and trip">Best L400</th><th class="name">Jockey</th><th class="name">Trainer</th></tr></thead><tbody>
      ${angles.map(({ r, x }) => `<tr><td><a href="${raceURL({ track: tk, date: d.date, race: r.race })}">R${r.race}</a></td><td><b>${esc(x.number || "")}</b></td>
        <td class="name"><a href="${horseURL(x.horse, { track: tk })}"><b>${esc(x.horse)}</b></a>${x.former ? `<div class="mini hkwas">was <a href="${horseURL(x.former.name)}">${esc(x.former.name)}</a>${x.former.tag ? ` (${esc(x.former.tag)})` : ""}</div>` : ""}</td>
        <td class="name">${x.flags.map(pill).join(" ") || "—"}</td><td>${x.barrier ?? "—"}${x.bar_bias ? `<div class="mini">A/E ${hkAE(x.bar_bias.ae)}</div>` : ""}</td><td>${x.days ?? "—"}</td>
        <td>${x.best_vs_par === null ? "—" : `${x.best_vs_par > 0 ? "−" : "+"}${Math.abs(x.best_vs_par).toFixed(2)}s`}</td>
        <td class="name">${personLink("jockey", x.jockey)}</td><td class="name">${personLink("trainer", x.trainer)}</td></tr>`).join("") || `<tr><td colspan="9">Nothing stands out yet.</td></tr>`}</tbody></table></div></section>
      <p class="note">The full form for every runner, speed maps, J &amp; T stats and fast times are in the Form Guide, the same as for Australian meetings.</p>`;
  }

  // jockeys & trainers
  async function hkPeopleTab(box, per = "season", who = "jockeys") {
    const d = await get(`/api/hk?view=people&period=${per}`);
    let sortK = "Wins", dir = -1;
    const cols = [["Name", (p) => p.name, (p) => `<a href="${personURL(who === "jockeys" ? "jockey" : "trainer", p.name)}"><b>${esc(p.name)}</b></a>`, "name"],
      ["Runs", (p) => p.runs, (p) => p.runs], ["Wins", (p) => p.wins, (p) => `${p.wins}-${p.seconds}-${p.thirds}`], ["Win %", (p) => p.win_pct, (p) => hkPct(p.win_pct)],
      ["Place %", (p) => p.place_pct, (p) => hkPct(p.place_pct)], ["ROI", (p) => p.roi ?? -999, (p) => hkROI(p.roi)], ["A/E", (p) => p.ae ?? 0, (p) => hkAE(p.ae)],
      ["Sha Tin", (p) => p.st.win_pct, (p) => p.st.runs ? `${p.st.wins}/${p.st.runs} <span class="mini">${p.st.win_pct}%</span>` : "—"],
      ["Happy Valley", (p) => p.hv.win_pct, (p) => p.hv.runs ? `${p.hv.wins}/${p.hv.runs} <span class="mini">${p.hv.win_pct}%</span>` : "—"],
      ["Last 30 days", (p) => p.last30.ae ?? -1, (p) => p.last30.runs ? `${p.last30.wins}/${p.last30.runs} <span class="mini">A/E ${hkAE(p.last30.ae)}</span>` : "—"],
      ["On favourites", (p) => p.fav.win_pct, (p) => p.fav.runs ? `${p.fav.wins}/${p.fav.runs} <span class="mini">${p.fav.win_pct}%</span>` : "—"],
      ["$10+ shots", (p) => p.longshots.ae ?? -1, (p) => p.longshots.runs ? `${p.longshots.wins}/${p.longshots.runs} <span class="mini">A/E ${hkAE(p.longshots.ae)}</span>` : "—"]];
    const list = (l, t) => `<div class="abox"><h3>${t}</h3>${l.length ? `<ol>${l.map((p) => `<li><b>${esc(p.name)}</b> <span class="mini">${p.last30.wins}/${p.last30.runs} · A/E ${p.last30.ae.toFixed(2)}</span></li>`).join("")}</ol>` : `<p class="mini">Not enough rides.</p>`}</div>`;
    box.innerHTML = `${hkPeriods(per)}
      <section class="panel"><div class="panelhead">In form and out of form · last 30 days</div><div class="abest">
        ${list(d.hot_jockeys, "Hot jockeys")}${list(d.cold_jockeys, "Cold jockeys")}${list(d.hot_trainers, "Hot stables")}${list(d.cold_trainers, "Cold stables")}</div></section>
      <section class="panel"><div class="tabs" id="hkwho"><button data-w="jockeys" class="${who === "jockeys" ? "active" : ""}">Jockeys</button><button data-w="trainers" class="${who === "trainers" ? "active" : ""}">Trainers</button></div>
        <div class="tablewrap"><table class="rtable"><thead id="hkph"></thead><tbody id="hkpb"></tbody></table></div></section>
      <section class="panel"><div class="panelhead">Jockey &amp; trainer combinations beating the market <span class="mini">· at least 12 runs together</span></div><div class="tablewrap"><table class="rtable">
        <thead><tr><th class="name">Jockey</th><th class="name">Trainer</th><th>Runs</th><th>Wins</th><th>Win %</th><th>ROI</th><th>A/E</th></tr></thead><tbody>
        ${d.combos.map((c) => `<tr><td class="name">${esc(c.jockey)}</td><td class="name">${esc(c.trainer)}</td><td>${c.runs}</td><td>${c.wins}</td><td>${hkPct(c.win_pct)}</td><td>${hkROI(c.roi)}</td><td>${hkAE(c.ae)}</td></tr>`).join("")}</tbody></table></div></section>
      <p class="note">${per === "season" ? `This season = since ${fmtDate(d.from, true)}. ` : ""}A/E = wins ÷ the wins the market expected from starting prices; ROI = profit per $1 on every runner at SP. At least 10 runs.</p>`;
    const drawT = () => { const L = d[who], col = cols.find((c) => c[0] === sortK) || cols[2];
      const sorted = [...L].sort((p, q) => { const a = col[1](p), b = col[1](q); return (typeof a === "string" ? a.localeCompare(b) : a - b) * dir; });
      $("#hkph").innerHTML = `<tr>${cols.map((c) => `<th class="${c[3] || ""} sortable${c[0] === col[0] ? " sorted" : ""}" data-k="${esc(c[0])}">${esc(c[0])}${c[0] === col[0] ? (dir < 0 ? " ▾" : " ▴") : ""}</th>`).join("")}</tr>`;
      $$("#hkph th").forEach((th) => th.onclick = () => { const k = th.dataset.k; dir = k === sortK ? -dir : k === "Name" ? 1 : -1; sortK = k; drawT(); });
      $("#hkpb").innerHTML = sorted.map((p) => `<tr>${cols.map((c) => `<td class="${c[3] || ""}">${c[2](p)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}">Nothing yet.</td></tr>`; };
    $$("#hkwho button").forEach((b) => b.onclick = () => { who = b.dataset.w; $$("#hkwho button").forEach((x) => x.classList.toggle("active", x === b)); drawT(); });
    hkPerWire((p) => { loading(box); hkPeopleTab(box, p, who).catch((e) => fail(box, e)); });
    drawT();
  }

  // track & barrier bias
  async function hkBiasTab(box, per = "730", pick = "") {
    const d = await get(`/api/hk?view=bias&period=${per}`);
    const t0 = d.trips.find((t) => t.key === pick) || d.trips.find((t) => t.course === "HV" && t.dist === 1200) || d.trips[0];
    const latest = d.latest.map((m) => `<div class="hklatest"><h3>${esc(hkName(m.course))} · ${fmtDate(m.date, true)}${m.going ? ` · ${esc(m.going)}` : ""}${m.rail ? ` · rail ${esc(m.rail)}` : ""}</h3>
        <p><b>${m.on_pace} of ${m.races}</b> winners settled in the first three${m.on_pace_usual !== null ? ` <span class="mini">(usually ${m.on_pace_usual})</span>` : ""} ·
          <b>${m.inside} of ${m.races}</b> drew 1–4${m.inside_usual !== null ? ` <span class="mini">(usually ${m.inside_usual})</span>` : ""}
          ${m.on_pace_usual !== null && m.on_pace >= m.on_pace_usual + 2 ? ` · <span class="hkflag warn">on-pace day</span>` : m.on_pace_usual !== null && m.on_pace <= m.on_pace_usual - 2 ? ` · <span class="hkflag good">closers' day</span>` : ""}</p>
        <div class="tablewrap"><table class="rtable"><thead><tr><th>Race</th><th class="name">Winner</th><th class="name">Trip</th><th>Barrier</th><th>Settled</th><th>Last 400</th><th>SP</th></tr></thead><tbody>
        ${m.winners.map((w) => `<tr><td>${hkRace(w, "R" + w.race)}</td><td class="name">${hkHorse(w)}</td><td class="name">${hkTrip({ ...w, course: m.course })}</td><td>${w.bar ?? "—"}</td><td>${w.settled ? `${w.settled}<span class="mini">/${w.field}</span>` : "—"}</td><td>${w.l400 ? w.l400.toFixed(2) : "—"}</td><td>${hkSP(w.sp)}</td></tr>`).join("")}</tbody></table></div></div>`).join("");
    const bars = (l, lab) => { const mx = Math.max(1, ...l.map((x) => x.win_pct));
      return `<table class="rtable hkbars"><thead><tr><th class="name">${lab}</th><th class="name">Win %</th><th>Runs</th><th>Wins</th><th>Place %</th><th>A/E</th></tr></thead><tbody>${l.map((x) => `<tr><td class="name"><b>${esc(x.key)}</b></td>
        <td class="name"><div class="hkbar"><span style="width:${Math.round(100 * x.win_pct / mx)}%"></span><em>${x.win_pct}%</em></div></td><td>${x.runs}</td><td>${x.wins}</td><td>${hkPct(x.place_pct)}</td><td>${hkAE(x.ae)}</td></tr>`).join("")}</tbody></table>`; };
    const inside = (t) => { const a = t.barriers.filter((b) => parseInt(b.key) <= 3); const w = a.reduce((s, b) => s + b.wins, 0), n = a.reduce((s, b) => s + b.runs, 0); return n ? Math.round(1000 * w / n) / 10 : null; };
    const outside = (t) => { const a = t.barriers.filter((b) => parseInt(b.key) >= 9); const w = a.reduce((s, b) => s + b.wins, 0), n = a.reduce((s, b) => s + b.runs, 0); return n ? Math.round(1000 * w / n) / 10 : null; };
    const groups = [["HV", "Turf", "Happy Valley"], ["ST", "Turf", "Sha Tin turf"], ["ST", "AWT", "Sha Tin all-weather"]];
    box.innerHTML = `${hkPeriods(per)}
      <section class="panel"><div class="panelhead">The latest meetings</div><div class="hklatestwrap">${latest || `<p class="pad mini">No meetings yet.</p>`}</div></section>
      <section class="panel"><div class="panelhead">Every course &amp; distance <span class="mini">· click one for the detail</span></div><div class="tablewrap"><table class="rtable"><thead><tr><th class="name">Trip</th><th>Races</th>
        <th>Win % drawn 1–4</th><th>Win % drawn 9+</th><th>Leader wins</th><th>Leader A/E</th><th>Winners settled (avg)</th></tr></thead><tbody>
        ${groups.map(([c, s, lab]) => { const l = d.trips.filter((t) => t.course === c && t.surf === s); return l.length ? `<tr class="hkgrp"><td class="name" colspan="7"><b>${lab}</b></td></tr>` + l.map((t) => { const ld = t.settled.find((x) => x.key === "Leader");
          return `<tr class="hktrip${t.key === t0.key ? " sel" : ""}" data-k="${esc(t.key)}"><td class="name"><a href="javascript:void 0">${t.dist}m</a></td><td>${t.races}</td><td>${hkPct(inside(t))}</td><td>${hkPct(outside(t))}</td>
            <td>${ld ? hkPct(ld.win_pct) : "—"}</td><td>${ld ? hkAE(ld.ae) : "—"}</td><td>${t.winner_settled_avg ?? "—"}</td></tr>`; }).join("") : ""; }).join("")}</tbody></table></div></section>
      ${t0 ? `<section class="panel" id="hkdetail"><div class="panelhead">${esc(t0.label)} · ${t0.races} races</div><div class="hkdgrid"><div>${bars(t0.barriers, "Barrier")}</div><div>${bars(t0.settled, "Settled")}</div></div>
        ${t0.known < 0.9 ? `<p class="note pad">${Math.round(100 * (1 - t0.known))}% of these runs haven't been re-read from HKJC yet, so a few all-weather races may be counted as turf until they are.</p>` : ""}</section>` : ""}
      <p class="note">Settled = position at the 800m (the 1200m in races of 1400m+). A/E = wins ÷ the wins the market expected: above 1 means that draw or run style wins more than the prices say.</p>`;
    $$(".hktrip").forEach((tr) => tr.onclick = () => { loading(box); hkBiasTab(box, per, tr.dataset.k).then(() => { const el = $("#hkdetail"); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth" }); }).catch((e) => fail(box, e)); });
    hkPerWire((p) => { loading(box); hkBiasTab(box, p, t0 ? t0.key : "").catch((e) => fail(box, e)); });
  }

  // sectionals: fastest finishers, eye-catchers to follow, and how eye-catchers have gone next time
  async function hkSecsTab(box) {
    const d = await get("/api/hk?view=secs"), r = d.record;
    const row = (x, next) => `<tr><td class="name">${hkRace(x, fmtDate(x.date))}</td><td class="name">${hkHorse(x)}</td><td class="name">${hkTrip(x)} <span class="mini">${esc(x.cls || "")}</span></td>
      <td>${x.settled ?? "—"}<span class="mini">/${x.field}</span></td><td>${hkOrd(x.pos, x.field)}${x.pos > 1 && x.margin !== null ? ` <span class="mini">${x.margin}L</span>` : ""}</td>
      <td><b>${x.l400.toFixed(2)}</b></td><td class="pos">${x.vs_par > 0 ? "−" : "+"}${Math.abs(x.vs_par).toFixed(2)}s <span class="mini">(${x.lengths}L)</span></td><td>${hkSP(x.sp)}</td>
      ${next ? `<td class="name">${x.next ? `${hkRace(x.next, fmtDate(x.next.date))}: ${hkOrd(x.next.pos, x.next.field)} <span class="mini">${hkSP(x.next.sp)}</span>` : `<span class="mini">yet to run again</span>`}</td>` : ""}</tr>`;
    const head = (next) => `<tr><th class="name">Date</th><th class="name">Horse</th><th class="name">Trip</th><th>Settled</th><th>Finished</th><th>Last 400</th><th>vs par</th><th>SP</th>${next ? `<th class="name">Next start</th>` : ""}</tr>`;
    box.innerHTML = (d.measured < 50 ? `<section class="panel pad">Only ${d.measured} runs in the last 90 days have a last-400m time so far. Run <code>--hk-secs-redo</code> on the Mac to read the rest from HKJC.</section>` : "") + `
      <section class="panel rhero">
        <div class="rbig"><div class="rnum">${r.runs ? r.win_pct + "%" : "—"}</div><div class="rlab">won next start</div></div>
        <div class="rbig"><div class="rnum">${r.runs ? r.place_pct + "%" : "—"}</div><div class="rlab">placed next start</div></div>
        <div class="rbig"><div class="rnum">${r.runs}</div><div class="rlab">eye-catchers ran again</div></div>
        <div class="rbig"><div class="rnum">${r.ae !== null ? r.ae.toFixed(2) : "—"}</div><div class="rlab">A/E next start</div></div>
        <p class="rsum">Our eye-catchers: settled in the back half, made up 2+ places, finished within 5 lengths and ran the last 400m at least 0.3s quicker than par, but didn't win. This is how every one from the past year went next time.</p></section>
      <section class="panel"><div class="panelhead">Eye-catchers to follow · last 90 days</div><div class="tablewrap"><table class="rtable"><thead>${head(true)}</thead><tbody>
        ${d.eyes.map((x) => row(x, true)).join("") || `<tr><td colspan="9">None yet.</td></tr>`}</tbody></table></div></section>
      <section class="panel"><div class="panelhead">Fastest last 400m vs par · last 3 weeks</div><div class="tablewrap"><table class="rtable"><thead>${head(false)}</thead><tbody>
        ${d.fastest.map((x) => row(x, false)).join("") || `<tr><td colspan="8">None yet.</td></tr>`}</tbody></table></div></section>
      <p class="note">Par = the usual (median) last 400m on that course, surface and trip, for that class where there's enough of it. A length is about 0.15s at Hong Kong finishing speeds.</p>`;
  }

  // start times arrive as UTC: show Hong Kong time, with Melbourne time alongside
  const hkTime = (v) => { const t = new Date(v); if (!v || isNaN(t)) return v ? " · " + esc(v) : "";
    const f = (tz) => t.toLocaleTimeString("en-AU", { timeZone: tz, hour: "numeric", minute: "2-digit" }).replace(/\s/g, "").toLowerCase();
    return ` · ${f("Asia/Hong_Kong")} HK <span class="mini">(${f("Australia/Melbourne")} Melbourne)</span>`; };

  // the overview: next meeting with former names, last meeting's winners, every ex-Australian / NZ horse
  async function hkOverview(box) {
    const d = await get("/api/hk-hub");
    const flag = (c) => /NZ/i.test(c || "") ? "NZ" : /AUS?/i.test(c || "") ? "AUS" : esc(c || "");
    const recTxt = (r) => r ? `${r.starts}: ${r.wins}-${r.placed - r.wins}` : "";
    const was = (f, full) => !f ? "" : `<div class="hkwas">was <a href="${horseURL(f.name)}"><b>${esc(f.name)}</b></a>${f.country ? ` <span class="mini">(${flag(f.country)})</span>` : ""}${
      f.record ? ` · <span class="mini">${recTxt(f.record)}${f.record.best_win ? " · " + esc(f.record.best_win) + " winner" : ""}${full && f.record.trainer ? " · " + esc(f.record.trainer) : ""}</span>` : ""}</div>`;
    const lastRun = (l) => !l ? "" : `<span class="mini">last there: ${fmtDate(l.date)} ${esc(track(l.track).name)}, ${l.position}${l.race_grade ? " " + esc(l.race_grade) : l.class ? " " + esc(l.class) : ""}</span>`;
    let html = "";
    if (d.next) {
      const ex = d.next.races.reduce((n, r) => n + r.runners.filter((x) => x.former).length, 0);
      html += `<section class="panel"><div class="panelhead rowbetween"><span>Next meeting · ${esc(hkName(d.next.races[0].track))} · ${fmtDate(d.next.date, true)} <span class="mini">· ${ex} runner${ex === 1 ? "" : "s"} raced under another name first</span></span><a class="btn primary" href="${meetingURL(d.next.races[0].track, d.next.date)}">Form Guide →</a></div>
        <div class="tabs pad" id="hkraces">${d.next.races.map((r, i) => `<button data-i="${i}" class="${i ? "" : "active"}">R${r.race}</button>`).join("")}</div><div id="hkrace"></div></section>`;
    } else html += `<section class="panel pad">No Hong Kong fields are in yet. They usually land two days before the meeting.</section>`;
    if (d.last) html += `<section class="panel"><div class="panelhead">Last meeting · ${esc(hkName(d.last.track))} · ${fmtDate(d.last.date, true)}</div>
        <div class="tablewrap"><table><thead><tr><th>Race</th><th class="name">Winner</th><th>SP</th><th class="name">Jockey / trainer</th><th>Last 400m</th></tr></thead><tbody>
        ${d.last.winners.map((w) => `<tr><td><a href="${raceURL(w)}">R${w.race}</a><div class="mini">${w.distance ? w.distance + "m" : ""}</div></td>
          <td class="name"><a href="${horseURL(w.horse, w)}"><b>${esc(w.horse)}</b></a>${was(w.former)}</td><td>${w.sp ? "$" + esc(String(w.sp).replace(/^\$/, "")) : "—"}</td>
          <td class="name">${personLink("jockey", w.jockey)}<div class="mini">${esc(w.trainer || "")}</div></td><td>${w.l400 ? Number(w.l400).toFixed(2) + "s" : "—"}</td></tr>`).join("")}</tbody></table></div>
        ${d.last.fastest.length ? `<div class="panelhead sub2">Fastest last 400m of the meeting</div><ol class="hkfast">${d.last.fastest.map((x) =>
          `<li><b>${Number(x.l400).toFixed(2)}s</b> <a href="${horseURL(x.horse, x)}">${esc(x.horse)}</a> <span class="mini">R${x.race}, ${x.distance}m, finished ${x.position}</span>${was(x.former)}</li>`).join("")}</ol>` : ""}</section>`;
    if (d.exports.length) html += `<section class="panel"><div class="panelhead">Australian &amp; NZ horses racing in Hong Kong · ${d.exports.length} in the last 6 months</div>
        <div class="controls pad"><input class="field" id="hkfind" placeholder="Find a horse, either name"></div>
        <div class="tablewrap"><table class="rtable"><thead><tr><th class="name">Hong Kong name</th><th class="name">Raced here as</th><th>This season</th><th>In HK</th><th>Here</th><th class="name">Trainer here</th></tr></thead><tbody id="hkex"></tbody></table></div>
        <p class="note pad">This season = since ${fmtDate(d.season_from, true)}. Records are starts: wins-placings. Former names from the HKJC.</p></section>`;
    box.innerHTML = html;
    if (d.next) {
      const draw = (i) => { const r = d.next.races[i];
        $("#hkrace").innerHTML = `<div class="pad"><b>${esc(r.name || "")}</b> <span class="mini">${r.distance ? r.distance + "m" : ""}${r.class ? " · " + esc(r.class) : ""}${hkTime(r.start)}</span></div>
          <div class="tablewrap"><table><thead><tr><th>No</th><th class="name">Horse</th><th>Bar</th><th>Wt</th><th class="name">Jockey / trainer</th></tr></thead><tbody>
          ${r.runners.map((x) => `<tr class="${/^(1|true|y)/i.test(String(x.scratched || "")) ? "scr" : ""}"><td>${esc(x.number || "")}</td>
            <td class="name"><a href="${horseURL(x.horse, r)}"><b>${esc(x.horse)}</b></a>${was(x.former, true)}${x.former && x.former.record ? `<div>${lastRun(x.former.record.last)}</div>` : ""}</td>
            <td>${esc(x.barrier || "")}</td><td>${esc(x.weight || "")}</td><td class="name">${esc(x.jockey || "")}<div class="mini">${esc(x.trainer || "")}</div></td></tr>`).join("")}</tbody></table></div>`; };
      $$("#hkraces button").forEach((b) => b.onclick = () => { $$("#hkraces button").forEach((x) => x.classList.toggle("active", x === b)); draw(+b.dataset.i); });
      draw(0);
    }
    if (d.exports.length) {
      const drawEx = () => { const q = ($("#hkfind").value || "").trim().toLowerCase();
        $("#hkex").innerHTML = d.exports.filter((x) => !q || x.horse.toLowerCase().includes(q) || x.former.name.toLowerCase().includes(q)).map((x) => `<tr>
          <td class="name"><a href="${horseURL(x.horse, { track: "ST" })}"><b>${esc(x.horse)}</b></a><div class="mini">last ${fmtDate(x.last)}</div></td>
          <td class="name"><a href="${horseURL(x.former.name)}">${esc(x.former.name)}</a> <span class="mini">(${flag(x.former.country)})</span>${x.former.best_win ? ` <span class="mini">${esc(x.former.best_win)} winner</span>` : ""}<div class="mini">${esc(x.former.trainer || "")}</div></td>
          <td>${x.hk.s_starts ? `${x.hk.s_wins} win${x.hk.s_wins === 1 ? "" : "s"} <span class="mini">from ${x.hk.s_starts}</span>` : "—"}</td>
          <td>${x.hk.starts}: ${x.hk.wins}-${x.hk.placed - x.hk.wins}</td><td>${x.former.starts ? `${x.former.starts}: ${x.former.wins}-${x.former.placed - x.former.wins}` : "—"}</td><td class="name">${esc(x.trainer || "")}</td></tr>`).join("")
          || `<tr><td colspan="6">No match.</td></tr>`; };
      $("#hkfind").oninput = drawEx; drawEx();
    }
  }

  // ---------------------------------------------- Ratings scoreboard: every race's top-rated runner, win or lose
  pages["ratings"] = async function () {
    const box = $("#rbody");
    let days = Number(qs("days")) || 182;
    $$("#rdays button").forEach((b) => { b.classList.toggle("active", Number(b.dataset.d) === days);
      b.onclick = () => { days = Number(b.dataset.d); $$("#rdays button").forEach((x) => x.classList.toggle("active", x === b)); load(); }; });
    const roiTxt = (v) => v === null || v === undefined ? "—" : `<span class="${v >= 0 ? "pos" : "neg"}">${v > 0 ? "+" : ""}${v.toFixed(1)}%</span>`;
    const row = (x, lab) => `<tr><td class="name"><b>${esc(lab ?? x.key)}</b></td><td>${x.races.toLocaleString()}</td><td>${x.wins.toLocaleString()}</td>
      <td><b>${x.win_pct}%</b></td><td>${x.place_pct}%</td><td>${roiTxt(x.roi)}</td></tr>`;
    const table = (title, list, note) => !list.length ? "" : `<section class="panel"><div class="panelhead">${title}</div><div class="tablewrap"><table class="rtable">
      <thead><tr><th class="name"></th><th>Races</th><th>Won</th><th>Win %</th><th>Placed %</th><th>Return at SP</th></tr></thead><tbody>${list.map((x) => row(x)).join("")}</tbody></table></div>${note ? `<p class="note pad">${note}</p>` : ""}</section>`;
    const fin = (p, f) => !p ? "—" : p === 1 ? `<span class="rwin">1st</span>` : `${p}${["th", "st", "nd", "rd"][(p % 100 > 10 && p % 100 < 14) || p % 10 > 3 ? 0 : p % 10]}<span class="mini">/${f}</span>`;
    async function load() {
      loading(box);
      let d; try { d = await get(`/api/ratings-record?days=${days}&v=3`); } catch (e) { return fail(box, e); }
      const o = d.overall;
      if (!o.races) { box.innerHTML = `<section class="panel pad">The record is still being built. Check back shortly.</section>`; return; }
      box.innerHTML = `<section class="panel rhero">
          <div class="rbig"><div class="rnum">${o.win_pct}%</div><div class="rlab">won</div></div>
          <div class="rbig"><div class="rnum">${o.place_pct}%</div><div class="rlab">placed</div></div>
          <div class="rbig"><div class="rnum">${o.races.toLocaleString()}</div><div class="rlab">races</div></div>
          <div class="rbig"><div class="rnum">${roiTxt(o.roi)}</div><div class="rlab">return backing it $1 at SP</div></div>
          <p class="rsum">Our top-rated runner in every Australian race since ${fmtDate(d.from, true)}, picked from ratings made <b>before</b> the race and recorded however it went. Nothing is left out.</p>
        </section>
        ${table("By class", d.by_class)}
        ${table("How far clear it was on top", d.by_gap, "Points are half-kilos: a horse 6 points clear is rated 3kg better than the next best at the weights.")}
        ${table("Favourite or not", d.by_fav, "When our top-rated runner is <b>not</b> the favourite, the price is usually better, which is where the value is.")}
        ${table("By state", d.by_state)}
        ${table("Month by month", d.by_month.map((x) => ({ ...x, key: new Date(x.key + "-01T00:00:00").toLocaleDateString("en-AU", { month: "long", year: "numeric" }) })))}
        <section class="panel"><div class="panelhead">The latest ${d.recent.length} top-rated runners</div><div class="tablewrap"><table class="rtable"><thead><tr>
          <th class="name">Date</th><th class="name">Race</th><th class="name">Top-rated</th><th>Rating</th><th>Clear by</th><th>Finished</th><th>SP</th></tr></thead><tbody>
          ${d.recent.map((x) => `<tr><td class="name">${fmtDate(x.date)}</td><td class="name"><a href="${raceURL(x)}">${esc(track(x.track).name)} R${x.race}</a> <span class="mini">${x.distance ? x.distance + "m · " : ""}${esc(x.band)}</span></td>
            <td class="name"><a href="${horseURL(x.horse)}">${esc(x.horse)}</a>${x.fav ? ` <span class="mini">fav</span>` : ""}</td><td>${Math.round(x.adj)}</td><td>${x.gap ?? "—"}</td>
            <td>${fin(x.position, x.field)}</td><td>${x.sp ? "$" + x.sp.toFixed(2) : "—"}</td></tr>`).join("")}</tbody></table></div></section>`;
    }
    load();
  };

  // ---- the Jockeys & Trainers landing page: who's hot (last 50 / last 150 / 12 months), by state and metro / non-metro,
  // and the best jockey-trainer combinations (any track, or at each track) over 12 months
  async function jtBoards(box) {
    const MYST = (() => { const P = getPrefs(); return P.states.length === 1 ? P.states[0] : ""; })();
    const S = { who: qs("who") === "trainer" ? "trainer" : "jockey", state: qs("state") || MYST || "ALL", region: qs("region") || "all", win: qs("win") || "l50",
      cstate: qs("cstate") || "ALL", cat: qs("cat") === "1", cmin: 15, fstate: qs("fstate") || "ALL", fmin: 10,
      board: ["hot", "track", "combos", "firstup", "suspended"].includes(qs("board")) ? qs("board") : "hot", sstate: qs("sstate") || "ALL",
      tk: (qs("tk") || "").toUpperCase(), tper: qs("tper") === "24" ? "24" : "12", tmin: 5, twho: ["jockey", "trainer", "combo"].includes(qs("twho")) ? qs("twho") : "jockey" };
    const states = ["ALL", "VIC", "NSW", "QLD", "SA", "WA", "TAS", "NT", "ACT", "EUR", "GBR", "IRL", "FRA"];
    const EUS = ["EUR", "GBR", "IRL", "FRA"], isEU = (v) => EUS.includes(v);
    const stName = (x) => ({ ALL: "All states", EUR: "🇪🇺 All Europe", GBR: "GB", IRL: "IRE", FRA: "FR" })[x] || x;
    const stTabs = (id, cur) => `<div class="filters" id="${id}">${states.map((k) => `${k === "EUR" ? '<span class="tabgap"></span>' : ""}<button class="filter${k === cur ? " active" : ""}" data-v="${esc(k)}">${stName(k)}</button>`).join("")}</div>`;
    const pct = (w, r) => r ? Math.round(1000 * w / r) / 10 : 0;
    const roiTxt = (v) => v === null || v === undefined ? "—" : `<span class="${v >= 0 ? "pos" : "neg"}">${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%</span>`;
    const aeTxt = (v) => v === null || v === undefined ? "—" : `<span class="${v >= 1.05 ? "pos" : v <= 0.9 ? "neg" : ""}">${v.toFixed(2)}</span>`;
    const wr = (o, full) => o && o.r ? `<b>${o.w}/${o.r}</b> <span class="mini">${pct(o.w, o.r)}%</span>` : "—";
    const tabs = (id, list, cur) => `<div class="filters" id="${id}">${list.map(([k, l]) => `<button class="filter${k === cur ? " active" : ""}" data-v="${esc(k)}">${l}</button>`).join("")}</div>`;
    box.innerHTML = `<div class="tabs jtboards" id="jtboards">${[["hot", "🔥 Who's hot"], ["track", "📍 By track"], ["combos", "🤝 Best combinations"], ["firstup", "🌱 First-up trainers"], ["suspended", "⛔ Suspended jockeys"]]
        .map(([k, l]) => `<button data-b="${k}" class="${k === S.board ? "active" : ""}">${l}</button>`).join("")}</div>
      <section class="panel" data-board="hot"><div class="panelhead rowbetween"><span id="jthead">Who's hot</span><span class="mini" id="jtnote"></span></div>
        <div class="pad jtctl">${tabs("jtwho", [["jockey", "Jockeys"], ["trainer", "Trainers"]], S.who)}${tabs("jtwin", [["l50", "Last 50"], ["l150", "Last 150"], ["y", "12 months"]], S.win)}
          ${tabs("jtreg", [["all", "All tracks"], ["metro", "Metro"], ["other", "Non-metro"], ["picnic", "Picnic"]], S.region)}${stTabs("jtst", S.state)}</div>
        <div class="tablewrap"><table class="rtable"><thead id="jtlh"></thead><tbody id="jtlb"></tbody></table></div>
        <p class="note pad">Last 50 = current form, last 150 = the longer run, 12 months = the benchmark. Sorted by win % over the window you pick (only those with 50+ in the last 12 months, or 10+ at picnic meetings<span id="jtmin" hidden></span>). Picnic meetings are left out of All tracks and Non-metro, and have their own table. Click any heading to sort. A/E = wins ÷ the wins the market expected (above 1 beats the prices); ROI = profit per $1 on every one at SP.</p></section>
      <section class="panel" data-board="track"><div class="panelhead rowbetween"><span id="jttkhead">Everyone at one track</span><span class="mini" id="jttknote"></span></div>
        <div class="pad jtctl"><label class="mini">Track <input id="jttk" list="jttklist" placeholder="Start typing: Albury, Flemington…" style="min-width:220px"></label><datalist id="jttklist"></datalist>
          ${tabs("jttwho", [["jockey", "Jockeys"], ["trainer", "Trainers"], ["combo", "Jockey + trainer"]], S.twho)}${tabs("jttper", [["12", "12 months"], ["24", "2 years"]], S.tper)}
          <label class="mini">at least <select id="jttmin">${[1, 3, 5, 10, 20].map((n) => `<option${n === S.tmin ? " selected" : ""}>${n}</option>`).join("")}</select> runners</label></div>
        <div class="tablewrap"><table class="rtable"><thead id="jttkh"></thead><tbody id="jttkb"><tr><td class="mini">Pick a track.</td></tr></tbody></table></div>
        <p class="note pad">Every jockey, trainer and jockey-trainer pair with a runner at the track. On leaders = rides that settled in front (at the 1200m in races of 1400m+, else the 800m), and how many of them won. $/win = average prize money for each win. Click any heading to sort.</p></section>
      <section class="panel" data-board="combos"><div class="panelhead rowbetween"><span>Best jockey &amp; trainer combinations · last 12 months</span><span class="mini" id="jtcnote"></span></div>
        <div class="pad jtctl">${tabs("jtcat", [["0", "Any track"], ["1", "At each track"]], S.cat ? "1" : "0")}${stTabs("jtcst", S.cstate)}
          <label class="mini">at least <select id="jtcmin">${[5, 10, 15, 25, 50].map((n) => `<option${n === S.cmin ? " selected" : ""}>${n}</option>`).join("")}</select> runners together</label></div>
        <div class="tablewrap"><table class="rtable"><thead id="jtch"></thead><tbody id="jtcb"></tbody></table></div></section>
      <section class="panel" data-board="firstup"><div class="panelhead rowbetween"><span>Leading trainers with horses first up · last 12 months</span><span class="mini" id="jtfnote"></span></div>
        <div class="pad jtctl">${stTabs("jtfst", S.fstate)}
          <label class="mini">at least <select id="jtfmin">${[5, 10, 20, 30].map((n) => `<option${n === S.fmin ? " selected" : ""}>${n}</option>`).join("")}</select> first-up runners</label></div>
        <div class="tablewrap"><table class="rtable"><thead id="jtfh"></thead><tbody id="jtfb"></tbody></table></div>
        <p class="note pad">First up = the horse's first run back after 12 weeks or more off (debuts aren't counted). "Overall" is the trainer's record with all runners, so you can see who does better off a spell.</p></section>
      <section class="panel" data-board="suspended"><div class="panelhead rowbetween"><span>Suspended jockeys · Australia</span><span class="mini" id="jtsnote"></span></div>
        <div class="pad jtctl"><div class="filters" id="jtsst">${["ALL", "VIC", "NSW", "QLD", "SA", "WA", "TAS", "NT", "ACT"].map((k) => `<button class="filter${k === S.sstate ? " active" : ""}" data-v="${k}">${k === "ALL" ? "All states" : k}</button>`).join("")}</div></div>
        <div class="tablewrap"><table class="rtable"><thead><tr><th class="name">Jockey</th><th>State</th><th>Status</th><th>Out from</th><th>Rides again</th><th>Penalty</th><th>Offence</th><th class="name">When / where</th></tr></thead><tbody id="jtsb"></tbody></table></div>
        <p class="note pad">Read from the stewards' reports of the last 60 days. "Rides again" is the first day the rider can ride, where the report says (or the day after the suspension ends). Suspensions counted in meetings end once the rider's state has held that many meetings, so their end date is the stewards' own when they give one. Check the report itself before relying on a date.</p></section>`;
    const url = () => { try { history.replaceState(null, "", `person.html?who=${S.who}&win=${S.win}&region=${S.region}&state=${S.state}&cstate=${S.cstate}&cat=${S.cat ? 1 : 0}&fstate=${S.fstate}&sstate=${S.sstate}&board=${S.board}${S.tk ? "&tk=" + encodeURIComponent(S.tk) + "&tper=" + S.tper + "&twho=" + S.twho : ""}`); } catch (e) {} };
    // ---- by track
    let TK = null, tsort = null;
    const pwTxt = (v) => v ? `$${v >= 1e6 ? (v / 1e6).toFixed(1) + "m" : Math.round(v / 1000) + "k"}` : "—";
    const tcols = () => [
      ...(S.twho === "combo" ? [["Jockey", (x) => x.jockey, (x) => `<a href="${personURL("jockey", x.jockey)}">${esc(pname(x.jockey))}</a>`, "name"],
        ["Trainer", (x) => x.trainer, (x) => `<a href="person.html?jockey=${encodeURIComponent(x.jockey)}&trainer=${encodeURIComponent(x.trainer)}&track=${encodeURIComponent(S.tk)}">${esc(pname(x.trainer))}</a>`, "name"]]
        : [["Name", (x) => x.name, (x) => `<a href="person.html?${S.twho}=${encodeURIComponent(x.name)}&track=${encodeURIComponent(S.tk)}"><b>${esc(pname(x.name))}</b></a>`, "name"]]),
      [S.twho === "jockey" ? "Rides" : "Runners", (x) => x.r, (x) => x.r], ["Wins", (x) => x.w, (x) => `<b>${x.w}</b>`], ["Win %", (x) => pct(x.w, x.r), (x) => `<b>${pct(x.w, x.r)}%</b>`],
      ["Place %", (x) => pct(x.p, x.r), (x) => pct(x.p, x.r) + "%"], ["ROI", (x) => x.roi ?? -999, (x) => roiTxt(x.roi)], ["$/win", (x) => x.pw || 0, (x) => pwTxt(x.pw)],
      ["On leaders", (x) => x.lr >= 3 ? pct(x.lw, x.lr) : -1, (x) => x.lr ? `${x.lw}/${x.lr} <span class="mini">${pct(x.lw, x.lr)}%</span>` : "—"]];
    const drawT = () => {
      if (!TK) return;
      const C = tcols(), st = tsort || { k: "Wins", d: -1 }, col = C.find((c) => c[0] === st.k) || C.find((c) => c[0] === "Wins");
      const src = S.twho === "combo" ? TK.combos : S.twho === "trainer" ? TK.trainers : TK.jockeys;
      const ok = (src || []).filter((x) => x.r >= S.tmin);
      const list = ok.sort((a, b) => { const p = col[1](a), q = col[1](b); return (typeof p === "string" ? String(p).localeCompare(String(q)) : p - q) * st.d || b.w - a.w; });
      $("#jttkh").innerHTML = `<tr><th>#</th>${C.map((c) => `<th class="${c[3] || ""} sortable" data-k="${esc(c[0])}">${esc(c[0])}${c[0] === col[0] ? (st.d < 0 ? " ▾" : " ▴") : ""}</th>`).join("")}</tr>`;
      $("#jttkb").innerHTML = list.slice(0, 300).map((x, i) => `<tr><td class="mini">${i + 1}</td>${C.map((c) => `<td class="${c[3] || ""}">${c[2](x)}</td>`).join("")}</tr>`).join("")
        || `<tr><td colspan="${C.length + 1}">Nobody with ${S.tmin}+ runners here.</td></tr>`;
      $("#jttkhead").textContent = `${track(S.tk).name} · ${S.twho === "combo" ? "jockey + trainer" : S.twho + "s"} · ${S.tper === "24" ? "2 years" : "12 months"}`;
      $("#jttknote").textContent = `${ok.length} shown · ${TK.runs} runners since ${fmtDate(TK.since)}`;
      $$("#jttkh th.sortable").forEach((th) => th.onclick = () => { const k = th.dataset.k; tsort = { k, d: tsort && tsort.k === k ? -tsort.d : /Name|Jockey|Trainer/.test(k) ? 1 : -1 }; drawT(); });
    };
    const loadT = async () => {
      { const seen = new Set(), opts = [];
        for (const [c, v] of Object.entries(TRACKS)) { if (!AU.has(v[1]) || seen.has(v[0])) continue; seen.add(v[0]); opts.push(`<option value="${esc(v[0])}">${esc(v[1])}</option>`); }
        $("#jttklist").innerHTML = opts.sort().join(""); }
      const pick = () => { const v = $("#jttk").value.trim().toLowerCase(); if (!v) return;
        const c = Object.keys(TRACKS).find((k) => TRACKS[k][0].toLowerCase() === v && AU.has(TRACKS[k][1])) || Object.keys(TRACKS).find((k) => k.toLowerCase() === v);
        if (c) { S.tk = c; url(); fetchT(); } };
      $("#jttk").onchange = pick; $("#jttk").onkeydown = (e) => { if (e.key === "Enter") pick(); };
      if (S.tk) { $("#jttk").value = track(S.tk).name; fetchT(); }
    };
    const fetchT = async () => { $("#jttkb").innerHTML = `<tr><td class="mini">Adding up ${esc(track(S.tk).name)}…</td></tr>`; TK = null;
      try { TK = await get(`/api/track-people?track=${encodeURIComponent(sameTrackCodes(S.tk).join(","))}&period=${S.tper}`); }
      catch (e) { $("#jttkb").innerHTML = `<tr><td>Couldn't load that just now. Try again in a minute.</td></tr>`; return; }
      drawT(); };
    // suspended jockeys
    let SU = null;
    const drawS = () => {
      const rows = (SU.rows || []).filter((x) => x.status !== "done" && (S.sstate === "ALL" || x.state === S.sstate));     // served ones left off
      const chip = (x) => x.status === "out" ? `<span class="suschip out">Out now</span>` : x.status === "upcoming" ? `<span class="suschip up">Starts ${esc(fmtDate(x.from))}</span>`
        : x.status === "done" ? `<span class="suschip done">Served</span>` : `<span class="suschip">Check report</span>`;
      const pen = (x) => [x.meetings ? `${x.meetings} meetings` : "", x.days ? `${x.days} days` : ""].filter(Boolean).join(" · ") || "—";
      $("#jtsb").innerHTML = rows.map((x) => `<tr class="${x.status === "done" ? "susdone" : ""}"><td class="name"><a href="${personURL("jockey", x.rider)}"><b>${esc(pname(x.rider))}</b></a></td><td>${esc(x.state || "—")}</td><td>${chip(x)}</td>
        <td>${x.from ? fmtDate(x.from) : "—"}</td><td>${x.back ? `<b>${fmtDate(x.back)}</b>` : x.until ? `after ${fmtDate(x.until)}` : "—"}</td><td>${pen(x)}</td>
        <td>${esc(x.offence || "")}${x.rule ? ` <span class="mini">${esc(x.rule)}</span>` : ""}</td>
        <td class="name"><a href="${raceURL({ track: x.track, date: x.date, race: x.race || 1 })}">${esc(track(x.track).name)}${x.race ? " R" + x.race : ""}</a> <span class="mini">${fmtDate(x.date)}${x.horse ? " · " + esc(x.horse) : ""}</span></td></tr>`).join("")
        || `<tr><td colspan="8">No current or upcoming suspensions in the stewards' reports${S.sstate === "ALL" ? "" : " for " + S.sstate} in the last 60 days.</td></tr>`;
      const n = rows.filter((x) => x.status === "out").length, u = rows.filter((x) => x.status === "upcoming").length;
      $("#jtsnote").textContent = `${n} out now · ${u} starting soon`;
    };
    const loadS = async () => { $("#jtsb").innerHTML = `<tr><td colspan="8" class="mini">Loading…</td></tr>`;
      try { SU = await get("/api/suspensions"); drawS(); } catch (e) { $("#jtsb").innerHTML = `<tr><td colspan="8">Couldn't load that just now.<div class="mini">${esc(e.message || String(e))}</div></td></tr>`; } };
    // the leaderboard
    let L = null, lsort = null;
    const lcols = () => [["Name", (x) => x.name, (x) => `<a href="${personURL(S.who, x.name)}"><b>${esc(pname(x.name))}</b></a>`, "name"],
      ["Last 50", (x) => pct(x.l50.w, x.l50.r), (x) => wr(x.l50)], ["L50 A/E", (x) => x.l50.ae ?? -1, (x) => aeTxt(x.l50.ae)],
      ["Last 150", (x) => pct(x.l150.w, x.l150.r), (x) => wr(x.l150)],
      [S.who === "jockey" ? "12m rides" : "12m runners", (x) => x.y.r, (x) => x.y.r], ["12m wins", (x) => x.y.w, (x) => `<b>${x.y.w}</b>`], ["12m win %", (x) => pct(x.y.w, x.y.r), (x) => pct(x.y.w, x.y.r) + "%"],
      ["12m place %", (x) => pct(x.y.p, x.y.r), (x) => pct(x.y.p, x.y.r) + "%"], ["12m ROI", (x) => x.y.roi ?? -999, (x) => roiTxt(x.y.roi)], ["12m A/E", (x) => x.y.ae ?? -1, (x) => aeTxt(x.y.ae)],
      [S.who === "jockey" ? "Rode leaders" : "Leaders", (x) => x.y.lr || 0, (x) => x.y.lr || "—"],
      ["On leaders", (x) => x.y.lr >= 5 ? pct(x.y.lw, x.y.lr) : -1, (x) => x.y.lr ? `<b>${x.y.lw}/${x.y.lr}</b> <span class="mini">${pct(x.y.lw, x.y.lr)}%</span>` : "—"],
      // wet tracks (soft 5 to heavy 10) over the last 12 months
      ["Wet tracks", (x) => x.wet && x.wet.r >= 5 ? pct(x.wet.w, x.wet.r) : -1, (x) => x.wet && x.wet.r ? `<span title="Soft 5 to heavy 10, last 12 months: wins / ${S.who === "jockey" ? "rides" : "runners"}, place ${pct(x.wet.p, x.wet.r)}%"><b>${x.wet.w}/${x.wet.r}</b> <span class="mini">${pct(x.wet.w, x.wet.r)}%</span></span>` : "—"],
      ["Last", (x) => x.last, (x) => `<span class="mini">${fmtDate(x.last)}</span>`]];
    const minFor = { l50: 50, l150: 150, y: 50 };
    const drawL = () => {
      const C = lcols(), key = S.win === "l50" ? "Last 50" : S.win === "l150" ? "Last 150" : "12m win %";
      const st = lsort || { k: key, d: -1 }, col = C.find((c) => c[0] === st.k) || C[1];
      // only people with 50+ in the last 12 months (no one who's barely ridden or stopped), and a full window
      // picnic riders have far fewer rides: 10+ in 12 months, and whatever they have in the window
      const pic = S.region === "picnic" && !isEU(S.state), need = pic ? 10 : minFor[S.win];
      $("#jtreg").hidden = isEU(S.state);
      const ok = L.rows.filter((x) => pic ? x.y.r >= 10 : x.y.r >= 50 && (S.win === "y" ? x.y.r : x[S.win].r) >= need);
      const list = ok.sort((a, b) => { const p = col[1](a), q = col[1](b); return (typeof p === "string" ? String(p).localeCompare(String(q)) : p - q) * st.d || b.y.w - a.y.w; });
      $("#jtlh").innerHTML = `<tr><th>#</th>${C.map((c) => `<th class="${c[3] || ""} sortable" data-k="${esc(c[0])}">${esc(c[0])}${c[0] === col[0] ? (st.d < 0 ? " ▾" : " ▴") : ""}</th>`).join("")}</tr>`;
      $("#jtlb").innerHTML = list.slice(0, 50).map((x, i) => `<tr><td class="mini">${i + 1}</td>${C.map((c) => `<td class="${c[3] || ""}">${c[2](x)}</td>`).join("")}</tr>`).join("")
        || `<tr><td colspan="${C.length + 1}">Nobody with ${need}+ ${S.who === "jockey" ? "rides" : "runners"} here.</td></tr>`;
      $("#jthead").textContent = `Who's hot · ${S.who === "jockey" ? "jockeys" : "trainers"}${S.state === "ALL" ? "" : " · " + stName(S.state)}${isEU(S.state) ? "" : S.region === "metro" ? " · metro" : S.region === "other" ? " · non-metro" : S.region === "picnic" ? " · picnic meetings" : ""}`;
      $("#jtnote").textContent = `Top 50 of ${ok.length}`;
      $("#jtmin").textContent = need;
      $$("#jtlh th.sortable").forEach((th) => th.onclick = () => { const k = th.dataset.k; lsort = { k, d: lsort && lsort.k === k ? -lsort.d : k === "Name" ? 1 : -1 }; drawL(); });
    };
    const loadL = async () => { $("#jtlb").innerHTML = `<tr><td colspan="12" class="mini">Loading…</td></tr>`;
      L = null;
      for (let i = 1; i <= 3 && !L; i++) { try { L = await get(`/api/jt-leaders?v=5&who=${S.who}&state=${S.state}&region=${isEU(S.state) ? "all" : S.region}`); }
        catch (e) { if (i === 3) { $("#jtlb").innerHTML = `<tr><td colspan="12">Couldn't load that just now. Try again in a minute.<div class="mini">Server said: ${esc(e.message || String(e))}</div></td></tr>`; return; }
          $("#jtlb").innerHTML = `<tr><td colspan="12" class="mini">Adding up the year's results… (${i + 1} of 3)</td></tr>`; await new Promise((ok) => setTimeout(ok, 2000 * i)); } }
      drawL(); };
    // the combinations
    let Cb = null, csort = null;
    const ccols = () => [["Jockey", (x) => x.jockey, (x) => `<a href="${personURL("jockey", x.jockey)}">${esc(pname(x.jockey))}</a>`, "name"],
      ["Trainer", (x) => x.trainer, (x) => `<a href="person.html?jockey=${encodeURIComponent(x.jockey)}&trainer=${encodeURIComponent(x.trainer)}${x.track ? "&track=" + encodeURIComponent(x.track) : ""}">${esc(pname(x.trainer))}</a>`, "name"],
      ...(S.cat ? [["Track", (x) => track(x.track).name, (x) => esc(track(x.track).name), "name"]] : []),
      ["Runners", (x) => x.r, (x) => x.r], ["Wins", (x) => x.w, (x) => `<b>${x.w}</b>`], ["Win %", (x) => pct(x.w, x.r), (x) => `<b>${pct(x.w, x.r)}%</b>`],
      ["Place %", (x) => pct(x.p, x.r), (x) => pct(x.p, x.r) + "%"], ["ROI", (x) => x.roi ?? -999, (x) => roiTxt(x.roi)], ["A/E", (x) => x.ae ?? -1, (x) => aeTxt(x.ae)]];
    const drawC = () => {
      const C = ccols(), st = csort || { k: "Win %", d: -1 }, col = C.find((c) => c[0] === st.k) || C.find((c) => c[0] === "Win %");
      const ok = Cb.rows.filter((x) => x.r >= S.cmin);
      const list = ok.sort((a, b) => { const p = col[1](a), q = col[1](b); return (typeof p === "string" ? String(p).localeCompare(String(q)) : p - q) * st.d || b.w - a.w; });
      $("#jtch").innerHTML = `<tr><th>#</th>${C.map((c) => `<th class="${c[3] || ""} sortable" data-k="${esc(c[0])}">${esc(c[0])}${c[0] === col[0] ? (st.d < 0 ? " ▾" : " ▴") : ""}</th>`).join("")}</tr>`;
      $("#jtcb").innerHTML = list.slice(0, 50).map((x, i) => `<tr><td class="mini">${i + 1}</td>${C.map((c) => `<td class="${c[3] || ""}">${c[2](x)}</td>`).join("")}</tr>`).join("")
        || `<tr><td colspan="${C.length + 1}">No combinations with ${S.cmin}+ runners together${S.cstate === "ALL" ? "" : " in " + stName(S.cstate)}.</td></tr>`;
      $("#jtcnote").textContent = `Top 50 of ${ok.length}${S.cat ? " (each at one track)" : ""}${S.cstate === "ALL" ? "" : " · " + stName(S.cstate)}`;
      $$("#jtch th.sortable").forEach((th) => th.onclick = () => { const k = th.dataset.k; csort = { k, d: csort && csort.k === k ? -csort.d : /Jockey|Trainer|Track/.test(k) ? 1 : -1 }; drawC(); });
    };
    const loadC = async () => { $("#jtcb").innerHTML = `<tr><td colspan="10" class="mini">Loading…</td></tr>`;
      // the year's combinations are added up a couple of months at a time the first time: keep asking until they're all in
      Cb = null; let fails = 0;
      for (let k = 0; k < 30 && !Cb; k++) {
        let r; try { r = await get(`/api/jt-combos?v=5&state=${S.cstate}${S.cat ? "&at=1" : ""}`); }
        catch (e) { if (++fails >= 3) { $("#jtcb").innerHTML = `<tr><td colspan="10">Couldn't load that just now. Try again in a minute.<div class="mini">Server said: ${esc(e.message || String(e))}</div></td></tr>`; return; }
          await new Promise((ok) => setTimeout(ok, 5000 * fails)); continue; }
        if (r && r.building) { $("#jtcb").innerHTML = `<tr><td colspan="10" class="mini">Adding up the year's combinations, month by month… ${r.done} of ${r.of} months done.</td></tr>`;
          await new Promise((ok) => setTimeout(ok, 1500)); continue; }
        Cb = r;
      }
      if (!Cb) { $("#jtcb").innerHTML = `<tr><td colspan="10">Still adding up. Try again in a minute.</td></tr>`; return; }
      drawC(); };
    // trainers with first-up runners
    let F = null, fsort = null;
    const fcols = () => [["Trainer", (x) => x.trainer, (x) => `<a href="${personURL("trainer", x.trainer)}"><b>${esc(pname(x.trainer))}</b></a>`, "name"],
      ["First-up runners", (x) => x.r, (x) => x.r], ["Wins", (x) => x.w, (x) => `<b>${x.w}</b>`], ["Win %", (x) => pct(x.w, x.r), (x) => `<b>${pct(x.w, x.r)}%</b>`],
      ["Place %", (x) => pct(x.p, x.r), (x) => pct(x.p, x.r) + "%"], ["ROI", (x) => x.roi ?? -999, (x) => roiTxt(x.roi)], ["A/E", (x) => x.ae ?? -1, (x) => aeTxt(x.ae)],
      ["Overall win %", (x) => pct(x.all_w, x.all_r), (x) => `${pct(x.all_w, x.all_r)}% <span class="mini">${x.all_w}/${x.all_r}</span>`],
      ["First up vs overall", (x) => pct(x.w, x.r) - pct(x.all_w, x.all_r), (x) => { const d = Math.round((pct(x.w, x.r) - pct(x.all_w, x.all_r)) * 10) / 10;
        return `<span class="${d > 0 ? "pos" : d < 0 ? "neg" : ""}">${d > 0 ? "+" : ""}${d}%</span>`; }]];
    const drawF = () => {
      const C = fcols(), st = fsort || { k: "Win %", d: -1 }, col = C.find((c) => c[0] === st.k) || C[3];
      const ok = F.rows.filter((x) => x.r >= S.fmin);
      const list = ok.sort((a, b) => { const p = col[1](a), q = col[1](b); return (typeof p === "string" ? String(p).localeCompare(String(q)) : p - q) * st.d || b.w - a.w; });
      $("#jtfh").innerHTML = `<tr><th>#</th>${C.map((c) => `<th class="${c[3] || ""} sortable" data-k="${esc(c[0])}">${esc(c[0])}${c[0] === col[0] ? (st.d < 0 ? " ▾" : " ▴") : ""}</th>`).join("")}</tr>`;
      $("#jtfb").innerHTML = list.slice(0, 50).map((x, i) => `<tr><td class="mini">${i + 1}</td>${C.map((c) => `<td class="${c[3] || ""}">${c[2](x)}</td>`).join("")}</tr>`).join("")
        || `<tr><td colspan="${C.length + 1}">No trainers with ${S.fmin}+ first-up runners${S.fstate === "ALL" ? "" : " in " + stName(S.fstate)}.</td></tr>`;
      $("#jtfnote").textContent = `Top 50 of ${ok.length}${S.fstate === "ALL" ? "" : " · " + stName(S.fstate)}`;
      $$("#jtfh th.sortable").forEach((th) => th.onclick = () => { const k = th.dataset.k; fsort = { k, d: fsort && fsort.k === k ? -fsort.d : k === "Trainer" ? 1 : -1 }; drawF(); });
    };
    const loadF = async () => { $("#jtfb").innerHTML = `<tr><td colspan="10" class="mini">Loading…</td></tr>`;
      F = null; let fails = 0;
      for (let k = 0; k < 60 && !F; k++) {
        let r; try { r = await get(`/api/jt-firstup?v=3&state=${S.fstate}`); }
        catch (e) { if (++fails >= 3) { $("#jtfb").innerHTML = `<tr><td colspan="10">Couldn't load that just now. Try again in a minute.<div class="mini">Server said: ${esc(e.message || String(e))}</div></td></tr>`; return; }
          await new Promise((ok) => setTimeout(ok, 5000 * fails)); continue; }
        if (r && r.building) { $("#jtfb").innerHTML = `<tr><td colspan="10" class="mini">Adding up the year's first-up runners, a fortnight at a time… ${r.done} of ${r.of} done.</td></tr>`;
          await new Promise((ok) => setTimeout(ok, 1500)); continue; }
        F = r;
      }
      if (!F) { $("#jtfb").innerHTML = `<tr><td colspan="10">Still adding up. Try again in a minute.</td></tr>`; return; }
      drawF(); };
    const wire = (id, fn) => $$(`#${id} .filter`).forEach((b) => b.onclick = () => { $$(`#${id} .filter`).forEach((x) => x.classList.toggle("active", x === b)); fn(b.dataset.v); url(); });
    wire("jtwho", (v) => { S.who = v; lsort = null; loadL(); }); wire("jtwin", (v) => { S.win = v; lsort = null; drawL(); });
    wire("jtreg", (v) => { S.region = v; loadL(); }); wire("jtst", (v) => { S.state = v; loadL(); });
    wire("jtcat", (v) => { S.cat = v === "1"; S.cmin = S.cat ? 5 : 15; $("#jtcmin").value = String(S.cmin); csort = null; loadC(); }); wire("jtcst", (v) => { S.cstate = v; loadC(); });
    $("#jtcmin").onchange = () => { S.cmin = Number($("#jtcmin").value); drawC(); };
    wire("jtfst", (v) => { S.fstate = v; loadF(); });
    wire("jttwho", (v) => { S.twho = v; tsort = null; drawT(); }); wire("jttper", (v) => { S.tper = v; if (S.tk) fetchT(); });
    $("#jttmin").onchange = () => { S.tmin = Number($("#jttmin").value); drawT(); };
    wire("jtsst", (v) => { S.sstate = v; if (SU) drawS(); });
    $("#jtfmin").onchange = () => { S.fmin = Number($("#jtfmin").value); if (F) drawF(); };
    if (S.cat) { S.cmin = 5; $("#jtcmin").value = "5"; }
    // one at a time: the database works through big requests in turn, so asking for both at once can time one out
    // one board at a time; each loads the first time it's opened
    const loaded = {};
    const showBoard = (b) => { S.board = b; url();
      $$("#jtboards button").forEach((x) => x.classList.toggle("active", x.dataset.b === b));
      $$("[data-board]").forEach((x) => x.hidden = x.dataset.board !== b);
      if (!loaded[b]) { loaded[b] = true; (b === "hot" ? loadL : b === "track" ? loadT : b === "combos" ? loadC : b === "firstup" ? loadF : loadS)(); } };
    $$("#jtboards button").forEach((x) => x.onclick = () => showBoard(x.dataset.b));
    showBoard(S.board);
  }
  // our own drawing of a course from its facts: a stadium shape with the right circumference and home straight, the
  // winning post, the way they run, and the distance back from the post every 200m (chutes and odd shapes aren't known)
  function trackSchematic(f, cw, dists) {
    const C = Number(f.circ) || 0, S0 = Number(f.straight) || 0; if (!(C > 400)) return "";
    let S = S0 || C * 0.2, r = (C - 2 * S) / (2 * Math.PI);
    if (r < C * 0.08) { r = C * 0.08; S = (C - 2 * Math.PI * r) / 2; }
    const W = 680, pad = 90, k = (W - 2 * pad) / (S + 2 * r), H = Math.round(2 * r * k + 2 * pad + 20);
    const cx1 = pad + r * k, cx2 = pad + (r + S) * k, top = pad, bot = pad + 2 * r * k, cy = (top + bot) / 2, R = r * k;
    // the post at the end of the home straight (along the bottom); the run goes left to right there when anticlockwise
    const postX = cw ? cx1 : cx2;
    // a point d metres back from the post, travelling against the run
    const at = (d) => { d = ((d % C) + C) % C; const seg = [S, Math.PI * r, S, Math.PI * r];
      // walking backwards from the post: along the home straight, round the turn, down the back straight, round the other turn
      let x, y, i = 0; while (i < 4 && d > seg[i]) { d -= seg[i]; i++; }
      const sgn = cw ? 1 : -1;                       // + = moving right along the bottom when walking backwards (clockwise run)
      if (i === 0) { x = postX + sgn * d * k; y = bot; }
      else if (i === 1) { const a = d / r, ccx = cw ? cx2 : cx1; x = ccx + sgn * Math.sin(a) * R; y = cy + Math.cos(a) * R; }
      else if (i === 2) { x = (cw ? cx2 : cx1) - sgn * d * k; y = top; }
      else { const a = d / r, ccx = cw ? cx1 : cx2; x = ccx - sgn * Math.sin(a) * R; y = cy - Math.cos(a) * R; }
      return [x, y]; };
    const outer = `M${cx1},${top} L${cx2},${top} A${R},${R} 0 0 1 ${cx2},${bot} L${cx1},${bot} A${R},${R} 0 0 1 ${cx1},${top} Z`;
    // the 200m markers (small, inside the track), and a flag at the start of every distance raced here, outside it
    const marks = []; for (let d = 200; d < C; d += 200) marks.push(d);
    const out = (x, y, o) => { const dx = x - (x < cx1 ? cx1 : x > cx2 ? cx2 : x), dy = y - cy, m = Math.hypot(dx, x < cx1 || x > cx2 ? dy : (y < cy ? -1 : 1)) || 1;
      return x < cx1 || x > cx2 ? [x + dx / m * o, y + dy / m * o] : [x, y + (y < cy ? -o : o)]; };
    const lab = (d) => { const [x, y] = at(d), [ix, iy] = out(x, y, -16);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.8" fill="#64748b"/>${d % 400 ? "" : `<text x="${ix.toFixed(1)}" y="${(iy + 4).toFixed(1)}" text-anchor="middle" font-size="9" fill="#64748b">${d}</text>`}`; };
    const D = [...new Set((dists || []).map(Number).filter((d) => d >= 700 && d <= 4000))].sort((a, b) => a - b);
    let placed = [];
    const flag = (d) => { const [x, y] = at(d); let o = 20; const near = () => placed.some(([px, py]) => Math.hypot(px - lx, py - ly) < 30);
      let [lx, ly] = out(x, y, o); while (near() && o < 80) { o += 15; [lx, ly] = out(x, y, o); } placed.push([lx, ly]);
      return `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="#1d4ed8" stroke-width="1"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="#1d4ed8" stroke="#fff" stroke-width="1.5"/>
        <text x="${lx.toFixed(1)}" y="${(ly + (ly < cy ? -3 : 11)).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#1d4ed8">${d}${d > C ? "*" : ""}</text>`; };
    const ax = cw ? postX + 90 : postX - 90, arrow = cw ? `M${ax},${bot + 26} l-40,0 m0,0 l8,-5 m-8,5 l8,5` : `M${ax},${bot + 26} l40,0 m0,0 l-8,-5 m8,5 l-8,5`;
    return `<svg viewBox="0 0 ${W} ${H}" class="tkmap" role="img" aria-label="Track map">
      <path d="${outer}" fill="#ecfdf5" stroke="#16a34a" stroke-width="10" stroke-linejoin="round"/>
      <path d="M${cw ? cx2 : cx1},${bot} L${cw ? cx1 : cx2},${bot}" stroke="#15803d" stroke-width="10"/>
      <line x1="${postX}" y1="${bot - 16}" x2="${postX}" y2="${bot + 16}" stroke="#dc2626" stroke-width="3"/><text x="${postX}" y="${bot - 22}" text-anchor="middle" font-size="12" font-weight="700" fill="#dc2626">Finish post</text>
      ${marks.map(lab).join("")}
      ${D.map(flag).join("")}
      <path d="${arrow}" stroke="#334155" stroke-width="2" fill="none"/>
      <text x="${(cx1 + cx2) / 2}" y="${cy + 4}" text-anchor="middle" font-size="13" fill="#166534">${C}m round · straight ${S0 || "?"}m</text>
      <text x="${(cx1 + cx2) / 2}" y="${bot + 30}" text-anchor="middle" font-size="11" fill="#334155">home straight</text>
    </svg>`;
  }
  // ------------------------------------------------------------ Racetracks: one track, everything at once
  pages["tracks"] = async function () {
    const AUS = new Set(["VIC", "NSW", "QLD", "SA", "WA", "TAS", "ACT", "NT"]);
    const codes = Object.entries(TRACKS).filter(([c, t]) => AUS.has(String(t[1]).toUpperCase()));
    const names = [...new Set(codes.map(([c, t]) => t[0]))].sort();
    $("#tklist").innerHTML = names.map((n) => `<option value="${esc(n)}">`).join("");
    const q = new URLSearchParams(location.search);
    const codeOf = (v) => { v = String(v || "").trim(); if (!v) return ""; const up = v.toUpperCase(); if (TRACKS[up]) return up;
      const k = nameKey(v), hit = codes.find(([c, t]) => nameKey(t[0]) === k); return hit ? hit[0] : ""; };
    $("#tkfind").onsubmit = (e) => { e.preventDefault(); const c = codeOf($("#tktrack").value);
      if (!c) { $("#tkbody").innerHTML = `<div class="pad note">Pick a track from the list as you type.</div>`; return; }
      location.search = `?track=${encodeURIComponent(c)}&period=${$("#tkperiod").value}`; };
    const code = codeOf(q.get("track")), period = q.get("period") === "24" ? "24" : "12";
    $("#tkperiod").value = period;
    if (!code) {
      $("#tkbody").innerHTML = `<section class="panel"><div class="panelhead">Tracks by state</div><div class="pad tkstates">${["VIC", "NSW", "QLD", "SA", "WA", "TAS", "ACT", "NT"].map((st) => { const L = codes.filter(([c, t]) => String(t[1]).toUpperCase() === st).sort((a, b) => a[1][0].localeCompare(b[1][0]));
        return L.length ? `<div><b>${st}</b><div class="tklist">${[...new Map(L.map(([c, t]) => [t[0], c])).entries()].map(([n, c]) => `<a href="?track=${encodeURIComponent(c)}">${esc(n)}</a>`).join("")}</div></div>` : ""; }).join("")}</div></section>`;
      return;
    }
    const T = track(code), all = sameTrackCodes(code, { track: code });
    $("#tktrack").value = T.name; $("#tktitle").textContent = T.name; $("#tkcrumb").textContent = T.name; document.title = `${T.name} | Racetracks | The Sporting Almanac`;
    $("#tksub").textContent = `${T.state || ""} · ${isClockwise({ track: code }) ? "clockwise (right-handed)" : "anticlockwise (left-handed)"} · the last ${period === "24" ? "2 years" : "12 months"}`;
    $("#tkbody").innerHTML = `<div class="pad note">Adding up every race here…</div>`;
    let H; try { H = await get(`/api/track-hub?track=${encodeURIComponent(all.join(","))}&period=${period}`); } catch (e) { H = null; }
    if (!H || !H.meetings) { $("#tkbody").innerHTML = `<div class="pad note">Couldn't load that just now. Try again in a minute.</div>`; return; }
    if (!H.meetings.length) { $("#tkbody").innerHTML = `<div class="pad note">No races here in that time.</div>`; return; }
    const hasSyn = H.meetings.some((m) => m.g === "syn");
    let g = "all", tab = "jockey", sortK = "w", railF = "all", openRail = "";
    const pc = (o, k = "w") => o && o.r ? Math.round(100 * o[k] / o.r) : -1;
    const GL = { all: "All tracks", dry: "Dry (F1–G4)", wet: "Wet (S5–H10)", syn: "Synthetic" };
    const peopleTab = (who) => { const L = H.people[who].filter((o) => o[g] && o[g].r);
      const v = (o, k) => { const x = o[g]; return k === "name" ? 0 : k === "wp" ? pc(x) : k === "pp" ? pc(x, "p") : k === "roi" ? (x.roi == null ? -999 : x.roi) : x[k]; };
      L.sort((a, b) => sortK === "name" ? a.name.localeCompare(b.name) : v(b, sortK) - v(a, sortK) || b[g].w - a[g].w);
      const th = (k, l) => `<th class="sortth${sortK === k ? " on" : ""}" data-k="${k}">${l}${sortK === k ? " ▾" : ""}</th>`;
      return `<p class="mini pad" style="margin:0">${L.length} ${who === "jockey" ? "jockeys" : "trainers"} with a runner here (${GL[g].toLowerCase()}). Click a heading to sort, best first. Green: 20%+ wins from 5+ ${who === "jockey" ? "rides" : "runners"}.</p>
        <div class="tablewrap"><table class="motab"><thead><tr><th class="name sortth${sortK === "name" ? " on" : ""}" data-k="name">${who === "jockey" ? "Jockey" : "Trainer"}</th>${th("r", who === "jockey" ? "Rides" : "Runners")}${th("w", "Wins")}${th("p", "Placed")}${th("wp", "Win %")}${th("pp", "Place %")}${th("prize", "Prize money")}${th("roi", "ROI")}${g === "all" ? "<th>Dry</th><th>Wet</th>" : ""}</tr></thead><tbody>
        ${L.map((o) => { const x = o[g], good = x.r >= 5 && pc(x) >= 20; const mini = (y) => y && y.r ? `${y.w}/${y.r} <span class="mini">${pc(y)}%</span>` : "–";
          return `<tr><td class="name"><a class="plink" href="${personURL(who, o.name)}">${esc(pname(personName(o.name)))}</a></td><td>${x.r}</td><td><b>${x.w}</b></td><td>${x.p}</td><td class="${good ? "mogood" : ""}">${pc(x)}%</td><td>${pc(x, "p")}%</td><td>$${x.prize.toLocaleString()}</td>
            <td class="${x.roi > 0 ? "pos" : ""}">${x.roi == null ? "–" : (x.roi > 0 ? "+" : "") + x.roi + "%"}</td>${g === "all" ? `<td>${mini(o.dry)}</td><td>${mini(o.wet)}</td>` : ""}</tr>`; }).join("")}</tbody></table></div>`; };
    const barTab = () => { const B = H.barriers[g] || {}, groups = ["≤1100m", "1200m", "1400m", "1600m", "1800–2100m", "2200m+"].filter((k) => B[k]);
      if (!groups.length) return `<p class="pad note">No barrier figures for ${GL[g].toLowerCase()}.</p>`;
      return groups.map((dg) => { const z = B[dg], bs = Object.keys(z).map(Number).sort((a, b) => a - b).filter((b) => z[b].r >= 3);
        const best = Math.max(...bs.map((b) => pc(z[b])));
        return `<div class="pad"><b>${dg}</b> <span class="mini">· ${bs.reduce((a, b) => a + z[b].w, 0)} races</span></div><div class="tablewrap"><table class="motab tkbars"><thead><tr><th>Barrier</th>${bs.map((b) => `<th>${b}</th>`).join("")}</tr></thead><tbody>
          <tr><td class="name">Wins / runners</td>${bs.map((b) => `<td>${z[b].w}/${z[b].r}</td>`).join("")}</tr>
          <tr><td class="name">Win %</td>${bs.map((b) => `<td class="${pc(z[b]) === best && z[b].w >= 2 ? "mobest" : pc(z[b]) >= 15 ? "mogood" : ""}">${pc(z[b])}%</td>`).join("")}</tr>
          <tr><td class="name">Place %</td>${bs.map((b) => `<td>${pc(z[b], "p")}%</td>`).join("")}</tr></tbody></table></div>`; }).join("") + `<p class="mini pad">Barriers with 3+ runners. Best win strike rate in bold, 15%+ shaded.</p>`; };
    const sRow = (o) => { if (!o || o.races < 3) return `<td colspan="${SETTLE.length + 1}" class="mini">not enough races</td>`; const b = Math.max(...SETTLE.map((k) => o[k]));
      return SETTLE.map((k) => `<td class="${o[k] === b ? "mobest" : ""}">${Math.round(100 * o[k] / o.races)}%</td>`).join("") + `<td class="mini">${o.races}</td>`; };
    const settleTab = () => { const ds = Object.keys(H.settle).map(Number).sort((a, b) => a - b).filter((d) => H.settle[d][g] && H.settle[d][g].races >= 3);
      return ds.length ? `<div class="tablewrap"><table class="motab mosettle"><thead><tr><th>Distance</th>${SETTLE.map((k) => `<th>${k}</th>`).join("")}<th>Races</th></tr></thead><tbody>
        ${ds.map((d) => `<tr><td><b>${d}m</b></td>${sRow(H.settle[d][g])}</tr>`).join("")}</tbody></table></div><p class="mini pad">Where the winners were in the running (at the 800m, or the 1200m in races of 1400m+), ${GL[g].toLowerCase()}. Most common in bold.</p>`
        : `<p class="pad note">Not enough races for ${GL[g].toLowerCase()}.</p>`; };
    const railTab = () => { const rk = Object.keys(H.byRail).filter((k) => railF === "all" || (railF === "true" ? k === "True" : k !== "True"))
        .sort((a, b) => (a === "True" ? -1 : b === "True" ? 1 : parseFloat(a.slice(1)) - parseFloat(b.slice(1))));
      const M = (k) => H.meetings.filter((m) => m.rk === k && (g === "all" || m.g === g));
      return `<div class="pad"><span class="seg">${[["all", "All rails"], ["true", "True"], ["out", "Out"]].map(([v, l]) => `<button class="filter ${railF === v ? "active" : ""}" data-rail="${v}">${l}</button>`).join("")}</span></div>
        ${rk.length ? `<div class="tablewrap"><table class="motab"><thead><tr><th class="name">Rail</th><th>Meetings</th>${SETTLE.map((k) => `<th>${k}</th>`).join("")}<th>Races</th><th>Winners' barriers 1–5 / 6–10 / 11+</th></tr></thead><tbody>
        ${rk.map((k) => { const o = H.byRail[k][g], ms = M(k); if (!ms.length && !o) return "";
          return `<tr class="tkrail${openRail === k ? " open" : ""}" data-rk="${esc(k)}"><td class="name"><b>${esc(k)}</b> <span class="mini">${openRail === k ? "▾" : "▸"}</span></td><td>${ms.length}</td>${sRow(o)}<td>${o && o.races ? `${Math.round(100 * o.bIn / o.races)}% / ${Math.round(100 * o.bMid / o.races)}% / ${Math.round(100 * o.bOut / o.races)}%` : "–"}</td></tr>
            ${openRail === k ? `<tr><td colspan="${SETTLE.length + 4}" class="mini">${ms.map((m) => `<a href="${meetingURL(code, m.date)}">${fmtDate(m.date)}</a> ${esc(goingShort(m.going, m.gn))}`).join(" · ") || "No meetings on this kind of track"}</td></tr>` : ""}`; }).join("")}</tbody></table></div>
        <p class="mini pad">Click a rail for its meetings. Rails come from the results and fields; a meeting with no rail recorded isn't counted here.</p>` : `<p class="pad note">No rails recorded here.</p>`}`; };
    const meetTab = () => { const L = H.meetings.filter((m) => g === "all" || m.g === g);
      return `<div class="tablewrap"><table class="motab"><thead><tr><th>Date</th><th>Races</th><th>Going</th><th class="name">Rail</th><th></th></tr></thead><tbody>
        ${L.map((m) => `<tr><td><a href="${meetingURL(code, m.date)}"><b>${fmtDate(m.date)}</b></a></td><td>${m.races}</td><td>${esc(goingShort(m.going, m.gn) || "—")}</td><td class="name">${esc(m.rail || "—")}</td><td><a href="${meetingURL(code, m.date)}">Results & stewards →</a></td></tr>`).join("")}</tbody></table></div>`; };
    const infoTab = async () => { const recs = await loadTrackRecords(code).catch(() => []);
      const F = ((await get(`/api/track-facts?track=${encodeURIComponent(all.join(","))}`).catch(() => [])) || [])[0];
      const cw = F && F.dir ? F.dir === "clockwise" : isClockwise({ track: code });
      setTimeout(() => { const a = $("#tkmapat"); if (a) trackMap(a, code, Object.keys(H.settle), { track: code }, null); }, 0);
      return `<div id="tkmapat"></div><div class="pad"><p><b>${esc(T.name)}</b> · ${esc(T.state || "")} · races ${cw ? "clockwise (right-handed)" : "anticlockwise (left-handed)"}${F ? ` · <b>${F.circ ? F.circ + "m" : "?"}</b> round · home straight <b>${F.straight ? F.straight + "m" : "?"}</b>` : ""}</p>

        <p class="mini">${H.meetings.length} meetings in the last ${period === "24" ? "2 years" : "12 months"}: ${H.meetings.filter((m) => m.g === "dry").length} dry, ${H.meetings.filter((m) => m.g === "wet").length} wet${hasSyn ? `, ${H.meetings.filter((m) => m.g === "syn").length} synthetic` : ""}.</p></div>
        ${recs.length ? `<div class="pad"><b>Track records</b></div><div class="tablewrap"><table class="motab"><thead><tr><th>Distance</th><th>Surface</th><th>Time</th><th class="name">Horse</th><th>Date</th></tr></thead><tbody>
          ${recs.slice().sort((a, b) => a.dist - b.dist).map((x) => `<tr><td>${x.dist}m</td><td>${esc(x.surface || "")}</td><td><b>${esc(x.time || "")}</b></td><td class="name">${esc(x.horse || "")}</td><td>${esc(x.date || "")}</td></tr>`).join("")}</tbody></table></div><p class="mini pad">Track records from punters.com.au.</p>` : ""}
        ${F ? "" : `<p class="mini pad">No size for this track yet, so no map.</p>`}`; };
    const TABS = [["jockey", "Jockeys"], ["trainer", "Trainers"], ["bar", "Barriers"], ["settle", "Where winners settle"], ["rail", "Rails"], ["meet", "Meetings"], ["info", "Track info"]];
    const draw = async () => {
      const body = tab === "jockey" || tab === "trainer" ? peopleTab(tab) : tab === "bar" ? barTab() : tab === "settle" ? settleTab() : tab === "rail" ? railTab() : tab === "meet" ? meetTab() : await infoTab();
      $("#tkbody").innerHTML = `<section class="panel"><div class="panelhead tkhead"><span class="seg">${TABS.map(([k, l]) => `<button class="filter ${tab === k ? "active" : ""}" data-tab="${k}">${l}</button>`).join("")}</span>
        <span class="seg">${["all", "dry", "wet"].concat(hasSyn ? ["syn"] : []).map((k) => `<button class="filter ${g === k ? "active" : ""}" data-g="${k}">${GL[k]}</button>`).join("")}</span></div>${body}</section>`;
      const box = $("#tkbody");
      box.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; sortK = "w"; draw(); });
      box.querySelectorAll("[data-g]").forEach((b) => b.onclick = () => { g = b.dataset.g; draw(); });
      box.querySelectorAll("th[data-k]").forEach((b) => b.onclick = () => { sortK = b.dataset.k; draw(); });
      box.querySelectorAll("[data-rail]").forEach((b) => b.onclick = () => { railF = b.dataset.rail; draw(); });
      box.querySelectorAll("tr[data-rk]").forEach((b) => b.onclick = () => { openRail = openRail === b.dataset.rk ? "" : b.dataset.rk; draw(); });
    };
    draw();
  };
  async function personTrials(type, name) {
    let box = $("#ptrials"); if (!box) { $("#pbody").insertAdjacentHTML("afterend", `<div id="ptrials"></div>`); box = $("#ptrials"); }
    const L = await get(`/api/person-trials?type=${type}&name=${encodeURIComponent(name)}`).catch(() => []);
    if (!Array.isArray(L) || !L.length) { box.innerHTML = ""; return; }
    const w = L.filter((x) => String(x.position).trim() === "1").length;
    box.innerHTML = `<section class="panel"><div class="panelhead">Barrier trials & jump-outs · last 12 months <span class="mini">· ${L.length} ${type === "jockey" ? "rides" : "runners"}, ${w} heat${w === 1 ? "" : "s"} won</span></div>
      <div class="tablewrap"><table><thead><tr><th>Date</th><th class="name">Venue</th><th>Heat</th><th>Dist</th><th>Going</th><th class="name">Horse</th><th>Finish</th><th>Margin</th><th class="name">${type === "jockey" ? "Trainer" : "Rider"}</th></tr></thead><tbody>
      ${L.slice(0, 150).map((x) => { const u = `trials.html?date=${x.date}&track=${encodeURIComponent(x.track)}#heat${x.race}`, jo = /jump/i.test(x.race_name || "");
        return `<tr><td><a href="${u}">${fmtDate(x.date)}</a></td><td class="name"><a href="${u}">${esc(track(x.track).name)}</a></td><td>${esc(String(x.race))}${jo ? ' <span class="pill">J/O</span>' : ""}</td><td>${dash(x.distance)}</td><td>${goCode(x)}</td>
          <td class="name"><a href="${horseURL(x.horse)}">${esc(x.horse)}</a></td><td><a href="${u}"><b>${esc(posLabel(x) || x.position || "—")}</b>${x.starters ? `<span class="mini">/${esc(x.starters)}</span>` : ""}</a></td><td>${String(x.position).trim() !== "1" && x.margin ? esc(mgn(x.margin)) + "L" : ""}</td>
          <td class="name">${personLink(type === "jockey" ? "trainer" : "jockey", type === "jockey" ? x.trainer : x.jockey)}</td></tr>`; }).join("")}</tbody></table></div></section>`;
  }
  pages["person"] = async function () {
    // boxes: Jockey, Trainer, Track (any combination). Old links: ?type=jockey&name=...
    let jq = fixName(qs("jockey")), tq = fixName(qs("trainer"));
    if (!jq && !tq && qs("name")) { if (qs("type") === "trainer") tq = qs("name"); else jq = qs("name"); }
    const trackCodes = qs("track").split(",").filter(Boolean);
    const type = jq ? "jockey" : "trainer", name = jq || tq, withName = jq ? tq : "", other = type === "jockey" ? "trainer" : "jockey";
    const T = type === "jockey" ? "Jockey" : "Trainer", O = other === "jockey" ? "Jockey" : "Trainer";
    const trackName = trackCodes.length ? track(trackCodes[0]).name : "";
    const hq = qs("horse");
    $("#pjockey").value = jq; $("#ptrainer").value = tq; $("#ptrack").value = trackName; if ($("#phorse")) $("#phorse").value = hq;
    // predictive boxes
    const suggest = (input, list, kind) => { let tm = null, last = "";
      input.addEventListener("input", () => { clearTimeout(tm); const q = input.value.trim(); if (q.length < 2 || q === last) return;
        tm = setTimeout(async () => { last = q; const L = await get(`/api/people?v=2&type=${kind}&q=${encodeURIComponent(q)}`).catch(() => []);
          list.innerHTML = L.map((x) => `<option value="${esc(x.name)}">${kind === "horse" ? `${x.n} start${x.n === 1 ? "" : "s"} · last ${fmtDate(x.last)}` : `${x.n} ${kind === "jockey" ? "rides" : "runners"} in the last 12 months`}</option>`).join(""); }, 180); }); };
    suggest($("#pjockey"), $("#pjlist"), "jockey"); suggest($("#ptrainer"), $("#ptlist"), "trainer"); if ($("#phorse")) suggest($("#phorse"), $("#phlist"), "horse");
    const tnames = [...new Set(Object.values(TRACKS).map((v) => v[0]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    $("#ptklist").innerHTML = tnames.map((n) => `<option value="${esc(n)}">`).join("");
    // Safari: with a suggestion list open, the first click on Show only closes the list; go on the press itself
    { const b = $("#pfind button[type=submit]"); if (b) b.addEventListener("pointerdown", (e) => { e.preventDefault(); $("#pfind").requestSubmit ? $("#pfind").requestSubmit() : $("#pfind").onsubmit(new Event("submit")); }); }
    $("#pfind").onsubmit = (e) => { e.preventDefault();
      const j = $("#pjockey").value.trim(), t = $("#ptrainer").value.trim(), k = $("#ptrack").value.trim().toLowerCase(), h = $("#phorse") ? $("#phorse").value.trim() : "";
      if (h && !j && !t) { location.href = horseURL(h); return; }              // a horse on its own: its own page
      const codes = k ? Object.entries(TRACKS).filter(([, v]) => String(v[0]).toLowerCase() === k).map(([c]) => c) : [];
      if (!j && !t) { $("#pbody").innerHTML = `<div class="pad note">Type a jockey, a trainer or a horse (or a combination), and a track if you like.</div>`; return; }
      if (k && !codes.length) { $("#pbody").innerHTML = `<div class="pad note">Pick a track from the list as you type.</div>`; return; }
      location.href = `person.html?${j ? "jockey=" + encodeURIComponent(j) + "&" : ""}${t ? "trainer=" + encodeURIComponent(t) + "&" : ""}${codes.length ? "track=" + encodeURIComponent(codes.join(",")) + "&" : ""}${h ? "horse=" + encodeURIComponent(h) : ""}`.replace(/&$/, ""); };
    if (!name) { $("#ptitle").textContent = "Jockeys & Trainers"; jtBoards($("#pbody")); return; }
    const title = [jq, tq].filter(Boolean).join(" + ") + (hq ? " on " + hq : "") + (trackName ? " at " + trackName : "");
    $("#ptitle").textContent = pname(title); document.title = title + " | The Sporting Almanac";
    $("#pcrumb").textContent = jq && tq ? "Combination" : T + "s";
    loading($("#pbody"));
    // the first look at a busy jockey adds up a year of results and can time out: try again by itself (it's quick once done)
    let P;
    for (let attempt = 1; attempt <= 4 && !P; attempt++) {
      try { P = await get(`/api/person?v=7&type=${type}&name=${encodeURIComponent(name)}${withName ? "&with=" + encodeURIComponent(withName) : ""}${trackCodes.length ? "&tracks=" + encodeURIComponent(trackCodes.join(",")) : ""}${hq ? "&horse=" + encodeURIComponent(hq) : ""}`); }
      catch (e) { if (attempt === 4) { $("#pbody").innerHTML = `<div class="pad note">Couldn't load that just now. Press Show to try again.</div>`; return; }
        $("#pbody").innerHTML = `<div class="pad note">Adding up 12 months of results… (${attempt + 1} of 4)</div>`; await new Promise((ok) => setTimeout(ok, 1500 * attempt)); }
    }
    // their barrier trials and jump-outs too (an apprentice yet to ride in a race still shows up here), below everything else
    if (!withName) personTrials(type, name);
    if (!P.overall.rides && !P.upcoming.length) { $("#pbody").innerHTML = `<div class="pad note">No ${type === "jockey" ? "race rides" : "race runners"} found for that in the last 12 months${type === "jockey" ? " (trials and jump-outs are below)" : ""}. Check the spelling (pick a name from the list as you type).</div>`; return; }
    const shownTitle = [type === "jockey" ? P.name : P.with, type === "jockey" ? P.with : P.name].filter(Boolean).join(" + ") + (hq ? " on " + hq : "") + (trackName ? " at " + trackName : "");
    $("#ptitle").textContent = pname(shownTitle); document.title = shownTitle + " | The Sporting Almanac";
    const ARR = type === "trainer" && !withName ? await stableArrivals(P.name) : null;
    $("#psub").textContent = `${withName ? "Jockey & trainer together" : T}${trackName ? " at " + trackName : ""} · last 12 months (since ${fmtDate(P.since)})`;
    const roiTxt = (v) => v === null || v === undefined ? "—" : `<span class="${v >= 0 ? "pos" : "neg"}">${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%</span>`;
    const o = P.overall, ride = type === "jockey" ? "Rides" : "Runners";
    // tracks: one row per track name (Randwick and its inner track kept apart, as named)
    const byName = new Map();
    for (const x of P.byTrack) { const nm = track(x.key).name || x.key, t = byName.get(nm);
      if (!t) byName.set(nm, { ...x, name: nm, code: x.key, _e: (x.expected || 0) }); else { ["rides", "wins", "seconds", "thirds", "places", "priced"].forEach((k) => t[k] += x[k]); t._e += x.expected || 0;
        t.expected = Math.round(t._e * 10) / 10; t.ae = t._e > 0 ? Math.round(t.wins / t._e * 100) / 100 : null; } }
    const tracks = [...byName.values()].map((t) => ({ ...t, strike: t.rides ? t.wins / t.rides * 100 : 0, place: t.rides ? t.places / t.rides * 100 : 0,
      roi: P.byTrack.filter((x) => (track(x.key).name || x.key) === t.name).reduce((a, x) => a + (x.roi === null ? 0 : x.roi * x.priced), 0) / (t.priced || 1) }));
    tracks.forEach((t) => { if (!t.priced) t.roi = null; });
    let tSort = { k: "rides", d: -1 }, pSort = { k: "wins", d: -1 }, minRides = 5;
    const head = (cols, st, id) => `<tr>${cols.map(([k, lab, cls]) => `<th class="${cls || ""} sortable" data-sort="${k}" data-tbl="${id}">${lab}${st.k === k ? (st.d < 0 ? " ▾" : " ▴") : ""}</th>`).join("")}</tr>`;
    const sorted = (list, st) => [...list].sort((a, b) => { const x = a[st.k], y = b[st.k]; if (typeof x === "string") return st.d * String(x).localeCompare(String(y));
      return st.d * ((x ?? -1e9) - (y ?? -1e9)); });
    const statCols = [["rides", ride], ["wins", "Wins"], ["seconds", "2nds"], ["thirds", "3rds"], ["strike", "Strike"], ["place", "Place %"], ["roi", "ROI"], ["ae", "A/E"]];
    const aeTxt = (x) => x.ae === null || x.ae === undefined ? "—" : `<span class="${x.ae >= 1 ? "pos" : "neg"}" title="${x.wins} wins against ${x.expected} expected from the starting prices">${x.ae.toFixed(2)}</span>`;
    const statTds = (x) => `<td>${x.rides}</td><td><b>${x.wins}</b></td><td>${x.seconds}</td><td>${x.thirds}</td><td>${x.strike.toFixed(1)}%</td><td>${x.place.toFixed(1)}%</td><td>${roiTxt(x.roi)}</td><td>${aeTxt(x)}</td>`;
    // records by kind of run, last 12 months. Trainers: first up / second up / debut, the horse's age, jumpers, stakes.
    // Jockeys: track conditions (synthetic included), and the lightest weight ridden.
    const recordsPanel = (R) => {
      if (!R) return "";
      const row = (label, x, note) => x && x.rides ? `<tr><td class="name"><b>${label}</b>${note ? ` <span class="mini">${note}</span>` : ""}</td>${statTds(x)}</tr>` : "";
      const block = (title, rows) => { const body = rows.join(""); return body ? `<tr class="recgrp"><td class="name" colspan="9">${title}</td></tr>${body}` : ""; };
      // both: dry / wet / synthetic, distance bands, starting price bands
      const common = [
        block("Track", [row("Dry", R.surface && R.surface.dry, "Firm & Good 1-4"), row("Wet", R.surface && R.surface.wet, "Soft 5 to Heavy 10"), row("Synthetic", R.surface && R.surface.syn)]),
        block("Distance", R.dist ? [row("Up to 1299m", R.dist.d1), row("1300-1799m", R.dist.d2), row("1800-2399m", R.dist.d3), row("2400m and up", R.dist.d4)] : []),
        block("Starting price", R.price ? [row("Odds on", R.price.on, "under $2"), row("$2 to $5", R.price.p2), row("$5.50 to $9.50", R.price.p5), row("$10 to $16", R.price.p10),
          row("$18 to $32", R.price.p18), row("$33 and over", R.price.p33)] : []),
      ];
      const blocks = type === "trainer" ? [
        block("Fitness", [row("First up", R.up.first, "12+ weeks off"), row("Second up", R.up.second), row("Third up and on", R.up.later), row("Debut", R.up.debut)]),
        block("Age", [row("2YOs", R.age["2YO"]), row("3YOs", R.age["3YO"]), row("4YO and up", R.age["4YO+"])]),
        block("Stakes races", [row("All stakes", R.stakes.all), row("Group 1", R.stakes.G1), row("Group 2", R.stakes.G2), row("Group 3", R.stakes.G3), row("Listed", R.stakes.LR)]),
        block("Jumpers", [row("Jumps races", R.jumps, "hurdles & steeples"), R.jumps && R.jumps.rides ? row("Flat races", R.flat) : ""]),
        block("First start after a health problem", R.afterVet ? [row("After bleeding", R.afterVet.bled, "bled from the nostrils at its previous start"), row("After EIPH", R.afterVet.eiph, "blood found in the airways at its previous start"),
          row("After lameness", R.afterVet.lame),
          row("After a heart irregularity", R.afterVet.heart), row("After breathing trouble", R.afterVet.breathing)] : []),
        block("Gear changes", (R.gear || []).map((g) => row(`${esc(g.gear)} ${esc(g.change === "first run since" ? "(first run since)" : g.change)}`, g))),
      ] : [
        block("Track conditions", ["Firm", "Good", "Soft", "Heavy"].map((g) => row(g, R.going[g]))),
        block("Synthetic tracks", [row("Synthetic", R.going.Synthetic, "Pakenham, Ballarat, Gold & Sunshine Coast Poly, Devonport")]),
        block("Riding weight", [R.weight ? `<tr><td class="name"><b>Lightest ridden</b></td><td colspan="8"><b>${R.weight.lightest}kg</b> <span class="mini">· ${R.weight.at} ride${R.weight.at === 1 ? "" : "s"} at that weight, last on ${fmtDate(R.weight.last)}</span></td></tr>` : "",
          row("Under 55kg", R.weight && R.weight.under55)]),
      ];
      const body = [...common, ...blocks].join("");
      return body ? `<section class="panel"><div class="panelhead">Records · last 12 months</div><div class="tablewrap"><table class="rectable"><thead><tr><th class="name"></th>${statCols.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead>
        <tbody>${body}</tbody></table></div></section>` : "";
    };
    function draw() {
      const parts = P.partners.filter((x) => x.rides >= minRides);
      $("#pbody").innerHTML = `
        <div class="grid stats6">${[[ride, o.rides], ["Wins", o.wins], ["Strike rate", o.strike.toFixed(1) + "%"], ["Place %", o.place.toFixed(1) + "%"], ["ROI", roiTxt(o.roi)], ["A/E", aeTxt(o)]]
          .map(([k, v]) => `<div class="stat"><small>${k}</small><b>${v}</b></div>`).join("")}</div>
        ${P.form ? `<section class="panel"><div class="panelhead">Recent form</div><div class="tablewrap"><table><thead><tr><th class="name"></th><th>${ride}</th><th>Wins</th><th>2nds</th><th>3rds</th><th>Strike</th><th>Place %</th><th>ROI</th><th title="Actual to expected: wins ÷ the wins the starting prices said they should have">A/E</th></tr></thead><tbody>
          ${[["Last 50", P.form.last50], ["Last 100", P.form.last100], ["Last 12 months", o]].filter(([, x]) => x && x.rides).map(([k, x]) =>
            `<tr><td class="name"><b>${k}</b>${k !== "Last 12 months" && x.rides < (k === "Last 50" ? 50 : 100) ? ` <span class="mini">(${x.rides} in 12 months)</span>` : ""}</td>${statTds(x)}</tr>`).join("")}</tbody></table></div></section>` : ""}
        ${recordsPanel(P.records)}
        ${settledPanel(P.settled, type)}
        <p class="mini" style="margin:6px 0 16px">ROI = profit or loss from $1 on every ${type === "jockey" ? "ride" : "runner"} at the starting price.
          A/E (actual to expected) = wins ÷ the wins the starting prices said they should have (bookmakers' margin taken out). Over 1.00 = winning more often than the market expects.${type === "trainer" && P.asStable.length > 1 ? " Includes every stable they're part of." : ""}</p>
        ${P.upcoming.length ? `<section class="panel"><div class="panelhead">Coming up · ${P.upcoming.length} ${type === "jockey" ? "ride" : "runner"}${P.upcoming.length === 1 ? "" : "s"}</div><div class="tablewrap"><table>
          <thead><tr><th>Date</th><th class="name">Meeting</th><th>Race</th><th class="name">Horse</th><th>Barrier</th><th class="name">${O}</th>
            <th title="This jockey and trainer together over the last 12 months">Strike with ${O.toLowerCase()}</th><th title="$1 on every ride together at SP, last 12 months">ROI with ${O.toLowerCase()}</th>
            <th title="${type === "jockey" ? "This jockey's record on the horse" : "This trainer's record with the horse"} (starts: wins-seconds-thirds)">${type === "jockey" ? "Record on horse" : "Record with horse"}</th></tr></thead><tbody>${P.upcoming.map((x) => {
              const c = x.combo || {}, h = x.onHorse || {};
              return `<tr><td>${fmtDate(x.date)}</td><td class="name"><a href="${meetingURL(x.track, x.date)}">${esc(track(x.track).name)}</a></td><td><a href="${raceURL(x)}">R${x.race}</a>${x.distance ? ` <span class="mini">${esc(x.distance)}m</span>` : ""}</td>
             <td class="name"><a href="${horseURL(x.horse)}">${esc(x.horse)}</a>${ARR && ARR.upcoming && ARR.upcoming[x.horse_key]
               ? `<div class="mini newstable">New to the stable · ${ordStart(ARR.upcoming[x.horse_key].next)} start${ARR.upcoming[x.horse_key].from ? ` (was ${esc(ARR.upcoming[x.horse_key].from)})` : ""}</div>` : ""}</td><td>${dash(x.barrier)}</td><td class="name">${personLink(other, x[other])}</td>
             <td>${c.rides ? `<b>${c.strike.toFixed(1)}%</b> <span class="mini">${c.wins}/${c.rides}</span>` : `<span class="mini">none in 12 months</span>`}</td>
             <td>${c.rides ? roiTxt(c.roi) : "—"}</td>
             <td>${h.starts ? `<b>${h.starts}: ${h.wins}-${h.seconds}-${h.thirds}</b>` : `<span class="mini">${type === "jockey" ? "first ride" : "first start"}</span>`}</td></tr>`; }).join("")}</tbody></table></div></section>` : ""}
        ${ARR ? arrivalsPanel(ARR) : ""}
        ${trackCodes.length ? "" : `<section class="panel"><div class="panelhead">By track</div><div class="tablewrap"><table><thead>${head([["name", "Track", "name"], ...statCols], tSort, "t")}</thead><tbody>
          ${sorted(tracks, tSort).map((t) => `<tr><td class="name">${esc(t.name)}</td>${statTds(t)}</tr>`).join("")}</tbody></table></div></section>`}
        ${withName ? "" : `<section class="panel"><div class="panelhead"><span>Best ${O.toLowerCase()}s with ${esc(pname(P.name))}${trackName ? " at " + esc(trackName) : ""}</span>
          <span class="filters" style="margin:0">${[3, 5, 10, 20].map((n) => `<button class="filter ${minRides === n ? "active" : ""}" data-min="${n}">${n}+ ${type === "jockey" ? "rides" : "rides"}</button>`).join("")}</span></div>
          <div class="tablewrap"><table><thead>${head([["name", O, "name"], ...statCols], pSort, "p")}</thead><tbody>
          ${sorted(parts, pSort).map((x) => `<tr><td class="name">${personLink(other, x.name)}</td>${statTds(x)}</tr>`).join("") || `<tr><td colspan="9">None with ${minRides}+ rides together.</td></tr>`}</tbody></table></div></section>`}
        ${type === "trainer" && P.asStable.length > 1 ? `<section class="panel"><div class="panelhead">By stable name</div><div class="tablewrap"><table><thead><tr><th class="name">Trained as</th>${statCols.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>
          ${P.asStable.map((x) => `<tr><td class="name">${personLink("trainer", x.name)}</td>${statTds(x)}</tr>`).join("")}</tbody></table></div></section>` : ""}
        <section class="panel"><div class="panelhead">Latest ${type === "jockey" ? "rides" : "runners"}</div><div class="tablewrap"><table>
          <thead><tr><th>Date</th><th class="name">Track</th><th>Race</th><th class="name">Horse</th><th>Pos</th><th>SP</th><th class="name">${O}</th></tr></thead><tbody>${P.recent.map((x) =>
            `<tr class="${pos(x) === 1 ? "win" : ""}"><td>${fmtDate(x.date)}</td><td class="name"><a href="${meetingURL(x.track, x.date)}">${esc(track(x.track).name)}</a></td><td><a href="${raceURL(x)}">R${x.race}</a>${x.distance ? ` <span class="mini">${esc(x.distance)}m</span>` : ""}</td>
             <td class="name"><a href="${horseURL(x.horse, x)}">${esc(x.horse)}</a></td><td><b>${posLabel(x)}</b></td><td>${dash(x.starting_odds)}</td><td class="name">${personLink(other, x[other])}</td></tr>`).join("")}</tbody></table></div></section>`;
      $$("th.sortable", $("#pbody")).forEach((h) => h.onclick = () => { const st = h.dataset.tbl === "t" ? tSort : pSort;
        if (st.k === h.dataset.sort) st.d = -st.d; else { st.k = h.dataset.sort; st.d = h.dataset.sort === "name" ? 1 : -1; } draw(); });
      $$("[data-min]", $("#pbody")).forEach((b) => b.onclick = () => { minRides = Number(b.dataset.min); draw(); });
    }
    draw();
  };
  // ---------------------------------------------- stewards' reports (every Australian state)
  const STEW_STATES = new Set(["VIC", "NSW", "ACT", "QLD", "SA", "WA", "TAS", "NT", "HK"]);
  const stewMeet = {};
  const stewardsFor = (t, d) => stewMeet[t + "|" + d] ||= get(`/api/stewards?track=${encodeURIComponent(t)}&date=${d}`).catch(() => null);
  const STEW_LAST = {};
  // each runner's latest stewards' comment, for the "Last start" line under its name in upcoming fields
  async function loadLastStewards(runs) {
    const keys = [...new Set(runs.map((r) => r.horse_key).filter((k) => k && !(k in STEW_LAST)))];
    for (let i = 0; i < keys.length; i += 100) {
      const part = keys.slice(i, i + 100);
      part.forEach((k) => STEW_LAST[k] = null);
      const rows = await get("/api/stewards?keys=" + encodeURIComponent(part.join(","))).catch(() => []);
      for (const x of rows) STEW_LAST[x.horse_key] = x;
    }
  }
  const lastStew = (r, history) => { const s = STEW_LAST[r.horse_key], h0 = (history[r.horse_key] || [])[0];
    return s && h0 && s.date === h0.date && String(s.track).toUpperCase() === String(h0.track).toUpperCase() ? s : null; };
  // the stewards' words that matter, in three groups: an unlucky finish, a bad start, a horse that raced keenly
  const STEW_KW = [
    ["fin", "Unlucky", /\b(disappointed for (a |clear )?(narrow )?run(ning)?|was checked|crowded for room|blocked|held up|(raced|racing) in restricted room|restricted room|(had )?difficulty obtaining (completely )?clear running|(went to the (line|end of the race) )?(not|unable to be|could not be|without being|not able to be) (fully )?tested|unable to be tested|not (fully )?ridden out( to the finish)?|unable to (be )?(fully )?ridden out|unable to ride out( in (a|the) normal manner)?|(an )?inquiry (was )?adjourned|adjourned inquir(y|ies))\b/gi],
    ["start", "Bad start", /\b((very |slightly )?slow (into stride|to begin)( \(\d+L\))?|jumped (only )?fairly|began (awkwardly|only fairly|poorly)|missed the start|got unbalanced|bound(ed|ing)|knuckl(ed|ing)( badly)?|stumbl(ed|ing)|(nearly|almost) (lost|dislodged) (its |the |his |her )?rider|stood flat[- ]footed)\b/gi],
    ["run", "Keen", /\b(pull(ed|ing) (very |too )?(hard|keenly|freely|for (its|his|her) head)|pulling(?! up| out| away| back)|over[- ]?rac(e|ed|es|ing)|(commenced to )?rac(ed|ing) (very |too )?(keenly|fiercely|freely)|raced ungenerously|(failed|refused|reluctant|unwilling|declined) to settle|(would|did) not settle|(was |were )?(very |too )?keen( early| throughout| in the early stages)?|fought (the |its )?rider|hard to (settle|restrain)|over-?raced)\b/gi],
    ["wide", "Wide, no cover", /\b((raced|racing|was|being|travelled|caught|trapped|three|four|five|six|seven|3|4|5|6|7)[- ]?(w|wd|wide)|wide)\b[^.;]{0,25}?\b(no cover|without (any )?cover|w\/o cover|nc)\b|\bwithout cover\b/gi]];
  const stewTags = (t) => STEW_KW.filter(([, , re]) => { re.lastIndex = 0; return re.test(String(t || "")); }).map(([k, l]) => `<span class="stewtag st-${k}">${l}</span>`).join("");
  const stewHi = (t) => { let h = esc(t || ""); for (const [k, , re] of STEW_KW) h = h.replace(re, (m) => `<mark class="stk st-${k}">${m}</mark>`); return h; };
  const stewLine = (s) => s ? `<div class="mini stew" title="Click to read it all">🗒 <b>Last start:</b> ${stewTags(s.comment)} ${stewHi(s.comment)}</div>` : "";
  // in the field the last-start comment runs along the bottom of the runner, full width, nothing to open
  const stewRow = (s, cols) => s ? `<tr class="stewrow fieldstew"><td></td><td colspan="${cols}"><span class="mini">🗒 <b>Last start (${esc(fmtDate(s.date))}):</b></span> ${stewTags(s.comment)} ${stewHi(s.comment)}</td></tr>` : "";
  document.addEventListener("click", (e) => { const x = e.target.closest && e.target.closest(".stew"); if (x) x.classList.toggle("open"); });
  const stewNone = (t, d) => `<div class="pad note">${STEW_STATES.has(track(t).state) || !track(t).state
    ? `No stewards' report for this meeting yet. They're usually published the evening after racing and appear here soon after.`
    : `Stewards' reports are collected for Australian meetings.`}</div>`;
  // the Stewards tab: this race's comments (finishing order), notes for the race, and the meeting's opening notes
  async function stewardsPanel(el, t, d, n, runs, up, history) {
    if (!el) return;
    if (up) {
      await loadLastStewards(runs);
      const rows = runs.filter((r) => !isScr(r)).map((r) => {
        const s = STEW_LAST[r.horse_key], h0 = (history[r.horse_key] || [])[0];
        const last = s && h0 && s.date === h0.date;
        return `<tr><td><b>${dash(r.number)}</b></td><td class="name">${horseCell(r)}</td><td class="mini">${s ? `<a href="${raceURL(s)}">${fmtDate(s.date)} ${esc(track(s.track).name)}</a>${last ? "" : "<br><i>not its last start</i>"}` : "—"}</td>
          <td class="name stewtext">${s ? stewTags(s.comment) + " " + stewHi(s.comment) : `<span class="mini">${h0 ? "No comment from the stewards at its last start." : "First starter."}</span>`}</td></tr>`;
      }).join("");
      el.innerHTML = `<div class="tablewrap"><table><thead><tr><th>No.</th><th class="name">Horse</th><th>From</th><th class="name">Latest stewards' comment</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="pad note">The stewards' latest comment on each runner. The report for this race appears here after it's run.</p>`;
      return;
    }
    loading(el);
    const x = await stewardsFor(t, d);
    if (!x || !x.meeting || !x.meeting.found) { el.innerHTML = stewNone(t, d); return; }
    const mine = x.rows.filter((r) => Number(r.race) === Number(n));
    const byKey = Object.fromEntries(mine.filter((r) => r.horse_key).map((r) => [r.horse_key, r]));
    const order = byFinish(runs).filter((r) => byKey[r.horse_key]);
    const extra = mine.filter((r) => r.horse_key && !order.some((o) => o.horse_key === r.horse_key));
    const gen = mine.find((r) => !r.horse_key);
    el.innerHTML = (order.length || extra.length ? `<div class="tablewrap"><table><thead><tr><th>Pos</th><th class="name">Horse</th><th class="name">Stewards' comment</th></tr></thead><tbody>${
        order.map((r) => `<tr><td>${posLabel(r)}</td><td class="name">${horseCell(r)}</td><td class="name stewtext">${stewTags(byKey[r.horse_key].comment)} ${stewHi(byKey[r.horse_key].comment)}</td></tr>`).join("")
        + extra.map((r) => `<tr><td>—</td><td class="name">${esc(r.horse)}</td><td class="name stewtext">${stewTags(r.comment)} ${stewHi(r.comment)}</td></tr>`).join("")}</tbody></table></div>`
        : `<div class="pad note">The stewards made no comments on runners in this race.</div>`)
      + (gen ? `<div class="pad stewgen"><b>Also in this race</b><p>${esc(gen.comment).replace(/\n/g, "<br>")}</p></div>` : "")
      + (x.meeting.general ? `<details class="pad stewgen"><summary>Meeting notes (stewards panel, rider changes, fines, suspensions)</summary><p>${esc(x.meeting.general).replace(/\n/g, "<br>")}</p></details>` : "")
      + `<p class="pad note">From the official stewards' report.</p>`;
  }

  // track upgraded or downgraded during the day: "Good 4 (R1–R4) → upgraded to Good 3 from R5"
  function goingChanges(el, firsts) {
    if (!el) return;
    const segs = [];
    for (const r of firsts) { const g = goingLabel(r); if (!g) continue; const last = segs[segs.length - 1];
      if (last && last.g === g) last.to = r.race; else segs.push({ g, from: r.race, to: r.race }); }
    const old = $("#goingchg"); if (old) old.remove();
    if (segs.length < 2) return;
    // a rating that comes back after another (Good 4, Good 3, Good 4, Good 3 …) is the results disagreeing, not the track
    // changing back and forth: no banner then
    if (segs.some((x, i) => segs.slice(0, i - 1).some((y) => y.g === x.g))) return;
    const n = (g) => parseInt(String(g).replace(/\D+/g, " ").trim().split(" ").pop(), 10);
    el.insertAdjacentHTML("afterend", `<div id="goingchg" class="goingchg"><b>Track rating changed today:</b> ${segs.map((x, i) => {
      const dir = i === 0 ? "" : n(x.g) < n(segs[i - 1].g) ? "upgraded to " : n(x.g) > n(segs[i - 1].g) ? "downgraded to " : "changed to ";
      return `${i ? " → " : ""}${dir}<b>${esc(x.g)}</b> <span class="mini">(${x.from === x.to ? "R" + x.from : "R" + x.from + "–R" + x.to})</span>`; }).join("")}</div>`);
  }
  // track records (punters.com.au, collected by the helper): one fetch per track
  const TREC = {};
  const loadTrackRecords = async (t) => { if (!(t in TREC)) { try { TREC[t] = (await get(`/api/track-records?track=${encodeURIComponent(t)}`)).records || []; } catch (e) { TREC[t] = []; } } return TREC[t]; };
  const trackRecordHtml = (t, r0, runs) => {
    const list = TREC[t] || [], dist = parseInt(r0.distance, 10), syn = /synth/i.test(goingLabel(r0) || "");
    const rec = list.find((x) => x.dist === dist && (syn ? x.surface === "Synthetic" : x.surface !== "Synthetic" && x.surface !== "Inner")) || list.find((x) => x.dist === dist);
    if (!rec) return "";
    const win = (runs || []).find((r) => pos(r) === 1), ws = win ? timeSecs(win.finish_time) : 0;
    const gap = ws && rec.secs ? ws - rec.secs : null;
    return ` <span class="trrec" title="Track record from punters.com.au">Track record <b>${esc(rec.time.replace(/^0(\d):/, "$1:"))}</b> · ${esc(rec.horse || "")}${rec.date ? " · " + rec.date.slice(0, 4) : ""}${
      gap === null ? "" : gap <= 0.005 ? ' · <b class="l6up">new record?</b>' : ` · winner ${gap.toFixed(2)}s outside`}</span>`; };
  pages["meeting"] = async function () {
    const t = qs("track"), d = qs("date");
    if (t && d && d >= shiftDate(todayISO(), -1)) liveWatch(t, d, () => pages["meeting"]());
    if (!t || !d) { $("#main").innerHTML = `<p class="sub">Choose a meeting from the <a href="form-guide.html">Form Guide</a>.</p>`; return; }
    $("#datecrumb").href = "form-guide.html?date=" + d;
    loading($("#runners"));
    let card;
    try { card = fixHistory(await get(`/api/card?track=${encodeURIComponent(t)}&date=${d}`)); } catch (e) { return fail($("#runners"), e); }
    const tr = track(t, card.runs[0]), up = card.upcoming, upSet = new Set(card.upcoming_races || []);
    const upR = (n) => up || upSet.has(Number(n));                       // part-way through the day: some races still to run
    const RES_HEAD = $("#runners").closest("table").querySelector("thead").innerHTML;
    document.title = `${tr.name} ${fmtDate(d)} | The Sporting Almanac`;
    $("#trackname").textContent = tr.name; $("#trackcrumb").textContent = tr.name;
    if (!$("#rbbtn")) {
      $("#trackname").insertAdjacentHTML("afterend", `<a id="rbbtn" class="btn" href="racebook.html?track=${encodeURIComponent(t)}&date=${d}">🖨 Racebook (PDF)</a> <a id="skbtn" class="btn" href="silks.html?track=${encodeURIComponent(t)}&date=${d}">🎽 Silks (PDF)</a>`);
      $("#rbbtn").onclick = (e) => { if (!loggedIn()) { e.preventDefault(); signIn("signup"); } };
    }
    $("#meta").textContent = [tr.state, tr.type, fmtDate(d, true), up ? "Upcoming" + (d > todayISO() ? " · " + STAGES[fieldStage(card.runs)][0] : "") : upSet.size ? "Racing today · results so far" : "Results", card.runs[0] && card.runs[0].rail ? "Rail: " + card.runs[0].rail : ""].filter(Boolean).join(" · ");

    const races = groupBy(card.runs, (r) => r.race);
    const nums = Object.keys(races).map(Number).sort((a, b) => a - b);
    fastTimesButton(card, t, d, (n) => { if (typeof setRace === "function") { setRace(n); history.replaceState(null, "", `?track=${encodeURIComponent(t)}&date=${d}&race=${n}`); } });
    $("#m-races").textContent = nums.length; $("#m-runners").textContent = card.runs.filter((r) => !isScr(r)).length;
    // only a real change once racing is under way: run races carry the official rating; races still to come are
    // added only when their fields all agree (fields loaded at different times can disagree before anything has run)
    if (!up) {
      const ran = nums.filter((k) => !upR(k)), toCome = nums.filter((k) => upR(k));
      const comeGoings = new Set(toCome.map((k) => goingLabel(races[k][0])).filter(Boolean));
      // each race's going is what most of its runners say (results from two sources can disagree on a race)
      const raceGoing = (k) => { const c = {}; for (const r of races[k]) { const g = goingLabel(r); if (g) c[g] = (c[g] || 0) + 1; }
        const g = Object.keys(c).sort((a, b) => c[b] - c[a])[0]; if (!g) return races[k][0]; const [w, nn] = [g.replace(/\s*\d+$/, ""), (g.match(/(\d+)$/) || [])[1] || ""];
        return { ...races[k][0], track_condition: w, track_condition_numeric: nn }; };
      if (ran.length) goingChanges($("#meta"), [...ran, ...(comeGoings.size === 1 ? toCome : [])].map(raceGoing));
    }
    if (up) { $("#m-first-box").classList.remove("hidden"); $("#m-first").textContent = fmtTime(card.runs.map((r) => r.start_time).filter(Boolean).sort()[0]) || "—"; }
    $("#m-going").textContent = goingLabel(card.runs[0] || {}) || "—";
    trackLeaders($("#leaders"), t, card.runs[0], card.runs);
    railHistory($("#railhist"), t, card.runs[0], d);
    todaysBest($("#bestpanel"), nums, races, card.history, upR, t, d);
    meetingOverview($("#meetover"), t, d, card);
    // Racing Australia's description of the meeting: "Metro · TAB meeting · Melbourne Racing Club"
    get(`/api/meeting-info?date=${d}&track=${encodeURIComponent(t)}`).then((mi) => { const x = (mi && mi.meetings || [])[0]; if (!x || !$("#meta")) return;
      const bits = [x.type, x.tab && x.tab.replace(/\s*MEETING$/i, "").replace(/^TAB$/i, "TAB").replace(/^NON[- ]?TAB$/i, "Non-TAB") + " meeting", x.club].filter(Boolean);
      $("#meta").insertAdjacentHTML("beforeend", ` <span class="mtinfo">· ${bits.map(esc).join(" · ")}</span>`); }).catch(() => {});
    weatherStrip($("#meta"), t, card.runs[0], d);
    trackMap($("#meta"), t, card.runs.map((r) => r.distance), card.runs[0], d);
    let active = qs("race") === "0" ? 0 : Number(qs("race")) || nums[0];
    const ALLBTN = `<button class="allbtn" data-r="0" title="Every race on one page">All<small>races</small></button>`;
    function raceButtons(n) {
      $("#racebuttons").innerHTML = ALLBTN + nums.map((x) => `<button class="${x === n ? "primary" : ""}" data-r="${x}">R${x}<small>${upR(x) ? esc(fmtTime(races[x][0].start_time)) : dash(races[x][0].distance) + "m"}</small></button>`).join("");
      if (n === 0) $("#racebuttons .allbtn").classList.add("primary");
      $$("#racebuttons button").forEach((b) => b.onclick = () => { setRace(Number(b.dataset.r)); history.replaceState(null, "", `?track=${encodeURIComponent(t)}&date=${d}&race=${b.dataset.r}`); });
    }
    function setRace(n) {
      let all = $("#allraces"); if (!all) { all = document.createElement("div"); all.id = "allraces"; $("#meetingtabs").closest("section").append(all); }
      const sec = $("#meetingtabs").closest("section");
      sec.classList.toggle("showall", n === 0);
      if (n === 0) { raceButtons(0); return showAll(); }
      all.innerHTML = "";
      active = n;
      const runs = races[n], r0 = runs[0], up = upR(n);
      $("#runners").closest("table").querySelector("thead").innerHTML = up ? FIELD_HEAD : RES_HEAD;
      raceButtons(n);
      $("#racelabel").textContent = "Race " + n + (up && r0.start_time ? " · " + fmtTime(r0.start_time) : "");
      $("#racelink").href = raceURL(r0);
      $("#racetitle").textContent = raceName(r0.race_name) || "Race " + n;
      let ex = $("#raceextras"); if (!ex) { ex = document.createElement("div"); ex.id = "raceextras"; $("#racedetails").after(ex); }
      raceExtras(ex, runs, card.runs, up);
      jtTable($('[data-tabcontent="jt"]'), r0.track, r0.date, n);
      $("#racedetails").textContent = [r0.distance && r0.distance + "m", raceClassText(r0),
        runs.filter((r) => !isScr(r)).length + " runners", goingLabel(r0), r0.rail && "Rail: " + r0.rail].filter((x) => x && !x.startsWith("—")).join("  |  ");
      loadTrackRecords(t).then(() => { if (active === n) $("#racedetails").insertAdjacentHTML("beforeend", trackRecordHtml(t, r0, up ? [] : runs)); });
      if (up) {
        const draw = () => { if (active !== n) return; $("#runners").innerHTML = fieldRows(runs, card.history); bindStars($("#runners"), draw); };
        draw();
        speedMapEditor($('[data-tabcontent="speed"]'), runs, card.history, true, mapKey(r0));
        stewardsPanel($('[data-tabcontent="stewards"]'), t, d, n, runs, true, card.history).then(draw); loadDual(d).then(draw); loadFast(d, runs).then(draw); loadVet(d, runs).then(draw); loadRatings(runs.map((r) => r.horse_key)).then(draw); loadPrices(runs.map((r) => r.horse_key)).then(draw);
        raceTools(runs, card.history, t, d, n, true);
        return;
      }
      raceTools(runs, card.history, t, d, n, false);
      const drawRes = () => { if (active !== n) return; $("#runners").innerHTML = resRows(runs); };
      drawRes(); loadRatings(runs.map((r) => r.horse_key)).then(drawRes); loadFast(d, runs).then(drawRes);
      speedMapEditor($('[data-tabcontent="speed"]'), runs, card.history, false, mapKey(r0));
      stewardsPanel($('[data-tabcontent="stewards"]'), t, d, n, runs, false, card.history);
    }
    function resRows(runs) {
      const F = fieldRatings(runs, card.history), loaded = runs.every((r) => rateAsked[r.horse_key] === 1);
      return byFinish(runs).map((r) => {
        const s = horseStats(withThisRun(r, card.history[r.horse_key]), r);
        DROP.set(r.race + "|" + r.horse_key, { r, prior: card.history[r.horse_key] || [] });
        return `<tr class="${pos(r) === 1 ? "win" : ""}"><td>${posLabel(r)}</td><td class="name">${dropCell(r)}${wasLine(r)}</td><td>${barTxt(r)}</td><td>${personLink("trainer", r.trainer)}</td><td>${personLink("jockey", r.jockey)}</td><td>${dash(r.weight)}</td>
          <td>${s.last5}</td><td>${s.career.text}</td><td title="Positions in running: at the 800m, then the 400m">${pirCell(r) || "—"}</td><td>${dash(r.starting_odds)}</td><td>${marginTxt(r, runs)}</td>${rtgFieldCell(r, F, loaded)}${rtgTd(r)}</tr>`;
      }).join("");
    }
    // after the track rating on a result: the winning time, then where the first three were in running (800m-400m)
    const allResLine = (rs) => { const w = rs.find((r) => pos(r) === 1); if (!w) return "";
      const t = timeCell(w), tt = t && t !== "—" ? String(t).replace(/<[^>]+>/g, "") : "";
      const pir = [1, 2, 3].map((p) => rs.find((r) => pos(r) === p)).filter(Boolean).map((r) => `${posLabel(r)} ${pirCell(r) || "—"}`);
      return `${tt ? ` · <b class="bigt">${esc(tt)}</b>` : ""}${typeof avgInline === "function" ? avgInline(w) : ""}${typeof l6Html === "function" && l6Html(+w.race, true) ? ` · L600 ${l6Html(+w.race, true)}` : ""}${pir.length ? ` · <span title="Positions in running: at the 800m, then the 400m">In running: ${pir.join(" · ")}</span>` : ""}`; };
    // every race's full field or result, one under the other
    function showAll() {
      active = 0;
      const draw = () => { if (active !== 0) return;
        // the fastest winning time at each distance run more than once today (gap to the next quickest over the same trip)
        const best = {}, cnt = {};
        for (const k of nums) { if (upR(k)) continue; const rs = races[k], w = rs.find((r) => pos(r) === 1), d0 = parseInt(rs[0].distance, 10), t0 = w && timeSecs(w.finish_time);
          if (!d0 || !t0) continue; cnt[d0] = (cnt[d0] || 0) + 1; if (!best[d0] || t0 < best[d0].t) best[d0] = { k, t: t0, next: best[d0] ? best[d0].t : null }; else if (!best[d0].next || t0 < best[d0].next) best[d0].next = t0; }
        const fastOf = (k) => { const d0 = parseInt(races[k][0].distance, 10), b = best[d0]; return b && b.k === k && cnt[d0] > 1 ? b : null; };
        $("#allraces").innerHTML = nums.map((k) => { const rs = races[k], r0 = rs[0], u = upR(k), fb = fastOf(k);
          return `<div class="allrace${fb ? " allfast" : ""}"><div class="allhead">${fb ? `<span class="fastbadge" title="Quickest of the ${cnt[parseInt(r0.distance, 10)]} races over ${parseInt(r0.distance, 10)}m today${fb.next ? `, ${((fb.next - fb.t) / SECS_PER_LENGTH).toFixed(1)}L clear of the next` : ""}">⏱ Fastest ${parseInt(r0.distance, 10)}m today</span> ` : ""}<a href="${raceURL(r0)}"><b>R${k}</b> ${esc(raceName(r0.race_name) || "")}</a>
            <span class="mini">${[u && r0.start_time && esc(fmtTime(r0.start_time)), r0.distance && `<b class="bigt">${esc(r0.distance)}m</b>`, esc(classLabel(r0)), esc(goingLabel(r0))].filter(Boolean).join(" · ")}${u ? "" : allResLine(rs)}</span></div>
            <div class="tablewrap"><table><thead>${u ? FIELD_HEAD : RES_HEAD}</thead><tbody>${u ? fieldRows(rs, card.history) : resRows(rs)}</tbody></table></div></div>`; }).join("");
        bindStars($("#allraces"), draw); };
      draw(); loadRatings(card.runs.map((r) => r.horse_key)).then(draw);
    }
    // every race on one page: winner, time, track rating, placegetters (and start times for races still to come)
    const anyRun = nums.some((n) => !upR(n));
    $("#raceall").closest("table").querySelector("thead").innerHTML = `<tr><th>Race</th><th class="sortable" id="distsort" title="Sort by distance (handy at tracks with chutes)">${upSet.size ? "Time · " : ""}Distance ⇅</th><th>Class</th><th class="name" title="Named here for Group, Listed and Cup races. Hover a race for its full name">Race</th>${anyRun ? `<th>Going</th><th class="name">Winner</th><th>Time</th><th title="Winning time against the average winner of that class at this track, distance and going (lengths; + faster). * = all classes">Avg</th><th title="The race's last 600m (the leader's), and against the usual last 600m here at that distance and going (lengths; + faster). Gold = the fastest last 600m of the day">L600</th><th title="Winner's positions in running: at the 800m, then the 400m">PIR</th><th class="name">2nd · 3rd</th>` : `<th>Runners</th>`}<th></th></tr>`;
    // meeting extras: average winning times, last-600 benchmarks and each race's last 600
    let MAVG = null, ML6 = null;
    const l6Of = (rs) => { for (const r of rs) { const p = priceOf(r); if (p && num(p[1]) > 25 && num(p[1]) < 50) return num(p[1]); } return null; };
    const l6Band = (r) => { const t = (String(r.class || "") + " " + String(r.race_grade || "")).toUpperCase(), m = t.match(/BM\s*(\d+)/);
      return /G[123]\b|GROUP|LISTED|\bLR\b/.test(t) ? "Stakes" : m ? (+m[1] >= 78 ? "High" : +m[1] >= 64 ? "Mid" : "Low") : /MAIDEN/.test(t) ? "Low" : "Other"; };
    const l6Bench = (r0, v) => { if (!ML6 || !v) return null; const base = `${String(r0.track).toUpperCase()}|${num(r0.distance)}|${going(r0)}|`;
      const a = ML6[base + l6Band(r0)], b = ML6[base + "*"], use = a && a.n >= 3 ? a : b && b.n >= 3 ? b : null;
      return use ? { L: Math.round((use.avg - v) / SECS_PER_LENGTH * 10) / 10, avg: use.avg, n: use.n, star: use !== a } : null; };
    const l6Best = () => { let best = null, cnt = 0; for (const k of nums) { if (upR(k)) continue; const v = l6Of(races[k]); if (v) { cnt++; if (!best || v < best.v) best = { k, v }; } } return cnt > 1 ? best : null; };
    const l6Html = (k, inline) => { const rs = races[k], v = l6Of(rs); if (!v) return inline ? "" : "—";
      const b = l6Bench(rs[0], v), best = l6Best(), gold = best && best.k === k;
      const L = b ? ` <span class="${b.L > 0 ? "l6up" : b.L < 0 ? "l6down" : ""}" title="Usual last 600m here: ${b.avg.toFixed(2)} (${b.n} races${b.star ? ", all classes" : ""})">${b.L > 0 ? "+" : b.L < 0 ? "−" : ""}${Math.abs(b.L).toFixed(1)}L${b.star ? "*" : ""}</span>` : "";
      const t = `${v.toFixed(2)}`;
      return `${gold ? `<span class="goldtime" title="Fastest last 600m of the day">${t}</span>` : t}${L}`; };
    const avgHtml = (w) => { if (!w || !MAVG) return ""; const td = vsAverage(w, MAVG); const m = td.match(/>([^<]*L)(<span class="mini">\*<\/span>)?<\/td>$/); return m ? td : ""; };
    const avgTd = (w) => { const h = avgHtml(w); return h || `<td class="mini">${MAVG ? "" : "…"}</td>`; };
    const avgInline = (w) => { const h = avgHtml(w); if (!h) return ""; const st = (h.match(/style="([^"]*)"/) || [])[1] || "", ti = (h.match(/title="([^"]*)"/) || [])[1] || "";
      return ` · <span class="avginl" style="${st}" title="${ti}">Avg ${h.replace(/^<td[^>]*>/, "").replace(/<\/td>$/, "")}</span>`; };
    const notable = (r0) => { const t = (String(r0.class || "") + " " + String(r0.race_grade || "")).toUpperCase(), nm = raceName(r0.race_name) || "";
      const g = /GROUP 1|\bG1\b/.test(t) ? "G1" : /GROUP 2|\bG2\b/.test(t) ? "G2" : /GROUP 3|\bG3\b/.test(t) ? "G3" : /LISTED|\bLR\b/.test(t) ? "Listed" : "";
      // the tag says it, so "[Listed Race]" / "(Group 1)" / "(LR)" after the name goes
      const nm2 = nm.replace(/\s*[\[(]\s*(listed( race)?|lr|group\s*[123]|gr(oup)?\.?\s*[123]|g[123])\s*[\])]\s*/gi, " ").replace(/\s+/g, " ").trim();
      return g ? `<span class="gtag">${g}</span> ${esc(nm2)}` : /\bcup\b/i.test(nm) ? `<b>${esc(nm)}</b>` : ""; };
    const sBest = {}, sCnt = {};
    for (const k of nums) { if (upR(k)) continue; const w = races[k].find((r) => pos(r) === 1), d0 = num(races[k][0].distance), t0 = w && timeSecs(w.finish_time);
      if (!d0 || !t0) continue; sCnt[d0] = (sCnt[d0] || 0) + 1; if (!sBest[d0] || t0 < sBest[d0].t) sBest[d0] = { k, t: t0 }; }
    const sFast = (k) => { const d0 = num(races[k][0].distance); return sCnt[d0] > 1 && sBest[d0].k === k; };
    let distOrder = 0;
    const drawSummary = () => { const order = distOrder ? [...nums].sort((a, b) => distOrder * (num(races[a][0].distance) - num(races[b][0].distance)) || a - b) : nums;
    $("#raceall").innerHTML = order.map((n) => { const runs = races[n], r0 = runs[0], up = upR(n), by = (p) => runs.find((r) => pos(r) === p);
      const w = by(1), s2 = by(2), s3 = by(3);
      const res = anyRun ? (up ? `<td>—</td><td class="name mini">${runs.filter((r) => !isScr(r)).length} runners</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td>`
        : `<td>${esc(goingShort(r0.track_condition, r0.track_condition_numeric)) || "—"}</td><td class="name">${w ? `<a href="${horseURL(w.horse, w)}"><b>${esc(w.horse)}</b></a> <span class="mini">${dash(w.starting_odds)}${marginPair(runs) ? " · by " + esc(marginPair(runs)) : winBy(w, runs) ? " · by " + esc(winBy(w, runs)) : ""}</span>` : "—"}</td>
           <td><b class="bigt">${w ? (sFast(n) ? `<span class="goldtime" title="Fastest of the ${sCnt[num(r0.distance)]} races over ${num(r0.distance)}m today">${timeCell(w)}</span>` : timeCell(w)) : "—"}</b></td>${w ? avgTd(w) : "<td>—</td>"}<td class="l6c">${l6Html(n)}</td><td>${w ? pirCell(w) || "—" : "—"}</td><td class="name mini">${[s2, s3].filter(Boolean).map((x) => `${esc(x.horse)} <span>${dash(x.starting_odds)}</span>${pirTxt(x) ? ` <span title="Positions in running">(${pirCell(x)})</span>` : ""}`).join(" · ") || "—"}</td>`)
        : `<td>${runs.filter((r) => !isScr(r)).length}</td>`;
      return `<tr class="${w ? "" : ""}"><td>${n}</td><td>${up && r0.start_time ? esc(fmtTime(r0.start_time)) + " · " : ""}<b class="bigt">${dash(r0.distance)}m</b></td><td>${esc(classLabel(r0)) || "—"}</td><td class="name" title="${esc(raceName(r0.race_name))}">${notable(r0) || (up ? `<span class="mini">${esc(raceName(r0.race_name))}</span>` : "")}</td>${res}<td><a href="${raceURL(r0)}">View →</a></td></tr>`; }).join(""); };
    drawSummary();
    Promise.all([get(`/api/avgtimes?tracks=${encodeURIComponent(String(t).toUpperCase())}`).then((x) => { MAVG = x || {}; }).catch(() => { MAVG = {}; }),
      get(`/api/avgl600?tracks=${encodeURIComponent(String(t).toUpperCase())}`).then((x) => { ML6 = x || {}; }).catch(() => { ML6 = {}; }),
      loadPrices(card.runs.filter((r) => pos(r) && pos(r) <= 3).map((r) => r.horse_key))]).then(() => { drawSummary(); if (active === 0) showAll(); });
    { const h = $("#distsort"); if (h) h.onclick = () => { distOrder = distOrder === 1 ? -1 : distOrder === -1 ? 0 : 1; h.textContent = h.textContent.replace(/ [⇅↑↓]$/, "") + (distOrder === 1 ? " ↑" : distOrder === -1 ? " ↓" : " ⇅"); drawSummary(); }; }
    // the meetings either side at this track
    meetingResults(t, d).then((M) => { if (!M || (!M.prev && !M.next)) return; let nav = $("#meetnav");
      if (!nav) { nav = document.createElement("div"); nav.id = "meetnav"; nav.className = "meetnav"; $("#raceall").closest("section").querySelector(".panelhead").after(nav); }
      nav.innerHTML = `${M.prev ? `<a href="${meetingURL(t, M.prev)}">← ${esc(fmtDate(M.prev))}</a>` : "<span></span>"}<span class="mini">${esc(tr.name)} meetings</span>${M.next ? `<a href="${meetingURL(t, M.next)}">${esc(fmtDate(M.next))} →</a>` : "<span></span>"}`; });
    setRace(active === 0 || nums.includes(active) ? active : nums[0]);
    tabs("#meetingtabs");
  };

  // ---------------------------------------------- 3. Race
  // ---- blackbook a race: an email whenever a runner from it is entered to run (needs an account: the emails come from there)
  let savedRaces = null;
  async function bookedRaces(force) {
    if (!loggedIn()) return [];
    if (!savedRaces || force) savedRaces = await api("/api/blackbook/races").catch(() => []);
    return savedRaces;
  }
  async function raceBookButton(r0, t, d, n) {
    const h = $("#rtitle"); if (!h || $("#racebook-btn")) return;
    const b = document.createElement("button"); b.id = "racebook-btn"; b.className = "racebookbtn"; h.after(b);
    const isIn = async () => (await bookedRaces()).some((x) => x.track === String(t).toUpperCase() && x.date === d && Number(x.race) === Number(n));
    const show = async () => { const on = loggedIn() && await isIn();
      b.innerHTML = on ? "★ Race in your blackbook" : "☆ Blackbook this race"; b.classList.toggle("on", on);
      b.title = "Get an email whenever a runner from this race is entered to run"; };
    b.onclick = async () => {
      if (!loggedIn()) { signIn("login"); return; }
      b.disabled = true;
      try {
        if (await isIn()) await api(`/api/blackbook/races?track=${encodeURIComponent(t)}&date=${d}&race=${n}`, "DELETE");
        else await api("/api/blackbook/races", "PUT", { track: t, date: d, race: n, race_name: raceName(r0.race_name) || "" });
        await bookedRaces(true);
      } catch (e) { alert(e.message); }
      b.disabled = false; show();
    };
    show();
  }

  // ============================================================ raceday tools (from the form-sites review)
  // ---- my notes and my own rating on any horse (kept in this browser)
  const NOTES = "tsa-notes";
  const notes = () => { try { return JSON.parse(localStorage.getItem(NOTES) || "{}"); } catch (e) { return {}; } };
  const noteOf = (k) => notes()[k] || null;
  const setNote = (k, v) => { const n = notes(); if (v && (v.note || v.rating)) n[k] = { ...v, at: todayISO() }; else delete n[k]; try { localStorage.setItem(NOTES, JSON.stringify(n)); } catch (e) {} };
  const noteIcon = (r) => { const n = noteOf(r.horse_key); return n ? ` <span class="mynote" title="${esc(`My note${n.rating ? " · my rating " + n.rating : ""}${n.note ? ": " + n.note : ""}`)}">📝${n.rating ? `<b>${esc(n.rating)}</b>` : ""}</span>` : ""; };
  function noteEditor(el, key, name) {
    if (!el) return; const n = noteOf(key) || {};
    el.innerHTML = `<div class="panel pad mynotebox"><b>My notes on ${esc(name)}</b> <span class="mini">(kept in this browser only)</span>
      <div class="row"><label class="mini">My rating <input id="mnr" type="number" min="0" max="150" step="1" value="${esc(n.rating || "")}" style="width:70px"></label>
      <textarea id="mnt" rows="2" placeholder="e.g. needs it wet, better on a big track, watch first-up…">${esc(n.note || "")}</textarea>
      <button id="mns" class="btn">Save</button> <span id="mnok" class="mini"></span></div></div>`;
    $("#mns").onclick = () => { setNote(key, { note: $("#mnt").value.trim(), rating: $("#mnr").value.trim() }); $("#mnok").textContent = "Saved"; };
  }
  // ---- a race replay to watch: racing.com for Australian runs, At The Races' day of replays for Britain and Ireland
  function replayURL(h) {
    const c = countryOf(h), nm = track(h.track, h).name || "";
    if (c === "AUS") return `https://www.racing.com/form/${h.date}/${nm.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}/race/${h.race}`;
    if (c === "GBR" || c === "IRE") { const d = new Date(h.date + "T00:00:00Z"); return `https://www.attheraces.com/replays/${String(d.getUTCDate()).padStart(2, "0")}-${d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" })}-${d.getUTCFullYear()}`; }
    return "";
  }
  const replayLink = (h) => { const u = replayURL(h); return u ? ` <a class="replay" href="${u}" target="_blank" rel="noopener" title="Watch the replay">▶</a>` : ""; };

  // ---- each runner's record against today's conditions, the whole field at once, coloured
  const plc = (x) => x.w + x.s + x.t;
  const recCls = (x) => !x || !x.n ? "s0" : x.w / x.n >= 0.25 || (x.n >= 2 && plc(x) / x.n >= 0.5) ? "s3" : plc(x) > 0 ? "s2" : x.n >= 3 ? "s1" : "s0b";
  const recTd = (x, title) => `<td class="suit ${recCls(x)}" data-v="${x && x.n ? ((x.w * 2 + plc(x)) / x.n).toFixed(3) : -1}" title="${esc(title || "")}">${x && x.n ? x.text : "–"}</td>`;
  const barBand = (b) => { b = parseInt(b, 10); return !b ? null : b <= 4 ? "inside (1–4)" : b <= 9 ? "middle (5–9)" : "wide (10+)"; };
  function upNumber(prior, r) {
    const last = prior[0]; if (!last || days(last.date, r.date) >= SPELL_DAYS) return 1;
    return (upTags(prior).get(last) || 1) + 1;
  }
  const ANG = {}, SIRE = {}, PARS = {};
  const angleName = { debut: "first starter", debut2: "2yo debut", firstUp: "first up", backUp: "backing up", newStable: "first start for the stable", classDrop: "dropping in class" };
  function angleOf(r, prior) {
    const last = prior[0], ds = last ? days(last.date, r.date) : null, t = [];
    if (!last) { t.push(String(r.horse_age) === "2" ? "debut2" : "debut"); return t; }
    if (ds >= SPELL_DAYS) t.push("firstUp");
    if (ds <= 7) t.push("backUp");
    if (last.trainer && r.trainer && personKeyOf(last.trainer) !== personKeyOf(r.trainer)) t.push("newStable");
    const bm = (x) => { const m = `${x.class || ""} ${x.race_name || ""}`.match(/\b(?:BM|Benchmark)\s*(\d+)/i); return m ? +m[1] : null; };
    if (bm(last) != null && bm(r) != null && bm(last) >= bm(r) + 4) t.push("classDrop");
    return t;
  }
  const personKeyOf = (v) => String(v || "").toLowerCase().replace(/[^a-z]/g, "");
  function angleTd(r, prior) {
    const A = ANG[r.trainer]; if (!A) return `<td class="mini" title="Loading the trainer's figures…">…</td>`;
    if (A.error) return `<td class="mini" title="The trainer's figures couldn't be worked out just now">–</td>`;
    const ts = angleOf(r, prior).filter((k) => A[k] && A[k].n);
    const best = ts.sort((a, b) => A[b].n - A[a].n)[0], x = best ? A[best] : A.all;
    if (!x || !x.n) return `<td class="mini">–</td>`;
    const cls = x.n >= 5 && x.roi != null ? (x.roi >= 0 ? "s3" : x.w / x.n >= 0.12 ? "s2" : "s1") : "s0";
    return `<td class="suit ${cls}" data-v="${x.roi ?? -999}" title="${esc(`${r.trainer} ${best ? "with a runner " + angleName[best] : "with all runners"}, last 2 years: ${x.w} wins from ${x.n} (${Math.round(x.w / x.n * 100)}%), ${x.pl} placed${x.roi != null ? `, ${x.roi >= 0 ? "+" : ""}${x.roi}% profit on turnover at SP` : ""}`)}">
      <span class="mini">${best ? esc(angleName[best]) : "all"}</span><br>${x.w}/${x.n}${x.roi != null ? ` <b>${x.roi >= 0 ? "+" : ""}${x.roi}%</b>` : ""}</td>`;
  }
  function sireTd(r, prior, r0) {
    const sr = r.sire, S = sr && SIRE[sr]; if (!sr) return `<td class="mini">–</td>`; if (!S) return `<td class="mini" title="${esc(sr)}">…</td>`;
    const wet = /^(soft|heavy)/i.test(going(r0) || ""), first = !prior.length;
    const [n, w, lab] = first ? [S.fn, S.fw, "first starters"] : wet ? [S.wn, S.ww, "on Soft/Heavy"] : [S.dn, S.dw, `at ${dist(r0)}m ±200`];
    if (!n) return `<td class="mini" title="${esc(sr)}">–</td>`;
    const pc = Math.round(w / n * 100), all = Math.round(S.w / S.n * 100);
    return `<td class="suit ${n < 10 ? "s0" : pc >= 14 ? "s3" : pc >= 9 ? "s2" : "s1"}" data-v="${pc}" title="${esc(`${sr}'s runners ${lab}: ${w} wins from ${n} (${pc}%); all runners ${all}% (last 5 years)`)}"><span class="mini">${esc(sr)}</span><br>${pc}% <span class="mini">${lab.split(" ")[0] === "at" ? "dist" : first ? "debut" : "wet"} · ${w}/${n}</span></td>`;
  }
  // a run's time against the par (the average winning time) for its class at that track and distance: + quicker
  function parL(h) {
    const k = `${String(h.track).toUpperCase()}|${parseInt(h.distance, 10)}`, P = PARS[k]; if (!P) return null;
    const c = parClass(h), par = P[c + "|" + (/^(soft|heavy)/i.test(going(h) || "") ? "wet" : "dry")] || P[c]; if (!par) return null;
    const own = timeSecs(h.finish_time); if (!own) return null;
    return Math.round((par.avg - own) / SECS_PER_LENGTH * 10) / 10;
  }
  // the server's short class names (shortClass), so a run finds its par
  function parClass(x) {
    const g = String(x.race_grade || "").toUpperCase().match(/^(G[123]|LR)$/); if (g) return g[1];
    const t = `${x.class || ""} ${x.race_name || ""}`; let m;
    if ((m = t.match(/\b(?:BM|Benchmark)\s*(\d+)/i))) return "BM" + m[1];
    if ((m = t.match(/\bGroup\s*([123])\b/i))) return "G" + m[1];
    if (/\blisted\b/i.test(t)) return "LR";
    if ((m = t.match(/\bClass\s*(\d)\b|\bCL?(\d)\b/i))) return "Cl" + (m[1] || m[2]);
    if (/maiden|mdn/i.test(t)) return "Mdn";
    if (/restricted|rst/i.test(t)) return "Rst";
    if ((m = t.match(/\b(?:Rating|RTG|RS|R)?\s*(\d{1,3})\s*-\s*(\d{2,3})\b/i)) && +m[1] <= 100 && +m[2] <= 130 && +m[2] > +m[1]) return `${m[1]}-${m[2]}`;
    if (/open|quality|hcp|handicap/i.test(t)) return /open/i.test(t) ? "Open" : "Hcp";
    return String(x.class || "").slice(0, 10);
  }
  function parTd(r, prior) {
    const ls = prior.slice(0, 5).map(parL).filter((x) => x != null).slice(0, 3);
    if (!ls.length) return `<td class="mini" title="No recent run with a time and a class par">–</td>`;
    const v = Math.round(ls.reduce((a, b) => a + b, 0) / ls.length * 10) / 10;
    return `<td class="suit ${v >= 1 ? "s3" : v >= -1.5 ? "s2" : "s1"}" data-v="${v}" title="Average of its last ${ls.length} timed run${ls.length === 1 ? "" : "s"} against the par for its class there (the average winning time over 3 years): ${ls.map((x) => (x >= 0 ? "+" : "") + x + "L").join(", ")}">${v >= 0 ? "+" : ""}${v}L</td>`;
  }
  async function suitabilityPanel(el, runs, history) {
    if (!el) return;
    const live = runs.filter((r) => !isScr(r)), r0 = live[0] || runs[0], tok = el._tok = {};
    const draw = () => { if (el._tok !== tok) return;           // the meeting page moved on to another race
      const up = (r) => upNumber(history[r.horse_key] || [], r);
      el.innerHTML = `<div class="pad note">Each runner's record against today's conditions. <span class="suit s3">good</span> <span class="suit s2">placed</span> <span class="suit s1">poor</span> · click a heading to sort. Trainer angle: the stable's record (last 2 years) with this kind of runner, and its profit or loss at SP. vs Par: its last 3 timed runs against the average winning time for their class.</div>
      <div class="tablewrap"><table class="suittab"><thead><tr><th>No</th><th class="name">Horse</th><th>Career</th><th>Track</th><th>Dist</th><th>Trk/Dist</th><th>${esc(going(r0) || "Going")}</th><th>${esc(classLabel(r0) || "Class")}</th><th>Up</th><th>Barrier</th><th>Jockey on it</th><th>Trainer angle</th><th>Sire</th><th>vs Par</th><th>My rating</th></tr></thead><tbody>${
        live.map((r) => { const pr = history[r.horse_key] || [], s = horseStats(pr, r), u = up(r), bb = barBand(r.barrier);
          const upRec = u === 1 ? s.firstUp : u === 2 ? s.secondUp : s.thirdUpPlus, br = bb ? record(pr.filter((h) => barBand(h.barrier) === bb)) : null, my = noteOf(r.horse_key);
          return `<tr><td>${esc(r.number || "")}</td><td class="name"><a href="${horseURL(r.horse, r)}">${esc(r.horse)}</a>${noteIcon(r)}</td>${recTd(s.career, "Career")}${recTd(s.track, "At this track")}${recTd(s.dist, "At this distance (±50m)")}${recTd(s.trackDist, "Track and distance")}${recTd(s.going, "On today's going")}${recTd(s.cls, "In today's class")}
            ${recTd(upRec, u === 1 ? "First up" : u === 2 ? "Second up" : "Third up or later").replace(/(<td[^>]*>)/, `$1<span class="mini">${u === 1 ? "1st" : u === 2 ? "2nd" : "3rd+"}</span><br>`)}${recTd(br, bb ? "From a " + bb + " barrier" : "")}${recTd(s.jockey, "With today's jockey")}${angleTd(r, pr)}${sireTd(r, pr, r0)}${parTd(r, pr)}<td data-v="${my && my.rating ? my.rating : -1}">${my && my.rating ? `<b>${esc(my.rating)}</b>` : "–"}</td></tr>`; }).join("")}</tbody></table></div>`;
      $$("th", el).forEach((th, i) => { if (i < 2) return; th.style.cursor = "pointer"; th.onclick = () => {
        const tb = $("tbody", el), rows = [...tb.rows], dir = th.dataset.dir === "d" ? 1 : -1; th.dataset.dir = dir === -1 ? "d" : "a";
        rows.sort((a, b) => dir * ((parseFloat(a.cells[i].dataset.v) || -999) - (parseFloat(b.cells[i].dataset.v) || -999))).forEach((x) => tb.appendChild(x)); }; });
    };
    draw();
    // the slower figures arrive after: trainer angles, sires, class pars
    const trs = [...new Set(live.map((r) => r.trainer).filter((x) => x && !ANG[x]))];
    const sires = [...new Set(live.map((r) => r.sire).filter((x) => x && !SIRE[x]))];
    const pairs = [...new Map(live.flatMap((r) => (history[r.horse_key] || []).slice(0, 5)).map((h) => [`${h.track}|${parseInt(h.distance, 10)}`, [h.track, parseInt(h.distance, 10)]])).values()];
    // built a couple of trainers per call (then cached for the day), so keep asking until the field's all done
    const angles = async (tries = 0) => { const need = trs.filter((x) => !ANG[x]); if (!need.length) return;
      const j = await get(`/api/trainer-angles?trainers=${encodeURIComponent(JSON.stringify(need))}`).catch(() => null);
      Object.assign(ANG, (j && j.trainers) || {});
      if (tries >= 25) need.forEach((x) => { ANG[x] ||= { error: "unavailable" }; });
      draw(); if (need.some((x) => !ANG[x])) setTimeout(() => angles(tries + 1), j ? 400 : 3000); };
    await Promise.all([angles(),
      sires.length ? get(`/api/sire-stats?dist=${dist(r0) || 0}&sires=${encodeURIComponent(JSON.stringify(sires))}`).then((j) => { Object.assign(SIRE, j); sires.forEach((x) => { SIRE[x] ||= { n: 0 }; }); draw(); }).catch(() => {}) : null,
      pairs.length ? fetch(API + "/api/class-pars", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pairs }) }).then((x) => x.json()).then((j) => { Object.assign(PARS, j); draw(); }).catch(() => {}) : null]);
  }

  // ---- every time two of today's runners have met before, and who finished in front
  function fieldH2H(el, runs, history) {
    if (!el) return;
    const live = runs.filter((r) => !isScr(r)), me = new Map(live.map((r) => [r.horse_key, r])), races = {};
    for (const r of live) for (const h of history[r.horse_key] || []) { const k = `${String(h.track).toUpperCase()}|${h.date}|${h.race}`; (races[k] ||= { h, runners: [] }).runners.push({ r, h }); }
    const met = Object.values(races).filter((x) => x.runners.length >= 2).sort((a, b) => String(b.h.date).localeCompare(String(a.h.date)));
    // last start weight against today's (claims taken off: what it actually carries)
    const wRows = live.map((r) => { const l = (history[r.horse_key] || []).find((h) => num(h.weight) && (!r.date || h.date < r.date)), t = carried(r), lw = l ? num(l.weight) - (num(l.claim) || 0) : null;
      return `<tr><td>${esc(r.number || "")}</td><td class="name">${esc(r.horse)}</td><td>${lw ? lw + "kg" : "—"}${l ? ` <span class="mini">${esc(fmtDate(l.date))}</span>` : ""}</td><td><b>${t ? t + "kg" : "—"}</b></td>
        <td>${t && lw ? ((d) => d > 0 ? `<span class="neg">+${d}kg</span>` : d < 0 ? `<span class="pos">−${Math.abs(d)}kg</span>` : "same")(Math.round((t - lw) * 10) / 10) : "—"}</td><td>${r.claim && r.claim !== "0" ? `a${esc(r.claim)} (${esc(pname(r.jockey))})` : ""}</td></tr>`; }).join("");
    const wTab = `<div class="pad"><b>Weights</b> <span class="mini">(last start against today, after any apprentice claim)</span></div><div class="tablewrap"><table><thead><tr><th>No.</th><th class="name">Horse</th><th>Last start</th><th>Today</th><th>Change</th><th>Claim</th></tr></thead><tbody>${wRows}</tbody></table></div>`;
    if (!met.length) { el.innerHTML = wTab + `<div class="pad note">None of today's runners have met before.</div>`; return; }
    // the tally: for each pair, how often each finished in front
    const W = {}; for (const m of met) { const rs = m.runners.filter((x) => pos(x.h)).sort((a, b) => pos(a.h) - pos(b.h));
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i].r.horse_key, b = rs[j].r.horse_key; (W[a + "|" + b] = (W[a + "|" + b] || 0) + 1); } }
    const ahead = (a, b) => W[a + "|" + b] || 0;
    el.innerHTML = wTab + `<div class="pad note">${met.length} race${met.length === 1 ? "" : "s"} where today's runners met. In each, today's runners in the order they finished, with their margins.</div>
      <div class="tablewrap"><table><thead><tr><th>Date</th><th class="name">Race</th><th>Dist</th><th>Going</th><th class="name">Today's runners, in finishing order</th></tr></thead><tbody>${
        met.slice(0, 40).map((m) => { const rs = m.runners.slice().sort((a, b) => (pos(a.h) || 99) - (pos(b.h) || 99));
          return `<tr><td><a href="${raceURL(m.h)}">${fmtDate(m.h.date)}</a></td><td class="name">${esc(track(m.h.track, m.h).name)} R${m.h.race} <span class="mini">${esc(classLabel(m.h) || "")}</span></td><td>${dash(m.h.distance)}</td><td>${esc(goingLabel(m.h)) || "—"}</td>
            <td class="name">${rs.map((x) => `<b>${esc(x.r.horse)}</b> ${posLabel(x.h)}${pos(x.h) > 1 && x.h.margin ? ` <span class="mini">${esc(mgn(x.h.margin))}L</span>` : ""}`).join(" · ")}</td></tr>`; }).join("")}</tbody></table></div>
      <div class="pad"><b>Head to head</b> <span class="mini">(times finished in front, row against column)</span></div>
      <div class="tablewrap"><table class="h2hgrid"><thead><tr><th></th>${live.map((r) => `<th title="${esc(r.horse)}">${esc(r.number || "")}</th>`).join("")}</tr></thead><tbody>${
        live.map((a) => `<tr><th class="name">${esc(r_short(a))}</th>${live.map((b) => a === b ? "<td class='mini'>·</td>" : (ahead(a.horse_key, b.horse_key) || ahead(b.horse_key, a.horse_key))
          ? `<td class="${ahead(a.horse_key, b.horse_key) > ahead(b.horse_key, a.horse_key) ? "h2hw" : ahead(a.horse_key, b.horse_key) < ahead(b.horse_key, a.horse_key) ? "h2hl" : ""}">${ahead(a.horse_key, b.horse_key)}-${ahead(b.horse_key, a.horse_key)}</td>` : "<td></td>").join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  const r_short = (r) => `${r.number ? r.number + ". " : ""}${r.horse}`;

  // ---- the predictor: give each form factor a weight, and the field is ranked on them (settings kept in this browser)
  const PRED = "tsa-predictor";
  const PF = [["rating", "Our rating"], ["speed", "Best time here"], ["form", "Recent form"], ["trackdist", "Track & distance"], ["going", "Today's going"], ["class", "Today's class"], ["jt", "Jockey & trainer"], ["barrier", "Barrier"], ["fresh", "First up / fitness"], ["market", "Last start SP"], ["mine", "My rating"]];
  // each runner's factors, scaled 0-1 across the field (a runner missing a factor gets the middle)
  function predPrep(runs, history, jt) {
    const live = runs.filter((r) => !isScr(r)), F = fieldRatings(runs, history), BH = bestHere(runs, history);
    // a record, shrunk toward an ordinary one when there are only a few runs (1 from 1 isn't 100%)
    const pct = (x) => x && x.n ? ((x.w * 2 + plc(x)) / 3 + 0.3 * 4) / (x.n + 4) : null;
    const raw = (r) => { const pr = history[r.horse_key] || [], s = horseStats(pr, r), f = F[r.horse_key], bh = BH[r.horse_key], J = jt[r.race + "|" + r.number];
      const last5 = pr.slice(0, 5).map((h) => pos(h)).filter(Boolean), fo = last5.length ? last5.reduce((a, p) => a + Math.max(0, 1 - (p - 1) / 8), 0) / last5.length : null;
      const up = upNumber(pr, r), upRec = up === 1 ? s.firstUp : up === 2 ? s.secondUp : s.thirdUpPlus, sp = pr[0] ? num(pr[0].starting_odds) : null;
      return { rating: f ? f.adj : null, speed: bh && BH.__min ? -(bh.t - BH.__min) : null, form: fo, trackdist: pct(s.trackDist) ?? pct(s.track) ?? pct(s.dist), going: pct(s.going), class: pct(s.cls),
        jt: J ? ((J.t50 && J.t50.r ? J.t50.w / J.t50.r : 0) + (J.j50 && J.j50.r ? J.j50.w / J.j50.r : 0)) / 2 : null, barrier: num(r.barrier) ? -num(r.barrier) : null, fresh: pct(upRec), market: sp > 1 ? -Math.log(sp) : null, mine: num((noteOf(r.horse_key) || {}).rating) }; };
    const R = live.map((r) => ({ r, v: raw(r) }));
    // each factor as how far above or below the field's average a runner is (in spreads, capped at 2.5 either way), so a runner
    // a little behind isn't pushed to the bottom; missing a factor = average. Factors with fewer than 3 runners known count for nothing.
    const norm = {}; for (const [k] of PF) { const vs = R.map((x) => x.v[k]).filter((x) => x != null && isFinite(x));
      const m = vs.reduce((a, b) => a + b, 0) / (vs.length || 1), sd = Math.sqrt(vs.reduce((a, b) => a + (b - m) ** 2, 0) / (vs.length || 1));
      norm[k] = (v) => v == null || vs.length < 3 || !(sd > 1e-9) ? 0 : Math.max(-2.5, Math.min(2.5, (v - m) / sd)); }
    return { R, norm };
  }
  function predScore(P, W) {
    const tot = Object.values(W).reduce((a, b) => a + Number(b), 0) || 1;
    return P.R.map((x) => { const s = PF.reduce((a, [k]) => a + Number(W[k] || 0) * P.norm[k](x.v[k]), 0) / tot;
      return { ...x, s, disp: Math.max(0, Math.min(100, 50 + 25 * s)), why: PF.filter(([k]) => Number(W[k] || 0) > 0).map(([k, l]) => [l, P.norm[k](x.v[k])]) }; }).sort((a, b) => b.s - a.s);
  }
  async function predictorPanel(el, runs, history, jt) {
    if (!el) return;
    const W = predWeights(), P = predPrep(runs, history, jt);
    const draw = () => {
      const sc = predScore(P, W);
      el.innerHTML = `<div class="pad note">Set how much each factor counts (0 = ignore). The field is ranked on your settings, which are kept in this browser for every race.</div>
        <div class="predgrid"><div class="predsl">${PF.map(([k, l]) => `<label><span>${l}</span><input type="range" min="0" max="10" step="1" data-k="${k}" value="${W[k]}"><b>${W[k]}</b></label>`).join("")}
        <button class="btn" id="predreset">Reset</button></div>
        <div class="tablewrap"><table><thead><tr><th>#</th><th class="name">Horse</th><th>Score</th><th>Price at score</th></tr></thead><tbody>${
          (() => { const ex = sc.map((x) => Math.exp(1.6 * x.s)), z = ex.reduce((a, b) => a + b, 0);
            const tip = (x) => "Against the field (0 = average):\n" + x.why.map(([l, v]) => `${l}: ${v > 0.05 ? "+" : ""}${v.toFixed(1)}`).join("\n");
            return sc.map((x, i) => `<tr class="${i === 0 ? "win" : ""}" title="${esc(tip(x))}"><td>${i + 1}</td><td class="name"><a href="${horseURL(x.r.horse, x.r)}">${esc(x.r.number ? x.r.number + ". " : "")}${esc(x.r.horse)}</a>${noteIcon(x.r)}</td><td><div class="predbar"><span style="width:${Math.max(2, x.disp).toFixed(0)}%"></span></div> ${x.disp.toFixed(0)}</td><td>${pmoney(z / ex[i])}</td></tr>`).join(""); })()}</tbody></table>
        <div class="mini pad">Score: 50 = the field's average runner on your settings. Price at score: the scores turned into a market (100%), as a guide only. Hover a runner to see where it gains and loses.</div></div></div>`;
      $$("input[type=range]", el).forEach((i) => i.oninput = () => { W[i.dataset.k] = Number(i.value); try { localStorage.setItem(PRED, JSON.stringify(W)); } catch (e) {} draw(); });
      $("#predreset").onclick = () => { try { localStorage.removeItem(PRED); } catch (e) {} predictorPanel(el, runs, history, jt); };
    };
    draw();
  }

  // ============================================================ changes, prep and early speed (batch 2)
  const classLvl = (h) => { const k = classKey(h); let m;
    if (!k) return null;
    if ((m = k.match(/^BM(\d+)/))) return +m[1];
    if ((m = k.match(/^C(\d)$/))) return countryOf(h) === "AUS" ? [0, 50, 55, 60, 66, 72, 78][+m[1]] : null;
    if ((m = k.match(/^R(\d+)-(\d+)/))) return +m[2];
    return { MDN: 45, RST: 58, LR: 100, G3: 105, G2: 110, G1: 115 }[k] ?? null; };
  // the gear changes worth counting: first time on, off, or back on again
  const gearItems = (g) => String(g || "").split(/\s*[,;]\s*/).map((x) => x.trim()).filter((x) => /FIRST TIME|\bOFF\b|AGAIN|first run since/i.test(x));
  const GEAR = {}, JSR = {};
  const pc = (w, n) => n ? Math.round(w / n * 100) : 0;
  const recMini = (x) => x && x.n ? `${x.n}: ${x.w}-${x.s}-${x.t}` : "none";
  // one runner's prep: runs since its last spell, whether it trialled before resuming, and its record each way
  function prepOf(r, prior, trials) {
    const tr = (trials || []).filter((t) => t.date < r.date);
    let k = 0; while (k < prior.length && (k === prior.length - 1 ? false : days(prior[k + 1].date, prior[k].date) < SPELL_DAYS)) k++;
    const resumedFresh = !prior.length || days(prior[0].date, r.date) >= SPELL_DAYS;
    const thisPrep = resumedFresh ? 0 : k + 1;                       // runs already this prep
    const since = resumedFresh ? (prior[0] ? prior[0].date : "0000") : prior[k].date;
    const fromDate = resumedFresh ? since : (prior[k + 1] ? prior[k + 1].date : "0000");
    const prepTrials = tr.filter((t) => t.date > (resumedFresh ? since : fromDate) && t.date < (resumedFresh ? r.date : prior[k].date));
    // every past resumption: trialled between the spell and the first-up run, or straight back
    const withT = [], fresh = [];
    for (let i = 0; i < prior.length; i++) { const p = prior[i], before = prior[i + 1];
      if (before && days(before.date, p.date) < SPELL_DAYS) continue;
      if (!before) { (tr.some((t) => t.date < p.date) ? withT : fresh).push(p); continue; }
      (tr.some((t) => t.date > before.date && t.date < p.date) ? withT : fresh).push(p); }
    const lastTrial = prepTrials[0] || null;
    return { thisPrep, prepTrials, lastTrial, withT: record(withT), fresh: record(fresh) };
  }
  async function changesPanel(el, runs, history) {
    if (!el) return;
    const tok = el._tok = {}, live = runs.filter((r) => !isScr(r)), r0 = live[0] || runs[0];
    let TRI = {};
    const draw = () => { if (el._tok !== tok) return;
      const ES = Object.fromEntries(live.map((r) => [r.horse_key, earlySpeed(r, history[r.horse_key] || [])]));
      const esRank = live.filter((r) => ES[r.horse_key]).sort((a, b) => ES[a.horse_key].q - ES[b.horse_key].q);
      const leader = esRank[0];
      el.innerHTML = `<div class="pad note">What's different about each runner today: trip, class, gear and jockey changes, where it is in its preparation, and how quickly it usually begins.
          ${leader ? `<br><b>Likely leader:</b> ${esc(leader.horse)}${esRank[1] && ES[esRank[1].horse_key].q - ES[leader.horse_key].q < 0.08 ? ` (with ${esc(esRank[1].horse)} close)` : ""}.` : ""}</div>
        <div class="tablewrap"><table class="suittab chgtab"><thead><tr><th>No</th><th class="name">Horse</th><th>Early speed</th><th>Trip</th><th>Class</th><th class="name">Gear</th><th class="name">Jockey</th><th class="name">Prep</th><th title="Its own last 600m against the race's last 600 (the leader's), average of its last 3 runs where we have it: from tracking where there is some (Queensland, South Australia, France), otherwise estimated. Minus = it ran home quicker than the leader.">Closing</th></tr></thead><tbody>${
          live.map((r) => { const pr = history[r.horse_key] || [], last = pr[0], es = ES[r.horse_key], rk = esRank.indexOf(r);
            // trip: change from last start, and its record stepping up or down before
            let trip = "<td class='mini'>–</td>";
            if (last && dist(last) && dist(r)) { const dd = dist(r) - dist(last), up = pr.filter((h, i) => pr[i + 1] && dist(h) - dist(pr[i + 1]) >= 100), dn = pr.filter((h, i) => pr[i + 1] && dist(pr[i + 1]) - dist(h) >= 100);
              const longest = Math.max(...pr.map((h) => dist(h) || 0)), recU = record(up), recD = record(dn), R = dd >= 100 ? recU : dd <= -100 ? recD : null;
              trip = `<td class="suit ${Math.abs(dd) < 100 ? "s0" : recCls(R)}" data-v="${dd}" title="${esc(`Last start ${dist(last)}m${dd >= 100 ? `. Stepping up: ${recMini(recU)}` : dd <= -100 ? `. Coming back in trip: ${recMini(recD)}` : ""}. Longest run ${longest}m`)}">${Math.abs(dd) < 100 ? "same" : (dd > 0 ? "↑" : "↓") + Math.abs(dd) + "m"}${dist(r) > longest + 50 ? `<br><span class="mini">new trip</span>` : ""}${R && R.n ? `<br><span class="mini">${recMini(R)}</span>` : ""}</td>`; }
            // class: today's level against last start
            let cls = "<td class='mini'>–</td>";
            if (last) { const a = classLvl(last), b = classLvl(r);
              cls = a == null || b == null ? `<td class="mini" title="${esc(classLabel(last) + " → " + classLabel(r))}">${esc(shortCls(last))} → ${esc(shortCls(r))}</td>`
                : `<td class="suit ${b < a - 2 ? "s3" : b > a + 2 ? "s1" : "s0"}" data-v="${b - a}" title="${esc(`Last start ${classLabel(last)}, today ${classLabel(r)}`)}">${b < a - 2 ? "↓ down" : b > a + 2 ? "↑ up" : "same"}${shortCls(last) !== shortCls(r) ? `<br><span class="mini">${esc(shortCls(last))} → ${esc(shortCls(r))}</span>` : ""}</td>`; }
            // gear
            const gi = gearItems(r.gear);
            const gear = gi.length ? `<td class="name">${gi.map((g) => { const A = GEAR[g], T = GEAR[g + "|" + r.trainer];
              const f = (x, who) => x && !x.error && x.n ? `${who} ${x.w}/${x.n} (${pc(x.w, x.n)}%)${x.roi != null ? ` ${x.roi >= 0 ? "+" : ""}${x.roi}%` : ""}` : "";
              const txt = [f(A, "all"), f(T, "stable")].filter(Boolean).join(" · ");
              return `<div>${KEY_GEAR.test(g) ? `<b class="keygear">${esc(g)}</b>` : esc(g)}<br><span class="mini">${A || T ? txt || "no history" : "…"}</span></div>`; }).join("")}</td>` : `<td class="mini">–</td>`;
            // jockey
            let jk = `<td class="mini">–</td>`;
            if (r.jockey) { const prevJ = last && last.jockey, J = JSR[r.jockey], P = prevJ && JSR[prevJ];
              const chose = live.filter((o) => o !== r && o.jockey !== r.jockey && (history[o.horse_key] || [])[0] && (history[o.horse_key] || [])[0].jockey === r.jockey);
              const sr = (x) => x && x.n ? `${pc(x.w, x.n)}%` : "…";
              if (prevJ && prevJ !== r.jockey) { const up = J && P && J.n >= 20 && P.n >= 20 ? pc(J.w, J.n) - pc(P.w, P.n) : null;
                jk = `<td class="name suit ${up == null ? "s0" : up >= 4 ? "s3" : up <= -4 ? "s1" : "s0"}" data-v="${up ?? 0}" title="Win strike rates over the last 12 months">${up == null ? "Change" : up >= 4 ? "↑ Upgrade" : up <= -4 ? "↓ Downgrade" : "Change"}<br><span class="mini">${esc(prevJ)} ${sr(P)} → ${esc(r.jockey)} ${sr(J)}</span>${chose.length ? `<br><span class="mini"><b>Chose this</b> over ${chose.map((o) => esc(o.horse)).join(", ")}</span>` : ""}</td>`; }
              else jk = `<td class="name mini">${prevJ ? "Same rider" : "–"}${chose.length ? `<br><b>Chose this</b> over ${chose.map((o) => esc(o.horse)).join(", ")}` : ""}</td>`; }
            // prep
            const P = prepOf(r, pr, TRI[r.horse_key]);
            const prep = `<td class="name"><b>${P.thisPrep === 0 ? (pr.length ? "First up" : "Debut") : ordinal(P.thisPrep + 1) + " up"}</b>${P.prepTrials.length ? `<br><span class="mini">${P.prepTrials.length} trial${P.prepTrials.length === 1 ? "" : "s"} this prep, last ${fmtDate(P.lastTrial.date)} (${posLabel(P.lastTrial)})</span>` : P.thisPrep === 0 && pr.length ? `<br><span class="mini">no trial since its last run</span>` : ""}
              ${pr.length ? `<br><span class="mini">First-up record: after a trial ${recMini(P.withT)} · straight back ${recMini(P.fresh)}</span>` : ""}</td>`;
            const esTd = es ? `<td class="suit ${rk === 0 ? "s3" : es.q <= 0.3 ? "s2" : "s0"}" data-v="${(1 - es.q).toFixed(3)}" title="Where it settles from its last ${es.n} runs, allowing for barriers: 100 = always leads, 0 = always last">${Math.round((1 - es.q) * 100)}<br><span class="mini">${SETTLE_B[bucketOf(es.q)]}</span></td>` : `<td class="mini">–</td>`;
            const cl = pr.map(estL600).filter(Boolean).slice(0, 3), clv = cl.length ? Math.round(cl.reduce((a, b) => a + b.vs, 0) / cl.length * 100) / 100 : null;
            const clTd = clv == null ? `<td class="mini">–</td>` : `<td class="suit ${clv <= -0.3 ? "s3" : clv <= 0.1 ? "s2" : "s1"}" data-v="${-clv}" title="${esc(cl.map((e) => `own ${e.real ? "" : "≈"}${e.est.toFixed(2)}${e.real ? " (tracked)" : ""} v race ${e.race.toFixed(2)}`).join(" · "))}">${clv > 0 ? "+" : ""}${clv.toFixed(2)}s<br><span class="mini">best ${cl.every((e) => e.real) ? "" : "≈"}${Math.min(...cl.map((e) => e.est)).toFixed(2)}</span></td>`;
            return `<tr><td>${esc(r.number || "")}</td><td class="name"><a href="${horseURL(r.horse, r)}">${esc(r.horse)}</a>${noteIcon(r)}</td>${esTd}${trip}${cls}${gear}${jk}${prep}${clTd}</tr>`; }).join("")}</tbody></table></div>`;
      $$("th", el).forEach((th, i) => { if (i < 2) return; th.style.cursor = "pointer"; th.onclick = () => {
        const tb = $("tbody", el), rows = [...tb.rows], dir = th.dataset.dir === "d" ? 1 : -1; th.dataset.dir = dir === -1 ? "d" : "a";
        rows.sort((a, b) => dir * ((parseFloat(a.cells[i].dataset.v) || -999) - (parseFloat(b.cells[i].dataset.v) || -999))).forEach((x) => tb.appendChild(x)); }; });
    };
    draw();
    const items = live.flatMap((r) => gearItems(r.gear).map((g) => ({ gear: g, trainer: r.trainer }))).filter((x) => !(x.gear in GEAR && (x.gear + "|" + x.trainer) in GEAR));
    const jn = [...new Set(live.flatMap((r) => [r.jockey, ((history[r.horse_key] || [])[0] || {}).jockey]).filter((x) => x && !JSR[x]))];
    const gearLoad = async (tries = 0) => { if (!items.length) return; const j = await get(`/api/gear-stats?items=${encodeURIComponent(JSON.stringify(items))}`).catch(() => null);
      Object.assign(GEAR, (j && j.stats) || {}); draw(); if (j && j.building && tries < 15) setTimeout(() => gearLoad(tries + 1), 300); };
    await Promise.all([gearLoad(), loadPrices(live.map((r) => r.horse_key)).then(draw),
      jn.length ? get(`/api/jockey-sr?names=${encodeURIComponent(JSON.stringify(jn))}`).then((j) => { Object.assign(JSR, j); jn.forEach((x) => JSR[x] ||= { n: 0, w: 0 }); draw(); }).catch(() => {}) : null,
      fetch(API + "/api/trials-many", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ keys: live.map((r) => r.horse_key), before: r0.date }) })
        .then((x) => x.json()).then((j) => { TRI = j || {}; draw(); }).catch(() => {})]);
  }
  const shortCls = (h) => { const k = classKey(h); return k ? k.replace(/^MDN$/, "Mdn").replace(/^RST$/, "Rst") : (classLabel(h) || "?").slice(0, 10); };

  // ---- predictor scores, shared by the Predictor tab and the meeting's "Today's best"
  const PRED_DEF = { rating: 8, speed: 4, form: 5, trackdist: 3, going: 3, class: 3, jt: 3, barrier: 2, fresh: 2, market: 5, mine: 0 };
  const predWeights = () => { let W; try { W = JSON.parse(localStorage.getItem(PRED) || "null"); } catch (e) { W = null; } return { ...PRED_DEF, ...(W || {}) }; };

  // ---- the meeting's best: our top-rated and the Predictor's pick in every race, and how the top-rated have gone today
  async function todaysBest(el, nums, races, history, upR, t, d) {
    if (!el) return;
    const all = nums.flatMap((k) => races[k]), JT = {};
    const draw = () => {
      let n = 0, w = 0, pl = 0, st = 0, ret = 0;
      const rows = nums.map((k) => { const rs = races[k], live = rs.filter((r) => !isScr(r)); if (!live.length) return "";
        const F = fieldRatings(rs, history), top = live.filter((r) => F[r.horse_key]).sort((a, b) => F[b.horse_key].adj - F[a.horse_key].adj);
        const t1 = top[0], gap = t1 && top[1] ? Math.round((F[t1.horse_key].adj - F[top[1].horse_key].adj) * 10) / 10 : null, u = upR(k);
        let pick = null; if (u) try { pick = predScore(predPrep(rs, history, JT), predWeights())[0]; } catch (e) {}
        let res = "";
        if (!u && t1) { const p = pos(t1), sp = num(t1.starting_odds); n++; if (p === 1) w++; if (p && p <= 3) pl++; if (sp > 1) { st++; if (p === 1) ret += sp; }
          res = `${p ? posLabel(t1) : "—"}${sp ? ` <span class="mini">$${sp.toFixed(2)}</span>` : ""}`; }
        const nm = (r) => `<a href="${raceURL(r)}">${esc(r.number ? r.number + ". " : "")}${esc(r.horse)}</a>`;
        return `<tr class="${!u && t1 && pos(t1) === 1 ? "win" : ""}"><td><a href="?track=${encodeURIComponent(t)}&date=${d}&race=${k}" data-best="${k}">R${k}</a></td><td>${u ? esc(fmtTime(rs[0].start_time)) : "<span class='mini'>run</span>"}</td>
          <td class="name">${t1 ? `${nm(t1)} <span class="mini">${Math.round(F[t1.horse_key].adj)}${gap != null ? ` · clear by ${gap}` : ""}</span>` : "—"}</td>
          <td class="name">${u ? (pick ? nm(pick.r) + (t1 && pick.r === t1 ? ` <span class="mini">same</span>` : "") : "—") : "<span class='mini'>—</span>"}</td><td>${u ? "" : res}</td></tr>`; }).join("");
      const roi = st ? Math.round((ret - st) / st * 1000) / 10 : null;
      el.classList.remove("hidden");
      el.innerHTML = `<div class="rowbetween"><h3 style="margin:0">Today's best</h3><span class="mini">${n ? `Top-rated today: <b>${w} won</b>, ${pl} placed from ${n}${roi != null ? ` · $1 each at SP: <b class="${roi >= 0 ? "pos" : "neg"}">${roi >= 0 ? "+" : ""}${roi}%</b>` : ""}` : ""}<span id="best30"></span></span></div>
        <div class="tablewrap"><table class="besttab"><thead><tr><th>Race</th><th>Time</th><th class="name">Top rated (at the weights)</th><th class="name">Predictor pick (your settings)</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table></div>`;
      $$("[data-best]", el).forEach((a) => a.onclick = (ev) => { ev.preventDefault(); const b = $(`#racebuttons [data-r="${a.dataset.best}"]`); if (b) { b.click(); b.scrollIntoView({ behavior: "smooth", block: "center" }); } });
      if (B30) $("#best30", el).innerHTML = n ? " · " + B30 : B30;
    };
    let B30 = "";
    draw();
    loadRatings(all.map((r) => r.horse_key)).then(draw);
    loadFast(d, all).then(draw);      // trial ratings for first starters (and the race-morning locks), same as the race pages
    get(`/api/jt-stats?track=${encodeURIComponent(t)}&date=${d}&v=3`).then((j) => { for (const x of j.runners || []) JT[x.race + "|" + x.number] = x; draw(); }).catch(() => {});
    get(`/api/ratings-record?days=30&v=3`).then((x) => { const o = x && x.overall; if (o && o.races) { B30 = `Top-rated, last 30 days: ${o.win_pct}% won from ${o.races.toLocaleString()}${o.roi != null ? `, ${o.roi >= 0 ? "+" : ""}${o.roi}% at SP` : ""} · <a href="ratings.html">record</a>`; draw(); } }).catch(() => {});
  }

  // ---- the field as a spreadsheet (CSV), to sort and add to in Excel or Sheets
  function fieldCSV(runs, history, r0) {
    const F = fieldRatings(runs, history), q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["No", "Horse", "Barrier", "Weight", "Jockey", "Trainer", "Last 10", "Career", "Track", "Distance", "Trk/Dist", "Going", "Class", "1st up", "2nd up", "3rd up+", "Days since run", "Last SP", "Our rating", "Sire", "My rating", "My note"];
    const rows = runs.filter((r) => !isScr(r)).map((r) => { const pr = history[r.horse_key] || [], s = horseStats(pr, r), f = F[r.horse_key], n = noteOf(r.horse_key) || {};
      return [r.number, r.horse, r.barrier, r.weight, r.jockey, r.trainer, s.last10, s.career.text, s.track && s.track.text, s.dist && s.dist.text, s.trackDist && s.trackDist.text, s.going && s.going.text, s.cls && s.cls.text,
        s.firstUp.text, s.secondUp.text, s.thirdUpPlus.text, s.daysSince ?? "", pr[0] ? pr[0].starting_odds : "", f ? f.mark : "", r.sire || "", n.rating || "", n.note || ""]; });
    const csv = [head, ...rows].map((x) => x.map(q).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
    a.download = `${track(r0.track, r0).name} ${r0.date} R${r0.race}.csv`.replace(/[^\w .-]+/g, ""); document.body.appendChild(a); a.click(); a.remove();
  }

  // the raceday tools on the meeting page: shown for races still to run, hidden for results
  function raceTools(runs, history, t, d, n, up) {
    ["suit", "chg", "h2h", "pred"].forEach((k) => { const b = $(`#meetingtabs [data-panel="${k}"]`); if (!b) return; b.classList.toggle("hidden", !up);
      if (!up && b.classList.contains("active")) { const f = $('#meetingtabs [data-panel="form"]'); if (f) f.click(); } });
    const lk = $("#racelink"); let cb = $("#csvbtn");
    if (lk && !lk.parentElement.classList.contains("rtbtns")) { const g = document.createElement("span"); g.className = "rtbtns"; lk.before(g); g.append(lk); }
    if (!cb && lk) { lk.insertAdjacentHTML("beforebegin", `<a href="#" id="csvbtn" class="btn" title="Download this field as a spreadsheet (CSV)">⬇ Spreadsheet</a> `); cb = $("#csvbtn"); }
    if (cb) { cb.classList.toggle("hidden", !up); cb.onclick = (ev) => { ev.preventDefault(); fieldCSV(runs, history, runs[0]); }; }
    let bb = $("#betbtn"); if (!bb && lk) { lk.insertAdjacentHTML("beforebegin", `<a id="betbtn" class="btn" title="Add a bet on this race to My Bets">📒 Log a bet</a> `); bb = $("#betbtn"); }
    if (bb) bb.href = `bets.html?track=${encodeURIComponent(t)}&date=${d}&race=${n}`;
    if (!up) return;
    suitabilityPanel($('[data-tabcontent="suit"]'), runs, history);
    fieldH2H($('[data-tabcontent="h2h"]'), runs, history);
    changesPanel($('[data-tabcontent="chg"]'), runs, history);
    const el = $('[data-tabcontent="pred"]'), tok = el._tok = {};
    (async () => { const JT = {}; try { const j = await get(`/api/jt-stats?track=${encodeURIComponent(t)}&date=${d}&v=3`); for (const x of j.runners || []) JT[x.race + "|" + x.number] = x; } catch (e) {}
      if (el._tok === tok) predictorPanel(el, runs, history, JT); })();
  }
  pages["race"] = async function () {
    const t = qs("track"), d = qs("date"), n = Number(qs("race")) || 1;
    if (t && d && d >= shiftDate(todayISO(), -1)) liveWatch(t, d, () => pages["race"]());
    if (!t || !d) { $("#main").innerHTML = `<p class="sub">Choose a race from the <a href="form-guide.html">Form Guide</a>.</p>`; return; }
    $("#meetinglink").href = meetingURL(t, d);
    $("#rn").textContent = n; $("#comparelink").href = `comparison.html?track=${encodeURIComponent(t)}&date=${d}&race=${n}`;
    loading($("#field"));
    let card;
    try { card = fixHistory(await get(`/api/card?track=${encodeURIComponent(t)}&date=${d}&race=${n}`)); } catch (e) { return fail($("#field"), e); }
    const runs = byFinish(card.runs), r0 = runs[0], tr = track(t, r0), up = card.upcoming;
    $("#meetinglink").textContent = tr.name;
    if (r0) { let ex = $("#raceextras"); if (!ex) { ex = document.createElement("div"); ex.id = "raceextras"; $(".hero").after(ex); } raceExtras(ex, runs, runs, up); }
    if (!r0) { $("#field").innerHTML = `<tr><td colspan="11">No race ${n} at ${esc(tr.name)} on ${fmtDate(d)}.</td></tr>`; return; }
    if (up) {
      document.title = `${raceName(r0.race_name) || "Race " + n} | The Sporting Almanac`;
      $("#rbadge").textContent = `Race ${n} · ${tr.name} · ${fmtDate(d, true)}${r0.start_time ? " · " + fmtTime(r0.start_time) : ""}`;
      $("#rtitle").textContent = raceName(r0.race_name) || "Race " + n;
      weatherStrip($("#rmeta"), t, r0, d);
      trackMap($("#rmeta"), t, [r0.distance], r0, d);
      $("#rmeta").textContent = [r0.distance && r0.distance + "m", raceClassText(r0), num(r0.prize_money) ? money(r0.prize_money) : "", goingLabel(r0), r0.rail && "Rail: " + r0.rail].filter((x) => x && x !== "—").join(" · ");
      loadTrackRecords(t).then(() => $("#rmeta").insertAdjacentHTML("beforeend", trackRecordHtml(t, r0, up ? [] : runs)));
      raceBookButton(r0, t, d, n);
      fastTimesButton({ runs }, t, d, () => {}, { anchor: "#comparelink", after: ".hero", pos: "beforebegin" });
      $("#field").closest("table").querySelector("thead").innerHTML = FIELD_HEAD;
      const draw = () => { $("#field").innerHTML = fieldRows(runs, card.history); bindStars($("#field"), draw); };
      draw();
      speedMapEditor($('[data-tabcontent="speed"]'), runs, card.history, true, mapKey(r0));
      stewardsPanel($('[data-tabcontent="stewards"]'), t, d, n, runs, true, card.history).then(draw); loadDual(d).then(draw); loadFast(d, runs).then(draw); loadVet(d, runs).then(draw); loadRatings(runs.map((r) => r.horse_key)).then(draw); loadPrices(runs.map((r) => r.horse_key)).then(draw);
      $$('[data-panel="stats"]').forEach((b) => b.textContent = "Field Stats");
      const stats = () => { if ($('[data-tabcontent="stats"]')) $('[data-tabcontent="stats"]').innerHTML = fieldStats(runs, card.history); };
      stats(); loadRatings(runs.map((r) => r.horse_key)).then(stats);
      if ($('[data-tabcontent="sectionals"]')) $('[data-tabcontent="sectionals"]').innerHTML = `<div class="pad note">Positions in running appear here after the race.</div>`;
      raceHistory($('[data-tabcontent="history"]'), r0);
      jtTable($('[data-tabcontent="jt"]'), r0.track, d, n);
      // the raceday tools: suitability grid, head to head, predictor, and the field as a spreadsheet
      suitabilityPanel($('[data-tabcontent="suit"]'), runs, card.history);
      fieldH2H($('[data-tabcontent="h2h"]'), runs, card.history);
      changesPanel($('[data-tabcontent="chg"]'), runs, card.history);
      (async () => { const JT = {}; try { const j = await get(`/api/jt-stats?track=${encodeURIComponent(t)}&date=${d}&v=3`); for (const x of j.runners || []) JT[x.race + "|" + x.number] = x; } catch (e) {}
        predictorPanel($('[data-tabcontent="pred"]'), runs, card.history, JT); })();
      if (!$("#csvbtn")) $("#comparelink").insertAdjacentHTML("afterend", ` <a href="#" id="csvbtn" class="btn" title="Download this field as a spreadsheet (CSV)">⬇ Spreadsheet</a> <a id="betbtn" class="btn" href="bets.html?track=${encodeURIComponent(t)}&date=${d}&race=${n}" title="Add a bet on this race to My Bets">📒 Log a bet</a>`);
      $("#csvbtn").onclick = (ev) => { ev.preventDefault(); fieldCSV(runs, card.history, r0); };
      tabs("#racetabs");
      return;
    }
    document.title = `${raceName(r0.race_name) || "Race " + n} | The Sporting Almanac`;
    $("#rbadge").textContent = `Race ${n} · ${tr.name} · ${fmtDate(d, true)}`;
    $("#rtitle").textContent = raceName(r0.race_name) || "Race " + n;
    raceBookButton(r0, t, d, n);
    fastTimesButton({ runs }, t, d, () => {}, { anchor: "#comparelink", after: ".hero", pos: "beforebegin" });
    $("#rmeta").textContent = [r0.distance && r0.distance + "m", raceClassText(r0), money(runs.reduce((a, r) => a + (num(r.prize_money) || 0), 0)), goingLabel(r0)].filter((x) => x && x !== "—").join(" · ");
    function render() {
      const b = book(), F = fieldRatings(runs, card.history), loaded = runs.every((r) => rateAsked[r.horse_key] === 1);
      $("#field").innerHTML = runs.map((r) => {
        const s = horseStats(withThisRun(r, card.history[r.horse_key]), r);
        DROP.set(r.race + "|" + r.horse_key, { r, prior: card.history[r.horse_key] || [] });
        return `<tr class="${pos(r) === 1 ? "win" : ""}"><td>${posLabel(r)}</td><td class="name">${dropCell(r)}${wasLine(r)}</td><td>${barTxt(r)}</td><td>${dash(r.weight)}</td><td>${personLink("jockey", r.jockey)}</td><td>${personLink("trainer", r.trainer)}</td>
          <td>${s.last5}</td><td>${s.career.text}</td><td>${s.dist.text}</td><td title="Positions in running: at the 800m, then the 400m">${pirTxt(r) || "—"}</td><td>${dash(r.starting_odds)}</td><td>${marginTxt(r, runs)}</td>${rtgFieldCell(r, F, loaded)}${rtgTd(r)}
          <td><button class="star ${b[r.horse] ? "on" : ""}" data-h="${esc(r.horse)}" title="Blackbook">${b[r.horse] ? "★" : "☆"}</button></td></tr>`;
      }).join("");
      $$("#field .star").forEach((x) => x.onclick = () => { toggleBook(x.dataset.h); render(); });
    }
    loadRatings(runs.map((r) => r.horse_key)).then(() => render());
    loadFast(d, runs).then(() => render());      // trial ratings for first starters, as before the race
    render();
    speedMapEditor($('[data-tabcontent="speed"]'), runs, card.history, false, mapKey(r0));
    if ($('[data-tabcontent="stats"]')) $('[data-tabcontent="stats"]').innerHTML = raceSummary(runs);
    if ($('[data-tabcontent="sectionals"]')) $('[data-tabcontent="sectionals"]').innerHTML = `<div class="tablewrap"><table><thead><tr><th>Pos</th><th class="name">Horse</th><th>1200m</th><th>800m</th><th>400m</th><th>Finish</th><th>Time</th><th>Margin</th></tr></thead><tbody>${runs.map((r) =>
      `<tr><td>${posLabel(r)}</td><td class="name">${horseCell(r)}</td><td>${dash(r.pos_1200)}</td><td>${dash(r.pos_800)}</td><td>${dash(r.pos_400)}</td><td>${dash(pos(r))}</td><td>${timeCell(r)}</td><td>${marginTxt(r, runs)}</td></tr>`).join("")}</tbody></table></div>
      <p class="pad note">Positions in running at each point of the race. Split times aren't in the data.</p>`;
    raceHistory($('[data-tabcontent="history"]'), r0);
    jtTable($('[data-tabcontent="jt"]'), r0.track, d, n);
    stewardsPanel($('[data-tabcontent="stewards"]'), t, d, n, runs, false, card.history);
    ["suit", "chg", "h2h", "pred"].forEach((k) => { const b = $(`#racetabs [data-panel="${k}"]`); if (b) b.remove(); }); // raceday tools: before the race only
    tabs("#racetabs");
  };

  // ---------------------------------------------- 4. Horse profile
  // under the horse's name: "5yo Gelding". Age from its latest run, moved on a year each birthday since (1 August for
  // horses raced in the southern hemisphere, 1 January in the north); the foaling date instead where Sporting Life has it.
  const SEX_NAME = { G: "Gelding", M: "Mare", F: "Filly", C: "Colt", H: "Horse", R: "Rig", E: "Entire" };
  async function ageSexLine(runs, next, name) {
    const el = $("#agesex"); if (!el) return;
    const k = (runs[0] || next || {}).horse_key || horseKey(name);
    let info = {}; try { info = (await get(`/api/horse-info?keys=${encodeURIComponent(JSON.stringify([k]))}`))[k] || {}; } catch (e) { info = {}; }
    const NH = new Set(["GBR", "IRE", "IRL", "FR", "FRA", "USA", "JPN", "GER", "ITY", "CAN", "ARE", "UAE", "KSA", "QAT", "BHR"]);
    const north = runs.length ? runs.filter((r) => NH.has(countryOf(r))).length > runs.length / 2 : next ? NH.has(countryOf(next)) : NH.has(String(info.country || ""));
    const today = todayISO();
    // racing age: the number of birthdays (1 Jan north, 1 Aug south) since its foaling season
    const yr = (iso) => north ? +iso.slice(0, 4) : (+iso.slice(5, 7) >= 8 ? +iso.slice(0, 4) : +iso.slice(0, 4) - 1);
    let age = null;
    // the age its own runs (or its entry) give; the saved foaling date is kept by name, so a namesake overseas can have
    // written it (Convincing: an Irish 5yo's date on an Australian 3yo) - it's only used when it agrees
    const own = [...runs, ...(next ? [next] : [])].find((x) => parseInt(x.horse_age, 10) > 0);
    const ageOwn = own ? parseInt(own.horse_age, 10) + yr(today) - yr(own.date) : null;
    if (info.foaled && ageOwn && Math.abs(yr(today) - yr(info.foaled) - ageOwn) > 1) info = { ...info, foaled: "" };
    if (info.foaled) age = yr(today) - yr(info.foaled);
    else age = ageOwn;
    const sex = SEX_NAME[String(info.sex || "").toUpperCase()] || "";
    const parts = [age > 0 && age < 30 ? `${age}yo` : "", sex].filter(Boolean);
    let off = null; try { const o = (await get(`/api/official?keys=${encodeURIComponent(JSON.stringify([k]))}`))[k] || []; off = o[0] || null; } catch (e) { off = null; }
    el.innerHTML = (parts.length ? `<b>${esc(parts.join(" "))}</b>${info.foaled ? ` <span class="mini">· foaled ${toDate(info.foaled).toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })}</span>` : ""}` : "")
      + (off ? `${parts.length ? ` <span class="mini">·</span> ` : ""}<span class="offrtg2" title="Official handicap rating from Racing Australia, as at ${esc(fmtDate(off[0], true))}">Official rating <b>${off[1]}</b></span>` : "")
      + breedLine(runs, next);
    // nothing on its runs yet (today's run not in, or older runs not filled in): every breeding row saved under the name,
    // taking the one on one of its own race days, else the newest from the country it races in
    if (!el.querySelector(".breedline")) {
      let rows = []; try { rows = await get(`/api/breeding?horse=${encodeURIComponent(name || (runs[0] || next || {}).horse || "")}`); } catch (e) { rows = []; }
      const dates = new Set([...(runs || []).map((r) => r.date), next && next.date].filter(Boolean));
      const home = (runs[0] || next) ? regionOf(runs[0] || next) : "";
      const ANZ = new Set(["AUS", "NZL", "NZ"]);
      const hit = rows.find((x) => dates.has(x[0])) || (home === "ANZ" ? rows.find((x) => ANZ.has(String(x[4]).toUpperCase())) : null);
      if (hit) el.insertAdjacentHTML("beforeend", breedLine([], { sire: hit[1], dam: hit[2], bred: hit[4] }));
    }
  }
  // "By Snitzel out of Rosey · bred AUS": from its newest run (or entry) that has breeding
  const COUNTRY = { AUS: "Australia", NZL: "New Zealand", NZ: "New Zealand", IRL: "Ireland", IRE: "Ireland", GBR: "Great Britain", GB: "Great Britain", FRA: "France", FR: "France",
    USA: "USA", JPN: "Japan", ZAF: "South Africa", SAF: "South Africa", GER: "Germany", DEU: "Germany", ARG: "Argentina", BRA: "Brazil", CHL: "Chile", ITA: "Italy", HKG: "Hong Kong" };
  function breedLine(runs, next) {
    const b = [next, ...(runs || [])].find((r) => r && (r.sire || r.dam)); if (!b) return "";
    const c = String(b.bred || "").toUpperCase();
    return `<div class="breedline">${b.sire ? `By <b>${esc(b.sire)}</b>` : ""}${b.dam ? `${b.sire ? " out of " : "Dam "}<b>${esc(b.dam)}</b>` : ""}${c ? ` <span class="mini">· bred in ${esc(COUNTRY[c] || c)}</span>` : ""}</div>`;
  }
  pages["horse"] = async function () {
    liveWatch("", "", null);
    const name = qs("horse");
    horseSearch($("#hsearch"), $("#hsuggest"), (h) => location.href = horseURL(h));
    if (!name) {
      $$("#main > :not(.crumb):not(.controls)").forEach((el) => el.classList.add("hidden"));
      $("#hsearch").focus();
      topEarners($("#main .controls"));
      return;
    }
    $("#horseName").textContent = name.toUpperCase();
    loading($("#formrows"));
    let runs, entries = [];
    try {
      [runs, entries] = await Promise.all([get(`/api/runs?horse=${encodeURIComponent(name)}&limit=5000`).then((x) => x.runs), get(`/api/upcoming?horse=${encodeURIComponent(name)}`).catch(() => [])]);
    } catch (e) { return fail($("#formrows"), e); }
    // more than one horse with this name? show the one asked for (c=country) and offer the others
    const groups = horseGroups(runs), allRuns = runs;
    // the horse entered to race here may be none of them (an Australian first starter sharing a name with horses
    // that raced in NZ and Ireland): it's its own horse, with no form yet
    const eNew = entries.find((e) => !isScr(e));
    const newcomer = eNew && runs.length && !sameHorse(runs, eNew).length;
    const askC = qs("c").toUpperCase();          // links from a race carry the race's country (AUS): that's the newcomer
    if (newcomer && (!askC || askC === "NEW" || !groups.some((x) => x.id === askC))) {
      const nm = eNew.horse.replace(/\s*\([A-Z]{2,4}\)\s*$/, "");
      const box = document.createElement("div");
      box.className = "twins";
      box.innerHTML = `<b>${groups.length + 1} horses are called ${esc(nm)}.</b> Showing: <a class="filter active" href="horse.html?horse=${encodeURIComponent(qs("horse"))}&c=NEW">${esc(nm)} · ${esc(dash(pname(eNew.trainer)))} · first starter</a> ` + groups.map((x) =>
        `<a class="filter" href="horse.html?horse=${encodeURIComponent(qs("horse"))}&c=${x.id}">${esc(nm)} (${esc(x.country)}) · ${esc(dash(pname(x.latest.trainer)))} · ${x.runs.length} start${x.runs.length === 1 ? "" : "s"}</a>`).join(" ");
      $(".hero").before(box);
      runs = [];
    } else if (groups.length > 1 || newcomer) {
      const want = qs("c").toUpperCase(), wantRg = want === "NZ" ? "ANZ" : want === "IRE" || want === "GBR" ? "GBI" : want;
      const e0 = entries.find((e) => !isScr(e));
      const wantT = qs("t").toLowerCase();
      let g = groups.find((x) => x.id === want)
        || (wantT && groups.find((x) => x.runs.some((r) => trainerKeys(r.trainer).includes(wantT)) && (!want || x.regions.has(wantRg) || x.regions.has(want))))
        || (want && groups.find((x) => x.regions.has(wantRg) || x.regions.has(want)))
        || (e0 && groups.find((x) => x.runs.includes(sameHorse(runs, e0)[0]))) || groups[0];
      runs = g.runs;
      entries = entries.filter((e) => sameHorse(allRuns, e).some((r) => g.runs.includes(r)));
      if ((!g.regions.has("ANZ") && !g.regions.has("HK")) || newcomer) runs = runs.map((r) => ({ ...r, silk: null }));   // the silks folder is Australian and Hong Kong horses (and the newcomer's)
      const nm = groups[0].latest.horse.replace(/\s*\([A-Z]{2,4}\)\s*$/, "");
      const box = document.createElement("div");
      box.className = "twins";
      box.innerHTML = `<b>${groups.length + (newcomer ? 1 : 0)} horses are called ${esc(nm)}.</b> Showing: ` + (newcomer ? `<a class="filter" href="horse.html?horse=${encodeURIComponent(qs("horse"))}&c=NEW">${esc(nm)} · ${esc(dash(pname(eNew.trainer)))} · first starter</a> ` : "") + groups.map((x) =>
        `<a class="filter${x === g ? " active" : ""}" href="horse.html?horse=${encodeURIComponent(qs("horse"))}&c=${x.id}">${esc(nm)} (${esc(x.country)}) · ${esc(dash(x.latest.trainer))} · ${x.runs.length} start${x.runs.length === 1 ? "" : "s"}</a>`).join(" ");
      $(".hero").before(box);
    }
    if (qs("debug")) { const pre = document.createElement("pre"); pre.className = "mini"; pre.style.whiteSpace = "pre-wrap";
      pre.textContent = "site version 20261226e\n" + (globalThis.__fgdebug || []).join("\n") + "\nfinal groups: " + groups.map((x) => x.id + " " + x.runs.length).join(", ");
      $(".hero").before(pre); }
    // Hong Kong owners rename their horses: bring in its career under its other name (HKJC's former-name list)
    try {
      const hk = ((await get(`/api/hk-names?horse=${encodeURIComponent(name)}`)) || {}).names || [];
      const me = horseKey(name.replace(/\s*\([A-Z]{2,4}\)\s*$/, ""));
      const x = hk.find((h) => horseKey(h.hk_name) === me) || hk.find((h) => horseKey(h.former_name) === me);
      if (x) {
        const isHK = horseKey(x.hk_name) === me, other = isHK ? x.former_name : x.hk_name;
        const inHK = (r) => /^HKG?$/.test(String(r.state || "").toUpperCase()) || /^(SHTN|HVLY|ST|HV|SHA TIN|HAPPY VALLEY)$/i.test(String(r.track || ""));
        const theirs = ((await get(`/api/runs?horse=${encodeURIComponent(other)}&limit=5000`)) || {}).runs || [];
        const firstHK = runs.filter(inHK).map((r) => r.date).sort()[0], lastHere = runs.filter((r) => !inHK(r)).map((r) => r.date).sort().pop();
        let extra = isHK ? theirs.filter((r) => !inHK(r) && (!firstHK || r.date < firstHK)) : theirs.filter((r) => inHK(r) && (!lastHere || r.date > lastHere));
        if (isHK && extra.length) { const g = horseGroups(extra).filter((y) => !firstHK || y.latest.date < firstHK).sort((a, b) => b.runs.length - a.runs.length)[0]; extra = g ? g.runs : []; }
        runs = [...runs, ...extra.map((r) => ({ ...r, aka: other }))].sort((a, b) => b.date.localeCompare(a.date) || String(a.track).localeCompare(String(b.track)));
        const box = document.createElement("div");
        box.className = "twins aka";
        const ped = [x.sire && x.dam ? `${esc(x.sire)} – ${esc(x.dam)}` : "", x.import_type, x.foaled && "foaled " + x.foaled].filter(Boolean).join(" · ");
        box.innerHTML = isHK
          ? `🇭🇰 <b>${esc(x.hk_name)}</b> raced as <a href="${horseURL(x.former_name)}"><b>${esc(x.former_name)}</b></a>${x.country ? " (" + esc(x.country) + ")" : ""} before it went to Hong Kong.${extra.length ? ` Its ${extra.length} start${extra.length === 1 ? "" : "s"} under that name are in the form below.` : ""}${ped ? ` <span class="mini">${ped}</span>` : ""}`
          : `🇭🇰 Now racing in Hong Kong as <a href="${horseURL(x.hk_name)}"><b>${esc(x.hk_name)}</b></a>.${extra.length ? ` Its ${extra.length} Hong Kong start${extra.length === 1 ? "" : "s"} are in the form below.` : ""}${ped ? ` <span class="mini">${ped}</span>` : ""}`;
        $(".hero").before(box);
      }
    } catch (e) { /* no list yet: nothing to add */ }
    $('[data-tabcontent="entries"]').innerHTML = `<h3>Upcoming Entries</h3>` + (entries.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Time</th><th>Track</th><th class="name">Race</th><th>Dist</th><th>No.</th><th>Barrier</th><th>Weight</th><th>Jockey</th></tr></thead><tbody>${entries.map((e) =>
      `<tr style="${isScr(e) ? "opacity:.45;text-decoration:line-through" : ""}"><td>${fmtDate(e.date)}</td><td>${!e.start_time || /^12:00\s*am$/i.test(fmtTime(e.start_time)) ? "—" : esc(fmtTime(e.start_time))}</td><td>${esc(track(e.track, e).name)}</td><td class="name"><a href="${raceURL(e)}">${esc(raceName(e.race_name)) || "Race " + e.race}</a>${isScr(e) ? "" : stagePill(fieldStage([e]), e.date)}</td><td>${dash(e.distance)}</td><td>${dash(e.number)}</td><td>${dash(e.barrier)}</td><td>${wt(e)}</td><td>${dash(e.jockey)}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="note">No upcoming starts in the next few days.</p>`);
    if (entries.length) { const b = $('[data-panel="entries"]'); if (b) b.textContent = `Entries (${entries.length})`; }
    loadTrials(name, groups.length > 1 || newcomer ? runs : null, entries).then(() => { if (window.__fgTrialsReady) window.__fgTrialsReady(); }).catch(() => {});
    const next = entries.find((e) => !isScr(e)) || entries[0];
    const star = (disp) => { const on = !!book()[disp]; $("#star").textContent = on ? "★" : "☆"; $("#star").classList.toggle("on", on); };
    if (!runs.length) {
      $("#formrows").innerHTML = `<tr><td colspan="20">${entries.length ? "No starts yet — see Entries for its first run." : "No runs found for " + esc(name) + "."}</td></tr>`;
      if (next) {
        const disp = next.horse;
        document.title = `${disp} | The Sporting Almanac`;
        $("#horseName").textContent = disp.toUpperCase();
        $("#silk").innerHTML = silk(next, true);
        $("#trainerlabel").textContent = "Trainer";
        $("#trainer").innerHTML = personLink("trainer", next.trainer);
        ageSexLine([], next, name);
        $("#star").onclick = () => { toggleBook(disp); star(disp); }; star(disp);
        const first = `<p class="note">First starter — no race record yet.</p>`;
        $("#m-dist").textContent = next.distance ? next.distance + "m" : "—";
        $(".metric:nth-child(4) small") && ($(".metric:nth-child(4) small").textContent = "Next Start Distance");
        ["#c-starts", "#c-w", "#c-s", "#c-t"].forEach((x) => $(x).textContent = "0");
        $("#winrange").textContent = "—"; $("#goingrec").innerHTML = first; $("#fresh").innerHTML = first;
        $("#lastcmp").closest(".panel").querySelector("h3").textContent = "Next Start";
        $("#lastcmp").innerHTML = `<p><a href="${raceURL(next)}">${fmtDate(next.date)} ${esc(fmtTime(next.start_time))} · ${esc(track(next.track, next).name)} R${next.race}</a></p>
          <p>${esc(raceName(next.race_name))}</p><p>${dash(next.distance)}m · Barrier <b>${dash(next.barrier)}</b> · ${wt(next)}kg</p><p>Jockey: <b>${personLink("jockey", next.jockey)}</b></p>`;
        $("#tjbox").innerHTML = ""; comboLine($("#tjbox"), next.trainer, next.jockey, true);
        $$('[data-panel="entries"]').forEach((b) => b.click());
      }
      tabs("#horsetabs"); if (next) $$('#horsetabs [data-panel="entries"]').forEach((b) => b.click());
      return;
    }
    runs.sort((a, b) => b.date.localeCompare(a.date) || 0);
    const last = runs[0], prev = runs[1], disp = last.horse;
    document.title = `${disp} | The Sporting Almanac`;
    $("#horseName").textContent = disp.toUpperCase();
    $("#silk").innerHTML = silk(last.silk ? last : next || last, true);
    // current trainer: from the next start's field if there is one, else the last start
    if (next && next.trainer) { $("#trainerlabel").textContent = "Trainer"; $("#trainer").innerHTML = personLink("trainer", usualTrainer(next.trainer, runs)); }
    else $("#trainer").innerHTML = personLink("trainer", usualTrainer(last.trainer, runs));
    ageSexLine(runs, next, name);
    $("#star").onclick = () => { toggleBook(disp); star(disp); }; star(disp);
    noteEditor($("#mynotes"), runs[0].horse_key, disp);
    if (!$("#cmpbtn")) $("#star").insertAdjacentHTML("afterend", `<a id="cmpbtn" class="btn" style="margin-left:8px" href="comparison.html?a=${encodeURIComponent(disp)}">Compare ⇄</a>`);

    const lastWin = runs.find((r) => pos(r) === 1);
    $("#m-run").textContent = days(last.date, todayISO());
    $("#m-win").textContent = lastWin ? days(lastWin.date, todayISO()) : "—";
    $("#m-weight").textContent = last.weight ? last.weight + "kg" : "—";
    $("#m-dist").textContent = last.distance ? last.distance + "m" : "—";
    $("#m-class").textContent = classLabel(last) || "—";

    const c = record(runs);
    $("#c-starts").textContent = c.n; $("#c-w").textContent = c.w; $("#c-s").textContent = c.s; $("#c-t").textContent = c.t;
    $("#c-pct").textContent = `Win ${c.win.toFixed(1)}% · Place ${c.place.toFixed(1)}%`;
    const wins = runs.filter((r) => pos(r) === 1 && dist(r));
    $("#winrange").textContent = wins.length ? `${Math.min(...wins.map(dist))}–${Math.max(...wins.map(dist))}m` : "no wins yet";
    // and the wins at each distance: "1170 (1) · 1300 (2) · 1400 (3)" says it's really a 1300-1400 horse
    { const by = {}; wins.forEach((w) => { const d = dist(w); if (d) by[d] = (by[d] || 0) + 1; });
      const ds = Object.keys(by).map(Number).sort((a, b) => a - b), el = $("#winrange");
      const old = el.parentNode.querySelector(".windists"); if (old) old.remove();
      if (ds.length > 1 || (ds.length === 1 && by[ds[0]] > 1)) el.insertAdjacentHTML("afterend", `<span class="mini windists" style="display:block">${ds.map((d) => `${d} <b>(${by[d]})</b>`).join(" · ")}</span>`); }
    $("#goingrec").innerHTML = ["Good", "Soft", "Heavy", "Synthetic", "Firm"].map((g) => [g, record(runs.filter((r) => going(r) === g))])
      .filter(([, r]) => r.n).map(([g, r]) => `<p>${g}: <b>${r.text}</b></p>`).join("") || "<p>—</p>";
    const s = horseStats(runs.slice(1), last), tags = upTags(runs);
    $("#fresh").innerHTML = `<p>First-up: <b>${record(runs.filter((r) => tags.get(r) === 1)).text}</b></p><p>Second-up: <b>${record(runs.filter((r) => tags.get(r) === 2)).text}</b></p><p>Third-up: <b>${record(runs.filter((r) => tags.get(r) === 3)).text}</b></p>
      <p>${esc(track(last.track).name)}: <b>${record(runs.filter((r) => sameTrack(r.track, last.track))).text}</b></p>
      <p>${esc(track(last.track).name)} ${dash(last.distance)}m: <b>${record(runs.filter((r) => sameTrack(r.track, last.track) && near(dist(r), dist(last)))).text}</b></p>`;
    { const nx = next && !isScr(next) && next.jockey ? next : null, who = nx || last, sk = stableKey((nx && nx.trainer) || last.trainer);
      const withTr = runs.filter((r) => stableKey(r.trainer) === sk), tr = (withTr[0] && withTr[0].trainer) || (nx && nx.trainer) || last.trainer;
      $("#tjbox").innerHTML = `<p>${personLink("jockey", who.jockey)} on this horse: <b>${runs.some((r) => r.jockey === who.jockey) ? record(runs.filter((r) => r.jockey === who.jockey)).text : "first ride"}</b></p>
        <p>${personLink("trainer", (nx && nx.trainer) || tr)} with this horse: <b>${withTr.length ? record(withTr).text : "first start"}</b></p>`;
      comboLine($("#tjbox"), tr, who.jockey, !!nx);
      // new to the stable: how this trainer's arrivals go at this stage
      const st = nx ? stableStint(nx.trainer, [...runs].sort((a, b) => String(b.date).localeCompare(String(a.date)))) : null;
      if (st && st.n < 3) stableArrivals(nx.trainer).then((A) => {
        const t = A && A.summary && A.summary[st.n + 1]; if (!t) return;
        const y = t.year, a = t.all, p = document.createElement("p");
        p.className = "newstablebox";
        p.innerHTML = `<b>New to the stable</b> (was ${esc(pname(st.from))}): ${ordStart(st.n + 1)} start for ${esc(pname(nx.trainer))}.<br>
          Their horses at this stage: <b>${y.starts ? `${y.starts}: ${y.wins}-${y.seconds}-${y.thirds}, ${y.strike.toFixed(1)}%` : "none"}</b> last 12 months
          <span class="mini">· ${a.starts ? `${a.starts}: ${a.wins}-${a.seconds}-${a.thirds}, ${a.strike.toFixed(1)}%` : "none"} all years</span>`;
        $("#tjbox").appendChild(p); });
    }
    $("#lastcmp").innerHTML = `${last.jockey ? `<p>Jockey: <b>${personLink("jockey", last.jockey)}</b>${prev && prev.jockey && prev.jockey !== last.jockey ? ` <span class="mini">(was ${personLink("jockey", prev.jockey)})</span>` : ""}</p>` : ""}
      ${prev ? `<p>Weight change: <b>${fmtDelta(num(last.weight), num(prev.weight), "kg")}</b></p><p>Distance change: <b>${fmtDelta(dist(last), dist(prev), "m")}</b></p>
      <p>Class: <b>${classLabel(prev) && classLabel(last) && classLabel(prev) !== classLabel(last) ? esc(classLabel(prev) + " → " + classLabel(last)) : "same"}</b></p>` : "<p>First start.</p>"}
      <p>Days between last two runs: <b>${prev ? days(prev.date, last.date) : "—"}</b></p>`;

    let scope = "all", avgs = null, stew = {}, tc = { lo: 1, hi: 10, syn: true };
    let withTrials = false; try { withTrials = localStorage.getItem("fg_withtrials") === "1"; } catch (e) {}
    { const f = $('[data-tabcontent="form"] .filters');
      if (f && !$("#withtrials")) { f.insertAdjacentHTML("beforeend", ` <button class="filter hidden${withTrials ? " active" : ""}" id="withtrials" type="button" title="Show barrier trials and jump-outs in among the runs, by date (they never count in the record or stats)">+ Trials & jump-outs</button>`);
        $("#withtrials").onclick = () => { withTrials = !withTrials; $("#withtrials").classList.toggle("active", withTrials); try { localStorage.setItem("fg_withtrials", withTrials ? "1" : "0"); } catch (e) {} renderForm(); }; }
      window.__fgTrialsReady = () => { if (!HTRIALS.length) return; const b = $("#withtrials"); if (b) b.classList.remove("hidden"); if (withTrials) renderForm(); };
      if (HTRIALS.length) setTimeout(window.__fgTrialsReady, 0); }
    // track rating of a run, 1 (Firm) to 10 (Heavy); overseas runs without a number go by the going word
    const tcNum = (r) => { const n = parseInt(r.track_condition_numeric, 10), g = going(r);
      if (g === "Synthetic") return "syn"; if (n >= 1 && n <= 10) return n;
      return { Firm: 2, Good: 4, Soft: 6, Heavy: 9 }[g] || null; };
    const tcAll = () => tc.lo === 1 && tc.hi === 10 && tc.syn;
    const tcOk = (r) => { if (tcAll()) return true; const n = tcNum(r); return n === "syn" ? tc.syn : n !== null && n >= tc.lo && n <= tc.hi; };
    const TCN = ["", "Firm 1", "Firm 2", "Good 3", "Good 4", "Soft 5", "Soft 6", "Soft 7", "Heavy 8", "Heavy 9", "Heavy 10"];
    const TCQ = [["any", "Any", 1, 10, true], ["good", "Good (1–4)", 1, 4, false], ["soft", "Soft (5–7)", 5, 7, false], ["wet", "Slow 7 to Heavy 10", 7, 10, false], ["heavy", "Heavy (8–10)", 8, 10, false], ["syn", "Synthetic", 0, 0, true]];
    const fbar = $("[data-tabcontent=\"form\"] .filters");
    if (fbar) {
      fbar.insertAdjacentHTML("afterend", `<div class="filters tcfilter"><span class="mini">Track rating:</span>
        ${TCQ.map(([k, t]) => `<button class="filter${k === "any" ? " active" : ""}" data-tcq="${k}">${t}</button>`).join("")}
        <span class="mini">or from</span><select class="field" data-tclo>${TCN.slice(1).map((t, i) => `<option value="${i + 1}">${t}</option>`).join("")}</select>
        <span class="mini">to</span><select class="field" data-tchi>${TCN.slice(1).map((t, i) => `<option value="${i + 1}"${i === 9 ? " selected" : ""}>${t}</option>`).join("")}</select>
        <label class="mini"><input type="checkbox" data-tcsyn checked> synthetic</label><span class="mini" id="tcrec"></span></div>`);
      const sync = (q) => { $$("[data-tcq]").forEach((b) => b.classList.toggle("active", b.dataset.tcq === q));
        $("[data-tclo]").value = String(tc.lo || 1); $("[data-tchi]").value = String(tc.hi || 10); $("[data-tcsyn]").checked = tc.syn; renderForm(); };
      $$("[data-tcq]").forEach((b) => b.onclick = () => { const [k, , lo, hi, syn] = TCQ.find((x) => x[0] === b.dataset.tcq); tc = { lo, hi, syn }; sync(k); });
      const pick = () => { let lo = Number($("[data-tclo]").value), hi = Number($("[data-tchi]").value); if (lo > hi) [lo, hi] = [hi, lo];
        tc = { lo, hi, syn: $("[data-tcsyn]").checked }; const q = TCQ.find((x) => x[2] === lo && x[3] === hi && x[4] === tc.syn); sync(q ? q[0] : ""); };
      $("[data-tclo]").onchange = pick; $("[data-tchi]").onchange = pick; $("[data-tcsyn]").onchange = pick;
    }
    get("/api/stewards?horse=" + encodeURIComponent(disp)).then((x) => {
      stew = Object.fromEntries((x || []).map((c) => [c.date + "|" + String(c.track).toUpperCase() + "|" + c.race, c.comment]));
      if (Object.keys(stew).length) renderForm();
    }).catch(() => {});
    get("/api/avgtimes?tracks=" + encodeURIComponent([...new Set(runs.map((r) => String(r.track).toUpperCase()))].join(","))).then((x) => { avgs = x; renderForm(); }).catch(() => {});
    loadRatings([...new Set(runs.map((r) => r.horse_key).filter(Boolean))]).then(() => {
      renderForm();
      const m = markOf(runs, next && !isScr(next) ? next.date : todayISO()), el = $("#lastcmp");
      if (m && el) el.insertAdjacentHTML("afterbegin", `<p class="rtgline" title="Sporting Almanac rating: the average of its best two from its last four runs (past 12 months). 1 point = 0.5kg, so it reads like a benchmark">Rating: <b>${m.mark}</b> <span class="mini">· last start ${m.last} · best this past year ${m.best}</span></p>`);
    });
    function renderForm() {
      const list = runs.filter((r) => scope === "all" || (scope === "aus" ? track(r.track).aus : !track(r.track).aus));
      const shown = list.filter(tcOk), list0 = list;
      { const el = $("#tcrec"); if (el) { const st = shown.filter((r) => pos(r)), w = st.filter((r) => pos(r) === 1).length, s2 = st.filter((r) => pos(r) === 2).length, s3 = st.filter((r) => pos(r) === 3).length;
        el.innerHTML = tcAll() ? "" : `· <b>${st.length}: ${w}-${s2}-${s3}</b> on these tracks`; } }
      // trials and jump-outs in among the runs, by date (they never count in the record or stats)
      const tri = withTrials ? HTRIALS : [];
      const triRow = (t) => { const p = pos(t), jo = /jump/i.test(t.race_name || ""), u = `trials.html?date=${t.date}&track=${encodeURIComponent(t.track)}#heat${t.race}`;
        const oth = (t.top || []).filter((x) => x.horse_key !== horseKey(t.horse)).slice(0, 2).map((x) => `${posLabel(x)} ${esc(x.horse)}`).join(", ");
        return `<tr class="trialrow"><td><a href="${u}">${fmtDate(t.date)}</a></td><td></td><td>${esc(track(t.track, t).name)}</td>
          <td colspan="21" class="name"><span class="pill">${jo ? "Jump-out" : "Trial"}</span> <a href="${u}"><b>${p ? posLabel(t) : dash(t.position)}</b>${t.starters ? "/" + esc(t.starters) : ""}</a>
          · ${dash(t.distance)}m · ${goCode(t)}${p !== 1 && t.margin ? ` · ${esc(mgn(t.margin))}L` : ""}${runTime(t.finish_time) !== "—" ? ` · ${runTime(t.finish_time)}` : ""} · ${personLink("jockey", t.jockey)}${oth ? ` <span class="mini">· ${oth}</span>` : ""}</td></tr>`; };
      const triBefore = (k) => tri.filter((t) => k === 0 ? t.date > shown[0].date : t.date > shown[k].date && t.date <= shown[k - 1].date).map(triRow).join("");
      $("#formrows").innerHTML = shown.map((r, k) => triBefore(k) + (() => {
        const i = runs.indexOf(r), p = runs[i + 1];
        return `<tr class="${pos(r) === 1 ? "win" : ""}"><td><a href="${meetingURL(r.track, r.date)}" title="Every result at this meeting">${fmtDate(r.date)}</a></td>${gapTd(p ? daysBetween(r.date, p.date) : null)}<td><a href="${meetingURL(r.track, r.date)}">${esc(track(r.track).name)}</a></td>
          <td class="name"><a href="${raceURL(r)}">${esc(raceName(r.race_name)) || "Race " + r.race}</a>${replayLink(r)}${r.aka ? ` <span class="akatag" title="Raced under its other name">as ${esc(r.aka)}</span>` : ""}</td><td>${dash(r.distance)}</td><td>${esc(goingLabel(r)) || "—"}</td><td>${esc(classLabel(r)) || "—"}</td>
          <td><a href="${raceURL(r)}" title="Open the race"><b>${posLabel(r)}</b>${r.starters ? `<span class="mini">/${esc(r.starters)}</span>` : ""}</a>${formBadges(r, p)}</td><td>${pirCell(r) || "—"}</td><td>${marginTxt(r)}</td>
          <td class="mthover" data-mt="${esc(JSON.stringify([r.track, r.date, num(r.distance), r.race, posLabel(r) || ""]))}">${goldTime(r, timeCell(r))}${l600Txt(r)}</td>${avgs ? vsAverage(r, avgs) : `<td class="mini">…</td>`}${spCell(r)}${raceWOCell(r)}${rtgTd(r)}<td>${barTxt(r)}</td><td>${dash(r.weight)}</td>
          <td>${personLink("jockey", r.jockey)}</td>
          <td>${p ? fmtDelta(num(r.weight), num(p.weight), "") : "—"}</td><td>${p ? fmtDelta(dist(r), dist(p), "") : "—"}</td>
          <td>${p && classLabel(p) !== classLabel(r) ? esc(classLabel(p) + " → " + classLabel(r)) : "—"}</td></tr>`
          + ((c) => c ? `<tr class="stewrow"><td></td><td colspan="20">🗒 <b>Stewards:</b> ${stewTags(c)} ${stewHi(c)}</td></tr>` : "")(stew[r.date + "|" + String(r.track).toUpperCase() + "|" + r.race])
          // a line between preparations (60+ days off), double for a long spell (more than 180 days)
          + stableRow(r, p, 24)
          + ((g) => g >= 60 ? `<tr class="rbbreak${g > 180 ? " long" : ""}"><td colspan="24"><span>${g} days${g > 180 ? " · long spell" : " · spell"}</span></td></tr>` : "")(p ? days(p.date, r.date) : 0);
      })()).join("") + (tri.length && shown.length ? tri.filter((t) => t.date <= shown[shown.length - 1].date).map(triRow).join("") : "") || `<tr><td colspan="21">${list0.length && !tcAll() ? "No runs on that track rating." : `No ${scope === "aus" ? "Australian" : "international"} runs.`}</td></tr>`;
    }
    $$("[data-scope]").forEach((b) => b.onclick = () => { $$("[data-scope]").forEach((x) => x.classList.toggle("active", x === b)); scope = b.dataset.scope; renderForm(); });
    renderForm();
    loadFastRaces(runs.filter((r) => track(r.track).anz)).then(() => { if (runs.some((r) => FASTRACE.has(fastKey(r)))) renderForm(); });
    loadPrices([...new Set(runs.map((r) => r.horse_key))]).then(() => { if (runs.some(priceOf)) renderForm(); });

    // Stats tab: records by distance band, going, track, jockey
    const band = (r) => { const x = dist(r); return !x ? "?" : x <= 1100 ? "Up to 1100m" : x <= 1300 ? "1101–1300m" : x <= 1600 ? "1301–1600m" : x <= 2000 ? "1601–2000m" : x <= 2400 ? "2001–2400m" : "2401m+"; };
    const table = (title, groups) => `<h3>${title}</h3><div class="tablewrap" style="margin-bottom:18px"><table><thead><tr><th class="name"></th><th>Record</th><th>Win %</th><th>Place %</th></tr></thead><tbody>${Object.entries(groups)
      .map(([k, v]) => [k, record(v)]).sort((a, b) => b[1].n - a[1].n).map(([k, r]) => `<tr><td class="name">${esc(k)}</td><td>${r.text}</td><td>${r.win.toFixed(0)}%</td><td>${r.place.toFixed(0)}%</td></tr>`).join("")}</tbody></table></div>`;
    $('[data-tabcontent="stats"]').innerHTML = table("By distance", groupBy(runs, band)) + table("By going", groupBy(runs, (r) => going(r) || "Unknown"))
      + table("By track", groupBy(runs, (r) => track(r.track).name)) + table("By jockey", groupBy(runs.filter((r) => r.jockey), (r) => r.jockey));
    tabs("#horsetabs");
  };
  function fmtDelta(a, b, unit) { if (a === null || b === null) return "—"; const d = Math.round((a - b) * 10) / 10; return d === 0 ? "0" : (d > 0 ? "+" : "−") + Math.abs(d) + unit; }

  // ---------------------------------------------- 5. Comparison
  pages["comparison"] = async function () {
    const t = qs("track"), d = qs("date"), n = Number(qs("race")) || 1;
    if (!t || !d) return headToHead();
    $("#racelink").href = `race.html?track=${encodeURIComponent(t)}&date=${d}&race=${n}`;
    loading($("#compbody"));
    let card;
    try { card = fixHistory(await get(`/api/card?track=${encodeURIComponent(t)}&date=${d}&race=${n}`)); } catch (e) { return fail($("#compbody"), e); }
    const runs = card.runs.filter((r) => !isScr(r)), up = card.upcoming, tr = track(t, runs[0]);
    $("#racelink").textContent = `${tr.name} Race ${n}`;
    if (!runs.length) { $("#compbody").innerHTML = `<tr><td>No such race.</td></tr>`; return; }
    $("#racehead").textContent = `${tr.name} · ${fmtDate(d, true)} · Race ${n} · ${raceName(runs[0].race_name)} (${dash(runs[0].distance)}m)`;
    const stats = new Map(runs.map((r) => [r, horseStats(card.history[r.horse_key] || [], r)]));
    let selected = up ? [...runs].sort((a, b) => stats.get(b).career.win - stats.get(a).career.win).slice(0, 4)
      : [...runs].sort((a, b) => (num(a.starting_odds) ?? 999) - (num(b.starting_odds) ?? 999)).slice(0, 4);
    $("#horses").innerHTML = runs.map((r, i) => `<option value="${i}">${esc(r.horse)}</option>`).join("");
    const rowsDef = [
      ["Silk", (r) => silk(r, true)], up ? ["Number", (r) => `<b>${dash(r.number)}</b>`] : ["Finished", (r) => `<b>${posLabel(r)}</b>`], ["Barrier", (r) => barTxt(r)], ["Weight", (r) => wt(r)],
      ["Jockey", (r) => personLink("jockey", r.jockey)], ["Trainer", (r) => personLink("trainer", r.trainer)], up ? ["Gear changes", (r) => dash(r.gear)] : ["Starting price", (r) => dash(r.starting_odds)],
      ["Recent form", (r) => stats.get(r).last10], ["Career", (r) => stats.get(r).career.text], ["At this distance", (r) => stats.get(r).dist.text],
      ["On this going", (r) => stats.get(r).going.text], ["At this track", (r) => stats.get(r).track.text], ["With this jockey", (r) => stats.get(r).jockey.text],
      ["First / second / third-up", (r) => stats.get(r).firstUp.text + " / " + stats.get(r).secondUp.text + " / " + stats.get(r).thirdUp.text], ["Days since last run", (r) => dash(stats.get(r).daysSince)],
      ["Last start", (r) => { const l = stats.get(r).last; return l ? `${posLabel(l)} · ${esc(track(l.track).name)} ${dash(l.distance)}m · ${fmtDate(l.date)}` : "First start"; }],
    ];
    function comp() {
      $("#comphead").innerHTML = "<tr><th>Metric</th>" + selected.map((r) => `<th><a href="${horseURL(r.horse, r)}">${esc(r.horse)}</a> <button data-x="${runs.indexOf(r)}" title="Remove">×</button></th>`).join("") + "</tr>";
      $("#compbody").innerHTML = rowsDef.map(([l, f]) => `<tr><td>${l}</td>${selected.map((r) => `<td>${f(r)}</td>`).join("")}</tr>`).join("");
      $$("#comphead [data-x]").forEach((b) => b.onclick = () => { selected = selected.filter((r) => r !== runs[Number(b.dataset.x)]); comp(); });
    }
    $("#add").onclick = () => { const r = runs[Number($("#horses").value)]; if (!selected.includes(r)) selected.push(r); comp(); };
    comp();
  };


  // ---------------------------------------------- 5b. Head to head: any two horses, picked by search
  async function headToHead() {
    document.title = "Head to Head | The Sporting Almanac";
    const pick = [qs("a"), qs("b")];
    $("#main").innerHTML = `<div class="crumb"><a href="form-guide.html">Form Guide</a> / Head to Head</div>
      <h1>Head to Head</h1><p class="sub">Pick two horses to compare their form side by side, and see every race they've met in.</p>
      <div class="h2hpick">${[0, 1].map((i) => `<div class="searchwrap"><label class="mini">${i ? "Second horse" : "First horse"}</label>
        <input class="field" id="hs${i}" type="search" placeholder="Search for a horse…" autocomplete="off" value="${esc(pick[i])}" style="width:100%"><div id="hg${i}" class="suggest hidden"></div></div>`).join('<span class="vs">vs</span>')}</div>
      <div id="h2hout"></div><p class="foot">The Sporting Almanac Form Guide</p>`;
    const go = () => { const u = new URLSearchParams(); if (pick[0]) u.set("a", pick[0]); if (pick[1]) u.set("b", pick[1]); history.replaceState(null, "", "?" + u); render(); };
    [0, 1].forEach((i) => horseSearch($("#hs" + i), $("#hg" + i), (h) => { pick[i] = h; $("#hs" + i).value = h; go(); }));
    if (!pick[0]) $("#hs0").focus();
    render();

    async function load(name) {
      const [rr, ent] = await Promise.all([get(`/api/runs?horse=${encodeURIComponent(name)}&limit=5000`), get(`/api/upcoming?horse=${encodeURIComponent(name)}`).catch(() => [])]);
      const gs = horseGroups(rr.runs || []), g = gs[0];
      const runs = g ? g.runs : [];
      return { name, runs, entries: ent.filter((e) => !isScr(e)), twins: gs.length, display: runs[0] ? runs[0].horse : (ent[0] ? ent[0].horse : name) };
    }
    async function render() {
      const out = $("#h2hout");
      if (!pick[0] || !pick[1]) { out.innerHTML = `<p class="note pad">${pick[0] || pick[1] ? "Now pick the second horse." : "Search for the first horse above."}</p>`; return; }
      loading(out);
      let H;
      try { H = await Promise.all(pick.map(load)); } catch (e) { return fail(out, e); }
      const tracks = [...new Set(H.flatMap((h) => h.runs.slice(0, 5).map((r) => String(r.track).toUpperCase())))];
      const avgs = tracks.length ? await get("/api/avgtimes?tracks=" + encodeURIComponent(tracks.join(","))).catch(() => ({})) : {};
      const S = H.map((h) => {
        const runs = h.runs, last = runs[0], tags = upTags(runs), wins = runs.filter((r) => pos(r) === 1);
        const bandOrder = ["G1", "G2", "G3", "LR", "High", "Mid", "Low", "Other"];
        const bestWin = wins.map(classBand).sort((a, b) => bandOrder.indexOf(a) - bandOrder.indexOf(b))[0];
        const figs = runs.slice(0, 5).map((r) => lengthsVsAvg(r, avgs)).filter((x) => x !== null);
        const byDist = (lo, hi) => record(runs.filter((r) => { const x = dist(r); return x && x >= lo && x <= hi; }));
        return { h, runs, last, c: record(runs), tags, bestWin, fig: figs.length ? figs.reduce((a, b) => a + b, 0) / figs.length : null, nFig: figs.length,
          d1: byDist(0, 1200), d2: byDist(1201, 1600), d3: byDist(1601, 2000), d4: byDist(2001, 9999),
          gd: record(runs.filter((r) => going(r) === "Good")), sf: record(runs.filter((r) => going(r) === "Soft")), hv: record(runs.filter((r) => going(r) === "Heavy")),
          fu: record(runs.filter((r) => tags.get(r) === 1)), su: record(runs.filter((r) => tags.get(r) === 2)) };
      });
      const recCell = (rec) => rec.n ? `${rec.text} <span class="mini">(${rec.win.toFixed(0)}% win)</span>` : "—";
      const better = (vals, hi = true) => { const v = vals.map((x) => (x === null || x === undefined || isNaN(x) ? null : x)); if (v.some((x) => x === null) || v[0] === v[1]) return [false, false];
        return hi ? [v[0] > v[1], v[1] > v[0]] : [v[0] < v[1], v[1] < v[0]]; };
      const rate = (rec) => rec.n >= 2 ? rec.place : null;       // compare records by place rate, once there are 2+ runs
      const rows = [
        ["", (x) => `<span class="h2hsilk">${silk(x.last || x.h.entries[0], true)}</span>`, null],
        ["Trainer", (x) => personLink("trainer", (x.h.entries[0] || x.last || {}).trainer), null],
        ["Age", (x) => x.last && x.last.horse_age ? esc(String(Number(x.last.horse_age) + Math.floor(days(x.last.date, todayISO()) / 365))) : "—", null],
        ["Last start", (x) => x.last ? `<a href="${raceURL(x.last)}">${posLabel(x.last)}${x.last.starters ? "/" + esc(x.last.starters) : ""} · ${esc(track(x.last.track, x.last).name)} ${dash(x.last.distance)}m</a><div class="mini">${fmtDate(x.last.date)} · ${esc(classLabel(x.last) || "")}</div>` : "First starter", null],
        ["Days since run", (x) => x.last ? days(x.last.date, todayISO()) : "—", null],
        ["Career", (x) => x.c.text, S.map((x) => x.c.w), true],
        ["Win %", (x) => x.c.n ? x.c.win.toFixed(1) + "%" : "—", S.map((x) => x.c.n ? x.c.win : null)],
        ["Place %", (x) => x.c.n ? x.c.place.toFixed(1) + "%" : "—", S.map((x) => x.c.n ? x.c.place : null)],
        ["Last 10", (x) => figure(x.runs, 10), null],
        ["Best class won", (x) => x.bestWin ? ({ G1: "Group 1", G2: "Group 2", G3: "Group 3", LR: "Listed", High: "BM78+ / Open", Mid: "BM64–77", Low: "BM63 & below / Maiden", Other: "Other" })[x.bestWin] : "No wins yet",
          S.map((x) => x.bestWin ? -["G1", "G2", "G3", "LR", "High", "Mid", "Low", "Other"].indexOf(x.bestWin) : null)],
        ["Speed figure (last 5)", (x) => x.fig === null ? '<span class="mini">No timed runs to compare</span>' : `<b>${x.fig > 0 ? "+" : x.fig < 0 ? "−" : ""}${Math.abs(x.fig).toFixed(1)}L</b> <span class="mini">vs average, ${x.nFig} run${x.nFig === 1 ? "" : "s"}</span>`, S.map((x) => x.fig)],
        ["Up to 1200m", (x) => recCell(x.d1), S.map((x) => rate(x.d1))], ["1201–1600m", (x) => recCell(x.d2), S.map((x) => rate(x.d2))],
        ["1601–2000m", (x) => recCell(x.d3), S.map((x) => rate(x.d3))], ["2001m+", (x) => recCell(x.d4), S.map((x) => rate(x.d4))],
        ["Good", (x) => recCell(x.gd), S.map((x) => rate(x.gd))], ["Soft", (x) => recCell(x.sf), S.map((x) => rate(x.sf))], ["Heavy", (x) => recCell(x.hv), S.map((x) => rate(x.hv))],
        ["First-up", (x) => recCell(x.fu), S.map((x) => rate(x.fu))], ["Second-up", (x) => recCell(x.su), S.map((x) => rate(x.su))],
        ["Next start", (x) => { const e = x.h.entries[0]; return e ? `<a href="${raceURL(e)}">${fmtDate(e.date)} · ${esc(track(e.track, e).name)} R${e.race}</a><div class="mini">${dash(e.distance)}m${e.barrier ? " · barrier " + esc(e.barrier) : ""}</div>` : "—"; }, null],
      ];
      // races they've met in
      const key = (r) => `${String(r.track).toUpperCase()}|${r.date}|${r.race}`;
      const other = new Map(S[1].runs.map((r) => [key(r), r]));
      const met = S[0].runs.filter((r) => other.has(key(r))).map((r) => [r, other.get(key(r))]);
      const ahead = [0, 0];
      met.forEach(([a, b]) => { const pa = pos(a), pb = pos(b); if (pa && pb) ahead[pa < pb ? 0 : 1]++; });
      const nm = S.map((x) => esc(x.h.display));
      out.innerHTML = `${S.some((x) => x.h.twins > 1) ? `<p class="note pad">${S.filter((x) => x.h.twins > 1).map((x) => `There's more than one horse called ${esc(x.h.display)}: this is the ${esc(track((x.last || {}).track || "", x.last || {}).aus ? "Australian" : "most recent")} one.`).join(" ")}</p>` : ""}
        <section class="panel"><div class="tablewrap"><table class="compare h2h"><thead><tr><th></th>${S.map((x, i) => `<th><a href="${horseURL(x.h.display, x.last)}">${nm[i]}</a></th>`).join("")}</tr></thead><tbody>
        ${rows.map(([label, f, vals, hi]) => { const b = vals ? better(vals, hi !== false) : [false, false];
          return `<tr><td class="name">${label}</td>${S.map((x, i) => `<td class="${b[i] ? "better" : ""}">${f(x)}</td>`).join("")}</tr>`; }).join("")}
        </tbody></table></div><p class="pad note" style="padding-top:8px">Green = the better of the two. Distance, going and first-up records are compared on place rate once a horse has 2+ runs there.</p></section>
        <section class="panel" style="margin-top:16px"><div class="panelhead">Head-to-head meetings</div>
        ${met.length ? `<p class="pad" style="padding-bottom:0"><b>${ahead[0] > ahead[1] ? nm[0] : ahead[1] > ahead[0] ? nm[1] : "Neither"}</b> ${ahead[0] === ahead[1] ? `— they're ${ahead[0]}–${ahead[1]}` : `finished ahead ${Math.max(...ahead)} of ${met.length} time${met.length === 1 ? "" : "s"}`}.</p>
          <div class="tablewrap"><table><thead><tr><th>Date</th><th>Track</th><th class="name">Race</th><th>Dist</th><th>Going</th><th>${nm[0]}</th><th>${nm[1]}</th></tr></thead><tbody>
          ${met.map(([a, b]) => `<tr><td>${fmtDate(a.date)}</td><td>${esc(track(a.track, a).name)}</td><td class="name"><a href="${raceURL(a)}">${esc(raceName(a.race_name)) || "Race " + a.race}</a></td><td>${dash(a.distance)}</td><td>${esc(goingLabel(a)) || "—"}</td>
            <td class="${pos(a) && pos(b) && pos(a) < pos(b) ? "better" : ""}"><b>${posLabel(a)}</b>${a.margin && pos(a) !== 1 ? ` <span class="mini">${esc(mgn(a.margin))}L</span>` : ""}</td>
            <td class="${pos(a) && pos(b) && pos(b) < pos(a) ? "better" : ""}"><b>${posLabel(b)}</b>${b.margin && pos(b) !== 1 ? ` <span class="mini">${esc(mgn(b.margin))}L</span>` : ""}</td></tr>`).join("")}</tbody></table></div>`
          : `<p class="pad note">These two haven't raced against each other.</p>`}</section>`;
    }
  }

  // blackbook page: "email me when my horses run" switch and a test button
  let alertsDrawn = false;
  async function alertsPanel() {
    if (alertsDrawn) return; alertsDrawn = true;
    const host = $("#count") && $("#count").closest("section"); if (!host) return;
    const box = document.createElement("div"); box.className = "alertbox";
    host.before(box);
    if (!loggedIn()) { box.innerHTML = `🔔 <b>Get an email when your horses are running.</b> <a href="#" id="alog">Log in or create an account</a> to turn on blackbook alerts.`;
      $("#alog").onclick = (e) => { e.preventDefault(); signIn("login"); }; return; }
    let a; try { a = await api("/api/alerts"); } catch (e) { box.remove(); return; }
    box.innerHTML = `<label class="switch"><input type="checkbox" id="alerton" ${a.email_alerts ? "checked" : ""}><span></span></label>
      <div><b>Email me when my horses are running</b><div class="mini">One email at about 9am Melbourne time (after scratchings) on days one of your horses is in a field, to ${esc(a.email)}.</div></div>
      <button id="atest" class="filter">Send me a test</button><span class="mini" id="amsg"></span>`;
    $("#alerton").onchange = async (e) => { try { const r = await api("/api/alerts", "POST", { email_alerts: e.target.checked }); e.target.checked = r.email_alerts;
      $("#amsg").textContent = r.email_alerts ? "Alerts on." : "Alerts off.";
      const mb = $("[data-alerts]"); if (mb) mb.textContent = "Email alerts: " + (r.email_alerts ? "On ✓" : "Off"); } catch (x) { e.target.checked = !e.target.checked; $("#amsg").textContent = x.message; } };
    $("#atest").onclick = async () => { const b = $("#atest"); b.disabled = true; $("#amsg").textContent = "Sending…";
      try { const r = await api("/api/alerts/test", "POST", {}); $("#amsg").textContent = `Sent to ${a.email}` + (r.horses ? ` (${r.horses} runner${r.horses === 1 ? "" : "s"} on ${fmtDate(r.date)}).` : " (none of your horses are in a field yet, so it shows the empty version)."); }
      catch (x) { $("#amsg").textContent = x.message; } b.disabled = false; };
  }


  // ---------------------------------------------- 7. Racebook (members): a print-ready form guide for a whole meeting
  // ---------------------------------------------- Silks of the day: every runner's silk, race by race, printable to PDF
  pages["silks"] = async function () {
    const t = qs("track"), d = qs("date"), out = $("#silkbook");
    $("#rbback").href = meetingURL(t, d);
    let card;
    try { card = await get(`/api/card?track=${encodeURIComponent(t)}&date=${d}`); } catch (e) { return fail(out, e); }
    // barriers as they'll jump after scratchings (drew 5 with two inside scratched -> 3); the page checks for new
    // scratchings every 3 minutes and redraws, so a printout always has the barriers as they stand
    adjustBarriers(card);
    const scrSig = (c) => (c.runs || []).filter(isScr).map((r) => r.race + "|" + r.horse_key).sort().join(",");
    window.__skSig = scrSig(card);
    if (d >= todayISO() && !window.__skWatch) {
      window.__skWatch = setInterval(async () => { if (document.hidden) return;
        try { const c = await get(`/api/card?track=${encodeURIComponent(t)}&date=${d}&m=${Math.floor(Date.now() / 18e4)}`);
          if (scrSig(c) !== window.__skSig) { const y = window.scrollY; await pages["silks"](); window.scrollTo(0, y); } } catch (e) { /* try again next time */ } }, 180000);
    }
    const tr = track(t, card.runs[0]), races = groupBy(card.runs, (r) => r.race);
    const nums = Object.keys(races).map(Number).sort((a, b) => a - b);
    if (!nums.length) { out.innerHTML = `<p class="pad">No races found for ${esc(tr.name)} on ${fmtDate(d, true)}.</p>`; return; }
    document.title = `${tr.name} silks ${fmtDate(d)} | The Sporting Almanac`;
    $("#rbtitle").textContent = `${tr.name} Silks`;
    $("#rbsub").textContent = [fmtDate(d, true), tr.state].filter(Boolean).join(" · ");
    const head = `<div class="rbhead"><span>THE <b>SPORTING</b> ALMANAC</span><span>${esc(tr.name)} · ${esc(fmtDate(d, true))} · Silks</span></div>`;
    out.innerHTML = nums.map((n, i) => {
      const runs = [...races[n]].sort((a, b) => isScr(a) - isScr(b) || (num(a.number) || num(a.barrier) || 99) - (num(b.number) || num(b.barrier) || 99)), r0 = runs[0];
      return `<section class="skrace">${i === 0 ? head : ""}
        <div class="rbracehead"><a class="rblink rbno" href="${raceURL({ track: t, date: d, race: n })}" title="Open this race in the form guide">R${n}</a><div><h2><a class="rblink" href="${raceURL({ track: t, date: d, race: n })}" title="Open this race in the form guide">${esc(raceName(r0.race_name) || "Race " + n)}</a></h2>
          <div class="mini">${[r0.start_time ? fmtTime(r0.start_time) : "", num(r0.distance) ? num(r0.distance) + "m" : "", runs.filter((r) => !isScr(r)).length + " runners"].filter(Boolean).join(" · ")}</div></div></div>
        <div class="skgrid">${runs.map((r) => `<div class="skcard${isScr(r) ? " scr" : ""}">
          <div class="skimg">${r.silk ? `<img src="${esc(r.silk)}" alt="">` : `<span class="silk none big"></span>`}</div>
          <div class="sknum">${esc(r.number || "")}</div>
          <div class="skname">${esc(r.horse)}${isScr(r) ? " <small>SCR</small>" : ""}</div>
          <div class="skmeta">${r.barrier && !isScr(r) ? `<b class="skbar">Barrier ${barTxt(r)}</b>${r.barrier_drawn && String(r.barrier_drawn) !== String(r.barrier) ? ` <span class="skdrawn">(drew ${esc(r.barrier_drawn)})</span>` : ""}` : ""}${r.jockey ? `<br>${esc(pname(r.jockey))}` : ""}${r.trainer ? `<br><span>${esc(pname(r.trainer))}</span>` : ""}</div></div>`).join("")}</div></section>`;
    }).join("");
    const pageEach = $("#skpage"); pageEach.onchange = () => out.classList.toggle("skpaged", pageEach.checked);
    // wait for every silk to load before printing, so none are missing from the PDF
    const imgs = $$("img", out); let left = imgs.length;
    const ready = () => { $("#rbprint").disabled = false; $("#rbprint").textContent = "🖨 Print / Save as PDF"; };
    if (!left) ready(); else { $("#rbprint").textContent = `Loading silks… (${left})`;
      imgs.forEach((im) => { const done = () => { left--; if (left <= 0) ready(); else $("#rbprint").textContent = `Loading silks… (${left})`; };
        if (im.complete) done(); else { im.onload = done; im.onerror = () => { im.replaceWith(Object.assign(document.createElement("span"), { className: "silk none big" })); done(); }; } }); }
    setTimeout(ready, 15000);
    $("#rbprint").onclick = () => window.print();
  };

  pages["racebook"] = async function () {
    const t = qs("track"), d = qs("date"), only = Number(qs("race")) || 0, out = $("#racebook");
    // how many of each runner's last starts to show (3 to 15; remembered on this device)
    // 5, 10 or 20 last starts, or the whole career (0); remembered on this device
    let pick = qs("runs"); try { pick = pick || localStorage.getItem("fg_rb_runs") || "5"; } catch (e) { pick = pick || "5"; }
    pick = ["5", "10", "20", "career"].includes(pick) ? pick : "5";
    const NR = pick === "career" ? 9999 : Number(pick);
    // track rating filter for the runs shown: dry (firm/good 1-4), wet (soft 5 to heavy 10), soft, heavy, synthetic
    let GO = qs("going"); try { GO = GO || localStorage.getItem("fg_rb_going") || "all"; } catch (e) { GO = GO || "all"; }
    if (GO === "dry") GO = "dry5";
    GO = ["all", "dry5", "dry5syn", "wet", "soft", "heavy", "syn"].includes(GO) ? GO : "all";
    // (a run or trial with no track rating recorded is left out once a filter is on)
    const goOk = (h) => { if (GO === "all") return true; const v = tcOfRun(h); if (v === "syn") return GO === "syn" || GO === "dry5syn"; if (typeof v !== "number") return false;
      return GO === "dry5" || GO === "dry5syn" ? v <= 5 : GO === "wet" ? v >= 5 : GO === "soft" ? v >= 5 && v <= 7 : GO === "heavy" ? v >= 8 : false; };
    // distance: within 10% or 20% of today's trip (a 2400m race: 1920m to 2880m at 20%); tracks: this one, metro, or non-metro (no picnics)
    let DI = qs("dist"); try { DI = DI || localStorage.getItem("fg_rb_dist") || "all"; } catch (e) { DI = DI || "all"; }
    DI = ["all", "10", "20"].includes(DI) ? DI : "all";
    let TK = qs("tracks"); try { TK = TK || localStorage.getItem("fg_rb_tracks") || "all"; } catch (e) { TK = TK || "all"; }
    TK = ["all", "here", "metro", "nonmetro"].includes(TK) ? TK : "all";
    const runOk = (h, r) => { if (!goOk(h)) return false;
      if (DI !== "all") { const d = num(h.distance), D = num(r.distance), f = Number(DI) / 100; if (!d || !D || d < D * (1 - f) || d > D * (1 + f)) return false; }
      if (TK !== "all") { const ht = track(h.track, h), rt = track(r.track, r);
        if (TK === "here" && nameKey(ht.name) !== nameKey(rt.name)) return false;
        if (TK === "metro" && ht.type !== "Metro") return false;
        if (TK === "nonmetro" && (!ht.aus || ht.type === "Metro" || ht.type === "Picnic")) return false; }
      return true; };
    const FILTERED = GO !== "all" || DI !== "all" || TK !== "all";
    // today's racebook keeps itself up to date: redrawn whenever a race is run anywhere (Form Out can change) or at this
    // meeting. With 20 runs or the whole career that's a lot to look up, so then only for this meeting's own races.
    if (t && d && d >= todayISO()) liveWatch(t, d, () => pages["racebook"](), NR <= 10);
    if (!$("#rbruns")) {
      $(".rbactions").insertAdjacentHTML("afterbegin", `<label class="mini rbruns">Runs per horse <select id="rbruns">${[["5", "Last 5"], ["10", "Last 10"], ["20", "Last 20"], ["career", "Whole career"]]
        .map(([v, l]) => `<option value="${v}" ${v === pick ? "selected" : ""}>${l}</option>`).join("")}</select></label> `);
      // trials and jump-outs in the form, or race starts only (remembered on this device)
      let tp = qs("trials"); try { tp = tp || localStorage.getItem("fg_rb_trials") || "yes"; } catch (e) { tp = tp || "yes"; }
      $("#rbruns").closest("label").insertAdjacentHTML("afterend", `<label class="mini rbruns">Trials / jump-outs <select id="rbtri"><option value="yes" ${tp !== "no" ? "selected" : ""}>Include</option><option value="no" ${tp === "no" ? "selected" : ""}>Leave out</option></select></label> `);
      // the Winners Out and meeting-times pop-ups written out under each run, so they're in the printout / saved PDF
      let pp = qs("pops"); try { pp = pp || localStorage.getItem("fg_rb_pops") || "no"; } catch (e) { pp = pp || "no"; }
      $("#rbtri").closest("label").insertAdjacentHTML("afterend", `<label class="mini rbruns" title="Only show runs on this kind of track: handy when the going changes on the day">Track rating <select id="rbgo">${[["all", "Any"], ["dry5", "Firm, Good, Soft 5"], ["dry5syn", "Firm, Good, Soft 5 + Synthetic"], ["wet", "Wet: Soft 5 to Heavy 10"], ["soft", "Soft (5-7)"], ["heavy", "Heavy (8-10)"], ["syn", "Synthetic only"]]
        .map(([v, l]) => `<option value="${v}" ${v === GO ? "selected" : ""}>${l}</option>`).join("")}</select></label> `);
      $("#rbgo").onchange = (ev) => { const v = ev.target.value; try { localStorage.setItem("fg_rb_going", v); } catch (e) {}
        const u = new URL(location.href); u.searchParams.set("going", v); history.replaceState(null, "", u); $("#racebook").innerHTML = '<p class="note pad">Loading the racebook…</p>'; pages["racebook"](); };
      $("#rbgo").closest("label").insertAdjacentHTML("afterend", `<label class="mini rbruns" title="Only runs near today's distance: 20% of a 2400m race is 1920m to 2880m">Distance <select id="rbdi">${[["all", "Any"], ["10", "Within 10%"], ["20", "Within 20%"]]
        .map(([v, l]) => `<option value="${v}" ${v === DI ? "selected" : ""}>${l}</option>`).join("")}</select></label> <label class="mini rbruns" title="Only runs at this track, at metro tracks, or at non-metro tracks (picnics left out)">Tracks <select id="rbtk">${[["all", "Any"], ["here", "This track only"], ["metro", "Metro only"], ["nonmetro", "Non-metro (no picnics)"]]
        .map(([v, l]) => `<option value="${v}" ${v === TK ? "selected" : ""}>${l}</option>`).join("")}</select></label> `);
      for (const [id, key, param] of [["#rbdi", "fg_rb_dist", "dist"], ["#rbtk", "fg_rb_tracks", "tracks"]])
        $(id).onchange = (ev) => { const v = ev.target.value; try { localStorage.setItem(key, v); } catch (e) {}
          const u = new URL(location.href); u.searchParams.set(param, v); history.replaceState(null, "", u); $("#racebook").innerHTML = '<p class="note pad">Loading the racebook…</p>'; pages["racebook"](); };
      $("#rbtk").closest("label").insertAdjacentHTML("afterend", `<label class="mini rbruns" title="Write the Winners Out and meeting-times details under each run, so they print">Pop-up details <select id="rbpops"><option value="no" ${pp !== "yes" ? "selected" : ""}>Screen only</option><option value="yes" ${pp === "yes" ? "selected" : ""}>Show &amp; print</option></select></label> `);
      $("#rbpops").onchange = (ev) => { const v = ev.target.value; try { localStorage.setItem("fg_rb_pops", v); } catch (e) {}
        const u = new URL(location.href); u.searchParams.set("pops", v); history.replaceState(null, "", u); $("#racebook").innerHTML = '<p class="note pad">Loading the racebook…</p>'; pages["racebook"](); };
      $("#rbtri").onchange = (ev) => { const v = ev.target.value; try { localStorage.setItem("fg_rb_trials", v); } catch (e) {}
        const u = new URL(location.href); u.searchParams.set("trials", v); history.replaceState(null, "", u); $("#racebook").innerHTML = '<p class="note pad">Loading the racebook…</p>'; pages["racebook"](); };
      $("#rbruns").onchange = (ev) => { const v = ev.target.value; try { localStorage.setItem("fg_rb_runs", v); } catch (e) {}
        const u = new URL(location.href); u.searchParams.set("runs", v); history.replaceState(null, "", u); $("#racebook").innerHTML = '<p class="note pad">Loading the racebook…</p>'; pages["racebook"](); };
    }
    // today's racebook keeps itself up to date: redrawn whenever a race is run anywhere (Form Out can change) or at this meeting

    $("#rbback").href = meetingURL(t, d);
    if (!loggedIn()) {
      out.innerHTML = `<div class="panel pad" style="max-width:560px"><h2>Racebooks are for members</h2>
        <p>Create a free account (or log in) to print a full racebook for any meeting: form, records, last starts, speed maps and where winners settle, race by race.</p>
        <p><button class="primary" id="rbsign">Create a free account</button> <button id="rblog">Log in</button></p></div>`;
      $("#rbsign").onclick = () => signIn("signup"); $("#rblog").onclick = () => signIn("login");
      return;
    }
    let card;
    try { card = fixHistory(await get(`/api/card?track=${encodeURIComponent(t)}&date=${d}`)); } catch (e) { return fail(out, e); }
    const tr = track(t, card.runs[0]), races = groupBy(card.runs, (r) => r.race);
    const nums = Object.keys(races).map(Number).sort((a, b) => a - b).filter((n) => !only || n === only);
    if (!nums.length) { out.innerHTML = `<p class="pad">No races found for ${esc(tr.name)} on ${fmtDate(d, true)}.</p>`; return; }
    document.title = `${tr.name} racebook ${fmtDate(d)} | The Sporting Almanac`;
    $("#rbtitle").textContent = `${tr.name} Racebook`;
    $("#rbsub").textContent = [fmtDate(d, true), tr.state, tr.type, goingLabel(card.runs[0] || {})].filter((x) => x && x !== "—").join(" · ");
    const settled = await get(`/api/settled?tracks=${encodeURIComponent(sameTrackCodes(t, card.runs[0]).join(","))}&dists=${[...new Set(card.runs.map((r) => num(r.distance)).filter(Boolean))].join(",")}`).catch(() => ({}));
    // average times for every track in the runners' last 5 starts (asked for 60 tracks at a time)
    const trs = [...new Set(card.runs.flatMap((r) => (card.history[r.horse_key] || []).filter((h) => runOk(h, r)).slice(0, NR).map((h) => String(h.track).toUpperCase())))];
    const avgs = Object.assign({}, ...(await Promise.all(Array.from({ length: Math.ceil(trs.length / 60) }, (_, i) =>
      get("/api/avgtimes?tracks=" + encodeURIComponent(trs.slice(i * 60, i * 60 + 60).join(","))).catch(() => ({}))))));
    // who won each of the runners' last 5 starts (or ran 2nd behind them), and the stewards' comment on them
    const wanted = card.runs.flatMap((r) => (card.history[r.horse_key] || []).filter((h) => runOk(h, r)).slice(0, NR).map((h) => [h.track, h.date, h.race, r.horse_key]));
    let EX = {};
    // a lookup that failed (busy server, slow first call) is tried again, so nothing is missing on the first look
    const again = async (f, n = 3) => { for (let i = 0; i < n; i++) { try { const v = await f(); if (v && !v.error) return v; } catch (e) {} await new Promise((r) => setTimeout(r, 600 * (i + 1))); } return {}; };
    // (asked 700 runs at a time: the server takes up to 800 in one go)
    for (let i = 0; i < wanted.length; i += 700) {
      Object.assign(EX, await again(async () => { const x = await fetch(API + "/api/run-extras", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ runs: wanted.slice(i, i + 700) }) });
        if (!x.ok) throw new Error(x.status); return x.json(); }));
    }
    const exOf = (h) => EX[`${String(h.track).toUpperCase()}|${h.date}|${h.race}`] || {};
    // the race page's flags too: ⏱ quick last start (or trial / jump-out), and the stewards' health flags (🩸 ❤️ 🦵 …)
    const live = card.runs.filter((r) => !isScr(r));
    await Promise.all([loadFast(d, live).catch(() => {}), loadVet(d, live).catch(() => {})]);
    // trainer and jockey records for each runner (the same figures as the Jockeys & Trainers page)
    const JT = {};
    try { const j = await get(`/api/jt-stats?track=${encodeURIComponent(t)}&date=${d}&v=3`); for (const x of j.runners || []) JT[x.race + "|" + x.number] = x; } catch (e) {}
    const t3 = (o) => o && o.r ? `<b>${o.w}/${o.r}</b> ${Math.round(o.w / o.r * 100)}% <span class="mini">pl ${Math.round(o.p / o.r * 100)}%</span>` : "–";
    const jtLine = (r) => { const x = JT[r.race + "|" + r.number]; if (!x) return "";
      return `<div class="rbjt"><span><span class="mini">Trainer L50</span> ${t3(x.t50)}</span><span><span class="mini">Trainer @ track</span> ${t3(x.tTrk)}</span>
        <span><span class="mini">Jockey L50</span> ${t3(x.j50)}</span><span><span class="mini">Jockey @ track</span> ${t3(x.jTrk)}</span>
        <span><span class="mini">J/T</span> ${t3(x.jt12)}</span><span><span class="mini">J/T @ track</span> ${t3(x.jtTrk)}</span>${x.jh && x.jh.r ? `<span><span class="mini">Jockey on this horse</span> ${t3(x.jh)}</span>` : ""}</div>`; };
    // how good a class is, roughly on the benchmark scale (Australia), to see a horse dropping or rising in grade
    const LVL = (h) => { const k = classKey(h); let m;
      if (!k) return null;
      if ((m = k.match(/^BM(\d+)/))) return +m[1];
      if ((m = k.match(/^C(\d)$/))) return countryOf(h) === "AUS" ? [0, 50, 55, 60, 66, 72, 78][+m[1]] : null;
      if ((m = k.match(/^R(\d+)-(\d+)/))) return +m[2];
      return { MDN: 45, RST: 58, LR: 100, G3: 105, G2: 110, G1: 115 }[k] ?? null; };
    const prizeN = (v) => num(String(v || "").replace(/[$,]/g, "")) || 0;
    // the horse's record and average SP in each class it has run in, today's class first
    const classChart = (r, prior) => { const today = classKey(r), by = {};
      for (const h of prior) { const k = classKey(h); if (!k) continue; (by[k] ||= []).push(h); }
      // up to 8 classes: today's, then those nearest today's level (so a BM56 isn't pushed out by a BM70), shown strongest first
      const lv = (k) => LVL(by[k][0]) ?? 0, tl = LVL(r) ?? 0;
      const near = Object.keys(by).filter((k) => k !== today).sort((a, b) => Math.abs(lv(a) - tl) - Math.abs(lv(b) - tl) || by[b].length - by[a].length).slice(0, by[today] ? 7 : 8);
      const ks = [...(by[today] ? [today] : []), ...near.sort((a, b) => lv(b) - lv(a))];
      const tipOf = (l) => esc(l.map((h) => `${fmtDate(h.date)} ${track(h.track, h).name} ${num(h.distance) || ""}m: ${posLabel(h) || "–"}${h.starters ? "/" + h.starters : ""}${num(h.starting_odds) ? " $" + num(h.starting_odds) : ""}`).join("\n"));
      if (!ks.length) return "";
      const sp = (l) => { const v = l.map((h) => num(h.starting_odds)).filter((x) => x > 1); return v.length ? "$" + (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) : "—"; };
      return `<table class="rbclass"><tr><th>Class</th><th>Record</th><th>Avg SP</th></tr>${today && !by[today] ? `<tr class="today"><td>${esc(classLabel(r))} (today)</td><td>–</td><td>—</td></tr>` : ""}${ks.map((k) =>
        `<tr class="${k === today ? "today" : ""}" title="${tipOf(by[k])}"><td>${esc(classLabel(by[k][0]))}${k === today ? " (today)" : ""}</td><td>${record(by[k]).text}</td><td>${sp(by[k])}</td></tr>`).join("")}</table>`; };
    // barrier trials and jump-outs, shown in the form in date order among the race starts
    let TRI = {};
    if ($("#rbtri") && $("#rbtri").value !== "no") try { TRI = await (await fetch(API + "/api/trials-many", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ keys: [...new Set(card.runs.map((r) => r.horse_key))], before: d }) })).json(); } catch (e) {}
    // winners out of each trial / jump-out heat shown (raced since / won since, before this meeting)
    let TWO = {};
    { const hs = [...new Map(Object.values(TRI).flat().map((t) => [`${String(t.track).toUpperCase()}|${t.date}|${t.race}`, [t.track, t.date, String(t.race)]])).values()];
      for (let i = 0; i < hs.length; i += 300)
        Object.assign(TWO, await again(async () => { const x = await fetch(API + "/api/trial-heat-wo", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ heats: hs.slice(i, i + 300), before: d >= todayISO() ? shiftDate(todayISO(), 1) : d }) }); if (!x.ok) throw new Error(x.status); return x.json(); }, 2)); }
    const triWo = (t, r) => { const x = TWO[`${String(t.track).toUpperCase()}|${t.date}|${t.race}`]; if (!x || !r) return "<td></td>";
      // the horse itself isn't counted: not among the winners, nor among those that have raced since
      const self = nameKey(r.horse || ""), w = (x.winners || []).filter((y) => nameKey(y.horse) !== self);
      const selfRan = (card.history[r.horse_key] || []).some((h) => h.date > t.date && pos(h));
      const ran = Math.max(0, x.ran - (selfRan ? 1 : 0));
      return `<td title="${esc(w.length ? "Won since: " + w.map((y) => `${y.horse} (${fmtDate(y.date)})`).join(", ") : "No winners out of this heat yet")} · ${ran} of the other ${Math.max(0, x.field - 1)} have raced since"><span class="${w.length ? "rbwo" : "mini"}">${w.length}wo/${ran}</span></td>`; };
    // today's conditions in a form line: same track, distance within 50m, same going, same rider -> bold
    const SAMEB = (yes, html) => yes ? `<b class="rbsame">${html}</b>` : html;
    const sameTrk = (h, r) => nameKey(track(h.track, h).name) === nameKey(track(r.track, r).name);
    const sameDist = (h, r) => num(h.distance) && num(r.distance) && Math.abs(num(h.distance) - num(r.distance)) <= 50;
    const sameGo = (h, r) => going(h) && going(h) === going(r);
    const sameRider = (h, r) => h.jockey && r.jockey && personName(String(h.jockey)) === personName(String(r.jockey));
    const whoTip = (o) => o ? ` data-hf="${esc(o.horse)}"` : "";
    const trialRow = (t, r) => { const jo = /jump/i.test(t.race_name || ""), p = parseInt(t.position, 10), other = p === 1 ? t.second : t.first;
      const tu = `trials.html?date=${t.date}&track=${encodeURIComponent(t.track)}#heat${t.race}`, tl = (h) => `<a class="rblink" href="${tu}" title="Open that ${jo ? "jump-out" : "trial"}">${h}</a>`;
      const pn = (o) => `<span class="pgname" data-hf="${esc(o.horse)}" title="Hover or tap for ${esc(o.horse)}'s form">${esc(o.horse)}</span>`;
      const who = p === 1 ? (t.second ? `2nd ${pn(t.second)}` : "") : [t.first ? `1st ${pn(t.first)}` : "", p !== 2 && t.second ? `2nd ${pn(t.second)}` : ""].filter(Boolean).join(" · ");
      return `<tr class="rbtrial"><td class="${["", "p1", "p2", "p3"][p] || ""}">${tl(`<b>T ${esc(posLabel(t) || t.position || "")}</b>${t.starters ? "/" + esc(t.starters) : ""}`)}${triFast(t)}</td><td>${tl(SAMEB(r && sameTrk(t, r), esc(track(t.track, t).name)))}</td><td>${tl(fmtDate(t.date))}</td><td>${SAMEB(r && sameDist(t, r), dash(t.distance) + "m")}</td>
        <td>${goCode(t)}</td><td><i>${jo ? "Jump-out" : "Trial"}</i></td><td></td>${triWo(t, r)}<td>${t.barrier && t.barrier !== "0" ? "b" + esc(t.barrier) : ""}</td><td></td><td>${SAMEB(r && sameRider(t, r), pLink("jockey", t.jockey, true))}</td><td class="rb84">${pirTxt(t)}</td><td></td>
        <td class="rbwho">${who}</td><td class="tchover" data-tc="${esc(JSON.stringify([t.track, t.date, num(t.distance), String(t.race)]))}" title="Hover or tap: every heat's time that morning">${p !== 1 && t.first && t.first.time ? timeCell({ ...t, finish_time: t.first.time }) : timeCell(t)}</td><td>${p === 1 ? (t.second && t.second.margin ? esc(mgn(t.second.margin)) + "L" : "") : t.margin ? esc(mgn(t.margin)) + "L" : ""}</td><td title="Lengths faster (+) or slower (−) than the average trial-winning time there">${t.L != null ? figTxt(t.L) : ""}</td></tr>`; };
    const woKeys = [...new Set(wanted.map((x) => `${String(x[0]).toUpperCase()}|${x[1]}|${x[2]}`))];
    const WO = {};
    const woPart = (i) => again(() => get(`/api/last-start-winners?races=${encodeURIComponent(JSON.stringify(woKeys.slice(i * 40, i * 40 + 40).map((k) => { const [a, b, c] = k.split("|"); return [a, b, Number(c)]; })))}&before=${d >= todayISO() ? shiftDate(todayISO(), 1) : d}&v=${LIVE.ver}`));
    for (let i = 0; i < Math.ceil(woKeys.length / 40); i += 4)
      Object.assign(WO, ...(await Promise.all([i, i + 1, i + 2, i + 3].filter((x) => x < Math.ceil(woKeys.length / 40)).map(woPart))));
    MT_REG.length = 0;
    // a race's prize money, short: $50K, $1.2M
    const prizeK = (v) => { const n = num(String(v || "").replace(/[$,]/g, "")); return !n ? "" : n >= 1e6 ? "$" + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : "$" + Math.round(n / 1000) + "K"; };
    // the pop-ups written out (when "Pop-up details: Show & print" is picked): who has won out of the race, and every
    // winning time at that meeting over the same distance
    const popLine = (h, self) => {
      if (!$("#rbpops") || $("#rbpops").value !== "yes") return "";
      const x = WO[`${String(h.track).toUpperCase()}|${h.date}|${h.race}`]; if (!x) return "";
      const wins = (x.winners || []).filter((w) => nameKey(w.horse) !== nameKey(self || ""));
      const wTxt = wins.length ? wins.map((w) => `<b>${esc(w.horse)}</b> (${esc(posLabel({ position: w.position }) || w.position)} here) won ${esc(track(w.track).name)} ${w.first_win ? esc(fmtDate(w.first_win)) : ""}${w.cls ? " " + esc(w.cls) : ""}${w.distance ? " " + parseInt(w.distance, 10) + "m" : ""}${w.sp ? " $" + esc(String(w.sp).replace(/^\$/, "")) : ""}${w.wins > 1 ? ` (+${w.wins - 1} more)` : ""}`).join(" · ")
        : "no winners out yet";
      const mt = (x.meeting || []).filter((m) => m.time);
      const fast = mt.reduce((a, m) => (timeSecs(m.time) || 1e9) < (timeSecs(a && a.time) || 1e9) ? m : a, null);
      const mTxt = mt.length > 1 ? `<br><span class="mini">Winning times there over ${parseInt((x.race || {}).distance, 10) || ""}m:</span> ` + mt.map((m) =>
        `${Number(m.race) === Number(h.race) ? "<b>" : ""}R${m.race} ${esc(m.cls || "")} ${esc(runTime(m.time))}${fast && m === fast ? " (fastest)" : ""}${Number(m.race) === Number(h.race) ? " ← its race</b>" : ""}`).join(" · ") : "";
      return `<tr class="rbpopx"><td></td><td colspan="16"><span class="mini">Winners out (${wins.length} from ${x.starters || "?"}):</span> ${wTxt}${mTxt}</td></tr>`;
    };
    // the same Winners Out card as on the form pages, on hover or tap (screen only)
    const woBefore = d >= todayISO() ? shiftDate(todayISO(), 1) : d;
    for (const k of woKeys) LSW_CACHE[woBefore + "|" + k] = WO[k] || null;
    const woTd = (h, self) => { const k = `${String(h.track).toUpperCase()}|${h.date}|${h.race}`, inner = woOf(h, self);
      return inner ? `<td class="lswhover" data-k="${esc(k)}" data-before="${woBefore}" data-self="${esc(nameKey(self || ""))}" data-label="Form out of this race"
        data-pos="${esc(posLabel(h) || h.position || "")}" data-where="${esc(fmtDate(h.date) + " " + track(h.track, h).name)}" data-trk="${esc(track(h.track, h).name)}">${inner}</td>` : "<td></td>"; };
    const woOf = (h, self) => { const x = WO[`${String(h.track).toUpperCase()}|${h.date}|${h.race}`]; if (!x) return "";
      const n = (x.winners || []).filter((w) => nameKey(w.horse || "") !== nameKey(self)).length;
      const ran = (x.field || []).filter((f) => f.next && nameKey(f.horse || "") !== nameKey(self)).length;
      return `<span class="${n ? "rbwo" : "mini"}" title="${n} winner${n === 1 ? "" : "s"} from ${ran} that have raced since">${n}wo/${ran}</span>`; };
    // where it settled, the same way as on the site: position at the 1200m in races of 1400m+, otherwise at the 800m
    const settledAt = (h) => { const at = (v) => { const n = parseInt(v, 10); return n > 0 ? n : null; };
      const st = num(h.distance) >= 1400 && at(h.pos_1200) ? at(h.pos_1200) : at(h.pos_800), n = parseInt(h.starters, 10);
      if (!st || !n) return "";
      return st === 1 ? "Leader" : n < 2 ? "" : (st - 1) / (n - 1) <= 0.25 ? "On Pace" : (st - 1) / (n - 1) <= 0.55 ? "Midfield" : (st - 1) / (n - 1) <= 0.8 ? "Off Pace" : "Backmarker"; };
    const figTxt = (L) => { if (L === null) return ""; const k = Math.min(1, Math.abs(L) / 8), a = (0.12 + 0.38 * k).toFixed(2);
      return `<span class="fpill ${L > 0 ? "fplus" : L < 0 ? "fminus" : ""}" style="background:${L > 0 ? `rgba(22,163,74,${a})` : L < 0 ? `rgba(220,38,38,${a})` : "#eef0f3"}">${L > 0 ? "+" : L < 0 ? "−" : ""}${Math.abs(L).toFixed(1)}L</span>`; };
    const rec = (x) => x && x.n ? x.text : "—";
    // a record with its win and place strike rates; 30% or more is shaded green (win and place judged separately)
    const recT = (x) => { if (!x || !x.n) return "—"; const w = Math.round(x.win), p = Math.round(x.place);
      return `${x.text} <span class="rbpct"><span class="${w >= 30 ? "rbgood" : ""}">W${w}%</span> <span class="${p >= 30 ? "rbgood" : ""}">P${p}%</span></span>`; };
    const stamp = new Date().toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });
    const head = `<div class="rbhead"><span>THE <b>SPORTING</b> ALMANAC</span><span>${esc(tr.name)} · ${esc(fmtDate(d, true))} · updated ${esc(stamp)}</span></div>`;
    const key = `<section class="rbrace rbkey">${head}<h2>How to read this racebook</h2>
      <h3>The field table</h3>
      <table class="rbkeyt"><tbody>
        <tr><th>No.</th><td>Saddlecloth number</td><th>Form</th><td>Last 10 finishes, most recent on the right (0 = 10th or worse, x = a spell of 84+ days, - = didn't finish)</td></tr>
        <tr><th>Career</th><td>Starts: wins-seconds-thirds (e.g. 12: 3-2-1)</td><th>Bar / Wt</th><td>Barrier and weight (kg) today</td></tr>
        <tr><th>Days</th><td>Days since its last start ("1st" = first starter)</td><th>My price</th><td>Blank, for your own rated price</td></tr>
        <tr><th>1st in Aus</th><td>Its first start in Australia (raced only overseas, or imported)</td><th>EM</th><td>Emergency</td></tr>
      </tbody></table>
      <h3>Each runner's ${NR >= 9999 ? "whole career" : "last " + NR + " starts"}, column by column</h3>
      <table class="rbkeyt rbkeycols"><thead><tr><th>Column</th><th>Example</th><th>What it means</th></tr></thead><tbody>
        ${[["Finish", "3/12", "Finishing position / number of starters"], ["Track", "Flemington", "Where it ran"], ["Date", "14 Nov", "Date of the race"],
           ["Distance", "1200m", "Race distance"], ["Going", "G4", "Track rating, short: F firm, G good, S soft, H heavy, Syn synthetic (hover for the full rating)"], ["Class", "BM70", "Class or grade of the race"],
           ["⏱", "Moon Dart ⏱", "Ran 3+ lengths quicker than the average winning time there at its last start (⏱T: in a trial or jump-out since). On screen, hover it for the details"],
           ["🩸 ❤️ 🦵", "", "Health flags from the stewards' reports: bled, heart irregularity, lame, breathing, must trial, heat stress, lost a plate"],
           ["Prize", "$50K", "Total prize money of the race: a $50K maiden is usually a stronger race than a $16K one"],
           ["Form out", "2wo/4", "Winners out of that race / how many of the others have raced since (before this meeting). The same for a trial or jump-out heat"],
           ["Barrier", "b5", "Barrier it jumped from"], ["Weight", "58kg", "Weight it carried"], ["Jockey", "J Kah", "Jockey that day (first initial)"],
           ["PIR", "12-10", "Positions in running: at the 800m and the 400m (1600m+: the 1200m first, e.g. 12-1-1). Hover for where it settled"], ["SP", "$4.60", "Starting price"],
           ["T", "T 2nd/8", "A barrier trial or jump-out (shaded rows), in date order among the race starts: its place, the heat's winner, winning time and margin"],
           ["Placegetters", "1st Fast Lad 57 · 2nd Bay Boy", "The other placegetters: a winner shows the 2nd and 3rd, a 2nd the winner and 3rd, a 3rd the winner and 2nd, otherwise the first two"],
           ["Time", "1:09.85", "Winning time of the race (on screen, hover or tap it for every winning time at that meeting)"], ["Margin", "1.5L", "Lengths behind the winner (or the winning margin if it won)"],
           ["Speed", "+1.2L", "Lengths faster (+) or slower (−) than the average winner of that class at that track, distance and going"],
           ["🗒", "", "Stewards' comment on the horse in that race, when there was one"]]
           .map((x) => `<tr><td><b>${x[0]}</b></td><td class="mini">${esc(x[1])}</td><td>${x[2]}</td></tr>`).join("")}
      </tbody></table>
      <h3>The stats line</h3>
      <p class="mini">Records are starts: wins-seconds-thirds. Track, Dist (distance), Trk/Dist (this track and distance), Good / Soft / Heavy (on that going), 1st up / 2nd up / 3rd up (fresh from a spell), 3rd up+ (third run back or later in a preparation). Trainer / Jockey L50: wins from their last 50 runners, win strike rate and place rate (pl, top 3); @ track: the last 12 months at this track; J/T: this jockey and trainer together. Bold class or prize money in the form: a stronger class, or a richer race, than today's. The class chart: the horse's record and average starting price in each class it has run in. Speed in the top box is the average of the Speed column over the last 5 starts.</p>
      <h3>Top of each race</h3>
      <p class="mini"><b>Where winners settle</b>: how often winners at this track and distance were Leading, On Pace, Midfield, Off Pace or Backmarker in the running. <b>Speed map</b>: where each runner is expected to settle, from its recent running positions.</p></section>`;
    out.innerHTML = key + nums.map((n) => {
      const runs = races[n], r0 = runs[0], live = runs.filter((r) => !isScr(r));
      const place = initialPlacement(live, card.history, true), pace = suggestPace(place);
      const cols = [0, 1, 2, 3].map((c) => live.filter((r) => (place[r.horse_key] || { c: 2 }).c === c).sort((a, b) => (place[a.horse_key].o || 0) - (place[b.horse_key].o || 0)));
      const st = settled[num(r0.distance)];
      const best = st ? Math.max(...SETTLE.map((k) => st[k])) : 0;
      const settleLine = st && st.races >= 5 ? `<div class="rbsettle">${SETTLE.map((k) => `<div class="${st[k] === best ? "top" : ""}"><span>${k}</span><b>${Math.round(100 * st[k] / st.races)}%</b></div>`).join("")}<em>${st.races} races</em></div>` : " not enough races here yet";
      const sorted = [...runs].sort((a, b) => isScr(a) - isScr(b) || (num(a.number) || 99) - (num(b.number) || 99));
      return `<section class="rbrace">${head}
        <div class="rbracehead"><div class="rbno">R${n}</div><div><h2>${esc(raceName(r0.race_name) || "Race " + n)}</h2>
          <p>${[r0.start_time && fmtTime(r0.start_time), r0.distance && r0.distance + "m", raceClassText(r0), num(r0.prize_money) ? money(r0.prize_money) : "", goingLabel(r0), r0.rail && "Rail " + r0.rail].filter((x) => x && x !== "—").map(esc).join(" · ")}</p></div></div>
        <div class="rbinfo"><div><b>Where winners settle at ${esc(tr.name)} ${dash(r0.distance)}m</b>${settleLine}</div>
          <div class="rbmap"><b>Speed map</b> <span class="mini">expected ${esc(pace.toLowerCase())} pace</span>${cols.map((list, c) => list.length ? `<div class="rbmaprow"><span class="rbcol c${c}">${COLS[c]}</span>${list.map((r) => `<span class="rbchip c${c}"><b>${esc(r.number || "?")}</b> ${esc(r.horse)}</span>`).join("")}</div>` : "").join("")}</div></div>
        <table class="rbfield"><thead><tr><th>No.</th><th>Form</th><th class="name">Horse</th><th>Career</th><th class="name">Trainer</th><th class="name">Jockey</th><th>Bar</th><th>Wt</th><th>Days</th><th class="sortth" title="Starting price at its last start (opening price first where we have the market). Click to sort, shortest first">Last SP</th><th class="aeith" title="Average Earnings Index: prize money won in the last 12 months ÷ starts in the last 12 months. Horses running well in better races are higher. Click to sort">AEI</th><th class="rbprice">My price</th></tr></thead><tbody>
          ${sorted.map((r) => { const p = card.history[r.horse_key] || [], x = horseStats(p, r);
            return isScr(r) ? `<tr class="scr"><td>${esc(r.number || "")}</td><td></td><td class="name"><s>${esc(r.horse)}</s></td><td colspan="9" class="mini">scratched</td></tr>`
              : `<tr><td><b>${esc(r.number || "")}</b></td><td class="rbform">${x.last10 || "—"}</td><td class="name"><b><a class="rblink" href="${horseURL(r.horse, r)}" title="Open ${esc(r.horse)}'s full form">${esc(r.horse)}</a></b>${Number(r.emergency) === 1 ? " (EM)" : ""}${firstInAus(r, p) ? ' <span class="rbaus">1st in Aus</span>' : ""}</td><td>${x.career.text}</td>
                 <td class="name">${pLink("trainer", r.trainer) || "—"}${firstForTrainer(r, p)}</td><td class="name">${pLink("jockey", r.jockey, true) || "—"}</td><td>${barTxt(r)}</td><td>${wt(r)}</td>${daysTd(x.daysSince)}${lastSpCell(p)}${aeiTd(p, r)}<td class="rbprice"></td></tr>`; }).join("")}</tbody></table>
        ${live.some((r) => r.gear) ? `<p class="rbgear"><b>Gear changes:</b> ${live.filter((r) => r.gear).map((r) => `No. ${esc(r.number || "")} <b>${esc(r.horse)}</b>: ${gearHi(r.gear)}`).join(" · ")}</p>` : ""}
        ${sorted.map((r) => {
          const prior = card.history[r.horse_key] || [], s = horseStats(prior, r), scr = isScr(r);
          if (scr) return `<div class="rbrunner scr"><span class="rbnum">${esc(r.number || "")}</span> <s>${esc(r.horse)}</s> <span class="mini">scratched</span></div>`;
          const gd = (g) => rec(record(prior.filter((h) => going(h) === g)));
          // the trials between (and since) the starts shown; all of them when the whole career is shown
          const shown = prior.filter((h) => runOk(h, r)).slice(0, NR), from = shown.length >= NR && shown.length ? shown[shown.length - 1].date : "0000";
          const tr = (TRI[r.horse_key] || []).filter((t) => t.date >= from && runOk(t, r));      // trials and jump-outs follow the track rating too
          const rows = [...shown.map((h) => ({ h })), ...tr.map((t) => ({ t }))].sort((a, b) => String((b.h || b.t).date).localeCompare(String((a.h || a.t).date)));
          // a line across the form between preparations: 60+ days off; a double line for a long spell (more than 180 days)
          let above = null;
          const brk = (h) => { const d0 = above; above = h.date; if (!d0 || FILTERED) return ""; const g = days(h.date, d0);
            return g >= 60 ? `<tr class="rbbreak${g > 180 ? " long" : ""}"><td colspan="17"><span>${g} days${g > 180 ? " · long spell" : " · spell"}</span></td></tr>` : ""; };
          const shownRaces = rows.filter((x) => x.h).map((x) => x.h);
          const last3 = rows.map(({ h, t }) => { if (t) return trialRow(t, r); const e = exOf(h), other = pos(h) === 1 ? e.second : e.first, cm = (e.stewards || {})[r.horse_key];
            // the other placegetters: a winner shows the 2nd and 3rd, a 2nd the winner and 3rd, a 3rd the winner and 2nd, else the first two
            const P = pos(h), pg = (k, lab, wtOn) => e[k] ? `${lab} <span class="pgname" data-hf="${esc(e[k].horse)}" title="Hover or tap for ${esc(e[k].horse)}'s form">${esc(e[k].horse)}</span>${wtOn && e[k].weight ? " " + esc(e[k].weight) : ""}` : "";
            const who = (P === 1 ? [pg("second", "2nd"), pg("third", "3rd")] : P === 2 ? [pg("first", "1st", 1), pg("third", "3rd")] : P === 3 ? [pg("first", "1st", 1), pg("second", "2nd")] : [pg("first", "1st", 1), pg("second", "2nd")]).filter(Boolean).join(" · ");
            const older = prior[prior.indexOf(h) + 1];
            return brk(h) + `<tr><td class="${["", "p1", "p2", "p3"][pos(h)] || ""}"><b>${posLabel(h)}</b>${h.starters ? "/" + esc(h.starters) : ""}</td><td><a class="rblink" href="${raceURL(h)}" title="Open that race">${SAMEB(sameTrk(h, r), esc(track(h.track, h).name))}</a></td><td><a class="rblink" href="${raceURL(h)}" title="Open that race">${fmtDate(h.date)}</a></td><td>${SAMEB(sameDist(h, r), dash(h.distance) + "m")}</td>
            <td>${SAMEB(sameGo(h, r), goCode(h))}</td><td class="${LVL(h) != null && LVL(r) != null && LVL(h) > LVL(r) + 1 ? "rbup" : ""}" title="${LVL(h) != null && LVL(r) != null && LVL(h) > LVL(r) + 1 ? "A stronger class than today's" : ""}">${esc(classLabel(h) || "")}</td><td class="rbprize ${prizeN(h.race_prize) && prizeN(r.prize_money) && prizeN(h.race_prize) > prizeN(r.prize_money) * 1.3 ? "rbup" : ""}">${prizeK(h.race_prize)}</td>${woTd(h, r.horse)}<td>${h.barrier ? "b" + esc(h.barrier) : ""}</td><td>${h.weight ? esc(h.weight) + "kg" : ""}</td><td>${SAMEB(sameRider(h, r), pLink("jockey", h.jockey, true))}</td><td class="rb84" title="${esc(settledAt(h))}">${pirTxt(h)}</td><td>${dash(h.starting_odds)}</td>
            <td class="rbwho">${who}</td><td class="mtpick rbmt" data-reg="${MT_REG.push([h.track, h.date, num(h.distance), Number(h.race), posLabel(h) || ""]) - 1}" title="Hover or tap: every winning time at that meeting">${((tc) => e.fast ? `<span class="goldtime" title="Fastest of the ${e.fast} races over ${num(h.distance)}m at this meeting">${tc}</span>` : tc)(timeCell(pos(h) !== 1 && e.first && e.first.time ? { ...h, finish_time: e.first.time } : h))}</td><td>${marginTxt(pos(h) === 1 && e.second ? { ...h, win_margin: e.second.margin } : h)}</td><td title="Lengths faster (+) or slower (−) than the average winner of this class here">${figTxt(lengthsVsAvg(h, avgs))}</td></tr>`
              + (cm ? `<tr class="rbstew"><td></td><td colspan="16">🗒 ${esc(cm)}</td></tr>` : "") + popLine(h, r.horse)
              + (older && shownRaces.includes(older) && !FILTERED ? stableRow(h, older, 17) : ""); }).join("");
          const f5 = prior.slice(0, 5).map((h) => lengthsVsAvg(h, avgs)).filter((x) => x !== null), fig = f5.length ? Math.round(f5.reduce((a, b) => a + b, 0) / f5.length * 10) / 10 : null;
          return `<div class="rbrunner"><div class="rbtop"><span class="rbnum">${esc(r.number || "")}</span>${silk(r)}
              <div class="rbname"><b><a class="rblink" href="${horseURL(r.horse, r)}" title="Open ${esc(r.horse)}'s page">${esc(r.horse)}</a></b>${fastIcon(r)}${Number(r.emergency) === 1 ? ' <span class="pill">EM</span>' : ""}${((c) => c ? `<span class="vetchips rbvet">${c}</span>` : "")(vetChips(r, prior))}<div class="mini">Barrier ${barTxt(r)} · ${wt(r)}kg · ${pLink("jockey", r.jockey, true) || "—"} · Trainer: ${pLink("trainer", r.trainer) || "—"}${firstForTrainer(r, prior)}</div>${firstAusNote(firstInAus(r, prior))}</div>
              <div class="rbcareer"><div><span class="mini">Career</span> <b>${s.career.text}</b></div><div><span class="mini">Last 10</span> <b>${s.last10 || "—"}</b></div>${fig === null ? "" : `<div><span class="mini">Speed (${f5.length} run${f5.length === 1 ? "" : "s"})</span> <b>${figTxt(fig)}</b></div>`}</div></div>
            <div class="rbstats">Track ${recT(s.track)} · Dist ${recT(s.dist)} · Trk/Dist ${recT(s.trackDist)} · ${["Good", "Soft", "Heavy"].map((g) => g === going(r) ? `<span class="rbtoday">${g} (today) ${recT(record(prior.filter((h) => going(h) === g)))}</span>` : `${g} ${gd(g)}`).join(" · ")}${going(r) === "Synthetic" ? ` · <span class="rbtoday">Synthetic (today) ${recT(record(prior.filter((h) => going(h) === "Synthetic")))}</span>` : ""} · ${[[1, "1st up", s.firstUp], [2, "2nd up", s.secondUp], [3, "3rd up", s.thirdUp], [4, "3rd up+", s.thirdUpPlus]].map(([k, lab, x]) => ((u) => u === k || (k === 4 && u > 3) ? `<span class="rbtoday">${lab} (today) ${recT(x)}</span>` : `${lab} ${rec(x)}`)(upNumber(prior, r))).join(" · ")} · ${s.daysSince === null ? "First starter" : s.daysSince + " days since run"}${((w) => w ? ` · ${days(w.date, d)} days since win` : prior.length ? " · no wins yet" : "")(prior.find((h) => pos(h) === 1))}${r.gear ? ` · <b>Gear:</b> ${gearHi(r.gear)}` : ""}</div>
            <div class="rbextra">${jtLine(r)}${classChart(r, prior)}</div>
            ${last3 ? `<table class="rblast">${last3}</table>` : `<p class="mini" style="margin:2px 0 0">No race starts or trials yet.</p>`}</div>`;
        }).join("")}
        <p class="rbfoot">thesportingalmanac.com · Printed for ${esc(store.get(EMAIL))} · Speed = lengths faster (+) or slower (−) than the average winner of that class at that track, distance and going. Form is each horse's record before this meeting. Check final scratchings and fields before betting.</p></section>`;
    }).join("");
    // load every silk now (not when scrolled to), so they're all in the PDF
    const imgs = $$("#racebook img"); imgs.forEach((i) => { i.loading = "eager"; });
    $("#rbprint").disabled = false;
    $("#rbprint").onclick = async () => {
      $("#rbprint").textContent = "Getting silks ready…";
      await Promise.race([Promise.all(imgs.map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))), new Promise((r) => setTimeout(r, 4000))]);
      $("#rbprint").textContent = "🖨 Print / Save as PDF";
      window.print();
    };
  };

  // ---------------------------------------------- 6. Blackbook
  // ============================================================ My Bets: a bet tracker (kept in this browser), settled from our results
  const BETS = "tsa-bets";
  const loadBets = () => { try { return JSON.parse(localStorage.getItem(BETS) || "[]"); } catch (e) { return []; } };
  const saveBets = (b) => { try { localStorage.setItem(BETS, JSON.stringify(b)); } catch (e) {} };
  const $m = (v) => (v < 0 ? "−$" : "$") + Math.abs(v).toFixed(2);
  // what a bet returned: Win pays the win odds; Place pays the place odds (or a quarter of the win odds); E/W is half each
  function betReturn(b) {
    const r = b.result; if (!r) return null;
    if (r.scr) return b.stake;
    const wo = num(b.odds) || num(r.sp) || 0, po = num(b.podds) || (wo > 1 ? 1 + (wo - 1) / 4 : 0), placed = r.pos >= 1 && r.pos <= (r.starters && r.starters <= 7 ? 2 : 3);
    if (b.type === "Win") return r.pos === 1 ? b.stake * wo : 0;
    if (b.type === "Place") return placed ? b.stake * po : 0;
    return (r.pos === 1 ? b.stake / 2 * wo : 0) + (placed ? b.stake / 2 * po : 0);
  }
  async function settleBets(bets) {
    const open = bets.filter((b) => !b.result && b.date <= todayISO()), byRace = {};
    open.forEach((b) => (byRace[`${b.track}|${b.date}|${b.race}`] ||= []).push(b));
    let changed = false;
    await Promise.all(Object.entries(byRace).map(async ([k, list]) => { const [t, d, n] = k.split("|");
      try { const c = await get(`/api/card?track=${encodeURIComponent(t)}&date=${d}&race=${n}`); if (c.upcoming) return;
        const starters = c.runs.filter((r) => !isScr(r)).length;
        for (const b of list) { const r = c.runs.find((x) => x.horse_key === b.horse_key); if (!r) continue;
          if (isScr(r)) { b.result = { scr: true }; changed = true; continue; }
          const p = pos(r); if (!p && !r.position) continue;
          b.result = { pos: p || 0, sp: num(r.starting_odds) || null, starters }; changed = true; }
      } catch (e) {} }));
    if (changed) saveBets(bets);
    return changed;
  }
  pages["bets"] = async function () {
    let bets = loadBets();
    const P = { track: qs("track") || "", date: qs("date") || todayISO(), race: qs("race") || "" };
    $("#betform").innerHTML = `<div class="betgrid">
      <label>Date<input type="date" id="bdate" value="${esc(P.date)}"></label>
      <label>Track<input id="btrack" list="btracks" placeholder="e.g. Flemington" value="${esc(P.track ? track(P.track).name : "")}"><datalist id="btracks">${Object.entries(TRACKS).filter(([, x]) => AU.has(x[1])).map(([c, x]) => `<option value="${esc(x[0])}">`).join("")}</datalist></label>
      <label>Race<select id="brace">${Array.from({ length: 12 }, (_, i) => `<option${String(i + 1) === String(P.race) ? " selected" : ""}>${i + 1}</option>`).join("")}</select></label>
      <label class="wide">Horse<select id="bhorse"><option value="">Pick the track and race…</option></select></label>
      <label>Bet<select id="btype"><option>Win</option><option>Place</option><option value="EW">Each way</option></select></label>
      <label>Stake $<input id="bstake" type="number" min="0" step="0.5" value="10"></label>
      <label>Odds taken<input id="bodds" type="number" min="1" step="0.01" placeholder="blank = SP"></label>
      <label>Place odds<input id="bpodds" type="number" min="1" step="0.01" placeholder="blank = ¼ win"></label>
      <label class="wide">Note<input id="bnote" placeholder="optional"></label>
      <button class="btn" id="badd">Add bet</button></div><div id="bmsg" class="mini"></div>`;
    const codeOf = () => { const v = $("#btrack").value.trim(); if (!v) return ""; if (TRACKS[v.toUpperCase()]) return v.toUpperCase(); return byName(v, false) || ""; };
    let field = [];
    const loadField = async () => { const t = codeOf(), d = $("#bdate").value, n = $("#brace").value; field = [];
      if (!t || !d) { $("#bhorse").innerHTML = `<option value="">Pick the track and race…</option>`; return; }
      $("#bhorse").innerHTML = `<option value="">Loading…</option>`;
      try { const c = await get(`/api/card?track=${encodeURIComponent(t)}&date=${d}&race=${n}`); field = (c.runs || []).filter((r) => !isScr(r)).sort((a, b) => (num(a.number) || 99) - (num(b.number) || 99)); } catch (e) {}
      $("#bhorse").innerHTML = field.length ? field.map((r, i) => `<option value="${i}">${esc(r.number ? r.number + ". " : "")}${esc(r.horse)}</option>`).join("") : `<option value="">No field found for that race</option>`; };
    ["#bdate", "#btrack", "#brace"].forEach((x) => $(x).onchange = loadField);
    loadField();
    $("#badd").onclick = () => { const r = field[$("#bhorse").value]; if (!r) { $("#bmsg").textContent = "Pick a horse first."; return; }
      const stake = num($("#bstake").value); if (!(stake > 0)) { $("#bmsg").textContent = "Enter a stake."; return; }
      bets.unshift({ id: Date.now().toString(36), date: r.date || $("#bdate").value, track: r.track, race: r.race, horse: r.horse, horse_key: r.horse_key, type: $("#btype").value, stake,
        odds: num($("#bodds").value) || null, podds: num($("#bpodds").value) || null, note: $("#bnote").value.trim(), result: null });
      saveBets(bets); $("#bmsg").textContent = `Added ${r.horse}.`; draw(); settleBets(bets).then((c) => c && draw()); };
    const band = (o) => !o ? "SP" : o < 3 ? "Under $3" : o < 6 ? "$3–$6" : o < 11 ? "$6–$11" : o < 21 ? "$11–$21" : "$21+";
    function group(title, keyOf) { const g = {};
      for (const b of bets) { const ret = betReturn(b); if (ret === null || (b.result && b.result.scr)) continue; const k = keyOf(b), o = (g[k] ||= { n: 0, w: 0, st: 0, ret: 0 });
        o.n++; o.st += b.stake; o.ret += ret; if (ret > b.stake) o.w++; }
      const ks = Object.keys(g).sort((a, b) => g[b].st - g[a].st); if (!ks.length) return "";
      return `<section class="panel"><div class="panelhead">${title}</div><div class="tablewrap"><table><thead><tr><th class="name">${title.replace(/^By /, "")}</th><th>Bets</th><th>Winners</th><th>Strike</th><th>Staked</th><th>Profit</th><th>ROI</th></tr></thead><tbody>${
        ks.map((k) => { const o = g[k], pf = o.ret - o.st; return `<tr><td class="name">${esc(k)}</td><td>${o.n}</td><td>${o.w}</td><td>${pc(o.w, o.n)}%</td><td>${$m(o.st)}</td><td class="${pf >= 0 ? "pos" : "neg"}">${$m(pf)}</td><td class="${pf >= 0 ? "pos" : "neg"}">${o.st ? Math.round(pf / o.st * 100) : 0}%</td></tr>`; }).join("")}</tbody></table></div></section>`; }
    function draw() {
      const done = bets.filter((b) => b.result && !b.result.scr), st = done.reduce((a, b) => a + b.stake, 0), ret = done.reduce((a, b) => a + betReturn(b), 0), pf = ret - st;
      const won = done.filter((b) => betReturn(b) > b.stake).length;
      $("#betsum").innerHTML = `<div class="metric"><small>Bets settled</small><strong>${done.length}</strong></div><div class="metric"><small>Strike rate</small><strong>${pc(won, done.length)}%</strong></div>
        <div class="metric"><small>Staked</small><strong>${$m(st)}</strong></div><div class="metric"><small>Profit</small><strong class="${pf >= 0 ? "pos" : "neg"}">${$m(pf)}</strong></div>
        <div class="metric"><small>ROI</small><strong class="${pf >= 0 ? "pos" : "neg"}">${st ? (pf / st * 100).toFixed(1) : "0"}%</strong></div>`;
      $("#betrows").innerHTML = bets.length ? bets.map((b) => { const r = b.result, R = betReturn(b);
        const out = !r ? `<span class="mini">${b.date > todayISO() ? "to run" : "waiting for result"}</span>` : r.scr ? "Scratched (refund)" : `${r.pos ? posLabel({ position: String(r.pos) }) : "—"}${r.sp ? ` <span class="mini">SP $${r.sp.toFixed(2)}</span>` : ""}`;
        return `<tr><td>${fmtDate(b.date)}</td><td class="name"><a href="${raceURL(b)}">${esc(track(b.track).name)} R${b.race}</a></td><td class="name"><a href="${horseURL(b.horse)}">${esc(b.horse)}</a>${b.note ? `<div class="mini">${esc(b.note)}</div>` : ""}</td>
          <td>${b.type === "EW" ? "E/W" : b.type}</td><td>${$m(b.stake)}</td><td>${b.odds ? "$" + b.odds.toFixed(2) : "SP"}</td><td>${out}</td>
          <td class="${R === null ? "" : R - b.stake >= 0 ? "pos" : "neg"}">${R === null ? "—" : $m(R - b.stake)}</td>
          <td><select data-set="${b.id}" title="Settle it yourself"><option value="">auto</option><option value="1">Won</option><option value="2">Placed</option><option value="0">Lost</option><option value="s">Scratched</option></select> <button class="mini" data-del="${b.id}" title="Delete">✕</button></td></tr>`; }).join("")
        : `<tr><td colspan="9" class="mini">No bets yet. Add one above, or use "📒 Log a bet" on any race.</td></tr>`;
      $("#betgroups").innerHTML = group("By track", (b) => track(b.track).name) + group("By bet type", (b) => b.type === "EW" ? "Each way" : b.type) + group("By price", (b) => band(b.odds || (b.result && b.result.sp)))
        + group("By month", (b) => new Date(b.date + "T00:00:00").toLocaleDateString("en-AU", { month: "long", year: "numeric" }));
      $$("[data-del]").forEach((x) => x.onclick = () => { if (!confirmDel(x)) return; bets = bets.filter((b) => b.id !== x.dataset.del); saveBets(bets); draw(); });
      $$("[data-set]").forEach((x) => x.onchange = () => { const b = bets.find((y) => y.id === x.dataset.set); if (!b) return; const v = x.value;
        b.result = v === "" ? null : v === "s" ? { scr: true } : { pos: v === "1" ? 1 : v === "2" ? 2 : 0, sp: b.result && b.result.sp, manual: true }; saveBets(bets); draw(); if (v === "") settleBets(bets).then((c) => c && draw()); });
    }
    // a second click to delete, instead of a pop-up
    const confirmDel = (x) => { if (x.dataset.sure) return true; x.dataset.sure = 1; x.textContent = "Delete?"; setTimeout(() => { delete x.dataset.sure; x.textContent = "✕"; }, 3000); return false; };
    $("#betcsv").onclick = (ev) => { ev.preventDefault(); const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csv = [["Date", "Track", "Race", "Horse", "Bet", "Stake", "Odds", "Place odds", "Finished", "SP", "Return", "Profit", "Note"],
        ...bets.map((b) => { const R = betReturn(b); return [b.date, track(b.track).name, b.race, b.horse, b.type, b.stake, b.odds || "SP", b.podds || "", b.result ? (b.result.scr ? "Scr" : b.result.pos) : "", b.result && b.result.sp || "", R ?? "", R === null ? "" : (R - b.stake).toFixed(2), b.note]; })]
        .map((x) => x.map(q).join(",")).join("\r\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" })); a.download = `my-bets-${todayISO()}.csv`; document.body.appendChild(a); a.click(); a.remove(); };
    draw();
    if (await settleBets(bets)) draw();
  };

  pages["quirky"] = async function (ctry) {
    const box = $("#quirky");
    // Australia, Hong Kong or Japan (JRA meetings only)
    const CTRY = [["au", "Australia", "Australian"], ["hk", "Hong Kong", "Hong Kong"], ["jp", "Japan (JRA)", "JRA"]];
    if (!ctry) { ctry = "au"; try { ctry = localStorage.getItem("fg_qctry") || "au"; } catch (e) {} }
    if (!CTRY.some((c) => c[0] === ctry)) ctry = "au";
    try { localStorage.setItem("fg_qctry", ctry); } catch (e) {}
    const ADJ = CTRY.find((c) => c[0] === ctry)[2], other = ctry !== "au";
    const cBar = `<div class="pad qctry"><span class="seg">${CTRY.map(([v, t]) => `<button class="filter ${v === ctry ? "active" : ""}" data-qc="${v}">${t}</button>`).join("")}</span></div>`;
    const wireC = () => box.querySelectorAll(".qctry button").forEach((b) => b.onclick = () => pages["quirky"](b.dataset.qc));
    box.innerHTML = cBar + `<p class="note pad">Adding up three years of racing… (the first look of the day takes a little while)</p>`; wireC();
    let d; try { d = await get("/api/quirky" + (other ? "?c=" + ctry : "")); } catch (e) { box.innerHTML = cBar + `<p class="note pad">${other ? "Not built yet - these come with the next overnight run." : "Still working these out. Try again in a minute."}</p>`; wireC(); return; }
    if (!d || !d.stats) { box.innerHTML = cBar + `<p class="note pad">${esc((d && d.error) || "Not ready yet.")}</p>`; wireC(); return; }
    // every stat three ways: all meetings, metro + provincial + country, or picnic only
    const full = d, SCN = [["all", "All meetings"], ["metro", "Metro"], ["main", "Provincial & country"], ["picnic", "Picnic"]];
    let cur = "all"; try { cur = localStorage.getItem("fg_qscope") || "all"; } catch (e) {}
    const draw = (sc) => {
    cur = sc !== "all" && full.scopes && full.scopes[sc] ? sc : "all"; try { localStorage.setItem("fg_qscope", cur); } catch (e) {}
    const d = cur === "all" ? full : { ...full, ...full.scopes[cur] };
    const scBar = full.scopes ? `<div class="pad qscope"><span class="seg">${SCN.map(([v, t]) => `<button class="filter ${v === cur ? "active" : ""}" data-sc="${v}">${t}</button>`).join("")}</span>
      ${cur === "picnic" ? `<span class="mini"> Picnic meetings only (much smaller samples, so treat the percentages with care)</span>` : ""}</div>` : "";
    const base = d.stats.find((x) => x.id === "all"), bw = base && base.n ? base.w / base.n : 0;
    const pc = (a, b) => b ? (100 * a / b).toFixed(1) + "%" : "—";
    const card = (x) => { if (other && x.id !== "all" && !x.n) return ""; const wr = x.n ? x.w / x.n : 0, lift = bw ? wr / bw : 0;
      return `<div class="qcard ${x.id === "all" ? "base" : lift >= 1.4 ? "up" : lift <= 0.8 ? "down" : ""}"><div class="qtitle">${esc(x.title)}</div><div class="mini">${esc(x.about)}</div>
        <div class="qbig">${pc(x.w, x.n)}<small> win next start</small></div>
        <div class="qrow"><span>Placed <b>${pc(x.p, x.n)}</b></span><span>Avg SP <b>${x.sp ? "$" + x.sp.toFixed(1) : "—"}</b></span><span title="Level stakes, $1 on each at SP next start">ROI <b class="${x.roi > 0 ? "l6up" : x.roi < 0 ? "l6down" : ""}">${x.roi === null ? "—" : (x.roi > 0 ? "+" : "") + x.roi + "%"}</b></span></div>
        <div class="mini">${x.n.toLocaleString()} horses${x.id !== "all" && bw ? ` · ${lift.toFixed(1)}× the usual strike rate` : ""}</div></div>`; };
    const dayBase = (d.day || []).find((x) => x.id === "all"), dbw = dayBase && dayBase.n ? dayBase.w / dayBase.n : 0;
    const dcard = (x) => { if (other && x.id !== "all" && !x.n) return ""; const wr = x.n ? x.w / x.n : 0, lift = dbw ? wr / dbw : 0, few = x.n < 50;
      return `<div class="qcard ${x.id === "all" ? "base" : few ? "" : lift >= 1.4 ? "up" : lift <= 0.8 ? "down" : ""}"><div class="qtitle">${esc(x.title)}</div><div class="mini">${esc(x.about)}</div>
        <div class="qbig">${pc(x.w, x.n)}<small> win on the day</small></div>
        <div class="qrow"><span>Placed <b>${pc(x.p, x.n)}</b></span><span>Avg SP <b>${x.sp ? "$" + x.sp.toFixed(1) : "—"}</b></span><span title="Level stakes, $1 on each at SP">ROI <b class="${x.roi > 0 ? "l6up" : x.roi < 0 ? "l6down" : ""}">${x.roi === null ? "—" : (x.roi > 0 ? "+" : "") + x.roi + "%"}</b></span></div>
        <div class="mini">${x.n.toLocaleString()} runs${x.id !== "all" && dbw && x.n ? ` · ${lift.toFixed(1)}× the usual strike rate` : ""}${few && x.id !== "all" ? " · small sample" : ""}</div></div>`; };
    const S = d.same || {}, tbl = (title, about, rows, head, f) => `<section class="panel qpanel"><div class="panelhead">${title}</div>${about ? `<p class="qabout">${about}</p>` : ""}<div class="tablewrap"><table class="rtable qtable"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(f).join("") || `<tr><td>—</td></tr>`}</tbody></table></div></section>`;
    box.innerHTML = cBar + scBar + `<section class="panel"><div class="panelhead">How they go next start</div><p class="mini pad" style="padding-bottom:0">Every ${ADJ} race since ${esc(fmtDate(d.from))}. Each card: horses that did something at one start, and how they went at their very next start. Green = clearly better than the usual runner, red = worse.</p>
        <div class="qgrid pad">${d.stats.map(card).join("")}</div></section>
      <section class="panel"><div class="panelhead">On the day</div><div class="qgrid pad">
        <div class="qcard"><div class="qtitle">Favourites</div><div class="qbig">${pc(S.fw, S.fn)}<small> win</small></div><div class="mini">${(S.fn || 0).toLocaleString()} favourites</div></div>
        <div class="qcard"><div class="qtitle">$1.50 or shorter favourites</div><div class="qbig">${pc(S.sw, S.sn)}<small> win</small></div><div class="mini">${(S.sn || 0).toLocaleString()} odds-on shots · one in ${S.sn && S.sn > S.sw ? (S.sn / Math.max(1, S.sn - S.sw)).toFixed(1) : "—"} gets beaten</div></div>
        <div class="qcard"><div class="qtitle">Backing up within 7 days</div><div class="qbig">${pc(S.bw, S.bn)}<small> win</small></div><div class="mini">vs ${pc(S.ow, S.on_)} for everyone else · ${(S.bn || 0).toLocaleString()} runs</div></div>
        ${((m) => m ? `<div class="qcard up"><div class="qtitle">Won their maiden, then won again next start</div><div class="qbig">${pc(m.w, m.n)}<small> win the very next start</small></div><div class="mini">${m.w.toLocaleString()} of ${m.n.toLocaleString()} horses that broke their maiden won again next time out (placed ${pc(m.p, m.n)})</div></div>` : "")(d.stats.find((x) => x.id === "maiden"))}
        <div class="qcard"><div class="qtitle">Debutants</div><div class="qbig">${pc(S.dw, S.dn)}<small> win first time out</small></div><div class="mini">${(S.dn || 0).toLocaleString()} debuts</div></div></div></section>
      ${d.day ? (() => { const groups = []; d.day.forEach((x) => { const g = x.group || ""; let G = groups.find((y) => y.g === g); if (!G) groups.push(G = { g, l: [] }); G.l.push(x); });
        const base = d.day.find((x) => x.id === "all");
        return groups.map((G, i) => `<section class="panel"><div class="panelhead">${G.g ? esc(G.g) + ": how they go on the day" : "Angles: how they go on the day"}</div>${i === 0
          ? `<p class="mini pad" style="padding-bottom:0">Did the horse win <i>that</i> race? ${ADJ} races since ${esc(fmtDate(d.from))}. Gear changes from the published gear lists, so blinkers and gelding counts start when those lists do. Firmers and drifters from the opening price in the weekly price files.</p>` : ""}
        <div class="qgrid pad">${(G.g && base ? [base, ...G.l] : G.l).map(dcard).join("")}</div></section>`).join(""); })() : ""}
      ${(d.settle || []).length ? (() => { const B = [["b1", "Barriers 1-5"], ["b5", "6-9"], ["b10", "10-14"], ["b15", "15 and wider"]], TT = [["all", "All tracks"], ["dry", "Firm & Good"], ["wet", "Soft & Heavy"], ["syn", "Synthetic"]];
        const at = (bb, tt) => d.settle.find((x) => x.bb === bb && x.tt === tt);
        const cell = (x) => !x || !x.n ? "<td>—</td>" : `<td title="${x.n} runs"><b>${x.avg}</b> <span class="mini">avg spot</span><br><span class="mini">led ${pc(x.l, x.n)} · handy (1st-3rd) ${pc(x.on, x.n)} · back (8th+) ${pc(x.bk, x.n)} · won ${pc(x.w, x.n)}</span></td>`;
        return `<section class="panel"><div class="panelhead">Where they settle, by barrier</div><p class="mini pad" style="padding-bottom:0">Position at the 800m (the 1200m in races of 1400m and up), ${ADJ} races since ${esc(fmtDate(d.from))}.</p>
          <div class="tablewrap"><table class="rtable qtable"><thead><tr><th class="name">Barrier</th>${TT.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>${
            B.map(([bb, l]) => `<tr><td class="name"><b>${l}</b></td>${TT.map(([tt]) => cell(at(bb, tt))).join("")}</tr>`).join("")}</tbody></table></div></section>`; })() : ""}
      ${(() => { const B = d.boards || {}, roiTd = (x) => `<td class="${x.roi > 0 ? "l6up" : x.roi < 0 ? "l6down" : ""}">${x.roi === null ? "—" : (x.roi > 0 ? "+" : "") + x.roi + "%"}</td>`;
        const one = (list, title, about, head) => (list || []).length ? tbl(title, about, list, [head, "Runs", "Wins", "Win %", "Placed %", "ROI"],
          (x) => `<tr><td class="name">${esc(pname(x.who))}</td><td>${x.n}</td><td>${x.w}</td><td><b>${pc(x.w, x.n)}</b></td><td>${pc(x.p, x.n)}</td>${roiTd(x)}</tr>`) : "";
        return one(B.barTrainers, "Trainers with bar plates on", "Bar, egg bar or half bar plates on (from the gear changes), 10+ runs, best strike rate first. Last 3 years.", "Trainer")
          + ((B.multi || []).length ? `<section class="panel"><div class="panelhead">Stables with more than one runner: favoured v least favoured</div>
              <p class="mini pad" style="padding-bottom:0">Races where the trainer had two or more runners. "First home" = finished in front of its stablemates (won the race or not); "won the race" = actually won. Busiest stables first. ${ADJ} races, last 3 years.</p>
              <div class="tablewrap"><table class="rtable qtable"><thead><tr><th class="name">Trainer</th><th>Races</th><th title="Finished in front of its stablemates, won or not">Favoured: first home</th><th>won the race</th><th>placed</th><th>ROI</th><th title="Finished in front of its stablemates, won or not">Least favoured: first home</th><th>won the race</th><th>placed</th><th>ROI</th></tr></thead><tbody>${
              B.multi.map((x) => `<tr><td class="name">${esc(pname(x.who))}</td><td>${x.fn}</td><td><b>${pc(x.fh || 0, x.fn)}</b></td><td>${pc(x.fw, x.fn)}</td><td>${pc(x.fp, x.fn)}</td>${roiTd({ roi: x.froi })}<td><b>${pc(x.lh || 0, x.ln)}</b></td><td>${pc(x.lw, x.ln)}</td><td>${pc(x.lp, x.ln)}</td>${roiTd({ roi: x.lroi })}</tr>`).join("")
              }</tbody></table></div></section>` : "")
          + `<div class="qtwo">${one(B.lastJockeys, "Jockeys: winners on their last ride of the day", "Each jockey's final ride on the card, most winners first. ${ADJ} meetings, last 3 years.", "Jockey")}${one(B.lastTrainers, "Trainers: winners with their last runner of the day", "Each stable's final runner on the card, most winners first. ${ADJ} meetings, last 3 years.", "Trainer")}</div>`; })()}
      ${(d.blinkSires || []).length ? tbl("Best sires with blinkers on first time", "Their progeny with blinkers on for the first time, 15+ runs, best strike rate first. Last 3 years.", d.blinkSires, ["Sire", "Runs", "Wins", "Win %", "Placed %", "ROI"],
          (x) => `<tr><td class="name">${esc(x.sire)}</td><td>${x.n}</td><td>${x.w}</td><td><b>${pc(x.w, x.n)}</b></td><td>${pc(x.p, x.n)}</td><td class="${x.roi > 0 ? "l6up" : x.roi < 0 ? "l6down" : ""}">${x.roi === null ? "—" : (x.roi > 0 ? "+" : "") + x.roi + "%"}</td></tr>`) : ""}
      <p class="note pad">Worked out once a day. ROI = profit or loss from $1 on every horse at its starting price next start. Click a column heading to sort by it.</p>`;
    qSortable(box);
    box.querySelectorAll(".qscope button").forEach((b) => b.onclick = () => { const y = window.scrollY; draw(b.dataset.sc); window.scrollTo(0, y); });
    wireC();
    };
    draw(cur);
  };
  // quirky tables: click a heading to sort by it (biggest first, click again for smallest); shows the top 25
  function qSortable(root) {
    const num = (td) => { const t = (td ? td.textContent : "").trim(); if (!t || t === "—") return -Infinity; const v = parseFloat(t.replace(/[^0-9.\-]/g, "")); return isNaN(v) ? t.toLowerCase() : v; };
    root.querySelectorAll("table.qtable").forEach((tb) => {
      const body = tb.tBodies[0]; if (!body) return;
      const rows = Array.from(body.rows), LIMIT = 25;
      const show = () => Array.from(body.rows).forEach((r, i) => (r.style.display = i < LIMIT ? "" : "none"));
      show();
      if (rows.length < 2 || tb.querySelector("th.name") && /Barrier/.test(tb.querySelector("th").textContent)) return;   // the barrier table stays as it is
      tb.querySelectorAll("thead th").forEach((th, ci) => {
        th.classList.add("qsort"); th.title = (th.title ? th.title + " - " : "") + "click to sort";
        th.addEventListener("click", () => {
          const desc = th.dataset.dir !== "desc";
          tb.querySelectorAll("thead th").forEach((h) => { delete h.dataset.dir; h.classList.remove("qasc", "qdesc"); });
          th.dataset.dir = desc ? "desc" : "asc"; th.classList.add(desc ? "qdesc" : "qasc");
          const sorted = Array.from(body.rows).sort((a, b) => { const x = num(a.cells[ci]), y = num(b.cells[ci]);
            if (typeof x === "string" || typeof y === "string") return (desc ? -1 : 1) * String(y).localeCompare(String(x));
            return desc ? y - x : x - y; });
          sorted.forEach((r) => body.appendChild(r)); show();
        });
      });
    });
  }

  pages["account"] = async function () {
    const box = $("#acct"); await syncPrefs();
    const draw = () => { const P = getPrefs(), me = store.get(EMAIL);
      const chk = (grp, v, on, label) => `<label class="acchk"><input type="checkbox" data-g="${grp}" value="${esc(v)}"${on ? " checked" : ""}> ${esc(label || v)}</label>`;
      box.innerHTML = `<section class="panel"><div class="panelhead">Your account</div><div class="pad">${loggedIn() ? `Signed in as <b>${esc(me || "you")}</b>. Your settings are saved with your account, so they follow you to every device. <button class="filter small" id="acout">Sign out</button>`
          : `You're not signed in. Settings below are saved in this browser; <a href="blackbook.html">sign in or create an account</a> to keep them on every device.`}</div></section>
        <section class="panel"><div class="panelhead">Which meetings do you want?</div><div class="pad">
          <p class="mini">Tick the states you follow. Leave them all unticked for every state. The Form Guide and Trials pages then open on <b>⭐ My meetings</b> (you can still click All meetings any time).</p>
          <div class="acrow"><b>States</b> ${AU_STATES.map((x) => chk("states", x, P.states.includes(x))).join("")}</div>
          <div class="acrow"><b>Meetings</b> ${MTYPES.map((x) => chk("types", x, P.types.includes(x))).join("")} <span class="mini">(none ticked = all)</span></div>
          <div class="acrow"><b>Overseas</b> ${chk("nz", "1", P.nz !== false, "New Zealand")}${chk("hk", "1", P.hk !== false, "Hong Kong")}${chk("intl", "1", P.intl !== false, "Other international")}</div>
          <p class="mini">With one state ticked, Jockeys &amp; Trainers also opens on that state.</p>
          <p><button class="primary" id="acsave">Save settings</button> <button class="filter" id="acclear">Show everything</button> <span id="acmsg" class="mini"></span></p></div></section>`;
      const read = () => ({ states: $$("input[data-g=states]:checked", box).map((x) => x.value), types: $$("input[data-g=types]:checked", box).map((x) => x.value),
        nz: !!$("input[data-g=nz]", box).checked, hk: !!$("input[data-g=hk]", box).checked, intl: !!$("input[data-g=intl]", box).checked });
      $("#acsave").onclick = async () => { await savePrefs(read()); $("#acmsg").textContent = loggedIn() ? "Saved to your account." : "Saved in this browser."; };
      $("#acclear").onclick = async () => { await savePrefs({ states: [], types: [], nz: true, hk: true, intl: true }); draw(); $("#acmsg").textContent = "Showing everything."; };
      const out = $("#acout"); if (out) out.onclick = async () => { await api("/api/auth/logout", "POST").catch(() => {}); store.set(TOKEN, ""); store.set(EMAIL, ""); draw(); };
    };
    draw();
  };

  pages["blackbook"] = async function () {
    horseSearch($("#search"), $("#suggest"), (h) => { const b = book(); b[h] ??= { note: "", added: todayISO() }; saveBook(b); $("#search").value = ""; render(); });

    const lastRuns = {};
    async function render() {
      const b = book(), names = Object.keys(b).sort();
      $("#count").innerHTML = esc(names.length + (names.length === 1 ? " horse" : " horses")) + (loggedIn() ? ` · saved to your account`
        : ` · saved in this browser only — <a href="#" id="bblogin">log in</a> to keep it on every device`);
      const bl = $("#bblogin"); if (bl) bl.onclick = (e) => { e.preventDefault(); signIn("login"); };
      alertsPanel();
      $("#bookrows").innerHTML = names.map((h) => `<tr><td class="name" data-last="${esc(h)}"><span class="horsecell"><span class="silk none"></span><a href="${horseURL(h)}">${esc(h)}</a></span></td>
        <td><input class="field blacknote" value="${esc(b[h].note || "")}" data-note="${esc(h)}" placeholder="Add a note…"></td>
        <td data-next="${esc(horseKey(h))}" class="mini">—</td><td data-lastrun="${esc(h)}" class="mini">…</td><td><button data-remove="${esc(h)}">Remove</button></td></tr>`).join("")
        || `<tr><td colspan="5">No horses saved yet. Search above, or tap ☆ on any race or horse page.</td></tr>`;
      if (names.length) get("/api/upcoming?keys=" + encodeURIComponent(names.map(horseKey).join(","))).then((list) => {
        for (const e of list) {
          const cell = $$("[data-next]").find((x) => x.dataset.next === e.horse_key);
          if (cell && cell.textContent === "—") cell.innerHTML = `<a href="${raceURL(e)}"><b>${fmtDate(e.date)} ${esc(fmtTime(e.start_time))}</b> · ${esc(track(e.track, e).name)} R${e.race} · ${dash(e.distance)}m${e.barrier ? " · b" + esc(e.barrier) : ""}</a>${isScr(e) ? " (scratched)" : ""}`;
        }
      }).catch(() => {});
      $$("[data-note]").forEach((el) => el.onchange = () => { const b = book(); if (b[el.dataset.note]) { b[el.dataset.note].note = el.value; saveBook(b); } });
      $$("[data-remove]").forEach((el) => el.onclick = () => { const b = book(); delete b[el.dataset.remove]; saveBook(b); render(); });
      for (const h of names) {
        try {
          const r = lastRuns[h] ||= (await get(`/api/runs?horse=${encodeURIComponent(h)}&limit=1`)).runs[0] || null;
          const cell = $$("[data-lastrun]").find((x) => x.dataset.lastrun === h), nameCell = $$("[data-last]").find((x) => x.dataset.last === h);
          if (cell) cell.innerHTML = r ? `<a href="${raceURL(r)}">${posLabel(r)} · ${esc(track(r.track).name)} R${r.race} · ${dash(r.distance)}m · ${fmtDate(r.date)}</a>` : "No runs found";
          if (nameCell && r) nameCell.querySelector(".silk").outerHTML = silk(r);
        } catch (e) { /* leave as is */ }
      }
    }
    render();
    renderRaces();
    async function renderRaces() {
      const box = $("#bookraces"); if (!box) return;
      if (!loggedIn()) { box.innerHTML = `<p class="note pad">Blackbook a race from any race page (☆ Blackbook this race) to get an email whenever one of its runners is entered. <a href="#" id="bbrlogin">Log in</a> to use it.</p>`;
        const l = $("#bbrlogin"); if (l) l.onclick = (e) => { e.preventDefault(); signIn("login"); }; return; }
      const R = await bookedRaces(true);
      $("#racecount").textContent = R.length + (R.length === 1 ? " race" : " races");
      if (!R.length) { box.innerHTML = `<p class="note pad">No races saved yet. Open any race and tap <b>☆ Blackbook this race</b> — you'll get an email whenever one of its runners is entered to run.</p>`; return; }
      box.innerHTML = `<div class="tablewrap"><table><thead><tr><th class="name">Race</th><th>Date</th><th>Track</th><th class="name">Runners from it entered to run</th><th></th></tr></thead><tbody>
        ${R.map((x) => `<tr><td class="name"><a href="race.html?track=${encodeURIComponent(x.track)}&date=${x.date}&race=${x.race}">${esc(x.race_name || "Race " + x.race)}</a> <span class="mini">R${x.race}</span></td>
          <td>${esc(fmtDate(x.date))}</td><td>${esc(track(x.track).name)}</td><td class="name mini" data-rup="${esc(x.track + "|" + x.date + "|" + x.race)}">…</td>
          <td><button data-rrm="${esc(x.track + "|" + x.date + "|" + x.race)}">Remove</button></td></tr>`).join("")}</tbody></table></div>`;
      $$("[data-rrm]", box).forEach((el) => el.onclick = async () => { const [t, d, rc] = el.dataset.rrm.split("|");
        await api(`/api/blackbook/races?track=${encodeURIComponent(t)}&date=${d}&race=${rc}`, "DELETE").catch(() => {}); renderRaces(); });
      for (const x of R) {
        const cell = $$("[data-rup]", box).find((c) => c.dataset.rup === x.track + "|" + x.date + "|" + x.race); if (!cell) continue;
        try {
          const card = await get(`/api/card?track=${encodeURIComponent(x.track)}&date=${x.date}&race=${x.race}`);
          const keys = [...new Set((card.runs || []).map((r) => r.horse_key))];
          const up = keys.length ? await get("/api/upcoming?keys=" + encodeURIComponent(keys.join(","))) : [];
          const live = up.filter((e) => !isScr(e));
          cell.innerHTML = live.length ? live.map((e) => `<div><a href="${raceURL(e)}"><b>${esc(e.horse)}</b> · ${fmtDate(e.date)} ${esc(fmtTime(e.start_time))} · ${esc(track(e.track, e).name)} R${e.race}</a></div>`).join("")
            : "None entered at the moment";
        } catch (e) { cell.textContent = "—"; }
      }
    }
  };

  // ------------------------------------------------------------ start
  window.FG = { track, record, figure, horseStats, API, get, runVirtualRace, initialPlacement, suggestPace, fixHistory, pos, num, isScr, SIM };
  // ---- any Rating column sorts: click once for highest to lowest, again for lowest to highest, a third time for the
  // usual order. Rows that belong to a row (the form dropdown, a stewards' line) move with it; the nominations note
  // stays on top and the My Price total at the bottom. The sort sticks when the table redraws (ratings arriving etc.)
  const RSORT = new WeakMap();
  // (Winners Out sorts the same way: most winners out of the last start first)
  const thKey = (th) => (th.firstChild && th.firstChild.nodeType === 3 ? th.firstChild.textContent : th.textContent).replace(/[▾▴\s]/g, "").toLowerCase();
  const isRtgTh = (th) => th && th.tagName === "TH" && /^(rating|rtg|winnersout|formout|besthere|lastsp)$/.test(thKey(th)) && !th.closest(".apptable");
  let rsBusy = false;
  function rtgSort(table) {
    const st = RSORT.get(table), tb = table && table.tBodies[0]; if (!st || !tb) return;
    const th = table.tHead && [...table.tHead.querySelectorAll("th")].find((h) => isRtgTh(h) && thKey(h) === st.key); if (!th) return;
    st.col = th.cellIndex;                            // the Rating column, wherever it is in this table now
    rsBusy = true;
    const rows = [...tb.rows], top = [], bottom = [], groups = [];
    rows.forEach((r, i) => {
      if (r.dataset.ord === undefined) r.dataset.ord = String(i);
      if (r.classList.contains("nomrow")) top.push(r);
      else if (r.classList.contains("myprow")) bottom.push(r);
      else if ((r.classList.contains("hdroprow") || r.classList.contains("stewrow")) && groups.length) groups[groups.length - 1].push(r);
      else groups.push([r]);
    });
    const val = (g) => { const c = g[0].cells[st.col]; if (!c) return null;
      if (st.key === "besthere") return c.dataset.secs ? -Number(c.dataset.secs) : null;                       // fastest first
      if (st.key === "lastsp") return c.dataset.sp ? -Number(c.dataset.sp) : null;                              // shortest price first
      if (st.key === "winnersout" || st.key === "formout") { if (c.dataset.ran === undefined) return null;   // "1st start", "—", still loading: last
        return Number(c.dataset.won || 0) + Number(c.dataset.ran) / 100; }                                      // most winners first, then most run since
      const m = c.textContent.match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
    groups.sort((a, b) => {
      if (!st.dir) return Number(a[0].dataset.ord) - Number(b[0].dataset.ord);
      const x = val(a), y = val(b);
      if (x === null || y === null) return (x === null) - (y === null) || Number(a[0].dataset.ord) - Number(b[0].dataset.ord);
      return st.dir * (y - x) || Number(a[0].dataset.ord) - Number(b[0].dataset.ord);
    });
    [...top, ...groups.flat(), ...bottom].forEach((r) => tb.appendChild(r));
    table.tHead.querySelectorAll(".rsind").forEach((x) => x.remove());
    if (st.dir) th.insertAdjacentHTML("beforeend", `<span class="rsind">${st.dir > 0 ? " ▾" : " ▴"}</span>`);
    setTimeout(() => { rsBusy = false; }, 0);
  }
  document.addEventListener("click", (e) => {
    const th = e.target.closest && e.target.closest("th"); if (!isRtgTh(th)) return;
    const table = th.closest("table"), prev = RSORT.get(table), cur = prev && prev.key === thKey(th) ? prev : null;
    const dir = !cur ? 1 : cur.dir === 1 ? -1 : cur.dir === -1 ? 0 : 1;
    RSORT.set(table, { col: th.cellIndex, dir, key: thKey(th) });
    rtgSort(table);
  });
  // the table was redrawn (new rows): forget the old order and sort the new rows the same way
  if (window.MutationObserver) new MutationObserver((ms) => {
    if (rsBusy) return;
    const tables = new Set(ms.map((m) => m.target.closest && m.target.closest("table")).filter((t) => t && RSORT.has(t)));
    // only a real redraw (new runner rows), not a form dropdown or stewards' line opening under a row
    const main = (r) => !/\b(hdroprow|stewrow|nomrow|myprow)\b/.test(r.className);
    tables.forEach((t) => { const tb = t.tBodies[0]; if (tb && [...tb.rows].some((r) => main(r) && r.dataset.ord === undefined)) { [...tb.rows].forEach((r) => delete r.dataset.ord); rtgSort(t); } });
    // Winners Out figures arrive a moment after the table: sort again as they fill in
    const filled = new Set(ms.map((m) => m.target.closest && m.target.closest("td.lsw") && m.target.closest("table")).filter((t) => t && RSORT.has(t) && ["winnersout", "formout"].includes(RSORT.get(t).key)));
    filled.forEach((t) => rtgSort(t));
  }).observe(document.documentElement, { childList: true, subtree: true });

  // wide tables: a second scroll bar along the top, so you don't have to go to the bottom to slide across
  function topScrollbars() {
    $$(".tablewrap").forEach((w) => {
      const tbl = w.querySelector("table"); if (!tbl) return;
      let bar = w.previousElementSibling && w.previousElementSibling.classList.contains("topscroll") ? w.previousElementSibling : null;
      const need = w.scrollWidth > w.clientWidth + 4 && !w.classList.contains("hidden") && w.offsetParent !== null;
      if (!need) { if (bar) bar.remove(); return; }
      if (!bar) {
        bar = document.createElement("div"); bar.className = "topscroll"; bar.innerHTML = "<div></div>"; w.before(bar);
        bar.addEventListener("scroll", () => { if (Math.abs(w.scrollLeft - bar.scrollLeft) > 1) w.scrollLeft = bar.scrollLeft; });
        w.addEventListener("scroll", () => { if (Math.abs(w.scrollLeft - bar.scrollLeft) > 1) bar.scrollLeft = w.scrollLeft; });
      }
      bar.firstChild.style.width = w.scrollWidth + "px";
    });
  }
  let tsTimer = 0;
  const tsSoon = () => { clearTimeout(tsTimer); tsTimer = setTimeout(topScrollbars, 150); };
  window.addEventListener("resize", tsSoon);
  if (window.MutationObserver) new MutationObserver((ms) => { if (ms.some((m) => !(m.target.classList && m.target.classList.contains("topscroll")))) tsSoon(); })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

  document.addEventListener("DOMContentLoaded", async () => {
    accountUI();
    await Promise.race([syncBook(), new Promise((r) => setTimeout(r, 3000))]);
    accountUI();                                        // in case the sign-in had expired
    if (/^[0-9a-f]{64}$/i.test(resetToken)) signIn("reset");   // arrived from a password-reset email
    syncPrefs().catch(() => {});
    const p = document.body.dataset.page;
    if (pages[p]) pages[p]().catch((e) => console.error(e));
    if (!["racebook", "silks", "simtest", "privacy"].includes(p)) resultsTicker();
  });

  // ---- live results along the bottom of the page: today's latest winners with their silks, checked every 2 minutes.
  // Pauses under the mouse or a finger, stands still for people who've asked for less motion, and can be hidden (✕).
  function resultsTicker() {
    const KEY = "fg_ticker_off";
    let off = false; try { off = localStorage.getItem(KEY) === todayISO(); } catch (e) { /* storage blocked */ }
    if (off) return;
    const bar = document.createElement("div");
    bar.id = "ticker"; bar.className = "ticker hidden"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Latest results");
    bar.innerHTML = `<span class="tklabel">Latest results</span><div class="tkview"><div class="tktrack"></div></div><button class="tkclose" title="Hide for today" aria-label="Hide latest results">✕</button>`;
    document.body.appendChild(bar);
    $(".tkclose", bar).onclick = () => { bar.remove(); document.body.classList.remove("hasticker"); try { localStorage.setItem(KEY, todayISO()); } catch (e) { /* ignore */ } };
    const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) bar.classList.add("still");
    let last = "";
    const item = (x) => {
      const w = x.placed.find((p) => p.pos === 1), o = x.placed.filter((p) => p.pos > 1);
      const t = track(x.track, x);
      return `<a class="tkitem" href="${raceURL({ track: x.track, date: todayISO(), race: x.race })}"><b>${esc(t.name)} R${x.race}</b>
        ${w.silk ? `<img src="${esc(w.silk)}" alt="" loading="lazy">` : ""}<b>${esc(w.horse)}</b>${w.sp ? ` <span>${esc(w.sp)}</span>` : ""}
        ${o.map((p) => `<span class="tkpl">${p.pos === 2 ? "2nd" : "3rd"} ${esc(p.horse)}</span>`).join("")}
        ${w.time && runTime(w.time) !== "—" ? `<span class="tkpl">${runTime(w.time)}</span>` : ""}${x.going ? `<span class="tkpl">${esc(goingShort(x.going, x.rating))}</span>` : ""}</a>`;
    };
    const load = async () => {
      let data; try { data = await get(`/api/latest-results?date=${todayISO()}`); } catch (e) { return; }
      const races = (data && data.races) || [];
      if (!races.length) { bar.classList.add("hidden"); document.body.classList.remove("hasticker"); return; }
      const sig = races.map((x) => x.track + x.race).join(",");
      if (sig === last) return; last = sig;
      const html = races.map(item).join('<span class="tkdot">•</span>');
      const tr = $(".tktrack", bar);
      tr.innerHTML = still ? html : html + '<span class="tkdot">•</span>' + html;   // twice, so the loop is seamless
      bar.classList.remove("hidden"); document.body.classList.add("hasticker");
      if (!still) requestAnimationFrame(() => { const half = tr.scrollWidth / 2; tr.style.animationDuration = Math.max(30, half / 60) + "s"; });
    };
    load(); setInterval(load, 120000);
  }
})();

// keep the header over the horse-name column pinned too, so it lines up with the sticky names
(function () {
  const tag = () => document.querySelectorAll(".tablewrap table").forEach((t) => {
    const row = t.tBodies[0] && t.tBodies[0].rows[0]; if (!row || !t.tHead) return;
    const i = [...row.cells].findIndex((c) => c.querySelector(":scope > .horsecell"));
    if (i < 0) return;
    const hr = t.tHead.rows[t.tHead.rows.length - 1]; const th = hr && hr.cells[i];
    if (th && !th.classList.contains("stickname")) th.classList.add("stickname");
  });
  let q = 0; const run = () => { if (!q) q = requestAnimationFrame(() => { q = 0; tag(); }); };
  new MutationObserver(run).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", run);
})();
