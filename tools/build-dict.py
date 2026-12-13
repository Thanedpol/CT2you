"""Build the static dictionaries in dict/ from open data.

    python -I tools/build-dict.py <source-dir>              build everything
    python -I tools/build-dict.py <source-dir> --only en,ja  rebuild some dictionaries, keep the rest

Afterwards run node tools/build-thai-index.mjs (Thai search) and node tools/build-dict-browse.mjs (A-Z list).
English pronouns, prepositions, conjunctions, interjections and determiners are not in WordNet;
they come from data/dict-en-extra.json (hand-written, checked) and are put before the WordNet senses.

<source-dir> must hold:
  wn/dict/{data,index}.{noun,verb,adj,adv}   Princeton WordNet 3.0 (WNdb-3.0.tar.gz, extracted)
  wn-data-tha.tab  wn-data-cmn.tab  wn-data-jpn.tab   Open Multilingual Wordnet (Thai, Chinese, Japanese)
  cmudict.dict                                 CMU Pronouncing Dictionary
  cedict.txt.gz                                CC-CEDICT
  JMdict_e.gz                                  JMdict (English glosses)
  JMnedict.xml.gz                              JMnedict (Japanese names), optional
  wikt-en.jsonl.gz  wikt-zh.jsonl.gz  wikt-ja.jsonl.gz   Wiktionary from kaikki.org, optional
                                               (kaikki.org-dictionary-<Language>.jsonl, saved gzipped)
  wikt-th.jsonl.gz                             the Thai Wiktionary from kaikki.org (thwiktionary
                                               raw-wiktextract-data.jsonl, saved gzipped), optional
  volubilis-mundo.xlsx                         VOLUBILIS Mundo (belisan-volubilis.blogspot.com), optional

Output (all JSON, UTF-8, compact):
  dict/meta.json                 counts, bucket lists, credits
  dict/en/<key>.json             { word: entry }         key = first 2 (or 3) letters
  dict/th/<hex>.json             { thai: [english] }     Thai search into English, key = first char
  dict/zh/c/<n>.json             { simplified: entry }   n = first char code % 256
  dict/zh/p/<key>.json           { pinyinKey: [simplified] }
  dict/ja/c/<n>.json             { headword: [entry] }   n = first char code % 256
  dict/ja/r/<key>.json           { romajiKey: [headword] }
  dict/ja/k/<n>.json             { hiraganaReading: [headword] }  n = first char code % 256; words, then names
  dict/ja/nc/<n>.json            { headword: [[reading, romaji, types, gloss?, th?]] }  JMnedict names
  dict/ja/n/<key>.json           { romajiKey: [headword] }   names only (ja/r is words only: the A-Z list)
Wiktionary adds only words the other sources lack; such entries carry "w": 1 (credit and link).
The Thai Wiktionary, then VOLUBILIS, add Thai meanings only to words without Thai; they carry "thw" or
"thv" (credit and link).
The bucket rules are mirrored in js/dict.js; change both together.
"""

import gzip
import html
import json
import re
import shutil
import sys
import unicodedata
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

SRC = Path(sys.argv[1])
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'dict'

MAX_SENSES_PER_POS = 4
MAX_SYN = 8
MAX_ANT = 5
MAX_TR = 3
SPLIT_AT = 1500          # a 2-letter bucket larger than this is split into 3-letter buckets


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))


def uniq(seq, limit=None, skip=()):
    out, seen = [], set(skip)
    for x in seq:
        if x and x not in seen:
            seen.add(x)
            out.append(x)
            if limit and len(out) >= limit:
                break
    return out


# ---------- shared bucket keys (mirrored in js/dict.js) ----------

def latin_key(s):
    s = unicodedata.normalize('NFD', s.lower())
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return ''.join(c if 'a' <= c <= 'z' else '_' for c in s if not c.isspace())


WINDOWS_RESERVED = {'con', 'prn', 'aux', 'nul'}


def bucket_file(bucket):
    """File name for a bucket; Windows cannot hold con.json and friends, so those get a '-'."""
    return f'{bucket}-.json' if bucket in WINDOWS_RESERVED else f'{bucket}.json'


def prefix_buckets(keys):
    """Map each key to a 2-letter bucket, splitting crowded buckets into 3 letters."""
    two = defaultdict(list)
    for k in keys:
        two[(k + '__')[:2]].append(k)
    split = sorted(b for b, ks in two.items() if len(ks) > SPLIT_AT)
    bucket_of = {}
    for b, ks in two.items():
        for k in ks:
            bucket_of[k] = (k + '___')[:3] if b in split else b
    return bucket_of, split


def romaji_key(s):
    k = latin_key(s).replace('_', '')
    for a, b in (('ou', 'o'), ('oo', 'o'), ('uu', 'u'), ('aa', 'a'), ('ii', 'i'), ('ee', 'e')):
        k = k.replace(a, b)
    return k


# ---------- kana to romaji (Hepburn) ----------

KANA = {
    'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
    'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko', 'が': 'ga', 'ぎ': 'gi', 'ぐ': 'gu', 'げ': 'ge', 'ご': 'go',
    'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so', 'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo',
    'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to', 'だ': 'da', 'ぢ': 'ji', 'づ': 'zu', 'で': 'de', 'ど': 'do',
    'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no',
    'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho', 'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo',
    'ぱ': 'pa', 'ぴ': 'pi', 'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po',
    'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo',
    'や': 'ya', 'ゆ': 'yu', 'よ': 'yo', 'ら': 'ra', 'り': 'ri', 'る': 'ru', 'れ': 're', 'ろ': 'ro',
    'わ': 'wa', 'ゐ': 'i', 'ゑ': 'e', 'を': 'o', 'ん': 'n', 'ゔ': 'vu',
    'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o',
}
SMALL_Y = {'ゃ': 'a', 'ゅ': 'u', 'ょ': 'o'}
MACRON = {'a': 'ā', 'i': 'ī', 'u': 'ū', 'e': 'ē', 'o': 'ō'}
FOREIGN = {'ぁ': 'a', 'ぃ': 'i', 'ぇ': 'e', 'ぉ': 'o'}


def to_hira(s):
    return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


def kana_to_romaji(text):
    s = to_hira(text)
    out = []
    i = 0
    while i < len(s):
        c = s[i]
        nxt = s[i + 1] if i + 1 < len(s) else ''
        if c == 'っ':
            r = kana_to_romaji(s[i + 1:i + 3])[:1] if nxt else ''
            out.append('t' if r == 'c' else r)
            i += 1
            continue
        if c == 'ー':
            # Katakana long vowel: put a macron on the vowel before it (コーヒー -> kōhī).
            for j in range(len(out) - 1, -1, -1):
                if out[j]:
                    if out[j][-1] in MACRON:
                        out[j] = out[j][:-1] + MACRON[out[j][-1]]
                    break
            i += 1
            continue
        base = KANA.get(c)
        if base is None:
            out.append(c if c.isascii() else '')
            i += 1
            continue
        if nxt in SMALL_Y and base.endswith('i') and len(base) > 1:
            stem = base[:-1]
            if stem in ('sh', 'ch', 'j'):
                out.append(stem + SMALL_Y[nxt])
            else:
                out.append(stem + 'y' + SMALL_Y[nxt])
            i += 2
            continue
        if nxt in FOREIGN and len(base) > 1:
            # Small vowels in loanwords: ティ ti, ファ fa, シェ she.
            out.append(base[:-1] + FOREIGN[nxt])
            i += 2
            continue
        if nxt in FOREIGN and c == 'う':
            out.append('w' + FOREIGN[nxt])
            i += 2
            continue
        if c == 'ん' and nxt and to_hira(nxt) in 'あいうえおやゆよ':
            out.append("n'")
            i += 1
            continue
        out.append(base)
        i += 1
    return ''.join(out)


def hepburn(romaji, is_verb=False):
    """Long vowels in hiragana words as macrons: benkyou -> benkyō. A verb's final -ou stays (omou)."""
    tail = ''
    if is_verb and romaji.endswith('u'):
        romaji, tail = romaji[:-1], 'u'
    return romaji.replace('ou', 'ō').replace('uu', 'ū').replace('oo', 'ō') + tail


# ---------- pinyin ----------

