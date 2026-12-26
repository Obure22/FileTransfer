package Tpu_8K31.uploadingfiles.compression;

import java.lang.invoke.MethodHandles;
import java.lang.invoke.VarHandle;
import java.nio.ByteOrder;
import java.util.Arrays;

/**
 * Собственный блочный кодек FT-LZ (часть формата FTC1).
 *
 * Это не обёртка над готовыми библиотеками, а собственная реализация:
 *  - LZ77-поиск совпадений по таблице хешей: на каждый хеш хранятся последние
 *    HASH_WAYS позиций, поэтому кандидаты лежат рядом в памяти (блок до 4 МБ, окно = блок);
 *  - список из 4 последних расстояний (rep-расстояния) как в LZMA-подобных схемах;
 *  - адаптивный бинарный range-кодер;
 *  - контекстные вероятностные модели: литералы с контекстом по старшему полубайту
 *    предыдущего байта и «matched literal» после совпадения, отдельные модели для
 *    типов токенов, длин (2..273) и расстояний (slot + прямые биты / reverse-дерево).
 *
 * Кодек самодостаточен: на вход — один сырой блок, на выход — сжатая полезная
 * нагрузка (< исходного размера) либо null, если сжимать невыгодно (тогда блок
 * сохраняется в контейнере как STORED).
 */
public final class FtlzBlockCodec {

    static final int MIN_MATCH = 3;
    static final int MAX_MATCH = 273;
    // Таблица хешей: на каждый хеш хранятся последние HASH_WAYS позиций (кольцевой
    // буфер). В отличие от цепочек prev[], все кандидаты лежат рядом в памяти —
    // поиск читает последовательные слоты вместо случайных промахов по 16 МБ.
    static final int HASH_WAYS = 32;
    static final int HASH_WAYS_BITS = Integer.numberOfTrailingZeros(HASH_WAYS);
    static final int HASH_MASK = HASH_WAYS - 1;
    private static final int LAZY_WAYS = 32;
    static final int NICE_LEN = 128;
    static final int HASH_BITS = 17;

    static final int LC = 4;
    static final int LITERAL_CONTEXTS = 1 << LC;
    static final int LITERAL_PROBS = 0x300; // обычное дерево + дерево с учётом matchByte
    static final int POS_STATES = 16;
    static final int POS_MASK = POS_STATES - 1;
    static final int STATES = 3; // 0 — после литерала/начало, 1 — после совпадения, 2 — после rep-совпадения
    static final int LEN_TREE_BITS = 9; // значения 0..271 (длина 2..273)
    static final int DIST_SLOT_BITS = 6;

    // Сравнение 8 байт за раз при поиске длины совпадения (порядок байт не важен —
    // сравниваем только на равенство, а номер первого различающегося байта берём
    // из младших байтов little-endian представления).
    private static final VarHandle LONG_LE =
            MethodHandles.byteArrayViewVarHandle(long[].class, ByteOrder.LITTLE_ENDIAN);

    private FtlzBlockCodec() {
    }

    /**
     * Сжимает блок. Возвращает сжатую нагрузку, только если она строго меньше
     * исходных байт; иначе null (выгоднее STORED).
     */
    public static byte[] compressIfSmaller(byte[] raw) {
        if (raw == null || raw.length == 0 || looksIncompressible(raw)) {
            return null;
        }
        RangeCoder.Encoder rc = new RangeCoder.Encoder(Math.min(raw.length, 64 * 1024), raw.length);
        try {
            encode(rc, raw);
        } catch (RangeCoder.LimitExceeded e) {
            return null;
        }
        byte[] result = rc.toByteArray();
        return result.length < raw.length ? result : null;
    }

    /**
     * Распаковывает блок ровно в {@code out.length} байт.
     * Любое несоответствие формату — CompressionException.
     */
    public static void decompress(byte[] compressed, byte[] out) {
        if (compressed == null || out == null) {
            throw new CompressionException("Пустой блок");
        }
        decode(compressed, out);
    }

