# CT2You สำหรับนักพัฒนา

โครงสร้างโค้ด รูปแบบข้อมูล และวิธีดูแลระบบ ภาพรวมของแพลตฟอร์มอยู่ใน [README](../README.md)
เป็น static site ล้วน ไม่มี build step ไม่มี dependency

## รันในเครื่อง

ES modules ต้องเปิดผ่าน HTTP (เปิดไฟล์ตรง ๆ แบบ `file://` จะโหลด module ไม่ได้)

```powershell
python -m http.server 5180 --bind 127.0.0.1
```

แล้วเปิด http://127.0.0.1:5180

## โครงสร้าง

```
index.html            โครงหน้า header / nav / main > article#view / footer, dialog, toast
sw.js                 service worker เก็บไฟล์เว็บไว้ในเครื่องให้ใช้ออฟไลน์ได้ (รายการไฟล์สร้างด้วย tools/build-sw.mjs)
manifest.webmanifest  ข้อมูลสำหรับติดตั้งเป็นแอป (ชื่อ สี ไอคอน)
icons/                ไอคอนแอป svg, 192, 512, maskable 512 และ apple-touch-icon 180
css/
  tokens.css          สีแบรนด์ Thankful, ฟอนต์, ขนาด (light-dark สำหรับธีมสว่าง/มืด)
  base.css            reset, typography, header, nav (มือถือเป็น bottom tab), footer
  components.css      ปุ่ม, chip, panel, คำ+คำอ่าน (ruby), dialog, toast
  views.css           layout ของแต่ละหน้าในแอป
  mascot.css          ปิ๊ป มาสคอต: ลอย กะพริบตา โบกมือ พูด (CSS ล้วน ปิดเองเมื่อผู้ใช้ตั้ง reduced motion)
  home.css            หน้าแรก: hero, แถบคำเลื่อน, การ์ดคำอ่าน, เส้นทาง 3 สถานี, หมวด
js/
  app.js              boot, hash router (#home #path #practice #talk #glossary #dict #journey, ลิงก์เก่า #words ส่งต่อไป #glossary, พารามิเตอร์ต่อท้ายด้วย /), click delegation กลาง
  i18n.js             ข้อความหน้าเว็บ ไทย/อังกฤษ
  store.js            state + localStorage  ← จุดเปลี่ยนไปใช้ backend (read/write)
  srs.js              spaced repetition (Leitner 7 กล่อง), แผน 4 สัปดาห์, สร้างชุดฝึก  — pure functions
  data.js             โหลด data/terms.json, index, ค้นหา, โหลด data/dialogues.json ตอนเปิดหน้าบทสนทนา  ← จุดเปลี่ยนไปใช้ API (DATA_URL)
  dict.js             โหลดพจนานุกรมใหญ่ใน dict/ ทีละไฟล์ (shard) ตามตัวอักษรที่ค้น
  pron.js             พินอินสีตามวรรณยุกต์, ฟุริงานะ, ตรวจคำตอบ, เทียบเสียงพูด
  speech.js           เสียงอ่าน (browser voice → Claude tts) และ dictation
  offline.js          ลงทะเบียน sw.js และบอกสถานะออฟไลน์ที่ header
  components.js       HTML builder ที่ใช้ซ้ำ, dialog รายละเอียดคำ
  patterns-core.js    ใส่คำลงช่องว่างของแบบประโยค ใช้ทั้งหน้าเว็บและ validate-patterns
  bands.js            ระดับของบทไวยากรณ์ CEFR (อังกฤษ) HSK 3.0 (จีน) JLPT (ญี่ปุ่น) และระดับ 1–3 ที่แต่ละระดับนับเป็น ใช้ทั้งหน้าเว็บและ validate-grammar
  util.js             escape, วันที่แบบ local, levenshtein
  mascot.js           SVG ของปิ๊ป + ให้ตามองตามเมาส์ + ท่าพูดตอนเล่นเสียง
  views/              home.js, path.js, practice.js, talk.js, glossary.js, dict.js, journey.js
                      talk.js   บทสนทนา: อ่านและฟัง / ฝึกตอบ (ผู้เรียนเป็นฝ่าย b เลือกคำตอบจาก 3 ตัวเลือก ฟัง แล้วพูดตาม)
                      patterns.js แบบประโยคตามสถานการณ์ (แท็บที่สามในหน้าฝึก #practice/patterns) แตะคำใต้ประโยคเพื่อสลับคำ
                      grammar.js พื้นฐานและไวยากรณ์ อังกฤษ จีน ญี่ปุ่น (แท็บในหน้าฝึก #practice/grammar) มีแบบทดสอบท้ายบท
                      glossary.js คลังศัพท์: แท็บค้นหา (คลังศัพท์ กรองหมวด ระดับ ภาษาที่แสดง ฝึกผลลัพธ์เป็นชุด หรือพจนานุกรม) และแท็บ "คำของฉัน" (คำที่กดดาว + การ์ดทบทวนคำจากพจนานุกรม)
data/terms.json       คลังศัพท์ที่คัดเอง แบ่งหมวดและกลุ่ม พร้อมคำอธิบายและตัวอย่าง 4 ภาษา
data/dialogues.json   บทสนทนา 4 ภาษาทุกหมวด (หมวดละ 3 บท ระดับ 1–3)
data/patterns.json    แบบประโยคตามสถานการณ์ 4 ภาษา คำในช่องว่างดึงจาก terms.json
data/grammar.json     บทเรียนพื้นฐาน (b) และไวยากรณ์ (g) อังกฤษ 91 จีน 114 ญี่ปุ่น 110 บท
dict/                 พจนานุกรมอังกฤษ จีนตัวย่อ ญี่ปุ่น (สร้างด้วย tools/build-dict.py ห้ามแก้มือ)
tools/
  validate-terms.mjs  ตรวจ data/terms.json และไฟล์ batch
  merge-terms.mjs     รวมไฟล์ batch เข้า terms.json (ตัดคำซ้ำ เขียนคำละบรรทัด)
  validate-dialogues.mjs  ตรวจ data/dialogues.json (จีนตัวย่อ พินอินครบทุกตัวอักษร คานะ โรมาจิ คำอ่านไทย)
  merge-dialogues.mjs รวมไฟล์บทสนทนาเข้า data/dialogues.json
  validate-grammar.mjs / merge-grammar.mjs  ตรวจและรวมบทเรียนไวยากรณ์
  validate-patterns.mjs / merge-patterns.mjs  ตรวจและรวมแบบประโยค (ตรวจประโยคที่ใส่คำแล้วทุกคำ ทุกภาษา)
  build-dict.py       แปลงข้อมูลเปิดเป็น dict/
  build-thai-index.mjs  สร้างดัชนีค้นด้วยความหมายไทย (dict/th/) ใหม่จาก dict/en/ ไม่ต้องใช้ไฟล์ต้นทาง
  build-sw.mjs        เขียนรายการไฟล์ที่ sw.js เก็บไว้ใช้ออฟไลน์ และตั้งเวอร์ชันจาก hash ของไฟล์ (รันก่อน deploy ทุกครั้ง)
```