TONE_MARKS = {'a': 'āáǎà', 'e': 'ēéěè', 'i': 'īíǐì', 'o': 'ōóǒò', 'u': 'ūúǔù', 'ü': 'ǖǘǚǜ'}


def mark_syllable(syl):
    m = re.fullmatch(r"([A-Za-zü:]+)([1-5])", syl)
    if not m:
        return syl.replace('u:', 'ü').replace('U:', 'Ü')
    body, tone = m.group(1).replace('u:', 'ü').replace('U:', 'Ü').replace('v', 'ü'), int(m.group(2))
    if tone == 5:
        return body
    low = body.lower()
    if 'a' in low:
        idx = low.index('a')
    elif 'e' in low:
        idx = low.index('e')
    elif 'ou' in low:
        idx = low.index('o')
    else:
        idx = max(low.rfind(v) for v in 'iouü')
    if idx < 0:
        return body
    ch = body[idx]
    marked = TONE_MARKS[ch.lower()][tone - 1]
    if ch.isupper():
        marked = marked.upper()
    return body[:idx] + marked + body[idx + 1:]


def pinyin_marks(numbered):
    return ' '.join(mark_syllable(s) for s in numbered.split())


# ---------- CMU to IPA ----------

ARPA = {
    'AA': 'ɑ', 'AE': 'æ', 'AO': 'ɔ', 'AW': 'aʊ', 'AY': 'aɪ', 'EH': 'ɛ', 'EY': 'eɪ', 'IH': 'ɪ', 'IY': 'i',
    'OW': 'oʊ', 'OY': 'ɔɪ', 'UH': 'ʊ', 'UW': 'u',
    'B': 'b', 'CH': 'tʃ', 'D': 'd', 'DH': 'ð', 'F': 'f', 'G': 'ɡ', 'HH': 'h', 'JH': 'dʒ', 'K': 'k', 'L': 'l',
    'M': 'm', 'N': 'n', 'NG': 'ŋ', 'P': 'p', 'R': 'r', 'S': 's', 'SH': 'ʃ', 'T': 't', 'TH': 'θ', 'V': 'v',
    'W': 'w', 'Y': 'j', 'Z': 'z', 'ZH': 'ʒ',
}
ONSETS = {'pl', 'pr', 'bl', 'br', 'tr', 'dr', 'kl', 'kr', 'ɡl', 'ɡr', 'fl', 'fr', 'θr', 'ʃr', 'sp', 'st', 'sk',
          'sm', 'sn', 'sl', 'sw', 'tw', 'kw', 'dw', 'pj', 'bj', 'kj', 'fj', 'mj', 'hj', 'vj'}


def arpa_to_ipa(phones):
    segs = []   # (ipa, stress or None)
    for p in phones:
        m = re.fullmatch(r'([A-Z]+)([012])?', p)
        if not m:
            continue
        base, stress = m.group(1), m.group(2)
        if base == 'AH':
            ipa = 'ʌ' if stress in ('1', '2') else 'ə'
        elif base == 'ER':
            ipa = 'ɝ' if stress in ('1', '2') else 'ɚ'
        else:
            ipa = ARPA.get(base)
        if ipa is None:
            return None
        segs.append((ipa, stress))
    vowels = [i for i, (_, s) in enumerate(segs) if s is not None]
    marks = {}
    for vi in vowels:
        s = segs[vi][1]
        if s not in ('1', '2') or len(vowels) < 2:
            continue
        start = vi
        prev_v = max([v for v in vowels if v < vi], default=-1)
        cons = list(range(prev_v + 1, vi))
        if cons:
            start = cons[-1]
            if len(cons) >= 2 and (segs[cons[-2]][0] + segs[cons[-1]][0]) in ONSETS:
                start = cons[-2]
        marks[start] = 'ˈ' if s == '1' else 'ˌ'
    return ''.join(marks.get(i, '') + ipa for i, (ipa, _) in enumerate(segs))


def load_cmu():
    ipa = {}
    with open(SRC / 'cmudict.dict', encoding='utf-8') as f:
        for line in f:
            line = line.split('#')[0].strip()
            if not line:
                continue
            word, *phones = line.split()
            if '(' in word:          # alternate pronunciations: keep the first
                continue
            v = arpa_to_ipa(phones)
            if v:
                ipa[word.lower()] = v
    return ipa


# ---------- Open Multilingual Wordnet ----------

def clean_text(s):
    """Undo HTML entities (some are double-escaped) and the '+' word-joiner of Chinese Open Wordnet."""
    s = html.unescape(html.unescape(s)).replace('\xa0', ' ').replace('+', '')
    return re.sub(r'\s+', ' ', s).strip()


def load_omw(name, prefix):
    lemmas, defs, exes = defaultdict(list), defaultdict(list), defaultdict(list)
    with open(SRC / name, encoding='utf-8') as f:
        for line in f:
            if line.startswith('#'):
                continue
            parts = line.rstrip('\n').split('\t')
            if len(parts) < 3:
                continue
            sid, kind, val = parts[0], parts[1], clean_text(parts[-1])
            sid = sid[:-1] + 'a' if sid.endswith('-s') else sid
            kind = kind.split(':')[-1]
            if kind == 'lemma':
                lemmas[sid].append(val.replace('_', ' '))
            elif kind == 'def':
                defs[sid].append(val)
            elif kind == 'exe':
                exes[sid].append(val)
    print(f'  {prefix}: {sum(map(len, lemmas.values()))} lemmas in {len(lemmas)} synsets')
    return lemmas, defs, exes


# ---------- WordNet ----------

POS_FILES = {'n': 'noun', 'v': 'verb', 'a': 'adj', 'r': 'adv'}


def clean_word(w):
    return re.sub(r'\([a-z]+\)$', '', w).replace('_', ' ')


def load_wordnet():
    synsets = {}
    for pos, name in POS_FILES.items():
        with open(SRC / 'wn' / 'dict' / f'data.{name}', encoding='utf-8') as f:
            for line in f:
                if line.startswith('  '):
                    continue
                head, _, gloss = line.partition(' | ')
                t = head.split()
                offset, ss_type = t[0], t[2]
                n = int(t[3], 16)
                words = [clean_word(t[4 + 2 * i]) for i in range(n)]
                k = 4 + 2 * n
                pcnt = int(t[k])
                ptrs = []
                for i in range(pcnt):
                    sym, off, ppos, st = t[k + 1 + 4 * i: k + 5 + 4 * i]
                    ptrs.append((sym, off + '-' + ('a' if ppos == 's' else ppos), int(st[:2], 16), int(st[2:], 16)))
                gloss = gloss.strip()
                examples = re.findall(r'"([^"]+)"', gloss)
                definition = re.split(r';\s*"', gloss)[0].strip().rstrip(';').strip()
                sid = f'{offset}-{pos}'
                synsets[sid] = {'pos': pos, 'sat': ss_type == 's', 'words': words, 'ptrs': ptrs,
                                'def': definition, 'ex': examples}
    # Lemma-level antonyms: (sid, word) -> [(sid, word)]
    for sid, s in synsets.items():
        ants = defaultdict(list)
        for sym, target, src, dst in s['ptrs']:
            if sym == '!' and src and dst and target in synsets:
                ants[s['words'][src - 1]].append(synsets[target]['words'][dst - 1])
        s['ants'] = ants
    # Order of senses for each lemma, from the index files (most frequent first)
    order = defaultdict(list)
    for pos, name in POS_FILES.items():
        with open(SRC / 'wn' / 'dict' / f'index.{name}', encoding='utf-8') as f:
            for line in f:
                if line.startswith('  '):
                    continue
                t = line.split()
                lemma = t[0].replace('_', ' ')
                pcnt = int(t[3])
                offsets = t[4 + pcnt + 2:]
                order[lemma].extend(f'{o}-{pos}' for o in offsets)
    print(f'  wordnet: {len(synsets)} synsets, {len(order)} lemmas')
    return synsets, order


def synset_antonyms(synsets, sid):
    """All antonym words of a synset, including indirect ones for satellite adjectives."""
    s = synsets[sid]
    out = [w for ws in s['ants'].values() for w in ws]
    if not out and s['sat']:
        for sym, target, _, _ in s['ptrs']:
            if sym == '&' and target in synsets:
                out.extend(w for ws in synsets[target]['ants'].values() for w in ws)
    return out