    private static void encode(RangeCoder.Encoder rc, byte[] src) {
        final int n = src.length;

        int[] isMatch = RangeCoder.newModel(STATES * POS_STATES);
        int[] isRep = RangeCoder.newModel(POS_STATES);
        int[] repG0 = RangeCoder.newModel(POS_STATES);
        int[] repG1 = RangeCoder.newModel(POS_STATES);
        int[] repG2 = RangeCoder.newModel(POS_STATES);
        int[] lenTree = RangeCoder.newModel(1 << LEN_TREE_BITS);
        int[] distSlotTree = RangeCoder.newModel(1 << DIST_SLOT_BITS);
        int[] distLowTrees = RangeCoder.newModel(4 * 16);
        int[] literalProbs = RangeCoder.newModel(LITERAL_CONTEXTS * LITERAL_PROBS);

        int hashBits = hashBitsFor(n);
        int hashShift = 32 - hashBits;
        int hashSize = 1 << hashBits;
        int[] table = new int[hashSize * HASH_WAYS];
        int[] nextSlot = new int[hashSize];

        int[] rep = new int[4]; // расстояния (в байтах), 0 — ещё не задано
        int state = 0;
        int pos = 0;
        int lastInserted = -1;

        while (pos < n) {
            int posState = pos & POS_MASK;
            int maxLen = Math.min(MAX_MATCH, n - pos);

            // 1. Проверяем 4 последних расстояния (rep-совпадения).
            int bestRepLen = 0;
            int bestRepIdx = -1;
            if (maxLen >= 2) {
                for (int i = 0; i < 4; i++) {
                    int d = rep[i];
                    if (d <= 0 || d > pos) {
                        continue;
                    }
                    int len = matchLength(src, pos - d, pos, maxLen);
                    if (len > bestRepLen) {
                        bestRepLen = len;
                        bestRepIdx = i;
                    }
                }
            }

            // 2. Ищем новое совпадение по таблице хешей. Пропущенные позиции
            //    (внутри ранее выбранных совпадений) тоже добавляем в таблицу,
            //    чтобы находить более длинные совпадения.
            if (lastInserted < pos) {
                // Внутри длинных совпадений добавляем только последние 32 позиции:
                // этого достаточно для поиска, а время на мегабайтных повторах не тратится.
                int startQ = Math.max(lastInserted + 1, pos - 32);
                for (int q = startQ; q < pos; q++) {
                    if (q + MIN_MATCH <= n) {
                        insertHash(src, q, table, nextSlot, hashShift);
                    }
                }
                if (pos + MIN_MATCH <= n) {
                    insertHash(src, pos, table, nextSlot, hashShift);
                }
                lastInserted = pos;
            }

            int bestLen = 0;
            int bestDist = 0;
            if (pos + MIN_MATCH <= n && bestRepLen < NICE_LEN) {
                int h = hash(src, pos, hashShift);
                int base = h << HASH_WAYS_BITS;
                int total = nextSlot[h];
                int used = Math.min(total, HASH_WAYS);
                int slotIdx = (total - 1) & HASH_MASK;
                for (int k = 0; k < used; k++) {
                    int cand = table[base + slotIdx];
                    slotIdx = (slotIdx - 1) & HASH_MASK;
                    if (cand >= pos) {
                        continue; // сама текущая позиция, уже вставленная в таблицу
                    }
                    // Быстрая отбраковка: если байт на позиции лучшей длины не совпал, кандидат не нужен.
                    if (bestLen == 0
                            || (cand + bestLen < n && src[cand + bestLen] == src[pos + bestLen])) {
                        int len = matchLength(src, cand, pos, maxLen);
                        if (len > bestLen && len >= MIN_MATCH) {
                            bestLen = len;
                            bestDist = pos - cand;
                            if (len >= NICE_LEN || len == maxLen) {
                                break;
                            }
                        }
                    }
                }
            }

            // 3. Выбираем токен: rep-совпадение дешевле нового (не кодирует расстояние),
            //    поэтому при близкой длине предпочитаем его.
            if (bestRepIdx >= 0 && bestRepLen >= 2 && (bestRepLen + 1 >= bestLen || bestLen < MIN_MATCH)) {
                rc.encodeBit(isMatch, state * POS_STATES + posState, 1);
                rc.encodeBit(isRep, posState, 1);
                if (bestRepIdx == 0) {
                    rc.encodeBit(repG0, posState, 0);
                } else {
                    rc.encodeBit(repG0, posState, 1);
                    if (bestRepIdx == 1) {
                        rc.encodeBit(repG1, posState, 0);
                    } else {
                        rc.encodeBit(repG1, posState, 1);
                        rc.encodeBit(repG2, posState, bestRepIdx == 2 ? 0 : 1);
                    }
                }
                encodeTree(rc, lenTree, 0, LEN_TREE_BITS, bestRepLen - 2);
                int d = rep[bestRepIdx];
                for (int j = bestRepIdx; j > 0; j--) {
                    rep[j] = rep[j - 1];
                }
                rep[0] = d;
                state = 2;
                pos += bestRepLen;
            } else if (bestLen >= MIN_MATCH) {
                // Lazy matching: если на следующей позиции совпадение заметно длиннее,
                // выгоднее выдать литерал, а совпадение начать со следующего байта.
                boolean defer = false;
                if (bestLen < NICE_LEN && pos + 1 + MIN_MATCH <= n) {
                    insertHash(src, pos + 1, table, nextSlot, hashShift);
                    lastInserted = pos + 1;
                    int maxLen2 = Math.min(MAX_MATCH, n - (pos + 1));
                    int nextLen = searchBestLength(src, n, pos + 1, table, nextSlot, hashShift,
                            maxLen2, LAZY_WAYS);
                    defer = nextLen > bestLen + 1;
                }
                if (defer) {
                    emitLiteral(rc, isMatch, literalProbs, state, posState, pos, src, rep[0]);
                    state = 0;
                    pos++;
                } else {
                    rc.encodeBit(isMatch, state * POS_STATES + posState, 1);
                    rc.encodeBit(isRep, posState, 0);
                    encodeTree(rc, lenTree, 0, LEN_TREE_BITS, bestLen - 2);
                    encodeDistance(rc, distSlotTree, distLowTrees, bestDist);
                    rep[3] = rep[2];
                    rep[2] = rep[1];
                    rep[1] = rep[0];
                    rep[0] = bestDist;
                    state = 1;
                    pos += bestLen;
                }
            } else {
                emitLiteral(rc, isMatch, literalProbs, state, posState, pos, src, rep[0]);
                state = 0;
                pos++;
            }
        }
        rc.finish();
    }