แต่ละ view export `render(el, ctx)` และอาจมี `onEnter()`, `onLeave()`, `onKey(e)`, `fullBleed`
(`fullBleed = true` ทำให้ router ไม่ใส่ `.wrap` ที่ article เพื่อให้ section กว้างเต็มจอ)
หน้าแรกมี timer, IntersectionObserver และ pointer listener ทั้งหมดถูกเก็บใน `teardown` แล้วล้างใน `onLeave()` และก่อน render ใหม่
router ล้าง handler (`el.onclick` ฯลฯ) ก่อน render ทุกครั้ง จึงไม่มี listener ซ้อน

กติกาของ router (อยู่ใน `js/app.js`):
- เปลี่ยนพารามิเตอร์ใน view เดิม (`#talk/a` → `#talk/b`) ก็เรียก `onLeave()` ด้วย เสียงพูด ไมค์ และ timer ของหน้าเดิมต้องหยุดใน `onLeave()`
- `render()` ห่อด้วย try/catch ถ้า view พังจะขึ้นหน้า "หน้านี้เปิดไม่ได้" พร้อมปุ่มกลับหน้าแรก ไม่ทิ้งปุ่มที่กดไม่ได้ไว้
- โฟกัสจัดที่เดียว ถ้าปุ่มหรือช่องที่ผู้ใช้เพิ่งกดยังอยู่และกดได้ โฟกัสจะอยู่ที่เดิม ถ้าหายไปหรือถูกปิด (เช่นตอบแล้ว) จะไปที่ `data-autofocus` และถ้า `data-autofocus` อยู่บนหัวข้อ (ขั้นใหม่ของ wizard) จะไปที่หัวข้อเสมอ view ไม่ต้องเรียก `.focus()` เอง
- งานที่โหลดช้า (`.then` / `.catch`) ต้องเช็ก `location.hash` ก่อนเขียนลง `el` เพราะผู้ใช้อาจไปหน้าอื่นแล้ว