def antonym_synsets(synsets, sid):
    """Antonym synsets in WordNet's own order (a list, not a set, so every build gives the same output)."""
    s = synsets[sid]
    targets = [t for sym, t, src, dst in s['ptrs'] if sym == '!']
    if not targets and s['sat']:
        for sym, head, _, _ in s['ptrs']:
            if sym == '&' and head in synsets:
                targets += [t for sym2, t, _, _ in synsets[head]['ptrs'] if sym2 == '!']
    return list(dict.fromkeys(targets))


# ---------- build: English ----------

def build_en(synsets, order, cmu, tha, cmn, jpn):
    entries = {}
    for lemma, sids in order.items():
        word = lemma.lower() if lemma.lower() == lemma else lemma
        by_pos = defaultdict(list)
        for sid in sids:
            if sid in synsets:
                by_pos[synsets[sid]['pos']].append(sid)
        senses = []
        for pos in sorted(by_pos, key=lambda p: -len(by_pos[p])):
            for sid in by_pos[pos][:MAX_SENSES_PER_POS]:
                s = synsets[sid]
                own = [w for w in s['words'] if w.lower() == lemma.lower()]
                ant = s['ants'].get(own[0], []) if own else []
                if not ant:
                    ant = synset_antonyms(synsets, sid) if s['sat'] or not s['ants'] else []
                sense = {'p': pos, 'd': s['def']}
                if s['ex']:
                    sense['x'] = s['ex'][:2]
                syn = uniq(s['words'], MAX_SYN, skip={lemma, lemma.lower()})
                if syn:
                    sense['syn'] = syn
                ant = uniq(ant, MAX_ANT)
                if ant:
                    sense['ant'] = ant
                for key, data in (('th', tha), ('zh', cmn), ('ja', jpn)):
                    tr = uniq(data[0].get(sid, []), MAX_TR)
                    if tr:
                        sense[key] = tr
                senses.append(sense)
        if not senses:
            continue
        e = {'s': senses}
        ipa = pron_for(lemma, cmu)
        if ipa:
            e['ipa'] = ipa
        entries[lemma] = e
    return entries


EXTRA_EN = ROOT / 'data' / 'dict-en-extra.json'


def add_extra_en(entries, cmu):
    """Hand-written senses for English function words, put before the WordNet senses of the same word."""
    if not EXTRA_EN.exists():
        return
    extra = json.loads(EXTRA_EN.read_text(encoding='utf-8'))['words']
    for word, senses in extra.items():
        e = entries.get(word)
        if e:
            e['s'] = senses + e['s']
        else:
            e = {'s': senses}
            ipa = pron_for(word, cmu)
            if ipa:
                e['ipa'] = ipa
            entries[word] = e


def pron_for(lemma, cmu):
    parts = re.split(r'[\s-]+', lemma.lower())
    out = []
    for p in parts:
        v = cmu.get(p)
        if not v:
            return None
        out.append(v)
    return ' '.join(out)


def write_en(entries):
    keys = {w: latin_key(w) for w in entries}
    bucket_of, split = prefix_buckets(set(keys.values()))
    files = defaultdict(dict)
    for w, e in entries.items():
        files[bucket_of[keys[w]]][w] = e
    for b, obj in files.items():
        dump(OUT / 'en' / bucket_file(b), obj)
    return {'count': len(entries), 'split': split, 'files': len(files)}


THAI_PREFIXES = ('ที่', 'ซึ่ง', 'การ', 'ความ', 'อย่าง', 'โดย', 'แห่ง', 'ผู้', 'เป็น')
THAI_WORD_START = re.compile(r'[\u0e01-\u0e2e\u0e40-\u0e44]')   # a consonant or a leading vowel (เ แ โ ใ ไ)


def thai_keys(th):
    """The Thai word, and the word without a grammatical prefix (ที่มีความสุข is also found as มีความสุข)."""
    keys = [th]
    for pre in THAI_PREFIXES:
        rest = th[len(pre):].lstrip()
        if th.startswith(pre) and len(rest) > 1 and THAI_WORD_START.match(rest):   # not ที่ (ในความหมาย...)
            keys.append(rest)
    return keys


def write_th_index(synsets, order, tha):
    """Thai word -> English words, so Thai speakers can search in Thai.

    Ranking (tools/build-thai-index.mjs applies the same rule to an existing dict/):
      1. pairs the curated glossary confirms (its "hammer" entry is ค้อน, so hammer before malleus)
      2. the Thai word itself, before a match found by dropping a prefix (ผู้เรียน also answers เรียน)
      3. English words whose main sense carries the Thai word ("อาหาร": food before board)
      4. more WordNet senses first (water before semen for น้ำ)
      5. earlier sense, earlier Thai word in it, single words before phrases, shorter
    """
    terms = json.loads((ROOT / 'data' / 'terms.json').read_text(encoding='utf-8'))['terms']
    glossary = {(t['en']['text'].lower(), t['th']['text']) for t in terms}
    best = defaultdict(dict)        # thai -> {english: (stripped, sense, thai_pos)}
    for sid, words in tha[0].items():
        if sid not in synsets:
            continue
        for w in synsets[sid]['words']:
            if w not in order:
                continue
            si = order[w].index(sid) if sid in order[w] else len(order[w])
            for ti, th in enumerate(words):
                for k, key in enumerate(thai_keys(th)):
                    cur = (1 if k else 0, si, ti)
                    if w not in best[key] or cur < best[key][w]:
                        best[key][w] = cur
    files = defaultdict(dict)
    for th, m in best.items():
        rank = lambda w: ((w.lower(), th) not in glossary, m[w][0], m[w][1] > 0, -len(order[w]),
                          m[w][1], m[w][2], ' ' in w, len(w), w)
        files[f'{ord(th[0]):04x}'][th] = sorted(m, key=rank)[:12]
    for b, obj in files.items():
        dump(OUT / 'th' / f'{b}.json', obj)
    return {'count': len(best), 'files': len(files)}


# ---------- build: Chinese (Simplified only) ----------

def build_zh(synsets, cmn, tha, order):
    entries = {}
    line_re = re.compile(r'^(\S+) (\S+) \[([^\]]+)\] /(.+)/$')
    with gzip.open(SRC / 'cedict.txt.gz', 'rt', encoding='utf-8') as f:
        for line in f:
            if line.startswith('#'):
                continue
            m = line_re.match(line.strip())
            if not m:
                continue
            _, simp, py, glosses = m.groups()
            e = entries.setdefault(simp, {'py': [], 'd': []})
            mp = pinyin_marks(py)
            if mp not in e['py']:
                e['py'].append(mp)
            for g in glosses.split('/'):
                g = re.sub(r'\b[^\s|\[]+\|([^\s\[]+)', r'\1', g)          # trad|simp -> simp
                g = re.sub(r'\[([a-zA-Z0-9: ]+)\]', lambda mm: f'[{pinyin_marks(mm.group(1))}]', g)
                if g and g not in e['d'] and len(e['d']) < 8:
                    e['d'].append(g)
    # Wordnet links: synonyms, antonyms, Thai and English for each Chinese lemma
    sids_of = defaultdict(list)
    for sid, words in cmn[0].items():
        for w in words:
            sids_of[w].append(sid)
    for simp, e in entries.items():
        sids = sids_of.get(simp, [])
        if not sids:
            continue
        syn, ant, th, en = [], [], [], []
        for sid in sids:
            syn.extend(cmn[0].get(sid, []))
            th.extend(tha[0].get(sid, []))
            if sid in synsets:
                en.extend(w for w in synsets[sid]['words'] if w in order)
                for t in antonym_synsets(synsets, sid):
                    ant.extend(cmn[0].get(t, []))
        put(e, 'syn', uniq(syn, MAX_SYN, skip={simp}))
        put(e, 'ant', uniq(ant, MAX_ANT, skip={simp}))
        put(e, 'th', uniq(th, MAX_TR))
        put(e, 'en', uniq(en, 5))
    return entries


def put(e, key, val):
    if val:
        e[key] = val