    private static void emitLiteral(RangeCoder.Encoder rc, int[] isMatch, int[] literalProbs,
                                    int state, int posState, int pos, byte[] src, int rep0) {
        rc.encodeBit(isMatch, state * POS_STATES + posState, 0);
        int prevByte = pos > 0 ? (src[pos - 1] & 0xFF) : 0;
        int ctx = prevByte >>> (8 - LC);
        encodeLiteral(rc, literalProbs, ctx, state, pos, src, rep0, src[pos] & 0xFF);
    }

    private static void insertHash(byte[] src, int pos, int[] table, int[] nextSlot, int hashShift) {
        int h = hash(src, pos, hashShift);
        int slot = nextSlot[h]++;
        table[(h << HASH_WAYS_BITS) + (slot & HASH_MASK)] = pos;
    }

    // Длина лучшего совпадения на позиции pos (для lazy matching): просматриваем
    // не более maxCandidates последних позиций с тем же хешем.
    private static int searchBestLength(byte[] src, int n, int pos, int[] table, int[] nextSlot,
                                        int hashShift, int maxLen, int maxCandidates) {
        int h = hash(src, pos, hashShift);
        int base = h << HASH_WAYS_BITS;
        int total = nextSlot[h];
        int used = Math.min(Math.min(total, HASH_WAYS), maxCandidates);
        int slotIdx = (total - 1) & HASH_MASK;
        int best = 0;
        for (int k = 0; k < used; k++) {
            int cand = table[base + slotIdx];
            slotIdx = (slotIdx - 1) & HASH_MASK;
            if (cand >= pos) {
                continue;
            }
            if (best == 0 || (cand + best < n && src[cand + best] == src[pos + best])) {
                int len = matchLength(src, cand, pos, maxLen);
                if (len > best && len >= MIN_MATCH) {
                    best = len;
                    if (len >= NICE_LEN || len == maxLen) {
                        break;
                    }
                }
            }
        }
        return best;
    }

