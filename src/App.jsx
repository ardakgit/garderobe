import { useState, useRef, useCallback, useEffect } from "react";

// ─── CONSTANTS ────────────────────────────────────────────────────────────────
const WEATHER_ICONS = { 0: "☀️", 1: "☀️", 2: "⛅", 3: "☁️", 45: "🌫️", 51: "🌦️", 55: "🌧️", 61: "🌧️", 63: "🌧️", 65: "🌧️", 71: "❄️", 73: "❄️", 80: "🌦️", 82: "⛈️", 95: "⛈️" };
const WEATHER_DESC = { 0: "Açık", 1: "Çoğunlukla Açık", 2: "Parçalı Bulutlu", 3: "Kapalı", 45: "Sisli", 51: "Hafif Çiseleyen", 55: "Çiseleyen", 61: "Hafif Yağmurlu", 63: "Yağmurlu", 65: "Şiddetli Yağmurlu", 71: "Hafif Karlı", 73: "Karlı", 80: "Sağanak", 95: "Fırtınalı" };
const OCCASIONS = ["🛋️ Günlük", "💼 İş", "🌹 Randevu", "🏃 Spor", "🎩 Resmi", "🎉 Parti", "✈️ Seyahat", "🍽️ Akşam Yemeği"];
const CATEGORIES = ["Tümü", "Üst", "Alt", "Dış Giyim", "Ayakkabı", "Aksesuar", "Elbise", "Tulum"];
const LS_WARDROBE = "garderobe_wardrobe";
const LS_FAVORITES = "garderobe_favorites";
const LS_HISTORY = "garderobe_history";

// ─── STORAGE HELPERS ──────────────────────────────────────────────────────────
function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function saveToStorage(key, data) {
  try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* storage full */ }
}

// ─── API (Google Gemini 2.0 Flash) ────────────────────────────────────────────
// Gemini 2.0 Flash: Mükemmel görsel analiz, çok düşük maliyet (~$0.10/M input)
// API Key: https://aistudio.google.com/apikey adresinden ücretsiz alınabilir
const API_KEY = import.meta.env.VITE_GEMINI_API_KEY || "";
const GEMINI_MODEL = "gemini-3.1-flash-lite-preview";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