def write_zh(entries):
    files = defaultdict(dict)
    pidx = defaultdict(set)
    for simp, e in entries.items():
        files[ord(simp[0]) % 256][simp] = e
        for p in e['py']:
            k = latin_key(p).replace('_', '')
            if k:
                pidx[k].add(simp)
    for n, obj in files.items():
        dump(OUT / 'zh' / 'c' / f'{n}.json', obj)
    bucket_of, split = prefix_buckets(set(pidx))
    pfiles = defaultdict(dict)
    for k, words in pidx.items():
        pfiles[bucket_of[k]][k] = sorted(words, key=len)[:30]
    for b, obj in pfiles.items():
        dump(OUT / 'zh' / 'p' / bucket_file(b), obj)
    return {'count': len(entries), 'split': split, 'files': len(files) + len(pfiles)}


# ---------- build: Japanese ----------

def build_ja(synsets, jpn, tha, order):
    """JMdict words; also returns every written form and reading it has, so Wiktionary adds only new words."""
    entries = defaultdict(list)
    known = set()
    parser = ET.iterparse(gzip.open(SRC / 'JMdict_e.gz'), events=('end',))
    for _, el in parser:
        if el.tag != 'entry':
            continue
        kebs = [k.findtext('keb') for k in el.findall('k_ele')]
        rebs = [r.findtext('reb') for r in el.findall('r_ele')]
        if not rebs:
            el.clear()
            continue
        known.update(kebs, rebs)
        head = kebs[0] if kebs else rebs[0]
        reading = rebs[0]
        senses, ants = [], []
        for s in el.findall('sense'):
            gl = [g.text for g in s.findall('gloss') if g.text]
            if not gl:
                continue
            pos = [p.text for p in s.findall('pos') if p.text]
            item = {'g': gl[:4]}
            if pos:
                item['p'] = short_pos(pos[0])
            senses.append(item)
            ants.extend(a.text.split('・')[0] for a in s.findall('ant') if a.text)
            if len(senses) >= 5:
                break
        if senses:
            is_verb = senses[0].get('p') == 'v'
            e = {'r': reading if kebs else '', 'ro': hepburn(kana_to_romaji(reading), is_verb), 'd': senses}
            if len(kebs) > 1:
                e['alt'] = kebs[1:3]
            put(e, 'ant', uniq(ants, MAX_ANT))
            entries[head].append(e)
        el.clear()
    # Wordnet links
    sids_of = defaultdict(list)
    for sid, words in jpn[0].items():
        for w in words:
            sids_of[w].append(sid)
    for head, lst in entries.items():
        sids = sids_of.get(head, [])
        if not sids:
            continue
        syn, ant, th, en, ex = [], [], [], [], []
        for sid in sids:
            syn.extend(jpn[0].get(sid, []))
            th.extend(tha[0].get(sid, []))
            ex.extend(jpn[2].get(sid, []))
            if sid in synsets:
                en.extend(w for w in synsets[sid]['words'] if w in order)
                for t in antonym_synsets(synsets, sid):
                    ant.extend(jpn[0].get(t, []))
        e = lst[0]
        put(e, 'syn', uniq(syn, MAX_SYN, skip={head}))
        put(e, 'ant', uniq(e.get('ant', []) + ant, MAX_ANT, skip={head}))
        put(e, 'th', uniq(th, MAX_TR))
        put(e, 'en', uniq(en, 5))
        put(e, 'x', uniq((x for x in ex if head in x), 2))
    return entries, known


# ---------- Wiktionary (kaikki.org extraction, one JSON object per line) ----------

# Senses that only point to another word (plural of, alternative spelling of, romanization of).
WIKT_POINTER_TAGS = {'form-of', 'alt-of', 'romanization', 'no-gloss', 'misspelling'}
MAX_WIKT_SENSES = 5


def wikt_lines(name):
    path = SRC / name
    if not path.exists():
        print(f'  {name} not found: no Wiktionary words')
        return
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        for line in f:
            try:
                yield json.loads(line)
            except ValueError:
                continue


def wikt_senses(d, skip=None):
    """The glosses of an entry that define it, most specific level only, without pointer senses
    (and without senses for which skip(tags) is true)."""
    out = []
    for s in d.get('senses', []):
        tags = set(s.get('tags', []))
        if 'form_of' in s or 'alt_of' in s or WIKT_POINTER_TAGS & tags or (skip and skip(tags)):
            continue
        gloss = ' '.join((s.get('glosses') or [''])[-1].split())
        if gloss and gloss not in out:
            out.append(gloss)
            if len(out) >= MAX_WIKT_SENSES:
                break
    return out


def wikt_words(d, field):
    """Synonyms or antonyms listed on the entry and on its senses."""
    lists = [d.get(field, [])] + [s.get(field, []) for s in d.get('senses', [])]
    return [x['word'] for lst in lists for x in lst if x.get('word')]


# ---------- Wiktionary: English ----------

WIKT_EN_POS = {'noun': 'n', 'verb': 'v', 'adj': 'a', 'adv': 'r', 'pron': 'pron', 'prep': 'prep', 'conj': 'conj',
               'intj': 'int', 'det': 'det', 'article': 'det', 'num': 'num', 'name': 'name', 'phrase': 'phrase',
               'prep_phrase': 'phrase', 'proverb': 'phrase', 'abbrev': 'abbr', 'contraction': 'cont',
               'prefix': 'pre', 'suffix': 'suf', 'particle': 'prt'}
MAX_EX_LEN = 160
MAX_TR_TABLES = 8


def en_definition(gloss, lower_words):
    """Wiktionary writes 'A reference work.'; WordNet, the rest of the dictionary, 'a reference work'.
    The first word is lowered only if it is a lower-case word ('A', 'To'), never a name ('Spanish')."""
    first = gloss.split(' ', 1)[0]
    if first[:1].isupper() and first[1:].islower() | (len(first) == 1) and first.lower() in lower_words:
        gloss = gloss[0].lower() + gloss[1:]
    return gloss[:-1] if gloss.endswith('.') and not gloss.endswith('..') else gloss


def en_ipa(d):
    """A phonemic transcription, American first; [phonetic] ones are left out."""
    found = [x['ipa'] for x in d.get('sounds', []) if x.get('ipa', '').startswith('/')]
    us = [x['ipa'] for x in d.get('sounds', []) if x.get('ipa', '').startswith('/')
          and {'US', 'General-American'} & set(x.get('tags', []))]
    return (us or found or [''])[0].strip('/')


def en_tables(d):
    """Thai, Mandarin (simplified) and Japanese rows of the entry's translation tables, one group per
    table: {s: the table's own label for the meaning, th, zh, ja}. Tables name meanings in their own
    words, so they are kept as tables instead of being matched to senses by guess."""
    tables = {}
    for t in d.get('translations', []):
        code, word, tags = t.get('lang_code') or t.get('code'), ' '.join(t.get('word', '').split()), set(t.get('tags', []))
        if code == 'th':
            key = 'th'
        elif code == 'ja':
            key = 'ja'
        elif (code == 'cmn' or (code == 'zh' and 'Mandarin' in tags)) and 'Traditional-Chinese' not in tags:
            key = 'zh'
        else:
            continue
        if key == 'zh' and '/' in word:
            word = word.split('/')[-1].strip()   # '飛機 /飞机': traditional / simplified
        if word:
            row = tables.setdefault(t.get('sense', '').strip(), {})
            row[key] = uniq(row.get(key, []) + [word], MAX_TR + 1)
    return [{'s': label, **row} if label else row for label, row in tables.items()]


# Headwords that are not words to learn: censored spellings (a**hole, b!tch, f@%k, d—n) and Braille
# cells (⠁⠉). Senses Wiktionary itself calls "censored spelling of" (s--t) are dropped where they are read. Symbols between spaces ("don't @ me", "for $500") and in names (AT&T, A+) stay.
CENSORED = re.compile(r'[*`\u2800-\u28ff]|[^\W\d_][@!$%—]|[@!$%—][^\W\d_]')   # [^\W\d_]: a letter


def not_a_word(word):
    return bool(CENSORED.search(word))