## Schema ของคำศัพท์

```json
{
  "id": "ai-03", "domain": "ai", "level": 2,
  "en": { "text": "large language model", "ipa": "lɑːrdʒ ˈlæŋɡwɪdʒ ˈmɑːdl", "say": "ลาร์จ แลง-กวิจ มอ-เดิ้ล" },
  "th": { "text": "โมเดลภาษาขนาดใหญ่", "rom": "moo-deen paa-sǎa kà-nàat-yài" },
  "zh": { "text": "大语言模型", "pinyin": "dà yǔ yán mó xíng" },
  "ja": { "text": "大規模言語モデル", "kana": "だいきぼげんごモデル", "romaji": "daikibo gengo moderu" },
  "explain": { "th": "อธิบายแบบเป็นกันเอง", "en": "plain explanation" },
  "example": {
    "en": "...", "th": "...", "zh": "...", "ja": "...",
    "say": "คำอ่านประโยคอังกฤษเป็นอักษรไทย", "pinyin": "...", "kana": "...", "romaji": "..."
  },
  "note": { "th": "...", "en": "..." },
  "source": { "title": "...", "url": "https://...", "date": "YYYY-MM-DD" }
}
```

กติกาที่ต้องรักษาเมื่อเพิ่มคำ

- `zh.pinyin` เว้นวรรคทีละพยางค์ และจำนวนพยางค์ต้องเท่ากับจำนวนตัวจีน (ชื่อคนที่มี `·` ให้ใส่ `·` ในพินอินตรงตำแหน่งเดียวกัน)
- `ja.kana` ใส่เฉพาะคำที่มีคันจิ คำที่เป็นคานะล้วนให้เว้นว่าง
- `th.rom` ใช้ระบบ Paiboon (ก = g, ป = bp, ต = dt) พร้อมเครื่องหมายวรรณยุกต์
- `explain`, `example`, `note`, `source` ไม่บังคับ; `source.url` ต้องขึ้นต้นด้วย `https://`
- `example.zh` ใช้จีนตัวย่อเท่านั้น
- ประโยคตัวอย่างต้องมีคำอ่านครบ (แสดงใต้ประโยค)
  - `say`: ประโยคอังกฤษเขียนเป็นอักษรไทย แบบเดียวกับ `en.say`
  - `pinyin`: หนึ่งพยางค์ต่อหนึ่งตัวจีน ไม่มีเครื่องหมายวรรคตอน เขียน 一/不 ตามเสียงที่พูดจริง (yí gè, bú shì) ตัวอักษรละตินหรือตัวเลขในประโยค (SIM, PM2.5) คัดลอกมาเป็นคำเดียวตามเดิม
  - `kana`: ประโยคญี่ปุ่นทั้งประโยคเป็นคานะ ไม่มีคันจิ
  - `romaji`: เฮปเบิร์นพร้อมขีดเสียงยาว (ō, ū) ชื่อสถานที่ขึ้นต้นด้วยตัวใหญ่
- คำอังกฤษเดียวกันอยู่สองหมวดได้เมื่อความหมายต่างกัน (date ผลไม้ / date วันที่) ให้เพิ่มคำนั้นใน `tools/keep-both.mjs`
- ย้ายคำไปหมวดอื่นแล้ว id เปลี่ยน ให้ใส่ `"moved": { "id เก่า": "id ใหม่" }` ไว้บนสุดของ terms.json แอปจะย้ายดาวและประวัติการทวนของผู้เรียนไปที่ id ใหม่เอง ห้ามใช้ id เก่าซ้ำ

