import type { Language } from "@/lib/lang";

// Deterministic, user-facing strings produced server-side WITHOUT a model call —
// the thin-wardrobe note, the generation quota line, and the "nothing coheres"
// gap fallback. Model-produced prose is localized by languageInstruction; these
// bypass the model, so they were always English and must be translated here.
// BLOCK27 voice in every language: certain, brief, unsentimental, no exclamation
// marks, on the user's side against a thin wardrobe. French uses "tu" — direct,
// matching the brand.

// "One analyzed piece isn't an outfit. Add a few more."
const THIN_WARDROBE: Record<Language, string> = {
  en: "One analyzed piece isn't an outfit. Add a few more.",
  fr: "Une seule pièce analysée ne fait pas une tenue. Ajoutes-en quelques-unes.",
  es: "Una sola prenda analizada no es un conjunto. Añade algunas más.",
  pt: "Uma única peça analisada não é um look. Adicione mais algumas.",
  de: "Ein einzelnes analysiertes Teil ist kein Outfit. Füge ein paar mehr hinzu.",
  ar: "قطعة واحدة لا تصنع إطلالة. أضف بضع قطع أخرى.",
  ja: "一着だけではコーディネートになりません。もう数着追加してください。",
  ko: "분석된 한 벌로는 착장이 되지 않습니다. 몇 벌 더 추가하세요.",
  it: "Un solo capo analizzato non fa un outfit. Aggiungine qualcuno.",
  nl: "Eén geanalyseerd stuk is geen outfit. Voeg er nog een paar toe.",
  pl: "Jedna przeanalizowana rzecz to nie stylizacja. Dodaj kilka więcej.",
  sv: "Ett analyserat plagg är ingen outfit. Lägg till några till.",
  da: "Én analyseret ting er ikke et outfit. Tilføj et par stykker mere.",
  nb: "Ett analysert plagg er ikke et antrekk. Legg til noen flere.",
  fi: "Yksi analysoitu vaate ei ole asu. Lisää muutama.",
  cs: "Jeden analyzovaný kus není outfit. Přidej pár dalších.",
  sk: "Jeden analyzovaný kus nie je outfit. Pridaj pár ďalších.",
  hu: "Egy elemzett darab még nem szett. Adj hozzá még néhányat.",
  ro: "O singură piesă analizată nu e o ținută. Mai adaugă câteva.",
  el: "Ένα κομμάτι δεν κάνει ντύσιμο. Πρόσθεσε μερικά ακόμα.",
  hr: "Jedan analizirani komad nije kombinacija. Dodaj još nekoliko.",
  sl: "En analiziran kos ni kombinacija. Dodaj jih še nekaj.",
  bg: "Една анализирана дреха не прави тоалет. Добави още няколко.",
  ca: "Una sola peça analitzada no és un conjunt. Afegeix-ne unes quantes més.",
  uk: "Одна проаналізована річ — ще не образ. Додай ще кілька.",
  ru: "Одна проанализированная вещь — ещё не образ. Добавь ещё несколько.",
  tr: "Tek bir analiz edilmiş parça kombin değildir. Birkaç tane daha ekle.",
  "zh-Hans": "只有一件单品，搭不成穿搭。再添加几件。",
  "zh-Hant": "只有一件單品，搭不成穿搭。再新增幾件。",
  id: "Satu barang yang dianalisis belum jadi outfit. Tambahkan beberapa lagi.",
  ms: "Satu helai yang dianalisis belum jadi gaya. Tambah beberapa lagi.",
  th: "ชิ้นเดียวยังจัดเป็นชุดไม่ได้ เพิ่มอีกสักหน่อย",
  vi: "Một món đã phân tích chưa thành bộ đồ. Thêm vài món nữa.",
  hi: "एक कपड़े से आउटफ़िट नहीं बनता। कुछ और जोड़ो।",
  he: "פריט אחד שנותח הוא עוד לא לוק. הוסף עוד כמה.",
};