def add_wikt_en(entries, cmu):
    """English words from Wiktionary that WordNet and the hand-written file do not have, and the
    translation tables (Thai, Chinese, Japanese) of every English word, new or not (field tr)."""
    known = {w.lower() for w in entries}
    lower_words = {w for w in entries if w == w.lower()}
    added, tabled = {}, set()
    for d in wikt_lines('wikt-en.jsonl.gz'):
        word, p = d.get('word', ''), WIKT_EN_POS.get(d.get('pos'))
        if d.get('lang_code') != 'en' or not p or not word:
            continue
        tables = en_tables(d)
        if word in entries and word not in added:
            if tables:
                e = entries[word]
                e['tr'] = (e.get('tr', []) + tables)[:MAX_TR_TABLES]
                tabled.add(word)
            continue
        if (word.lower() in known or not_a_word(word)) and word not in added:
            continue
        senses = []
        for sn in d.get('senses', []):
            tags = set(sn.get('tags', []))
            if 'form_of' in sn or 'alt_of' in sn or WIKT_POINTER_TAGS & tags or not sn.get('glosses'):
                continue
            if sn['glosses'][-1].lower().startswith('censored spelling of'):
                continue
            sense = {'p': p, 'd': en_definition(' '.join(sn['glosses'][-1].split()), lower_words)}
            ex = [' '.join(x['text'].split()) for x in sn.get('examples', [])
                  if x.get('type') == 'example' and x.get('text') and len(x['text']) <= MAX_EX_LEN
                  and word.lower() in x['text'].lower()]
            put(sense, 'x', uniq(ex, 2))
            put(sense, 'syn', uniq([x['word'] for x in sn.get('synonyms', []) if x.get('word')], MAX_SYN, skip={word}))
            put(sense, 'ant', uniq([x['word'] for x in sn.get('antonyms', []) if x.get('word')], MAX_ANT, skip={word}))
            senses.append(sense)
            if len(senses) >= MAX_SENSES_PER_POS:
                break
        if not senses:
            continue
        e = added.get(word)
        if e is None:
            e = added[word] = entries[word] = {'s': [], 'w': 1}
            ipa = pron_for(word, cmu) or en_ipa(d)
            if ipa:
                e['ipa'] = ipa
        e['s'].extend(senses)
        if tables:
            e['tr'] = (e.get('tr', []) + tables)[:MAX_TR_TABLES]
    print(f'  {len(added)} new words; translation tables on {len(tabled)} WordNet words')
    return len(added)


# ---------- Wiktionary: Chinese ----------

# Wiktionary's parts of speech and the codes the site uses. Postpositions (上, 里) have no code of
# their own on the site, so those words come in without one.
WIKT_ZH_POS = {'noun': 'n', 'verb': 'v', 'adj': 'a', 'adv': 'r', 'pron': 'pron', 'num': 'num', 'intj': 'int',
               'conj': 'conj', 'prep': 'prep', 'particle': 'prt', 'classifier': 'ctr', 'det': 'det',
               'phrase': 'phrase', 'proverb': 'phrase', 'name': 'name', 'prefix': 'pre', 'suffix': 'suf',
               'postp': None}
ZH_POS_ORDER = list(dict.fromkeys(c for c in WIKT_ZH_POS.values() if c))
# Senses marked with one of these and not with Mandarin belong to another Chinese language.
ZH_OTHER = {'Cantonese', 'Hokkien', 'Min-Nan', 'Hakka', 'Teochew', 'Wu', 'Min-Dong', 'Min-Bei', 'Gan', 'Xiang',
            'Jin', 'Pinghua', 'Shanghai', 'Taishanese', 'Puxian-Min', 'Hainanese', 'Leizhou-Min', 'Dungan'}
COMBINING_TONES = dict.fromkeys(map(ord, '\u0304\u0301\u030c\u0300'))   # macron, acute, caron, grave
HAN = re.compile(r'[\u3400-\u9fff\U00020000-\U0003134f]')   # CJK ideographs, extension A and B-G
PINYIN_TEXT = re.compile(r"^[A-Za-z\u00c0-\u024f\u0300-\u036f' -]+$")


def plain_pinyin(s):
    """Pinyin without tone marks, one character per letter (ü stays ü)."""
    return unicodedata.normalize('NFC', unicodedata.normalize('NFD', s.lower()).translate(COMBINING_TONES))


def split_pinyin(py, n, syllables):
    """'wénzhāng' -> 'wén zhāng', only when it reads as exactly n known syllables; else ''."""
    py = unicodedata.normalize('NFC', py)
    plain = plain_pinyin(py)
    if len(plain) != len(py):
        return ''
    def walk(i, parts):
        if i == len(plain):
            return parts if len(parts) == n else None
        if len(parts) >= n:
            return None
        if plain[i] in " '-":
            return walk(i + 1, parts)
        for j in range(min(len(plain), i + 6), i, -1):
            if plain[i:j] in syllables:
                found = walk(j, parts + [(i, j)])
                if found:
                    return found
        return None

    cuts = walk(0, [])
    return ' '.join(py[i:j] for i, j in cuts) if cuts else ''


def zh_pinyin(d):
    for snd in d.get('sounds', []):
        tags = set(snd.get('tags', []))
        if 'Mandarin' in tags and 'Pinyin' in tags and snd.get('zh_pron'):
            py = snd['zh_pron'].split(',')[0].strip()
            return py if PINYIN_TEXT.match(py) else ''
    return ''


def zh_simplified(d):
    for f in d.get('forms', []):
        tags = f.get('tags', [])
        if 'Simplified-Chinese' in tags and 'Second-Round-Simplified-Chinese' not in tags:
            return f['form']
    return d['word']


def pinyin_match_key(py):
    """Pinyin compared across sources: tone marks kept, case, spaces and apostrophes not."""
    return re.sub(r"[\s'’·-]", '', unicodedata.normalize('NFC', py.lower()))


def add_wikt_zh(entries):
    """Chinese words from Wiktionary that CC-CEDICT does not have, by their simplified form, and the
    parts of speech of every word (CC-CEDICT has none) as p, in ZH_POS_ORDER.
    Mandarin only: a word needs a Mandarin pinyin, and senses of other Chinese languages are left out.
    A CC-CEDICT word takes a part of speech only from a Wiktionary entry with the same pinyin, so a
    word with two readings (行 háng, xíng) gets the classes of each reading it really has.
    The classes belong to the whole word: the two sources split meanings differently."""
    syllables = {plain_pinyin(x) for e in entries.values() for py in e['py'] for x in py.split()}
    readings = {h: {pinyin_match_key(py) for py in e['py']} for h, e in entries.items()}
    pos = defaultdict(set)
    added = set()
    other = lambda tags: bool(tags & ZH_OTHER) and 'Mandarin' not in tags
    for d in wikt_lines('wikt-zh.jsonl.gz'):
        if d.get('lang_code') != 'zh' or d.get('pos') not in WIKT_ZH_POS:
            continue
        simp = zh_simplified(d)
        if not simp or not HAN.search(simp):
            continue
        py, glosses = zh_pinyin(d), wikt_senses(d, other)
        if not py or not glosses:
            continue
        code = WIKT_ZH_POS[d['pos']]
        if simp in readings:
            if code and pinyin_match_key(py) in readings[simp]:
                pos[simp].add(code)
            continue
        if code:
            pos[simp].add(code)
        py = split_pinyin(py, len(HAN.findall(simp)), syllables) or py
        e = entries.setdefault(simp, {'py': [], 'd': [], 'w': 1})
        added.add(simp)
        if py not in e['py']:
            e['py'].append(py)
        e['d'] = uniq(e['d'] + glosses, 8)
    for head, codes in pos.items():
        entries[head]['p'] = [c for c in ZH_POS_ORDER if c in codes]
    return len(added), sum(1 for h in pos if h in readings)


# ---------- Wiktionary: Japanese ----------

WIKT_JA_POS = {'noun': 'n', 'verb': 'v', 'adj': 'a', 'adv': 'r', 'pron': 'pron', 'num': 'num', 'intj': 'int',
               'particle': 'prt', 'conj': 'conj', 'counter': 'ctr', 'prefix': 'pre', 'suffix': 'suf',
               'phrase': 'exp', 'proverb': 'exp', 'adnominal': 'det', 'name': 'name'}
KANA_ONLY = re.compile(r'^[\u3041-\u309f\u30a0-\u30ff]+$')


# Wiktionary's name templates write the kind of name as the gloss ("a male given name", "a surname").
WIKT_NAME_TYPES = [('a male given name', 'masc'), ('a female given name', 'fem'), ('a unisex given name', 'given'),
                   ('a given name', 'given'), ('a surname', 'surname'), ('a place name', 'place')]


def wikt_name_type(gloss):
    g = gloss.lower()
    return next((code for start, code in WIKT_NAME_TYPES if g.startswith(start)), 'other')