ตรวจไฟล์ได้ด้วย

```powershell
node tools/validate-terms.mjs
```

## พจนานุกรม (dict/)

หน้า `#dict` ค้นได้ 3 ภาษา และเปิดหน้าคำ `#dict/<en|zh|ja>/<คำ>` ที่มีความหมาย ตัวอย่างประโยค คำที่ความหมายเหมือนและตรงข้าม (กดต่อได้) และคำแปลไทย/จีน/ญี่ปุ่น
ถ้าคำนั้นมีในคลังศัพท์ด้วย จะมีปุ่มเปิดคำอธิบายภาษาไทยแบบเต็ม

| ภาษา | ที่มา | สัญญาอนุญาต |
|---|---|---|
| อังกฤษ ความหมาย คำเหมือน คำตรงข้าม | Princeton WordNet 3.0 | WordNet License |
| คำแปลไทย จีน ญี่ปุ่นของ WordNet | Open Multilingual Wordnet (Thai WordNet, Chinese Open Wordnet, Japanese WordNet) | NICT / wordnet licenses |
| IPA อังกฤษ | CMU Pronouncing Dictionary | BSD-2-Clause |
| จีน (ตัวย่อเท่านั้น) | CC-CEDICT | CC BY-SA 4.0 |
| ญี่ปุ่น | JMdict (EDRDG) | CC BY-SA 4.0 |

สร้างใหม่ ให้ดาวน์โหลดไฟล์ต้นทางไว้ในโฟลเดอร์แยก (ดูรายชื่อไฟล์ที่หัว `tools/build-dict.py`) แล้วรัน

```powershell
python -I tools/build-dict.py <โฟลเดอร์ไฟล์ต้นทาง>
```

กติกาการแบ่งไฟล์ (bucket) อยู่ทั้งใน `build-dict.py` และ `js/dict.js` แก้ต้องแก้คู่กัน

ดัชนีค้นด้วยความหมายไทย (`dict/th/`) เรียงคำอังกฤษตามลำดับนี้ เก็บคำละไม่เกิน 12 คำ
1. คู่คำที่คลังศัพท์ยืนยัน (คำ hammer ในคลังศัพท์แปลว่าค้อน)
2. คำไทยตรงตัว ก่อนคำที่ตัดคำนำหน้าออก (ผู้เรียน → เรียน)
3. คำที่ความหมายหลักเป็นคำไทยนั้น
4. คำที่มีหลายความหมายก่อน (มักเป็นคำที่ใช้บ่อย)

ถ้าแก้คลังศัพท์มาก ๆ หรือเปลี่ยนกติกา ให้สร้างดัชนีใหม่ด้วย `node tools/build-thai-index.mjs` (กติกาเดียวกับใน `build-dict.py`)

## Schema ของบทสนทนา

```json
{
  "id": "food-d1", "domain": "food", "level": 1,
  "title": { "th": "…", "en": "…" }, "scene": { "th": "…", "en": "…" },
  "roles": { "a": { "th": "แม่ค้า", "en": "Vendor" }, "b": { "th": "ลูกค้า", "en": "Customer" } },
  "lines": [
    { "who": "a",
      "en": { "text": "…" }, "th": { "text": "…", "rom": "…" },
      "zh": { "text": "…", "pinyin": "…" }, "ja": { "text": "…", "kana": "…", "romaji": "…" } }
  ]
}
```

ฝ่าย a เปิดบทเสมอ ฝ่าย b คือผู้เรียนในโหมดฝึกตอบ (อย่างน้อย 3 ประโยค) ตัวเลือกผิดดึงจากประโยคของฝ่าย b ในหมวดอื่น
พินอินต้องมี 1 พยางค์ต่ออักษรจีน 1 ตัว ตรวจด้วย

```powershell
node tools/validate-dialogues.mjs
```

## Schema ของแบบประโยค