    // Быстрая проверка на несжимаемые данные (случайные байты, уже сжатые архивы,
    // медиафайлы): высокая энтропия по выборке И почти полное отсутствие
    // повторяющихся 4-байтных последовательностей. Одной энтропии мало: например,
    // у псевдослучайного, но периодического двоичного файла она тоже близка к 8.
    private static boolean looksIncompressible(byte[] raw) {
        final int len = raw.length;
        if (len < 64 * 1024) {
            return false;
        }
        final int half = 24 * 1024;
        final int sampleLen = half * 2;
        byte[] sample = new byte[sampleLen];
        System.arraycopy(raw, 0, sample, 0, half);
        System.arraycopy(raw, (len - half) / 2, sample, half, half);

        int[] freq = new int[256];
        for (byte b : sample) {
            freq[b & 0xFF]++;
        }
        double entropy = 0.0;
        for (int f : freq) {
            if (f == 0) {
                continue;
            }
            double p = (double) f / sampleLen;
            entropy -= p * (Math.log(p) / Math.log(2.0));
        }
        if (entropy <= 7.9) {
            return false;
        }

        int[] table = new int[1 << 16];
        Arrays.fill(table, -1);
        int windows = sampleLen - 3;
        int repeats = 0;
        int repeatLimit = windows / 50; // 2% повторов уже означают, что данные сжимаемы
        for (int i = 0; i < windows; i++) {
            int v = ((sample[i] & 0xFF) << 24)
                    | ((sample[i + 1] & 0xFF) << 16)
                    | ((sample[i + 2] & 0xFF) << 8)
                    | (sample[i + 3] & 0xFF);
            int h = (v * 0x9E3779B1) >>> 16;
            int prev = table[h];
            if (prev >= 0
                    && sample[prev] == sample[i]
                    && sample[prev + 1] == sample[i + 1]
                    && sample[prev + 2] == sample[i + 2]
                    && sample[prev + 3] == sample[i + 3]) {
                repeats++;
                if (repeats > repeatLimit) {
                    return false;
                }
            }
            table[h] = i;
        }
        return true;
    }

    private static void decode(byte[] compressed, byte[] out) {
        final int n = out.length;
        RangeCoder.Decoder rc = new RangeCoder.Decoder(compressed, 0, compressed.length);

        int[] isMatch = RangeCoder.newModel(STATES * POS_STATES);
        int[] isRep = RangeCoder.newModel(POS_STATES);
        int[] repG0 = RangeCoder.newModel(POS_STATES);
        int[] repG1 = RangeCoder.newModel(POS_STATES);
        int[] repG2 = RangeCoder.newModel(POS_STATES);
        int[] lenTree = RangeCoder.newModel(1 << LEN_TREE_BITS);
        int[] distSlotTree = RangeCoder.newModel(1 << DIST_SLOT_BITS);
        int[] distLowTrees = RangeCoder.newModel(4 * 16);
        int[] literalProbs = RangeCoder.newModel(LITERAL_CONTEXTS * LITERAL_PROBS);

        int[] rep = new int[4];
        int state = 0;
        int pos = 0;

        while (pos < n) {
            int posState = pos & POS_MASK;
            if (rc.decodeBit(isMatch, state * POS_STATES + posState) == 0) {
                int prevByte = pos > 0 ? (out[pos - 1] & 0xFF) : 0;
                int ctx = prevByte >>> (8 - LC);
                out[pos] = (byte) decodeLiteral(rc, literalProbs, ctx, state, pos, out, rep[0]);
                state = 0;
                pos++;
                continue;
            }

            int len;
            int dist;
            if (rc.decodeBit(isRep, posState) != 0) {
                int idx;
                if (rc.decodeBit(repG0, posState) == 0) {
                    idx = 0;
                } else if (rc.decodeBit(repG1, posState) == 0) {
                    idx = 1;
                } else {
                    idx = rc.decodeBit(repG2, posState) == 0 ? 2 : 3;
                }
                dist = rep[idx];
                if (dist <= 0 || dist > pos) {
                    throw new CompressionException("Повреждённый блок FT-LZ: некорректное rep-расстояние");
                }
                len = decodeTree(rc, lenTree, 0, LEN_TREE_BITS) + 2;
                for (int j = idx; j > 0; j--) {
                    rep[j] = rep[j - 1];
                }
                rep[0] = dist;
                state = 2;
            } else {
                len = decodeTree(rc, lenTree, 0, LEN_TREE_BITS) + 2;
                dist = decodeDistance(rc, distSlotTree, distLowTrees);
                if (dist <= 0 || dist > pos) {
                    throw new CompressionException("Повреждённый блок FT-LZ: расстояние вне блока");
                }
                rep[3] = rep[2];
                rep[2] = rep[1];
                rep[1] = rep[0];
                rep[0] = dist;
                state = 1;
            }

            if (len > n - pos) {
                throw new CompressionException("Повреждённый блок FT-LZ: длина совпадения за пределами блока");
            }
            if (dist >= len) {
                System.arraycopy(out, pos - dist, out, pos, len);
            } else {
                // Перекрывающееся совпадение (например, run из одного байта): сначала
                // копируем период dist, затем удваиваем уже записанный фрагмент.
                System.arraycopy(out, pos - dist, out, pos, dist);
                int copied = dist;
                while (copied < len) {
                    int chunk = Math.min(copied, len - copied);
                    System.arraycopy(out, pos, out, pos + copied, chunk);
                    copied += chunk;
                }
            }
            pos += len;
        }
    }