def ruby_reading(form, ruby):
    """Reading of a written form from its furigana pairs: 女神 + [[女, じょ], [神, しん]] = じょしん."""
    out, i = '', 0
    for base, kana in ruby:
        j = form.find(base, i)
        if j < 0:
            return ''
        out += form[i:j] + kana
        i = j + len(base)
    out += form[i:]
    return out if KANA_ONLY.match(out) else ''


def ja_reading(d):
    for s in d.get('sounds', []):
        if KANA_ONLY.match(s.get('other', '')):
            return s['other']
    for f in d.get('forms', []):
        if 'canonical' in f.get('tags', []) and f.get('ruby'):
            return ruby_reading(f['form'], f['ruby'])
    return d['word'] if KANA_ONLY.match(d['word']) else ''


def add_wikt_ja(entries, known, names):
    """Japanese words from Wiktionary that JMdict does not have, under any written form or reading,
    and names JMnedict does not have with the same reading. One entry per reading, its senses in
    Wiktionary's order; w marks the source (credit and link)."""
    named = {(head, r[0] or head) for head, rows in names.items() for r in rows}
    added = {}
    for d in wikt_lines('wikt-ja.jsonl.gz'):
        head, p = d.get('word', ''), WIKT_JA_POS.get(d.get('pos'))
        if d.get('lang_code') != 'ja' or not p or not head or head in known:
            continue
        glosses, reading = wikt_senses(d), ja_reading(d)
        if not glosses or not reading or (p == 'name' and (head, reading) in named):
            continue
        senses = [{'g': [g]} for g in glosses]
        senses[0]['p'] = p
        if p == 'name':
            senses[0]['nt'] = [wikt_name_type(glosses[0])]
        e = added.get((head, reading))
        if e is None:
            e = added[(head, reading)] = {'r': reading if reading != head else '',
                                          'ro': hepburn(kana_to_romaji(reading), p == 'v'), 'd': [], 'w': 1}
            entries[head].append(e)
        e['d'] = (e['d'] + senses)[:MAX_WIKT_SENSES + 2]
        put(e, 'syn', uniq(e.get('syn', []) + wikt_words(d, 'synonyms'), MAX_SYN, skip={head}))
        put(e, 'ant', uniq(e.get('ant', []) + wikt_words(d, 'antonyms'), MAX_ANT, skip={head}))
    return len(added)


# ---------- Wiktionary in Thai: Thai meanings ----------

# th.wiktionary.org explains English, Chinese and Japanese words in Thai. Its meanings go only to words
# that have no Thai yet, and stay apart from the other sources: English keeps them per part of speech
# (thw: [{p, th}]), because its senses are not those of WordNet; Chinese and Japanese take them as th,
# with thw marking the source (1, or the Wiktionary page when it is not the headword: 對 for 对).
WIKT_TH_SKIP_POS = {'romanization', 'syllable', 'character', 'symbol', 'letter', 'unknown'}
WIKT_TH_POINTERS = re.compile(r'^(รูปสั้นของ|คำย่อของ|อักษรย่อของ|รูปแบบอื่นของ|รูปสะกด|การสะกด|การถอดอักษร|ฮั่นยฺหวี่พินอินของ|เหมือนกับ)')
WIKT_TH_UNFINISHED = re.compile(r'\{\{|แม่แบบ:|ต้องการคำแปล|deprecated template')   # templates, "needs a translation"
# Kinds of name (นามสกุล, ชื่อจริงหญิง) are no translation, and the site shows the kind already.
WIKT_TH_NAME_KIND = re.compile(r'(^|: )(\(ส่วนหนึ่ง\))?(นามสกุล|ชื่อจริง(ชาย|หญิง)?)$')
THAI_CHAR = re.compile(r'[\u0e00-\u0e7f]')
THAI_MARK_FIRST = re.compile(r'^[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]')   # a vowel or tone mark cannot begin a word
MAX_THW = 6          # Thai meanings kept per word (Chinese, Japanese) or per part of speech (English)
MAX_THW_PART = 30    # a meaning is split at commas only when every part is at most this long


def thai_senses(d):
    """The Thai meanings of an entry, one per sense, without pointers, unfinished senses and kinds of name."""
    out = []
    for s in d.get('senses', []):
        if 'form_of' in s or 'alt_of' in s or (WIKT_POINTER_TAGS | {'abbreviation-of'}) & set(s.get('tags', [])):
            continue
        g = ' '.join((s.get('glosses') or [''])[-1].split())
        g = re.sub(r'\s*\[[\x20-\x7e]*\]$', '', g)   # "เขา, ภูเขา [from 12th c.]"
        if (THAI_CHAR.search(g) and not THAI_MARK_FIRST.match(g) and not WIKT_TH_UNFINISHED.search(g) and not WIKT_TH_POINTERS.match(g)
                and not WIKT_TH_NAME_KIND.search(g) and g not in out):
            out.append(g)
    return out


def split_outside_brackets(g):
    """'ภรรยา (Missus, “ภรรยา”), เมีย' splits at the last comma only."""
    parts, depth, cur = [], 0, ''
    for ch in g:
        if ch in '([（':
            depth += 1
        elif ch in ')]）' and depth:
            depth -= 1
        if ch in ',;' and depth == 0:
            parts.append(cur)
            cur = ''
        else:
            cur += ch
    return parts + [cur]


def thai_part(x):
    """A short Thai meaning without its leading labels ('(โบราณ)ละทิ้ง') and quotes; '' when it is not Thai."""
    x = x.strip()
    while (y := re.sub(r'^\([^()]*\)\s*', '', x)) != x:
        x = y
    x = x.strip(' "“”\'‘’.')
    return x if THAI_CHAR.search(x) and not THAI_MARK_FIRST.match(x) else ''


def thai_parts(g):
    return [x for x in map(thai_part, split_outside_brackets(g)) if x]


def thai_words(senses):
    """Thai meanings as a short list: 'ใจลอย, เคลิบเคลิ้ม' gives two words, a long explanation stays whole."""
    out = []
    for g in senses:
        parts = thai_parts(g)
        if not parts:
            continue
        for x in parts if all(len(x) <= MAX_THW_PART for x in parts) else [g]:
            if x not in out:
                out.append(x)
    return out[:MAX_THW]


_WIKT_TH = None


def wikt_th():
    """lang -> headword -> [(Wiktionary pos, reading, Thai senses, page)], read once for all dictionaries."""
    global _WIKT_TH
    if _WIKT_TH is None:
        _WIKT_TH = {lang: defaultdict(list) for lang in ('en', 'zh', 'ja')}
        for d in wikt_lines('wikt-th.jsonl.gz'):
            lang, page, pos = d.get('lang_code'), d.get('word', ''), d.get('pos')
            if lang not in _WIKT_TH or not page or pos in WIKT_TH_SKIP_POS:
                continue
            th = thai_senses(d)
            if th:
                head = zh_simplified(d) if lang == 'zh' else page
                _WIKT_TH[lang][head].append((pos, ja_reading(d) if lang == 'ja' else '', th, page))
    return _WIKT_TH


def add_thai_en(entries):
    n = 0
    for word, rows in wikt_th()['en'].items():
        e = entries.get(word)
        if not e or any(s.get('th') for s in e['s']):
            continue
        groups = {}
        for pos, _, th, _ in rows:
            g = groups.setdefault(WIKT_EN_POS.get(pos, ''), [])
            g.extend(x for x in th if x not in g)
        e['thw'] = [{'p': p, 'th': th[:MAX_THW]} if p else {'th': th[:MAX_THW]} for p, th in groups.items()]
        n += 1
    return n


def add_thai_zh(entries):
    n = 0
    for head, rows in wikt_th()['zh'].items():
        e = entries.get(head)
        if not e or e.get('th'):
            continue
        e['th'] = thai_words([x for row in rows for x in row[2]])
        page = rows[0][3]
        e['thw'] = page if page != head else 1
        n += 1
    return n