// "Nothing here holds together yet. Add pieces that pair."
const NOTHING_COHERES: Record<Language, string> = {
  en: "Nothing here holds together yet. Add pieces that pair.",
  fr: "Rien ne s'accorde ici pour l'instant. Ajoute des pièces qui vont ensemble.",
  es: "Aquí todavía nada combina. Añade prendas que peguen entre sí.",
  pt: "Aqui ainda nada combina. Adicione peças que conversem entre si.",
  de: "Hier passt noch nichts zusammen. Füge Teile hinzu, die harmonieren.",
  ar: "لا شيء ينسجم هنا بعد. أضف قطعًا تتناسق معًا.",
  ja: "まだ何もまとまりません。組み合わせられるアイテムを追加してください。",
  ko: "아직 어울리는 조합이 없습니다. 서로 어울리는 아이템을 추가하세요.",
  it: "Qui ancora niente sta insieme. Aggiungi capi che si abbinano.",
  nl: "Hier past nog niets bij elkaar. Voeg stukken toe die samengaan.",
  pl: "Nic tu jeszcze do siebie nie pasuje. Dodaj rzeczy, które się łączą.",
  sv: "Inget här hänger ihop än. Lägg till plagg som passar ihop.",
  da: "Intet her hænger sammen endnu. Tilføj ting, der passer sammen.",
  nb: "Ingenting her henger sammen ennå. Legg til plagg som passer sammen.",
  fi: "Mikään ei vielä sovi yhteen. Lisää vaatteita, jotka sopivat yhteen.",
  cs: "Nic tu zatím k sobě neladí. Přidej kusy, které se k sobě hodí.",
  sk: "Nič tu zatiaľ k sebe neladí. Pridaj kusy, ktoré sa k sebe hodia.",
  hu: "Itt még semmi nem illik össze. Adj hozzá összeillő darabokat.",
  ro: "Aici încă nimic nu se leagă. Adaugă piese care se potrivesc.",
  el: "Τίποτα εδώ δεν δένει ακόμα. Πρόσθεσε κομμάτια που ταιριάζουν.",
  hr: "Ovdje još ništa ne ide zajedno. Dodaj komade koji se slažu.",
  sl: "Tu še nič ne gre skupaj. Dodaj kose, ki se ujemajo.",
  bg: "Тук още нищо не си пасва. Добави дрехи, които вървят заедно.",
  ca: "Aquí encara no lliga res. Afegeix peces que combinin.",
  uk: "Тут поки ніщо не поєднується. Додай речі, які пасують одна одній.",
  ru: "Здесь пока ничего не сочетается. Добавь вещи, которые подходят друг другу.",
  tr: "Burada henüz hiçbir şey uyuşmuyor. Birbirine uyan parçalar ekle.",
  "zh-Hans": "这里还搭不起来。添加能互相搭配的单品。",
  "zh-Hant": "這裡還搭不起來。新增能互相搭配的單品。",
  id: "Belum ada yang nyambung di sini. Tambahkan barang yang bisa dipadukan.",
  ms: "Belum ada yang sepadan di sini. Tambah helai yang boleh digandingkan.",
  th: "ยังไม่มีอะไรเข้ากันเลย เพิ่มชิ้นที่ใส่คู่กันได้",
  vi: "Ở đây chưa có gì hợp nhau. Thêm những món phối được với nhau.",
  hi: "यहाँ अभी कुछ भी मेल नहीं खाता। ऐसे कपड़े जोड़ो जो साथ जाएँ।",
  he: "שום דבר כאן עוד לא מתחבר. הוסף פריטים שהולכים יחד.",
};