    private static int matchLength(byte[] src, int a, int b, int maxLen) {
        int len = 0;
        while (len + 8 <= maxLen) {
            long x = (long) LONG_LE.get(src, a + len);
            long y = (long) LONG_LE.get(src, b + len);
            long diff = x ^ y;
            if (diff != 0L) {
                return len + (Long.numberOfTrailingZeros(diff) >>> 3);
            }
            len += 8;
        }
        while (len < maxLen && src[a + len] == src[b + len]) {
            len++;
        }
        return len;
    }

    private static int hash(byte[] src, int pos, int hashShift) {
        int v = ((src[pos] & 0xFF) << 16)
                | ((src[pos + 1] & 0xFF) << 8)
                | (src[pos + 2] & 0xFF);
        return (v * 0x9E3779B1) >>> hashShift;
    }

    // Для маленьких блоков незачем держать таблицу на 2^17 хешей: уменьшаем её
    // так, чтобы на бакет приходилось примерно 4 исходных позиции (не меньше 64 бакетов).
    private static int hashBitsFor(int n) {
        int bits = HASH_BITS;
        int target = Math.max(64, n >> 2);
        while (bits > 6 && (1 << bits) > target) {
            bits--;
        }
        return bits;
    }

    // --- Кодирование литерала (с учётом ожидаемого байта после совпадения) ---

    private static void encodeLiteral(RangeCoder.Encoder rc, int[] probs, int ctx, int state,
                                      int pos, byte[] src, int rep0, int symbol) {
        int base = ctx * LITERAL_PROBS;
        int s = 1;
        if (state != 0 && rep0 > 0 && pos >= rep0) {
            int matchByte = src[pos - rep0] & 0xFF;
            int sym = symbol;
            do {
                int matchBit = (matchByte >>> 7) & 1;
                matchByte = (matchByte << 1) & 0xFF;
                int bit = (sym >>> 7) & 1;
                sym = (sym << 1) & 0xFF;
                rc.encodeBit(probs, base + ((1 + matchBit) << 8) + s, bit);
                s = (s << 1) | bit;
                if (matchBit != bit) {
                    while (s < 0x100) {
                        int b = (sym >>> 7) & 1;
                        sym = (sym << 1) & 0xFF;
                        rc.encodeBit(probs, base + s, b);
                        s = (s << 1) | b;
                    }
                    break;
                }
            } while (s < 0x100);
        } else {
            int sym = symbol;
            while (s < 0x100) {
                int bit = (sym >>> 7) & 1;
                sym = (sym << 1) & 0xFF;
                rc.encodeBit(probs, base + s, bit);
                s = (s << 1) | bit;
            }
        }
    }