def add_thai_ja(entries, names):
    """A word with several readings takes the Thai of the reading Wiktionary gives; a name has no
    reading of its own, so the Thai goes on the first row of the written form: [..., gloss or '', th]."""
    words = named = 0
    for head, rows in wikt_th()['ja'].items():
        lst = entries.get(head)
        if lst:
            if any(e.get('th') for e in lst):
                continue
            found = {}
            for _, reading, th, _ in rows:
                e = lst[0] if len(lst) == 1 else next((x for x in lst if reading and (x['r'] or head) == reading), None)
                if e is not None:
                    found.setdefault(id(e), (e, []))[1].extend(th)
            for e, th in found.values():
                e['th'] = thai_words(th)
                e['thw'] = 1
            words += bool(found)
        elif head in names:
            row = names[head][0]
            names[head][0] = row + [''] * (4 - len(row)) + [thai_words([x for r in rows for x in r[2]])]
            named += 1
    return words, named


# ---------- VOLUBILIS: Thai meanings ----------

# VOLUBILIS Mundo by Belisan is a Thai dictionary: each row is a Thai word with its English (and for
# some rows Chinese) translations. Read the other way round, it gives Thai for English and Chinese words.
# Like the Thai Wiktionary it goes only to words that have no Thai yet, kept apart: English as
# thv: [{p, th}] per part of speech, Chinese as th with thv: 1 (credit and link).
VOL_COLS = {'th': 3, 'en': 4, 'type': 6, 'usage': 7, 'level': 12, 'zh': 33}
VOL_POS = {'n.': 'n', 'n. exp.': 'n', 'n. (loc.)': 'n', 'v.': 'v', 'v. exp.': 'v', 'v. (loc.)': 'v', 'adj.': 'a',
           'adj. (loc.)': 'a', 'adj. num.': 'a', 'adv.': 'r', 'interj.': 'int', 'excl.': 'int', 'onomat.': 'int',
           'n. prop.': 'name', '[TM]': 'name', 'org.': 'name', 'pref.': 'pre', 'pref. (adj.)': 'pre', 'num.': 'num',
           'conj.': 'conj', 'pr.': 'pron', 'pr. pers.': 'pron', 'prep.': 'prep'}
# Old, regional (Isan, other Tai), royal and poetic Thai is not what an English or Chinese word means in everyday Thai.
VOL_SKIP_USAGE = re.compile(r'obsol|reg\.|Isan|Tai|royal|poet')
VOL_ENGLISH_NOTE = re.compile(r'\s*\((Am|Brit|UK|US|Aust|pref|suff)\.?\)$')   # 'offense (Am.)'
XLSX = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'


def xlsx_rows(path):
    """The rows of the first sheet of an .xlsx file as lists of strings (no spreadsheet library needed)."""
    import zipfile
    z = zipfile.ZipFile(path)
    strings = []
    for _, el in ET.iterparse(z.open('xl/sharedStrings.xml')):
        if el.tag == XLSX + 'si':
            strings.append(''.join(t.text or '' for t in el.iter(XLSX + 't')))
            el.clear()
    for _, el in ET.iterparse(z.open('xl/worksheets/sheet1.xml')):
        if el.tag != XLSX + 'row':
            continue
        cells = {}
        for c in el.findall(XLSX + 'c'):
            v, kind = c.find(XLSX + 'v'), c.get('t')
            letters = re.match(r'[A-Z]+', c.get('r')).group()
            col = 0
            for ch in letters:
                col = col * 26 + ord(ch) - 64
            if kind == 'inlineStr':
                cells[col - 1] = ''.join(x.text or '' for x in c.iter(XLSX + 't'))
            elif v is not None:
                cells[col - 1] = strings[int(v.text)] if kind == 's' else v.text
        el.clear()
        row = [''] * (max(cells) + 1 if cells else 0)
        for k, v in cells.items():
            row[k] = ' '.join(v.replace('\xa0', ' ').split())
        yield row


_VOL = None


def volubilis():
    """[(type, level, Thai forms, English pieces, Chinese simplified forms)], read once."""
    global _VOL
    if _VOL is None:
        _VOL = []
        path = SRC / 'volubilis-mundo.xlsx'
        if not path.exists():
            print('  volubilis-mundo.xlsx not found: no VOLUBILIS meanings')
            return _VOL
        cell = lambda r, k: r[VOL_COLS[k]] if len(r) > VOL_COLS[k] else ''
        for n, r in enumerate(xlsx_rows(path)):
            if n < 2 or not cell(r, 'th') or VOL_SKIP_USAGE.search(cell(r, 'usage')):
                continue   # rows 1-2: title and column names
            # 'อเบอร์ดีน = แอเบอร์ดีน' is one word in two spellings; '; ' separates words.
            forms = [x.split('=')[0].strip() for x in cell(r, 'th').split(';') if x.split('=')[0].strip()]
            english = [VOL_ENGLISH_NOTE.sub('', x.strip()) for x in cell(r, 'en').split(';')]
            english = [x for x in english if x and not x.startswith('[') and '...' not in x and '…' not in x]
            chinese = [x.split('/')[0].strip() for x in cell(r, 'zh').split(';') if x.split('/')[0].strip()]   # simplified / traditional
            level = re.match(r'A([012])', cell(r, 'level'))
            _VOL.append((cell(r, 'type'), int(level.group(1)) if level else 3, forms, english, chinese))
    return _VOL


def add_volubilis_en(entries):
    """Thai for English words without Thai: rows where the word is an earlier translation, and more
    common Thai words (VOLUBILIS levels A0-A2), come first."""
    found = defaultdict(list)
    for order, (kind, level, forms, english, _) in enumerate(volubilis()):
        for i, word in enumerate(english):
            e = entries.get(word)
            if e and not e.get('thw') and not any(s.get('th') for s in e['s']):
                found[word].append(((i, level, order), VOL_POS.get(kind, ''), forms))
    for word, rows in found.items():
        groups = {}
        for _, p, forms in sorted(rows, key=lambda x: x[0]):
            g = groups.setdefault(p, [])
            g.extend(x for x in forms if x not in g)
        entries[word]['thv'] = [{'p': p, 'th': th[:MAX_THW]} if p else {'th': th[:MAX_THW]} for p, th in groups.items()]
    return len(found)


def add_volubilis_zh(entries):
    found = defaultdict(list)
    for kind, level, forms, _, chinese in volubilis():
        for head in chinese:
            e = entries.get(head)
            if e is not None and not e.get('th'):   # th is set after this loop, so only other sources count
                found[head].extend(x for x in forms if x not in found[head])
    for head, th in found.items():
        entries[head]['th'] = th[:MAX_THW]
        entries[head]['thv'] = 1
    return len(found)


# JMdict part-of-speech names, most specific first. Whole words only: "adverb" must not catch
# "adverbial noun", and "verb" must not catch "adverb"; "pronoun" is checked before "noun".
POS_SHORT = [(r'\bpronoun', 'pron'), (r'pre-noun adjectival', 'det'), (r'adjectival nouns|\badjective', 'a'),
             (r'\badverb\b', 'r'), (r'\bnouns?\b', 'n'), (r'\bverbs?\b', 'v'), (r'expression', 'exp'),
             (r'\bparticle', 'prt'), (r'conjunction', 'conj'), (r'interjection', 'int'), (r'\bcounter', 'ctr'),
             (r'\bprefix', 'pre'), (r'\bsuffix', 'suf'), (r'\bnumeric', 'num')]


def short_pos(text):
    t = text.lower()
    for pattern, short in POS_SHORT:
        if re.search(pattern, t):
            return short
    return ''


# JMnedict name types (the DTD entity texts) to short codes; js/i18n.js has a label for each ("name.place").
NAME_TYPES = {
    'family or surname': 'surname', 'place name': 'place', 'unclassified name': 'unclass',
    'female given name or forename': 'fem', 'given name or forename, gender not specified': 'given',
    'full name of a particular person': 'person', 'male given name or forename': 'masc',
    'railway station': 'station', 'organization name': 'org', 'company name': 'company',
    'work of art, literature, music, etc. name': 'work', 'product name': 'product',
}
PLAIN_NAME = re.compile(r"^[A-Za-z\u00c0-\u017f' -]+$")   # a gloss that only spells the name
MAX_NAMES = 12   # names kept per written form; JMnedict lists some forms with dozens of readings