// "You've used all {n} generations this cycle." — {n} substituted at call time.
const GENERATIONS_USED: Record<Language, string> = {
  en: "You've used all {n} generations on your plan.",
  fr: "Tu as utilisé tes {n} générations de ta formule.",
  es: "Has usado tus {n} generaciones de tu plan.",
  pt: "Você usou as suas {n} gerações do seu plano.",
  de: "Du hast alle {n} Generierungen deines Tarifs verbraucht.",
  ar: "لقد استخدمت كل الـ{n} عمليات توليد في خطتك.",
  ja: "プランの{n}回の生成をすべて使いました。",
  ko: "요금제의 생성 {n}회를 모두 사용했습니다.",
  it: "Hai usato tutte le {n} creazioni del tuo piano.",
  nl: "Je hebt alle {n} generaties van je abonnement gebruikt.",
  pl: "Wykorzystano wszystkie tworzenia z planu ({n}).",
  sv: "Du har använt alla {n} genereringar i din plan.",
  da: "Du har brugt alle {n} genereringer i dit abonnement.",
  nb: "Du har brukt alle {n} genereringer i abonnementet ditt.",
  fi: "Olet käyttänyt tilauksesi kaikki {n} luontia.",
  cs: "Vyčerpal jsi všechna tvoření ze svého plánu ({n}).",
  sk: "Vyčerpal si všetky tvorby zo svojho plánu ({n}).",
  hu: "Felhasználtad a csomagod mind a(z) {n} szettkészítését.",
  ro: "Ai folosit toate cele {n} generări din planul tău.",
  el: "Χρησιμοποίησες και τις {n} δημιουργίες του πλάνου σου.",
  hr: "Iskoristio si sva slaganja iz svog plana ({n}).",
  sl: "Porabil si vsa sestavljanja iz svojega paketa ({n}).",
  bg: "Използва всички {n} създавания от плана си.",
  ca: "Has fet servir les {n} generacions del teu pla.",
  uk: "Ти використав усі створення образів у своєму плані ({n}).",
  ru: "Ты использовал все сборки образов в своём плане ({n}).",
  tr: "Planındaki {n} kombin oluşturma hakkının hepsini kullandın.",
  "zh-Hans": "你已用完方案中的 {n} 次生成。",
  "zh-Hant": "你已用完方案中的 {n} 次生成。",
  id: "Kamu sudah memakai semua {n} pembuatan di paketmu.",
  ms: "Anda telah menggunakan kesemua {n} penjanaan dalam pelan anda.",
  th: "คุณใช้การสร้างครบ {n} ครั้งตามแพ็กเกจแล้ว",
  vi: "Bạn đã dùng hết {n} lượt tạo trong gói.",
  hi: "तुमने अपने प्लान के सभी {n} जनरेशन इस्तेमाल कर लिए।",
  he: "ניצלת את כל {n} היצירות בתוכנית שלך.",
};

// "You've used all {n} consultations on your plan." — {n} substituted at call time.
const SHOPPING_USED: Record<Language, string> = {
  en: "You've used all {n} consultations on your plan.",
  fr: "Tu as utilisé tes {n} consultations de ta formule.",
  es: "Has usado tus {n} consultas de tu plan.",
  pt: "Você usou as suas {n} consultas do seu plano.",
  de: "Du hast alle {n} Beratungen deines Tarifs verbraucht.",
  ar: "لقد استخدمت كل الـ{n} استشارات في خطتك.",
  ja: "プランの{n}回の相談をすべて使いました。",
  ko: "요금제의 상담 {n}회를 모두 사용했습니다.",
  it: "Hai usato tutte le {n} consulenze del tuo piano.",
  nl: "Je hebt alle {n} consulten van je abonnement gebruikt.",
  pl: "Wykorzystano wszystkie porady z planu ({n}).",
  sv: "Du har använt alla {n} shoppingråd i din plan.",
  da: "Du har brugt alle {n} shoppingråd i dit abonnement.",
  nb: "Du har brukt alle {n} shoppingråd i abonnementet ditt.",
  fi: "Olet käyttänyt tilauksesi kaikki {n} ostosneuvoa.",
  cs: "Vyčerpal jsi všechny rady ze svého plánu ({n}).",
  sk: "Vyčerpal si všetky rady zo svojho plánu ({n}).",
  hu: "Felhasználtad a csomagod mind a(z) {n} tanácsát.",
  ro: "Ai folosit toate cele {n} consultații din planul tău.",
  el: "Χρησιμοποίησες και τις {n} συμβουλές του πλάνου σου.",
  hr: "Iskoristio si sve savjete iz svog plana ({n}).",
  sl: "Porabil si vse nasvete iz svojega paketa ({n}).",
  bg: "Използва всички {n} съвета от плана си.",
  ca: "Has fet servir les {n} consultes del teu pla.",
  uk: "Ти використав усі поради у своєму плані ({n}).",
  ru: "Ты использовал все советы в своём плане ({n}).",
  tr: "Planındaki {n} danışmanlık hakkının hepsini kullandın.",
  "zh-Hans": "你已用完方案中的 {n} 次咨询。",
  "zh-Hant": "你已用完方案中的 {n} 次諮詢。",
  id: "Kamu sudah memakai semua {n} konsultasi di paketmu.",
  ms: "Anda telah menggunakan kesemua {n} konsultasi dalam pelan anda.",
  th: "คุณใช้คำปรึกษาครบ {n} ครั้งตามแพ็กเกจแล้ว",
  vi: "Bạn đã dùng hết {n} lượt tư vấn trong gói.",
  hi: "तुमने अपने प्लान की सभी {n} सलाह इस्तेमाल कर लीं।",
  he: "ניצלת את כל {n} הייעוצים בתוכנית שלך.",
};