    private static int decodeLiteral(RangeCoder.Decoder rc, int[] probs, int ctx, int state,
                                     int pos, byte[] out, int rep0) {
        int base = ctx * LITERAL_PROBS;
        int s = 1;
        if (state != 0 && rep0 > 0 && pos >= rep0) {
            int matchByte = out[pos - rep0] & 0xFF;
            do {
                int matchBit = (matchByte >>> 7) & 1;
                matchByte = (matchByte << 1) & 0xFF;
                int bit = rc.decodeBit(probs, base + ((1 + matchBit) << 8) + s);
                s = (s << 1) | bit;
                if (matchBit != bit) {
                    while (s < 0x100) {
                        s = (s << 1) | rc.decodeBit(probs, base + s);
                    }
                    break;
                }
            } while (s < 0x100);
        } else {
            while (s < 0x100) {
                s = (s << 1) | rc.decodeBit(probs, base + s);
            }
        }
        return s & 0xFF;
    }

    // --- Кодирование расстояний ---
    // dist-1 < 4 -> слот 0..3 без доп. битов; иначе слот = floor(log2(dist-1)) + 2,
    // доп. биты = слот - 2: старшие кодируются прямыми битами, младшие 4 — адаптивным деревом.

    private static void encodeDistance(RangeCoder.Encoder rc, int[] slotTree, int[] lowTrees, int dist) {
        int v = dist - 1;
        int slot;
        int extraBits;
        int footer;
        if (v < 4) {
            slot = v;
            extraBits = 0;
            footer = 0;
        } else {
            int e = 31 - Integer.numberOfLeadingZeros(v); // floor(log2(v)) >= 2
            slot = e + 2;
            extraBits = e;
            footer = v - (1 << e);
        }
        encodeTree(rc, slotTree, 0, DIST_SLOT_BITS, slot);
        if (extraBits > 0) {
            if (extraBits <= 4) {
                encodeReverseTree(rc, lowTrees, (extraBits - 1) * 16, extraBits, footer);
            } else {
                rc.encodeDirectBits(footer >>> 4, extraBits - 4);
                encodeReverseTree(rc, lowTrees, 3 * 16, 4, footer & 0x0F);
            }
        }
    }

    private static int decodeDistance(RangeCoder.Decoder rc, int[] slotTree, int[] lowTrees) {
        int slot = decodeTree(rc, slotTree, 0, DIST_SLOT_BITS);
        if (slot < 4) {
            return slot + 1;
        }
        int extraBits = slot - 2;
        int footer;
        if (extraBits <= 4) {
            footer = decodeReverseTree(rc, lowTrees, (extraBits - 1) * 16, extraBits);
        } else {
            long high = rc.decodeDirectBits(extraBits - 4);
            int low = decodeReverseTree(rc, lowTrees, 3 * 16, 4);
            long value = (high << 4) | low;
            if (value > Integer.MAX_VALUE) {
                throw new CompressionException("Повреждённый блок FT-LZ: расстояние слишком велико");
            }
            footer = (int) value;
        }
        long dist = (1L << extraBits) + footer + 1L;
        if (dist > Integer.MAX_VALUE) {
            throw new CompressionException("Повреждённый блок FT-LZ: расстояние слишком велико");
        }
        return (int) dist;
    }

    // --- Деревья битов ---

    private static void encodeTree(RangeCoder.Encoder rc, int[] probs, int base, int bits, int symbol) {
        int m = 1;
        for (int i = bits - 1; i >= 0; i--) {
            int bit = (symbol >>> i) & 1;
            rc.encodeBit(probs, base + m, bit);
            m = (m << 1) | bit;
        }
    }

    private static int decodeTree(RangeCoder.Decoder rc, int[] probs, int base, int bits) {
        int m = 1;
        for (int i = 0; i < bits; i++) {
            m = (m << 1) | rc.decodeBit(probs, base + m);
        }
        return m - (1 << bits);
    }

    private static void encodeReverseTree(RangeCoder.Encoder rc, int[] probs, int base, int bits, int symbol) {
        int m = 1;
        for (int i = 0; i < bits; i++) {
            int bit = (symbol >>> i) & 1;
            rc.encodeBit(probs, base + m, bit);
            m = (m << 1) | bit;
        }
    }

    private static int decodeReverseTree(RangeCoder.Decoder rc, int[] probs, int base, int bits) {
        int m = 1;
        int symbol = 0;
        for (int i = 0; i < bits; i++) {
            int bit = rc.decodeBit(probs, base + m);
            m = (m << 1) | bit;
            symbol |= bit << i;
        }
        return symbol;
    }

}