```json
{
  "situations": [ { "id": "way", "label": { "th": "ถามทาง", "en": "Asking the way" }, "lead": { "th": "…", "en": "…" } } ],
  "patterns": [ {
    "id": "way-01", "sit": "way", "level": 1,
    "use": { "th": "…", "en": "…" }, "slot": { "th": "สถานที่", "en": "a place" }, "note": { "th": "…", "en": "…" },
    "en": { "text": "Excuse me, where is {x}?", "say": "… {x}" }, "th": { "text": "…{x}…", "rom": "… {x} …" },
    "zh": { "text": "请问，{x}在哪里？", "pinyin": "qǐng wèn {x} zài nǎ lǐ" }, "ja": { "text": "…{x}…", "kana": "…", "romaji": "…" },
    "fill": [ { "term": "travel-05", "en": { "text": "the train station", "say": "เดอะ เทรน สเต-ชั่น" } } ]
  } ]
}
```

`{x}` คือช่องว่าง มีครั้งเดียวในทุกข้อความและคำอ่าน คำในช่องว่าง (3–8 คำ) อ้าง id ใน terms.json แล้วเขียนทับเฉพาะภาษาที่ประโยคต้องใช้รูปอื่น เช่น คำนำหน้านามอังกฤษ ลักษณนามจีน
ประโยคที่ไม่มีช่องว่างไม่ต้องมี `slot` และ `fill` ภาษาไทยไม่ลงท้าย ครับ/ค่ะ (หน้าเว็บบอกผู้เรียนเอง) ตรวจด้วย

```powershell
node tools/validate-patterns.mjs
```

## ระดับ และการค้นพจนานุกรม

- บทไวยากรณ์มี `band` ตามมาตรฐานของภาษานั้น (A1–C2, HSK1–HSK6 และ HSK7-9, N5–N1) และ `level` ต้องตรงกับที่ `js/bands.js` กำหนด เช่น B1 และ B2 คือระดับ 2 หน้าไวยากรณ์จัดกลุ่มตาม band ส่วนตัวเลือกระดับ 1–3 ใช้กรอง
  ระดับจีนใช้รายการไวยากรณ์ใน《HSK考试大纲》ฉบับ 2025 (HSK 3.0 ใช้สอบตั้งแต่ ก.ค. 2026) ซึ่งรวมระดับ 7–9 เป็นรายการเดียว จึงเป็น band เดียว
  ระดับอังกฤษอิง British Council–EAQUALS Core Inventory ส่วน JLPT ไม่มีรายการไวยากรณ์ทางการ ใช้ระดับตามหนังสือเตรียมสอบหลัก (TRY!, 新完全マスター, 総まとめ) ถ้าเล่มต่างกันใช้ระดับที่ต่ำกว่า
- ผู้เรียนเลือกระดับได้ครั้งเดียว (`level` ใน state: 0 ทุกระดับ, 1–3) ใช้ร่วมกันในหน้าตั้งเส้นทาง ฝึกคำศัพท์ บทสนทนา และไวยากรณ์
  เปลี่ยนผ่าน `setLevel()` ใน `js/store.js` เท่านั้น ระดับ 1–3 จะเขียนลง `journey.level` ด้วยเพื่อให้แผนรายสัปดาห์ตามไป