def build_names():
    """JMnedict: Japanese personal, family and place names, keyed like JMdict (kanji form, else kana).
    Each name is a row [reading, romaji, types, gloss]: reading is '' when the key is already kana,
    types are NAME_TYPES codes joined by spaces, and the gloss is left out when it only spells the
    romaji again (Tanaka for tanaka), which is three names in four."""
    path = SRC / 'JMnedict.xml.gz'
    names = defaultdict(list)
    if not path.exists():
        print('  JMnedict.xml.gz not found: no names')
        return names
    for _, el in ET.iterparse(gzip.open(path), events=('end',)):
        if el.tag != 'entry':
            continue
        kebs = [k.findtext('keb') for k in el.findall('k_ele')]
        rebs = [r.findtext('reb') for r in el.findall('r_ele')]
        types, dets = [], []
        for tr in el.findall('trans'):
            types.extend(NAME_TYPES.get(x.text, 'other') for x in tr.findall('name_type') if x.text)
            dets.extend(x.text for x in tr.findall('trans_det') if x.text)
        el.clear()
        if not rebs or not dets:
            continue
        head = kebs[0] if kebs else rebs[0]
        if len(names[head]) >= MAX_NAMES:
            continue
        ro = hepburn(kana_to_romaji(rebs[0]))
        gloss = '; '.join(uniq(dets, 3))
        row = [rebs[0] if kebs else '', ro, ' '.join(uniq(types, 3))]
        if not (PLAIN_NAME.match(gloss) and romaji_key(gloss) == romaji_key(ro)):
            row.append(gloss)
        names[head].append(row)
    return names


def ordered(heads):
    """Index lists: shortest first, ties in code-point order, so every build writes the same files."""
    return sorted(heads, key=lambda w: (len(w), w))


def write_ja(entries, names):
    """Words (ja/c) and names (ja/nc) are stored apart, by the code point of the written form.
    The kana index (ja/k) holds both, words first. The romaji index of words (ja/r) is also
    the A-Z list, so names have their own (ja/n)."""
    files, nfiles = defaultdict(dict), defaultdict(dict)
    ridx, nidx = defaultdict(set), defaultdict(set)
    kidx = defaultdict(lambda: defaultdict(lambda: (set(), set())))
    for head, lst in entries.items():
        files[ord(head[0]) % 256][head] = lst
        for e in lst:
            k = romaji_key(e['ro'])
            if k:
                ridx[k].add(head)
            if e['r']:
                kana = to_hira(e['r'])
                kidx[ord(kana[0]) % 256][kana][0].add(head)
    for head, rows in names.items():
        nfiles[ord(head[0]) % 256][head] = rows
        for r in rows:
            k = romaji_key(r[1])
            if k:
                nidx[k].add(head)
            kana = to_hira(r[0] or head)
            kidx[ord(kana[0]) % 256][kana][1].add(head)
    for n, obj in kidx.items():
        dump(OUT / 'ja' / 'k' / f'{n}.json', {k: uniq(ordered(w) + ordered(nm - w), 30) for k, (w, nm) in obj.items()})
    for folder, shards in (('c', files), ('nc', nfiles)):
        for n, obj in shards.items():
            dump(OUT / 'ja' / folder / f'{n}.json', obj)
    out = {'count': sum(map(len, entries.values())), 'heads': len(entries),
           'names': sum(map(len, names.values())), 'nameHeads': len(names)}
    count = len(files) + len(nfiles)
    for folder, idx, key in (('r', ridx, 'split'), ('n', nidx, 'nsplit')):
        bucket_of, split = prefix_buckets(set(idx))
        rfiles = defaultdict(dict)
        for k, words in idx.items():
            rfiles[bucket_of[k]][k] = ordered(words)[:30]
        for b, obj in rfiles.items():
            dump(OUT / 'ja' / folder / bucket_file(b), obj)
        out[key] = split
        count += len(rfiles)
    out['files'] = count
    return out


# ---------- main ----------

def main():
    only = None
    if '--only' in sys.argv:
        only = set(sys.argv[sys.argv.index('--only') + 1].split(','))
    old = json.loads((OUT / 'meta.json').read_text(encoding='utf-8')) if only and (OUT / 'meta.json').exists() else {}
    parts = {}
    if only is None:
        # Remove the built data only: dict/README.md and dict/LICENSES/ (licence notices) stay.
        for d in ('en', 'th', 'zh', 'ja'):
            if (OUT / d).exists():
                shutil.rmtree(OUT / d)
    else:
        # Rebuilding some dictionaries: remove only their folders, keep the others and their meta.
        for name in only:
            for d in ({'en': ['en', 'th'], 'zh': ['zh'], 'ja': ['ja']}[name]):
                if (OUT / d).exists():
                    shutil.rmtree(OUT / d)
    want = lambda name: only is None or name in only
    print('loading sources')
    cmu = load_cmu()
    synsets, order = load_wordnet()
    tha = load_omw('wn-data-tha.tab', 'tha')
    cmn = load_omw('wn-data-cmn.tab', 'cmn')
    jpn = load_omw('wn-data-jpn.tab', 'jpn')

    if want('en'):
        print('building English')
        entries = build_en(synsets, order, cmu, tha, cmn, jpn)
        add_extra_en(entries, cmu)
        print('adding English words from Wiktionary')
        wikt_en = add_wikt_en(entries, cmu)
        print('adding Thai meanings from the Thai Wiktionary')
        th_en = add_thai_en(entries)
        print('adding Thai meanings from VOLUBILIS')
        vol_en = add_volubilis_en(entries)
        parts['en'] = write_en(entries)
        parts['en']['wikt'] = wikt_en
        parts['en']['thWikt'] = th_en
        parts['en']['volubilis'] = vol_en
        parts['th'] = write_th_index(synsets, order, tha)
    if want('zh'):
        print('building Chinese')
        zh_entries = build_zh(synsets, cmn, tha, order)
        print('adding Chinese words from Wiktionary')
        wikt_zh, pos_zh = add_wikt_zh(zh_entries)
        th_zh = add_thai_zh(zh_entries)
        vol_zh = add_volubilis_zh(zh_entries)
        parts['zh'] = write_zh(zh_entries)
        parts['zh']['thWikt'] = th_zh
        parts['zh']['volubilis'] = vol_zh
        parts['zh']['wikt'] = wikt_zh
        parts['zh']['wiktPos'] = pos_zh
    if want('ja'):
        print('building Japanese')
        words, known = build_ja(synsets, jpn, tha, order)
        print('adding Japanese names')
        names = build_names()
        print('adding Japanese words from Wiktionary')
        wikt_ja = add_wikt_ja(words, known, names)
        th_ja, th_names = add_thai_ja(words, names)
        parts['ja'] = write_ja(words, names)
        parts['ja']['wikt'] = wikt_ja
        parts['ja']['thWikt'] = th_ja
        parts['ja']['thWiktNames'] = th_names
    for name in ('en', 'th', 'zh', 'ja'):
        if name not in parts:
            parts[name] = old[name]
    en, th, zh, ja = parts['en'], parts['th'], parts['zh'], parts['ja']

    meta = {
        'version': 1,
        'en': en, 'th': th, 'zh': zh, 'ja': ja,
        'credits': [
            {'name': 'Princeton WordNet 3.0', 'url': 'https://wordnet.princeton.edu/', 'license': 'WordNet License'},
            {'name': 'Open Multilingual Wordnet (Thai, Chinese, Japanese)', 'url': 'https://github.com/omwn/omw-data', 'license': 'NICT / wordnet licenses'},
            {'name': 'CMU Pronouncing Dictionary', 'url': 'https://github.com/cmusphinx/cmudict', 'license': 'BSD-2-Clause'},
            {'name': 'CC-CEDICT', 'url': 'https://www.mdbg.net/chinese/dictionary?page=cc-cedict', 'license': 'CC BY-SA 4.0'},
            {'name': 'JMdict (EDRDG)', 'url': 'https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project', 'license': 'CC BY-SA 4.0'},
            {'name': 'JMnedict (EDRDG)', 'url': 'https://www.edrdg.org/enamdict/enamdict_doc.html', 'license': 'CC BY-SA 4.0'},
            {'name': 'Wiktionary (English and Thai editions), as data from kaikki.org (wiktextract)', 'url': 'https://kaikki.org/', 'license': 'CC BY-SA 4.0'},
            {'name': 'VOLUBILIS Mundo (Belisan)', 'url': 'https://belisan-volubilis.blogspot.com/', 'license': 'CC BY-SA 4.0'},
        ],
    }
    dump(OUT / 'meta.json', meta)
    print(json.dumps({k: {kk: vv for kk, vv in v.items() if kk != 'split'} for k, v in meta.items() if isinstance(v, dict)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
