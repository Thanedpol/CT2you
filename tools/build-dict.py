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

Output (all JSON, UTF-8, compact):
  dict/meta.json                 counts, bucket lists, credits
  dict/en/<key>.json             { word: entry }         key = first 2 (or 3) letters
  dict/th/<hex>.json             { thai: [english] }     Thai search into English, key = first char
  dict/zh/c/<n>.json             { simplified: entry }   n = first char code % 256
  dict/zh/p/<key>.json           { pinyinKey: [simplified] }
  dict/ja/c/<n>.json             { headword: [entry] }   n = first char code % 256
  dict/ja/r/<key>.json           { romajiKey: [headword] }
  dict/ja/k/<n>.json             { hiraganaReading: [headword] }  n = first char code % 256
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


def thai_keys(th):
    """The Thai word, and the word without a grammatical prefix (ที่มีความสุข is also found as มีความสุข)."""
    keys = [th]
    for pre in THAI_PREFIXES:
        if th.startswith(pre) and len(th) > len(pre) + 1:
            keys.append(th[len(pre):].lstrip())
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
    entries = defaultdict(list)
    parser = ET.iterparse(gzip.open(SRC / 'JMdict_e.gz'), events=('end',))
    for _, el in parser:
        if el.tag != 'entry':
            continue
        kebs = [k.findtext('keb') for k in el.findall('k_ele')]
        rebs = [r.findtext('reb') for r in el.findall('r_ele')]
        if not rebs:
            el.clear()
            continue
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
    return entries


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


def write_ja(entries):
    files = defaultdict(dict)
    ridx = defaultdict(set)
    kidx = defaultdict(lambda: defaultdict(set))
    for head, lst in entries.items():
        files[ord(head[0]) % 256][head] = lst
        for e in lst:
            k = romaji_key(e['ro'])
            if k:
                ridx[k].add(head)
            if e['r']:
                kana = to_hira(e['r'])
                kidx[ord(kana[0]) % 256][kana].add(head)
    for n, obj in kidx.items():
        dump(OUT / 'ja' / 'k' / f'{n}.json', {k: sorted(v, key=len)[:30] for k, v in obj.items()})
    for n, obj in files.items():
        dump(OUT / 'ja' / 'c' / f'{n}.json', obj)
    bucket_of, split = prefix_buckets(set(ridx))
    rfiles = defaultdict(dict)
    for k, words in ridx.items():
        rfiles[bucket_of[k]][k] = sorted(words, key=len)[:30]
    for b, obj in rfiles.items():
        dump(OUT / 'ja' / 'r' / bucket_file(b), obj)
    return {'count': sum(map(len, entries.values())), 'heads': len(entries), 'split': split,
            'files': len(files) + len(rfiles)}


# ---------- main ----------

def main():
    only = None
    if '--only' in sys.argv:
        only = set(sys.argv[sys.argv.index('--only') + 1].split(','))
    old = json.loads((OUT / 'meta.json').read_text(encoding='utf-8')) if only and (OUT / 'meta.json').exists() else {}
    parts = {}
    if only is None:
        if OUT.exists():
            shutil.rmtree(OUT)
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
        parts['en'] = write_en(entries)
        parts['th'] = write_th_index(synsets, order, tha)
    if want('zh'):
        print('building Chinese')
        parts['zh'] = write_zh(build_zh(synsets, cmn, tha, order))
    if want('ja'):
        print('building Japanese')
        parts['ja'] = write_ja(build_ja(synsets, jpn, tha, order))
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
        ],
    }
    dump(OUT / 'meta.json', meta)
    print(json.dumps({k: {kk: vv for kk, vv in v.items() if kk != 'split'} for k, v in meta.items() if isinstance(v, dict)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