- หน้าตั้งเส้นทาง (#journey) มี 4 คำถาม: ภาษาที่ฝึก (ภาษาที่แสดงความหมายตั้งจากภาษาหน้าเว็บ), เป้าหมายพร้อมหมวดที่แนะนำ, ระดับ, เวลาต่อวัน
  แล้วหน้าสรุปให้เลือกวิธีฝึกได้ตรงนั้น
- พจนานุกรมรับได้ทั้งคำและความหมาย: พิมพ์ AI ในแท็บจีนได้ 人工智能 พิมพ์ไทยในแท็บญี่ปุ่นได้คำญี่ปุ่น
  ทำงานโดยเชื่อมผ่านพจนานุกรมอังกฤษ (คำแปลจาก Open Multilingual Wordnet) และคำในคลังศัพท์ที่ตรงตัวขึ้นก่อน (`search()` ใน `js/dict.js`)

## เสียงและไมค์

- เสียงอ่าน: ใช้เสียงของเบราว์เซอร์ถ้ามีภาษานั้น ถ้าไม่มีและเปิดใน claude.ai จะใช้ความสามารถ `tts`
- ฝึกพูด: ใช้ความสามารถ `dictation` ของ claude.ai (Chrome หรือแอป Claude บนเดสก์ท็อป) ถ้าไม่มี แบบฝึกพูดจะถูกข้ามอัตโนมัติ
- ถ้าย้ายไป host เอง ให้แทน `startListening` ใน `speech.js` ด้วย Web Speech API (`SpeechRecognition`)

## ใช้ออฟไลน์

`sw.js` เก็บไฟล์ไว้ 3 ที่ (Cache Storage)
- `ct2you-site-<hash>`: ไฟล์เว็บและ data ทั้งหมด เก็บตั้งแต่เปิดครั้งแรก ดึงจากเน็ตก่อนเสมอ (ผู้ใช้ออนไลน์ได้ของใหม่ทันที) ถ้าเน็ตหลุดหรือช้าเกิน 4 วินาทีจึงใช้ของที่เก็บไว้
- `ct2you-dict-v1`: ไฟล์พจนานุกรมที่ผู้ใช้เคยค้น ใช้ของในเครื่องก่อนแล้วอัปเดตเบื้องหลัง เก็บไม่เกิน 400 ไฟล์
- `ct2you-fonts-v1`: Google Fonts ที่เบราว์เซอร์เคยโหลด

ชื่อ `ct2you-site-<hash>` มาจาก hash ของไฟล์ทั้งหมด แก้ไฟล์ไหนก็ตาม hash เปลี่ยน เบราว์เซอร์จะเก็บชุดใหม่แล้วลบชุดเก่าเอง
ถ้าลืมรัน `node tools/build-sw.mjs` ผู้ใช้ออนไลน์ยังได้ของใหม่ แต่หน้าที่ยังไม่ได้เปิดอาจเป็นของเก่าตอนออฟไลน์
ใน claude.ai (หน้าเว็บอยู่ใน frame) จะไม่ลงทะเบียน service worker
ตอนออฟไลน์ `speech.js` เลือกเสียงที่ติดตั้งในเครื่อง (`localService`) เพราะเสียงออนไลน์อย่าง "Google" ของ Chrome จะไม่ออกเสียง

## ความคืบหน้า

เก็บใน `localStorage` key `thankful-lingo:v1` ต่อเบราว์เซอร์ ถ้าจะ sync ข้ามเครื่อง เปลี่ยน `read()` / `write()` ใน `store.js`
เปิดหลายแท็บได้ แท็บที่เหลือจะโหลดค่าใหม่จาก event `storage` (ยกเว้นตอนกำลังทำชุดฝึก) ถ้าบันทึกไม่ได้ เช่นพื้นที่เต็มหรือหน้าต่างส่วนตัว จะขึ้นข้อความเตือนครั้งเดียว
ทุกการแก้ state ผ่าน `update()` ที่เดียว
คำจากคลังศัพท์ที่กดดาวอยู่ใน `starred` (id) ส่วนคำจากพจนานุกรมอยู่ใน `saved` (`{ lang, word, gist, seen, right }`)

## Deploy (GitHub Pages)

เป็นไฟล์ static ทั้งหมด ไม่ต้อง build แต่ต้องอัปเดตรายการไฟล์ออฟไลน์ก่อน push
ไฟล์ `.nojekyll` บอก Pages ให้เสิร์ฟไฟล์ตามที่เป็น

1. รัน `node tools/build-sw.mjs` แล้ว commit `sw.js` ด้วย (อัปเดตรายการไฟล์ที่เก็บไว้ใช้ออฟไลน์)
2. push ขึ้น branch `main`
3. ใน repo ไปที่ Settings → Pages → Build and deployment
4. Source เลือก Deploy from a branch, Branch เลือก `main` และโฟลเดอร์ `/ (root)` แล้วกด Save

บน GitHub Pages ไม่มีความสามารถ `tts` / `dictation` ของ claude.ai
เสียงอ่านจะใช้เสียงที่เครื่องมี ส่วนแบบฝึกพูดจะถูกข้ามจนกว่าจะเพิ่ม Web Speech API ใน `speech.js`