// " Upgrade for more." — appended (with a leading space) when checkout is open.
const UPGRADE_FOR_MORE: Record<Language, string> = {
  en: " Upgrade for more.",
  fr: " Passe à l'offre supérieure pour plus.",
  es: " Mejora tu plan para más.",
  pt: " Faça upgrade para mais.",
  de: " Upgrade für mehr.",
  ar: " ارتقِ بخطتك للمزيد.",
  ja: " さらに使うにはアップグレードを。",
  ko: " 더 사용하려면 업그레이드하세요.",
  it: " Passa a un piano superiore per averne di più.",
  nl: " Upgrade voor meer.",
  pl: " Zmień plan, aby mieć więcej.",
  sv: " Uppgradera för mer.",
  da: " Opgrader for mere.",
  nb: " Oppgrader for mer.",
  fi: " Päivitä saadaksesi lisää.",
  cs: " Přejdi na vyšší plán pro víc.",
  sk: " Prejdi na vyšší plán pre viac.",
  hu: " Válts nagyobb csomagra a többért.",
  ro: " Treci la un plan superior pentru mai mult.",
  el: " Αναβάθμισε για περισσότερα.",
  hr: " Nadogradi za više.",
  sl: " Nadgradi za več.",
  bg: " Надгради за повече.",
  ca: " Millora el pla per tenir-ne més.",
  uk: " Перейди на вищий план, щоб мати більше.",
  ru: " Перейди на план выше, чтобы получить больше.",
  tr: " Daha fazlası için yükselt.",
  "zh-Hans": " 升级获取更多。",
  "zh-Hant": " 升級取得更多。",
  id: " Upgrade untuk lebih banyak.",
  ms: " Naik taraf untuk lebih.",
  th: " อัปเกรดเพื่อใช้ได้มากขึ้น",
  vi: " Nâng cấp để có thêm.",
  hi: " और के लिए अपग्रेड करो।",
  he: " שדרג לעוד.",
};

export function thinWardrobeGap(lang: Language): string {
  return THIN_WARDROBE[lang] ?? THIN_WARDROBE.en;
}

export function nothingCoheresGap(lang: Language): string {
  return NOTHING_COHERES[lang] ?? NOTHING_COHERES.en;
}

export function generationsUsed(lang: Language, n: number, upgrade: boolean): string {
  const base = (GENERATIONS_USED[lang] ?? GENERATIONS_USED.en).replace("{n}", String(n));
  return upgrade ? base + (UPGRADE_FOR_MORE[lang] ?? UPGRADE_FOR_MORE.en) : base;
}

export function shoppingUsed(lang: Language, n: number, upgrade: boolean): string {
  const base = (SHOPPING_USED[lang] ?? SHOPPING_USED.en).replace("{n}", String(n));
  return upgrade ? base + (UPGRADE_FOR_MORE[lang] ?? UPGRADE_FOR_MORE.en) : base;
}
