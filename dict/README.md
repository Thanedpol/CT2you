# Dictionary data / ข้อมูลพจนานุกรม

The files in this folder (`dict/`) are the dictionary of the Thankful language site. They are built by
`tools/build-dict.py` from the open sources below: converted to JSON, shortened (a few senses per word),
split into small files, and linked across languages. The site's own code, glossary, lessons and dialogues
are not part of this data.

ไฟล์ในโฟลเดอร์นี้คือพจนานุกรมของเว็บ Thankful สร้างด้วย `tools/build-dict.py` จากข้อมูลเปิดด้านล่าง
โดยแปลงเป็น JSON ตัดให้สั้นลง (เก็บไม่กี่ความหมายต่อคำ) แบ่งเป็นไฟล์เล็ก และเชื่อมคำข้ามภาษา
โค้ดของเว็บ คลังศัพท์ บทเรียน และบทสนทนา ไม่รวมอยู่ในข้อมูลชุดนี้

## Licence / สัญญาอนุญาต

This dictionary data is distributed under the
[Creative Commons Attribution-ShareAlike 4.0 International licence (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/),
as CC-CEDICT, JMdict, JMnedict, Wiktionary and VOLUBILIS require for work built from them.
You may copy, change and share it, also commercially, if you credit the sources below and share your
version under the same licence. The parts that come from WordNet and CMUdict also carry the notices in `LICENSES/`,
which must stay with every copy.

ข้อมูลพจนานุกรมชุดนี้เผยแพร่ด้วยสัญญาอนุญาต CC BY-SA 4.0 ตามที่ CC-CEDICT, JMdict, JMnedict, Wiktionary และ VOLUBILIS
กำหนดไว้สำหรับงานที่สร้างจากข้อมูลของเขา ใครจะคัดลอก แก้ไข หรือเผยแพร่ต่อก็ได้ รวมถึงใช้เชิงพาณิชย์
ขอให้ระบุที่มาตามรายการด้านล่าง และเผยแพร่ฉบับของตนด้วยสัญญาเดียวกัน ส่วนที่มาจาก WordNet และ CMUdict ต้องแนบข้อความลิขสิทธิ์ใน `LICENSES/` ไปด้วยทุกครั้ง

## Sources / ที่มา

| Data | Source | Made by | Licence |
|---|---|---|---|
| English meanings, synonyms, antonyms | [Princeton WordNet 3.0](https://wordnet.princeton.edu/) | Princeton University | WordNet 3.0 licence, [LICENSES/Princeton-WordNet-3.0.txt](LICENSES/Princeton-WordNet-3.0.txt) |
| Thai translations of English meanings | [Thai WordNet](https://github.com/omwn/omw-data), via the Open Multilingual Wordnet | NICT | [LICENSES/Thai-WordNet.txt](LICENSES/Thai-WordNet.txt) |
| Chinese translations of English meanings | [Chinese Open Wordnet](https://github.com/omwn/omw-data), via the Open Multilingual Wordnet | Francis Bond, Shan Wang | [LICENSES/Chinese-Open-Wordnet.txt](LICENSES/Chinese-Open-Wordnet.txt) |
| Japanese translations of English meanings | [Japanese WordNet](https://github.com/omwn/omw-data), via the Open Multilingual Wordnet | NICT | [LICENSES/Japanese-WordNet.txt](LICENSES/Japanese-WordNet.txt) |
| English pronunciation (IPA) | [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict) | Carnegie Mellon University | BSD 2-Clause style, [LICENSES/CMUdict.txt](LICENSES/CMUdict.txt) |
| Chinese dictionary | [CC-CEDICT](https://cc-cedict.org/wiki/) | MDBG and CC-CEDICT editors | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Japanese dictionary | [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) | Electronic Dictionary Research and Development Group (EDRDG) | [EDRDG licence](https://www.edrdg.org/edrdg/licence.html), CC BY-SA 4.0 |
| Japanese names | [JMnedict](https://www.edrdg.org/enamdict/enamdict_doc.html) | EDRDG | [EDRDG licence](https://www.edrdg.org/edrdg/licence.html), CC BY-SA 4.0 |
| More English, Chinese and Japanese words, and translations | [Wiktionary](https://en.wiktionary.org/) | Wiktionary contributors | [CC BY-SA 4.0](https://en.wiktionary.org/wiki/Wiktionary:Copyrights) |
| Thai meanings of English, Chinese and Japanese words that had none | [Thai Wiktionary](https://th.wiktionary.org/) | Thai Wiktionary contributors | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Thai meanings of English and Chinese words that had none (after the Thai Wiktionary) | [VOLUBILIS Mundo](https://belisan-volubilis.blogspot.com/) | Belisan | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Wiktionary as machine-readable data | [kaikki.org](https://kaikki.org/dictionary/) | Tatu Ylonen, wiktextract | same as Wiktionary |
| English pronouns, prepositions, conjunctions, interjections, determiners | `data/dict-en-extra.json` | written and checked for Thankful | CC BY-SA 4.0 (with this folder) |

The JMdict and JMnedict files are the property of the Electronic Dictionary Research and Development Group,
and are used in conformance with the Group's [licence](https://www.edrdg.org/edrdg/licence.html).
The site updates them at least once a month (see `docs/DEVELOPMENT.md`).

Wiktionary data: Tatu Ylonen, "Wiktextract: Wiktionary as Machine-Readable Structured Data",
Proceedings of the 13th Conference on Language Resources and Evaluation (LREC), pp. 1317-1325, Marseille, 2022.
Each word that comes from Wiktionary links to its Wiktionary page, and each Thai meaning from the Thai Wiktionary to its page there.