async function callGemini(contents, maxTokens = 1024) {
  if (!API_KEY) throw new Error("API anahtarı bulunamadı. .env dosyasına VITE_GEMINI_API_KEY ekleyin.");
  const res = await fetch(`${GEMINI_URL}?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: maxTokens,
        responseMimeType: "application/json",
      },
    }),
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`Gemini API ${res.status}: ${errBody.slice(0, 300)}`);
  }
  const d = await res.json();
  const text = d.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini boş yanıt döndürdü.");
  const clean = text.replace(/```json|```/g, "").trim();
  return JSON.parse(clean);
}

async function analyzeClothing(base64, mediaType) {
  return callGemini([{
    parts: [
      { inlineData: { mimeType: mediaType, data: base64 } },
      {
        text: `Bu kıyafeti analiz et. SADECE geçerli JSON döndür, başka hiçbir şey yazma:
{"name":"kısa isim Türkçe","category":"Üst|Alt|Dış Giyim|Ayakkabı|Aksesuar|Elbise|Tulum","subCategory":"Gömlek|Tişört|Kazak|Hırka|Sweatshirt|Pantolon|Jean|Sort|Şort|Etek|Mont|Ceket|Yelek|Trenchcoat|Bot|Sneaker|Topuklu|Sandalet|Saat|Çanta|Şapka|Eşarp|Diğer","fit":"Slim|Regular|Oversize|Loose","colors":["#hex1","#hex2"],"colorNames":["renk adı Türkçe","ikinci renk"],"style":"Casual|Formal|Sport|Smart Casual|Streetwear|Boho","pattern":"Düz|Çizgili|Ekose|Çiçekli|Baskılı|Karışık","season":["İlkbahar","Yaz","Sonbahar","Kış"],"material":"kumaş tahmini","formality":3,"warmth":3,"emoji":"tek emoji"}
KURALLAR:
- formality ve warmth 1-5 arası sayı.
- category değeri tam olarak belirtilen seçeneklerden biri olmalı.
- subCategory en yakın seçeneği belirt, yoksa "Diğer" yaz.
- fit: kıyafetin kesimini belirt.
- TÜM string değerlerin ilk harfi büyük olmalı (Title Case). Örnek: "Siyah", "Pamuk", "Gömlek".` }
    ]
  }], 800);
}

async function getOutfit(wardrobe, context) {
  const slim = wardrobe.map(({ id, name, category, subCategory, fit, colors, colorNames, style, pattern, season, formality, warmth, emoji }) =>
    ({ id, name, category, subCategory, fit, colors, colorNames, style, pattern, season, formality, warmth, emoji }));
  return callGemini([{
    parts: [{
      text: `Sen kısa ve öz konuşan bir stil asistanısın. Dolaptaki kıyafetlerden bugüne uygun kombin seç.

BAĞLAM:
${JSON.stringify(context, null, 2)}

DOLAP:
${JSON.stringify(slim, null, 2)}

SADECE geçerli JSON döndür. Tüm açıklamalar KISA ve NET olsun (maks 15 kelime). Arkadaşına kombin öneriyor gibi samimi yaz:
{"outfitIds":[1,2],"outfitName":"kısa yaratıcı isim","reason":"neden bu kombini seçtiğini 1 cümlede anlat","colorNote":"renk uyumunu kısaca açıkla (maks 8 kelime)","tip":"pratik bir stil ipucu (maks 10 kelime)","vibe":"bu kombinin hissi tek kelime veya çok kısa"}`
    }]
  }], 600);
}

// ─── DEMO DATA ────────────────────────────────────────────────────────────────
const DEMO = [
  { id: 1, name: "Beyaz Oxford Gömlek", category: "Üst", subCategory: "Gömlek", fit: "Regular", colors: ["#F5F0E8", "#E8E0D0"], colorNames: ["Kırık Beyaz", "Krem"], style: "Smart Casual", pattern: "Düz", season: ["İlkbahar", "Sonbahar"], material: "Pamuk", formality: 4, warmth: 2, emoji: "👔", addedAt: "2025-01-01" },
  { id: 2, name: "Lacivert Slim Fit Pantolon", category: "Alt", subCategory: "Pantolon", fit: "Slim", colors: ["#1a2040", "#2a3060"], colorNames: ["Lacivert", "Koyu Lacivert"], style: "Smart Casual", pattern: "Düz", season: ["İlkbahar", "Sonbahar", "Kış"], material: "Keten Karışım", formality: 4, warmth: 3, emoji: "👖", addedAt: "2025-01-01" },
  { id: 3, name: "Haki Bomber Ceket", category: "Dış Giyim", subCategory: "Ceket", fit: "Regular", colors: ["#5a6640", "#4a5630"], colorNames: ["Haki", "Koyu Haki"], style: "Casual", pattern: "Düz", season: ["İlkbahar", "Sonbahar"], material: "Naylon", formality: 2, warmth: 3, emoji: "🧥", addedAt: "2025-01-01" },
  { id: 4, name: "Beyaz Deri Sneaker", category: "Ayakkabı", subCategory: "Sneaker", fit: "Regular", colors: ["#FFFFFF", "#F0EEE8"], colorNames: ["Beyaz", "Kırık Beyaz"], style: "Casual", pattern: "Düz", season: ["İlkbahar", "Yaz", "Sonbahar"], material: "Deri", formality: 2, warmth: 1, emoji: "👟", addedAt: "2025-01-01" },
  { id: 5, name: "Çizgili Linen Gömlek", category: "Üst", subCategory: "Gömlek", fit: "Loose", colors: ["#D4C5A0", "#8899BB"], colorNames: ["Bej", "Açık Mavi"], style: "Casual", pattern: "Çizgili", season: ["İlkbahar", "Yaz"], material: "Keten", formality: 2, warmth: 1, emoji: "👕", addedAt: "2025-01-01" },
];

// ─── APP ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [tab, setTab] = useState("wardrobe");
  const [wardrobe, setWardrobe] = useState(() => loadFromStorage(LS_WARDROBE, DEMO));
  const [favorites, setFavs] = useState(() => loadFromStorage(LS_FAVORITES, []));
  const [history, setHistory] = useState(() => loadFromStorage(LS_HISTORY, []));
  const [weather, setWeather] = useState(null);
  const [wxLoading, setWxLoading] = useState(false);
  const [showWx, setShowWx] = useState(false);
  const [occasion, setOccasion] = useState("");
  const [note, setNote] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeQueue, setAnalyzeQueue] = useState(0);
  const [suggesting, setSuggesting] = useState(false);
  const [outfit, setOutfit] = useState(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [filter, setFilter] = useState("Tümü");
  const fileRef = useRef();
  const idRef = useRef(() => {
    const stored = loadFromStorage(LS_WARDROBE, DEMO);
    return stored.length > 0 ? Math.max(...stored.map(i => i.id)) + 1 : 10;
  });

  // Initialize idRef
  useEffect(() => {
    if (typeof idRef.current === "function") {
      idRef.current = idRef.current();
    }
  }, []);

  // Persist wardrobe
  useEffect(() => { saveToStorage(LS_WARDROBE, wardrobe); }, [wardrobe]);
  // Persist favorites
  useEffect(() => { saveToStorage(LS_FAVORITES, favorites); }, [favorites]);
  // Persist history
  useEffect(() => { saveToStorage(LS_HISTORY, history); }, [history]);

  // Fetch weather on mount
  useEffect(() => { fetchWeather(); }, []);

  async function fetchWeather() {
    setWxLoading(true);
    try {
      let lat, lon, city = "Konum";

      // Try browser geolocation first
      try {
        const pos = await new Promise((resolve, reject) => {
          if (!navigator.geolocation) reject(new Error("no geolocation"));
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 });
        });
        lat = pos.coords.latitude;
        lon = pos.coords.longitude;
      } catch {
        // Fallback to IP-based geolocation
        const geo = await fetch("https://ipapi.co/json/").then(r => r.json());
        lat = geo.latitude;
        lon = geo.longitude;
        city = geo.city || "Konum";
      }

      const w = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weathercode,windspeed_10m&timezone=auto`).then(r => r.json());
      const c = w.current;
      setWeather({ temp: Math.round(c.temperature_2m), code: c.weathercode, wind: Math.round(c.windspeed_10m), city, icon: WEATHER_ICONS[c.weathercode] || "🌡️", desc: WEATHER_DESC[c.weathercode] || "Bilinmiyor" });
    } catch {
      // If all weather fetching fails, set fallback
      setWeather({ temp: 15, code: 2, wind: 5, city: "Bilinmiyor", icon: "⛅", desc: "Bilinmiyor" });
    }
    finally { setWxLoading(false); }
  }

  // ── File Process (supports multiple) ──
  const processFile = useCallback(async (file) => {
    if (!file?.type.startsWith("image/")) return;
    setAnalyzing(true);
    setAnalyzeQueue(prev => prev + 1);
    setError("");
    try {
      const mt = file.type;
      const dataUrl = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = rej;
        r.readAsDataURL(file);
      });
      const b64 = dataUrl.split(",")[1];
      const info = await analyzeClothing(b64, mt);

      // Compress image for localStorage (max 400px, JPEG 70%)
      const thumbnail = await new Promise((res) => {
        const img = new Image();
        img.onload = () => {
          const MAX = 400;
          let w = img.width, h = img.height;
          if (w > MAX || h > MAX) {
            const ratio = Math.min(MAX / w, MAX / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          const canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          res(canvas.toDataURL("image/jpeg", 0.7));
        };
        img.src = dataUrl;
      });

      const id = typeof idRef.current === "number" ? idRef.current++ : 10;
      const item = { ...info, id, image: thumbnail, addedAt: new Date().toISOString() };
      setWardrobe(prev => [...prev, item]);
    } catch (e) {
      setError("Kıyafet analiz edilemedi: " + e.message);
    } finally {
      setAnalyzeQueue(prev => {
        const next = prev - 1;
        if (next <= 0) setAnalyzing(false);
        return Math.max(0, next);
      });
    }
  }, []);

  const processFiles = useCallback(async (files) => {
    for (const file of files) {
      processFile(file);
    }
  }, [processFile]);

  const handleDrop = useCallback((e) => {
    e.preventDefault(); setDrag(false);
    const files = Array.from(e.dataTransfer.files);
    processFiles(files);
  }, [processFiles]);

  const removeItem = (id) => {
    setWardrobe(prev => prev.filter(i => i.id !== id));
    if (outfit?.outfitIds?.includes(id)) setOutfit(null);
  };

  // ── Suggest ──
  const handleSuggest = async () => {
    setSuggesting(true); setError(""); setOutfit(null); setSaved(false);
    try {
      const ctx = {
        hava: weather ? `${weather.icon} ${weather.desc}, ${weather.temp}°C, rüzgar ${weather.wind} km/h` : "Bilinmiyor",
        ortam: occasion || "Belirtilmedi",
        not: note || null,
        tarih: new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" }),
      };
      const r = await getOutfit(wardrobe, ctx);
      setOutfit(r);
      // Save to history
      const histEntry = { ...r, createdAt: new Date().toISOString(), weather: weather?.desc, occasion };
      setHistory(prev => [histEntry, ...prev].slice(0, 20));
      setTab("outfit");
    } catch (e) { setError("Kombin alınamadı: " + e.message); }
    finally { setSuggesting(false); }
  };

  // ── Save to Favorites ──
  const saveToFav = () => {
    if (!outfit || saved) return;
    const items = wardrobe.filter(i => outfit.outfitIds?.includes(i.id));
    setFavs(prev => [{ ...outfit, items, savedAt: new Date().toISOString(), wx: weather?.desc, occ: occasion }, ...prev]);
    setSaved(true);
  };

  // ── Remove Single Favorite ──
  const removeFav = (index) => {
    setFavs(prev => prev.filter((_, i) => i !== index));
  };

  const outfitItems = outfit ? wardrobe.filter(i => outfit.outfitIds?.includes(i.id)) : [];

  const filteredWardrobe = filter === "Tümü" ? wardrobe : wardrobe.filter(i => i.category === filter);

  // Categories with count
  const categoryCounts = wardrobe.reduce((acc, item) => {
    acc[item.category] = (acc[item.category] || 0) + 1;
    return acc;
  }, {});

  const manualWeathers = [
    { desc: "Güneşli", temp: 26, code: 0 },
    { desc: "Parçalı Bulutlu", temp: 18, code: 2 },
    { desc: "Yağmurlu", temp: 12, code: 63 },
    { desc: "Karlı", temp: 1, code: 73 },
    { desc: "Rüzgarlı", temp: 15, code: 2 },
  ];

  return (
    <div className="app">
      {/* ═══ HEADER ═══ */}
      <header className="hdr">
        <div>
          <div className="logo">
            <span className="logo-star">✦</span>
            Garde-Robe
          </div>
          <div className="logo-sub">AI Stil Asistanı</div>
        </div>
        <div className="wx-badge" onClick={() => setShowWx(true)} title="Hava durumunu değiştir">
          {wxLoading
            ? <span className="spin" style={{ fontSize: "16px" }}>◌</span>
            : weather
              ? <>
                <span style={{ fontSize: "20px" }}>{weather.icon}</span>
                <span style={{ fontSize: "14px", color: "var(--gold-light)", fontWeight: 500 }}>{weather.temp}°C</span>
                <span style={{ fontSize: "11px", color: "var(--muted)" }}>{weather.city}</span>
              </>
              : <span style={{ fontSize: "11px", color: "#555" }}>🌡️ Hava Yükleniyor</span>
          }
          <span style={{ fontSize: "9px", color: "#444", marginLeft: "2px" }}>▾</span>
        </div>
      </header>

      {/* ═══ NAV ═══ */}
      <nav className="nav">
        {[
          { id: "wardrobe", label: "Dolabım", count: wardrobe.length },
          { id: "suggest", label: "Kombin Al" },
          { id: "outfit", label: "Öneri", dot: !!outfit },
          { id: "favorites", label: "Favoriler", count: favorites.length },
        ].map(t => (
          <button key={t.id} className={`nb${tab === t.id ? " on" : ""}`} onClick={() => setTab(t.id)}>
            {t.label}
            {t.count > 0 && <span className="nbadge">{t.count}</span>}
            {t.dot && <span className="ndot">●</span>}
          </button>
        ))}
      </nav>

      <main className="content">
        {error && <div className="err">⚠️ {error}</div>}

        {/* ═══════════════════ WARDROBE ═══════════════════ */}
        {tab === "wardrobe" && (
          <div className="fu">
            {/* Upload zone */}
            <div
              className={`upzone${drag ? " dg" : ""}${analyzing ? " busy" : ""}`}
              onDrop={handleDrop}
              onDragOver={e => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onClick={() => !analyzing && fileRef.current?.click()}
            >
              <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: "none" }} onChange={e => processFiles(Array.from(e.target.files))} />
              {analyzing ? (
                <>
                  <div className="up-icon shimmer"><span className="spin" style={{ fontSize: "22px" }}>◌</span></div>
                  <div style={{ color: "var(--gold)", fontSize: "14px", fontWeight: 500 }}>
                    AI kıyafet analiz ediyor{analyzeQueue > 1 ? ` (${analyzeQueue} dosya)` : ""}...
                  </div>
                  <div style={{ color: "#555", fontSize: "11px", marginTop: "5px" }}>Renk · Desen · Stil · Mevsim tespit ediliyor</div>
                </>
              ) : (
                <>
                  <div className="up-icon">📷</div>
                  <div style={{ color: "var(--gold-light)", fontSize: "15px", marginBottom: "5px", fontWeight: 500 }}>Kıyafet Fotoğrafı Ekle</div>
                  <div style={{ color: "#555", fontSize: "11px" }}>Tıkla veya sürükle bırak · Çoklu yükleme desteklenir</div>
                  <div style={{ color: "#333", fontSize: "10px", marginTop: "6px" }}>AI analiz eder → fotoğraf + veri kalıcı olarak saklanır</div>
                </>
              )}
            </div>

            {wardrobe.length > 0 && (
              <div style={{ marginBottom: "16px", fontSize: "11px", color: "#444" }}>{wardrobe.length} parça · fotoğraflarla birlikte kaydedildi</div>
            )}

            {/* Filter Bar */}
            {wardrobe.length > 3 && (
              <div className="filter-bar">
                {CATEGORIES.map(cat => {
                  const count = cat === "Tümü" ? wardrobe.length : (categoryCounts[cat] || 0);
                  if (cat !== "Tümü" && count === 0) return null;
                  return (
                    <button key={cat} className={`filter-chip${filter === cat ? " on" : ""}`} onClick={() => setFilter(filter === cat ? "Tümü" : cat)}>
                      {cat} {count > 0 && <span style={{ opacity: .6 }}>({count})</span>}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Grid */}
            {wardrobe.length === 0 ? (
              <div className="empty">
                <div className="empty-icon">👗</div>
                <div style={{ color: "var(--muted)", marginBottom: "8px" }}>Dolabın henüz boş</div>
                <div>İlk kıyafetinin fotoğrafını yükleyerek başla.</div>
              </div>
            ) : (
              <div className="grid">
                {filteredWardrobe.map(item => (
                  <div key={item.id} className="ccard">
                    {item.image
                      ? <img src={item.image} alt={item.name} className="thumb" loading="lazy" />
                      : <div className="emoji-ph"><span style={{ position: "relative", zIndex: 1 }}>{item.emoji}</span></div>
                    }
                    <button className="rmv" onClick={(e) => { e.stopPropagation(); removeItem(item.id); }} title="Kaldır">×</button>
                    <div className="ci">
                      <div className="cn">{item.name}</div>
                      <div className="dots">
                        {item.colors?.map((c, i) => (
                          <div key={i} style={{ display: "flex", alignItems: "center", gap: "3px" }}>
                            <div className="dot tooltip" style={{ background: c }} data-tip={item.colorNames?.[i]} />
                            <span style={{ fontSize: "9px", color: "#555" }}>{item.colorNames?.[i]}</span>
                          </div>
                        ))}
                      </div>
                      <div>
                        <span className="tag">{item.subCategory || item.category}</span>
                        <span className="tag">{item.style}</span>
                        {item.fit && <span className="tag">{item.fit}</span>}
                        {item.pattern && item.pattern !== "Düz" && <span className="tag">{item.pattern}</span>}
                      </div>
                      <div style={{ fontSize: "9px", color: "#333", marginTop: "6px" }}>{item.season?.join(" · ")}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {filter !== "Tümü" && filteredWardrobe.length === 0 && wardrobe.length > 0 && (
              <div className="empty" style={{ padding: "40px 20px" }}>
                <div style={{ color: "var(--muted)" }}>Bu kategoride kıyafet bulunamadı.</div>
              </div>
            )}
          </div>
        )}

        {/* ═══════════════════ SUGGEST ═══════════════════ */}
        {tab === "suggest" && (
          <div className="fu">
            {wardrobe.length < 2 && (
              <div className="info">💡 Kombin için en az 2 kıyafet gerekli. Şu an {wardrobe.length} parça var.</div>
            )}

            {!API_KEY && (
              <div className="err" style={{ marginBottom: "20px" }}>
                🔑 API anahtarı tanımlanmamış. Proje dizininde <code style={{ background: "rgba(255,255,255,0.06)", padding: "2px 6px", borderRadius: "4px", fontSize: "11px" }}>.env</code> dosyası oluşturup <code style={{ background: "rgba(255,255,255,0.06)", padding: "2px 6px", borderRadius: "4px", fontSize: "11px" }}>VITE_GEMINI_API_KEY=AIza...</code> ekleyin. <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style={{ color: "var(--gold)", textDecoration: "underline" }}>Ücretsiz al →</a>
              </div>
            )}

            {/* Weather card */}
            {weather && (
              <div className="wx-card">
                <div className="wx-info">
                  <span style={{ fontSize: "36px" }}>{weather.icon}</span>
                  <div>
                    <div style={{ color: "var(--gold-light)", fontSize: "15px", fontWeight: 500 }}>{weather.desc} · {weather.temp}°C</div>
                    <div style={{ color: "var(--muted)", fontSize: "11px", marginTop: "3px" }}>{weather.city} · Rüzgar {weather.wind} km/h</div>
                  </div>
                </div>
                <button className="sbtn" onClick={() => setShowWx(true)}>Değiştir</button>
              </div>
            )}

            {/* Occasion */}
            <div style={{ marginBottom: "26px" }}>
              <div className="section-label">Bugün ne var?</div>
              <div className="pills">
                {OCCASIONS.map(o => (
                  <button key={o} className={`pill${occasion === o ? " on" : ""}`} onClick={() => setOccasion(occasion === o ? "" : o)}>{o}</button>
                ))}
              </div>
            </div>

            {/* Free text */}
            <div style={{ marginBottom: "30px" }}>
              <div className="section-label">Bugünü anlat <span style={{ color: "#444", letterSpacing: 0, textTransform: "none", fontWeight: 300 }}>(isteğe bağlı)</span></div>
              <textarea
                className="ta"
                placeholder="Örn: Öğleden sonra önemli bir sunum var, akşam arkadaşlarla dışarı çıkacağım. Çok yürüyeceğim için rahat bir şey istiyorum..."
                value={note}
                onChange={e => setNote(e.target.value)}
                rows={3}
              />
            </div>

            <button className="cta" onClick={handleSuggest} disabled={wardrobe.length < 2 || suggesting || !API_KEY}>
              {suggesting ? (
                <><span className="spin" style={{ fontSize: "14px" }}>◌</span> Kombin hazırlanıyor...</>
              ) : (
                "✦  Kombin Öner"
              )}
            </button>

            {/* History */}
            {history.length > 0 && (
              <div style={{ marginTop: "36px" }}>
                <div className="section-label">Son Kombinler</div>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {history.slice(0, 5).map((h, i) => (
                    <div key={i} className="fcard" style={{ padding: "14px 18px", cursor: "pointer" }} onClick={() => { setOutfit(h); setTab("outfit"); setSaved(false); }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                          <span style={{ color: "var(--gold)", fontSize: "13px", fontWeight: 500 }}>{h.outfitName}</span>
                          <span style={{ color: "#444", fontSize: "10px", marginLeft: "10px" }}>
                            {h.createdAt ? new Date(h.createdAt).toLocaleDateString("tr-TR") : ""}
                          </span>
                        </div>
                        <span style={{ fontSize: "10px", color: "#444" }}>{h.weather} {h.occasion ? `· ${h.occasion}` : ""}</span>
                      </div>
                      <div style={{ fontSize: "11px", color: "#555", marginTop: "4px" }}>{h.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ═══════════════════ OUTFIT ═══════════════════ */}
        {tab === "outfit" && (
          <div className="fu">
            {!outfit ? (
              <div className="empty">
                <div className="empty-icon">✨</div>
                <div style={{ color: "var(--muted)", marginBottom: "8px" }}>Henüz bir kombin önerisi yok</div>
                <div>"Kombin Al" sekmesinden başla.</div>
                <button className="sbtn" style={{ marginTop: "16px" }} onClick={() => setTab("suggest")}>
                  Kombin Al →
                </button>
              </div>
            ) : (
              <>
                {/* Kombin Başlık */}
                <div className="ohero">
                  <div className="oname">{outfit.outfitName}</div>
                  {outfit.vibe && (
                    <div style={{ display: "inline-block", background: "var(--gd)", border: "1px solid var(--gb)", borderRadius: "16px", padding: "4px 12px", fontSize: "11px", color: "var(--gold)", marginBottom: "16px", letterSpacing: ".06em" }}>
                      ✦ {outfit.vibe}
                    </div>
                  )}
                  <div style={{ fontSize: "13px", color: "#b8b0a0", lineHeight: "1.8", marginBottom: "16px" }}>
                    {outfit.reason}
                  </div>
                  <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginBottom: "18px" }}>
                    {outfit.colorNote && (
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11px", color: "var(--muted)", background: "rgba(0,0,0,0.25)", padding: "6px 12px", borderRadius: "8px" }}>
                        🎨 {outfit.colorNote}
                      </div>
                    )}
                    {outfit.tip && (
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11px", color: "var(--muted)", background: "rgba(0,0,0,0.25)", padding: "6px 12px", borderRadius: "8px" }}>
                        💡 {outfit.tip}
                      </div>
                    )}
                  </div>
                  <div className="row" style={{ gap: "10px" }}>
                    <button className={`fbtn${saved ? " sv" : ""}`} onClick={saveToFav} disabled={saved}>
                      {saved ? "❤️ Kaydedildi" : "🤍 Kaydet"}
                    </button>
                    <button className="sbtn" onClick={() => { setOutfit(null); setTab("suggest"); }}>
                      🔄 Yeniden Öner
                    </button>
                  </div>
                </div>

                {/* Seçilen Parçalar - Prominent */}
                <div className="section-label">Bugünkü Kombinin</div>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {outfitItems.map(item => (
                    <div key={item.id} style={{
                      display: "flex", alignItems: "center", gap: "14px",
                      background: "var(--s)", border: "1px solid var(--gb)",
                      borderRadius: "14px", padding: "12px 16px",
                    }}>
                      {item.image
                        ? <img src={item.image} alt={item.name} style={{ width: "52px", height: "52px", borderRadius: "10px", objectFit: "cover" }} />
                        : <div style={{ width: "52px", height: "52px", borderRadius: "10px", background: "linear-gradient(135deg,#0e0e1a,#141428)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "26px", flexShrink: 0 }}>{item.emoji}</div>
                      }
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: "13px", fontWeight: 500, color: "var(--text)", marginBottom: "4px" }}>{item.name}</div>
                        <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                          <span className="tag">{item.subCategory || item.category}</span>
                          <span className="tag">{item.style}</span>
                          {item.fit && <span className="tag">{item.fit}</span>}
                          {item.colors?.map((c, i) => (
                            <div key={i} className="dot" style={{ background: c, width: "8px", height: "8px" }} title={item.colorNames?.[i]} />
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {outfitItems.length === 0 && outfit.outfitIds?.length > 0 && (
                  <div className="info" style={{ marginTop: "12px" }}>
                    ⚠️ Önerilen parçalar dolabından silinmiş.
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ═══════════════════ FAVORITES ═══════════════════ */}
        {tab === "favorites" && (
          <div className="fu">
            {favorites.length === 0 ? (
              <div className="empty">
                <div className="empty-icon">❤️</div>
                <div style={{ color: "var(--muted)", marginBottom: "8px" }}>Henüz favori kombinin yok</div>
                <div>Beğendiğin kombinleri ❤️ ile kaydet.</div>
                <button className="sbtn" style={{ marginTop: "16px" }} onClick={() => setTab("suggest")}>
                  İlk Kombini Al →
                </button>
              </div>
            ) : (
              <>
                <div className="section-label">{favorites.length} favori kombin</div>
                {favorites.map((fav, i) => (
                  <div key={i} className="fcard">
                    <button className="fcard-rmv" onClick={() => removeFav(i)}>✕ Kaldır</button>
                    <div className="fname">{fav.outfitName}</div>
                    {fav.vibe && <div style={{ fontSize: "10px", color: "var(--gold)", marginBottom: "8px", letterSpacing: ".05em" }}>✦ {fav.vibe}</div>}
                    <div style={{ fontSize: "12px", color: "#a0988a", lineHeight: "1.7", marginBottom: "14px" }}>{fav.reason}</div>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
                      {fav.items?.map(item => (
                        <div key={item.id} style={{
                          display: "flex", alignItems: "center", gap: "6px",
                          background: "var(--s)", border: "1px solid var(--b)",
                          borderRadius: "8px", padding: "5px 10px",
                        }}>
                          <span style={{ fontSize: "16px" }}>{item.emoji}</span>
                          <span style={{ fontSize: "10px", color: "var(--muted)" }}>{item.name}</span>
                        </div>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: "14px", fontSize: "10px", color: "#444", flexWrap: "wrap" }}>
                      {fav.wx && <span>🌤️ {fav.wx}</span>}
                      {fav.occ && <span>{fav.occ}</span>}
                      <span>🗓 {new Date(fav.savedAt).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" })}</span>
                    </div>
                  </div>
                ))}
                <button className="sbtn" style={{ marginTop: "10px" }} onClick={() => { if (confirm("Tüm favoriler silinecek. Emin misiniz?")) setFavs([]); }}>
                  🗑️ Tümünü Temizle
                </button>
              </>
            )}
          </div>
        )}
      </main>

      {/* ═══ WEATHER MODAL ═══ */}
      {showWx && (
        <div className="overlay" onClick={() => setShowWx(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
              <div style={{ fontFamily: "'Playfair Display',serif", fontSize: "18px", color: "var(--gold-light)" }}>Hava Durumu</div>
              <button
                style={{ background: "none", border: "none", color: "#555", fontSize: "18px", cursor: "pointer", padding: "4px" }}
                onClick={() => setShowWx(false)}
              >×</button>
            </div>
            {weather && (
              <div style={{
                background: "var(--s)", border: "1px solid var(--gb)",
                borderRadius: "12px", padding: "16px", marginBottom: "20px",
                display: "flex", alignItems: "center", gap: "14px"
              }}>
                <span style={{ fontSize: "36px" }}>{weather.icon}</span>
                <div>
                  <div style={{ fontSize: "15px", color: "var(--gold-light)", fontWeight: 500 }}>{weather.desc} · {weather.temp}°C</div>
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "3px" }}>{weather.city} · {weather.wind} km/h rüzgar</div>
                </div>
              </div>
            )}
            <div className="section-label" style={{ marginBottom: "12px" }}>Manuel Seç</div>
            <div className="pills" style={{ marginBottom: "16px" }}>
              {manualWeathers.map(w => (
                <button key={w.desc} className="pill" onClick={() => {
                  setWeather({ ...w, icon: WEATHER_ICONS[w.code] || "🌡️", desc: w.desc, city: "Manuel", wind: 0 });
                  setShowWx(false);
                }}>
                  {WEATHER_ICONS[w.code]} {w.desc} {w.temp}°
                </button>
              ))}
            </div>
            <button className="sbtn" style={{ width: "100%", padding: "12px", justifyContent: "center" }} onClick={() => { fetchWeather(); setShowWx(false); }}>
              🔄 Otomatik Algıla
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
