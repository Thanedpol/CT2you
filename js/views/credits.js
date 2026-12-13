// "Where the data comes from": every source of the dictionary, who made it, and its licence.
// The licences ask for this: CC BY-SA 4.0 (CC-CEDICT, JMdict, JMnedict, Wiktionary in English and Thai, VOLUBILIS) needs credit and a link
// to the licence, the WordNet licences need their copyright notice with every copy (dict/LICENSES/), and the
// EDRDG licence needs an acknowledgement with links to its documentation and licence.

import { esc } from '../util.js';
import { t, label } from '../i18n.js';

const CC_BY_SA = { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' };
const REPO = 'https://github.com/Thanedpol/CT2you/blob/main/dict/';
const notice = (file) => ({ name: 'licence', url: `${REPO}LICENSES/${file}` });

const SOURCES = [
  {
    name: 'Princeton WordNet 3.0', url: 'https://wordnet.princeton.edu/', by: 'Princeton University',
    use: { th: 'ความหมายภาษาอังกฤษ คำเหมือน คำตรงข้าม', en: 'English meanings, synonyms and antonyms' },
    licence: { ...notice('Princeton-WordNet-3.0.txt'), name: 'WordNet 3.0 License' },
  },
  {
    name: 'Thai WordNet', url: 'https://github.com/omwn/omw-data', by: 'NICT',
    use: { th: 'คำแปลไทยของความหมายภาษาอังกฤษ ผ่าน Open Multilingual Wordnet', en: 'Thai translations of English meanings, via the Open Multilingual Wordnet' },
    licence: { ...notice('Thai-WordNet.txt'), name: 'Thai WordNet License' },
  },
  {
    name: 'Chinese Open Wordnet', url: 'https://github.com/omwn/omw-data', by: 'Francis Bond, Shan Wang',
    use: { th: 'คำแปลจีนของความหมายภาษาอังกฤษ ผ่าน Open Multilingual Wordnet', en: 'Chinese translations of English meanings, via the Open Multilingual Wordnet' },
    licence: { ...notice('Chinese-Open-Wordnet.txt'), name: 'Chinese Open Wordnet License' },
  },
  {
    name: 'Japanese WordNet', url: 'https://github.com/omwn/omw-data', by: 'NICT',
    use: { th: 'คำแปลญี่ปุ่นของความหมายภาษาอังกฤษ ผ่าน Open Multilingual Wordnet', en: 'Japanese translations of English meanings, via the Open Multilingual Wordnet' },
    licence: { ...notice('Japanese-WordNet.txt'), name: 'Japanese WordNet License' },
  },
  {
    name: 'CMU Pronouncing Dictionary', url: 'https://github.com/cmusphinx/cmudict', by: 'Carnegie Mellon University',
    use: { th: 'คำอ่าน IPA ภาษาอังกฤษ', en: 'English pronunciation (IPA)' },
    licence: { name: 'CMUdict licence', url: 'https://github.com/cmusphinx/cmudict/blob/master/LICENSE' },
  },
  {
    name: 'CC-CEDICT', url: 'https://cc-cedict.org/wiki/', by: { th: 'MDBG และอาสาสมัคร CC-CEDICT', en: 'MDBG and the CC-CEDICT editors' },
    use: { th: 'พจนานุกรมจีน', en: 'The Chinese dictionary' },
    licence: CC_BY_SA,
  },
  {
    name: 'JMdict', url: 'https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project', by: 'Electronic Dictionary Research and Development Group (EDRDG)',
    use: { th: 'พจนานุกรมญี่ปุ่น', en: 'The Japanese dictionary' },
    licence: { name: 'EDRDG Licence (CC BY-SA 4.0)', url: 'https://www.edrdg.org/edrdg/licence.html' },
  },
  {
    name: 'JMnedict', url: 'https://www.edrdg.org/enamdict/enamdict_doc.html', by: 'Electronic Dictionary Research and Development Group (EDRDG)',
    use: { th: 'ชื่อคน นามสกุล และชื่อสถานที่ภาษาญี่ปุ่น', en: 'Japanese personal, family and place names' },
    licence: { name: 'EDRDG Licence (CC BY-SA 4.0)', url: 'https://www.edrdg.org/edrdg/licence.html' },
  },
  {
    name: 'Wiktionary', url: 'https://en.wiktionary.org/', by: { th: 'ผู้เขียน Wiktionary', en: 'Wiktionary contributors' },
    use: { th: 'คำอังกฤษ จีน และญี่ปุ่นเพิ่มเติม พร้อมคำแปล ทุกคำมีลิงก์ไปหน้าของคำนั้นใน Wiktionary', en: 'More English, Chinese and Japanese words and their translations; every such word links to its Wiktionary page' },
    licence: { name: 'CC BY-SA 4.0', url: 'https://en.wiktionary.org/wiki/Wiktionary:Copyrights' },
  },
  {
    name: 'Wiktionary ภาษาไทย', url: 'https://th.wiktionary.org/', by: { th: 'ผู้เขียน Wiktionary ภาษาไทย', en: 'Thai Wiktionary contributors' },
    use: { th: 'คำแปลไทยของคำอังกฤษ จีน และญี่ปุ่นที่ยังไม่มีคำแปลไทย ทุกคำมีลิงก์ไปหน้าของคำนั้น', en: 'Thai meanings for English, Chinese and Japanese words that had none; every such word links to its page' },
    licence: CC_BY_SA,
  },
  {
    name: 'VOLUBILIS Mundo', url: 'https://belisan-volubilis.blogspot.com/', by: 'Belisan',
    use: { th: 'คำแปลไทยของคำอังกฤษและจีนที่ยังไม่มีคำแปลไทย', en: 'Thai meanings for English and Chinese words that had none' },
    licence: CC_BY_SA,
  },
  {
    name: 'kaikki.org · wiktextract', url: 'https://kaikki.org/dictionary/', by: 'Tatu Ylonen',
    use: { th: 'แปลง Wiktionary เป็นข้อมูลที่โปรแกรมอ่านได้', en: 'Wiktionary as machine-readable data' },
    licence: { name: 'CC BY-SA 4.0', url: 'https://kaikki.org/dictionary/' },
  },
];

const text = (v) => (typeof v === 'string' ? v : label(v));

export function render(el) {
  el.innerHTML = `
    <header class="view-head">
      <h1>${esc(t('credits.title'))}</h1>
      <p class="lead">${esc(t('credits.lead'))}</p>
    </header>
    <section class="credits">
      <h2>${esc(t('credits.dictTitle'))}</h2>
      <ul class="credits-list plain">
        ${SOURCES.map((s) => `
          <li>
            <h3><a href="${s.url}" target="_blank" rel="noopener">${esc(s.name)}</a></h3>
            <p>${esc(text(s.use))}</p>
            <dl>
              <div><dt>${esc(t('credits.by'))}</dt><dd>${esc(text(s.by))}</dd></div>
              <div><dt>${esc(t('credits.licence'))}</dt><dd><a href="${s.licence.url}" target="_blank" rel="noopener">${esc(s.licence.name === 'licence' ? t('credits.notice') : s.licence.name)}</a></dd></div>
            </dl>
          </li>`).join('')}
      </ul>
      <p>${esc(t('credits.edrdg'))}</p>
      <p>${esc(t('credits.cite'))} Tatu Ylonen, “Wiktextract: Wiktionary as Machine-Readable Structured Data”, LREC 2022, pp. 1317–1325.</p>
    </section>
    <section class="credits">
      <h2>${esc(t('credits.ourTitle'))}</h2>
      <p>${esc(t('credits.dictLicence'))}
        <a href="${CC_BY_SA.url}" target="_blank" rel="noopener">CC BY-SA 4.0</a> ·
        <a href="${REPO}README.md" target="_blank" rel="noopener">${esc(t('credits.dictFiles'))}</a></p>
      <p>${esc(t('credits.own'))}</p>
    </section>`;
}
