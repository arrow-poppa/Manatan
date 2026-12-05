/*
 * Origin note:
 * `ScriptSpacing`, `spacingOfCodePoint`, `dominantSpacing`, `lineSeparator`,
 * `fragmentSeparator`, `joinOcrLines`, `LookupSelection`, and `buildLookupSelection`
 * are ported from owner `arrow-poppa`'s MIT-relicensed code in their Chimahon fork
 * (`OcrTextBoundaries.kt`, `OcrJoinedText.kt`, and owner-authored lines of `OcrLookupText.kt`).
 * `isWholeWordScanLanguage`, `effectiveScanResolution`, `effectiveSearchResolution`,
 * and `prepareLookupRequest` are independently implemented from the fork specification.
 */

import type {
    EffectiveScanResolution,
    EffectiveSearchResolution,
    ScanResolutionSetting,
    SearchResolutionSetting,
    YomitanLanguage,
} from '@/Manatan/types';

export type ScriptSpacing = 'spaced' | 'unspaced' | 'neutral';

export interface LookupSelection {
    query: string;
    start: number;
    end: number;
    tappedOffset: number;
}

export interface JoinedOcrLines {
    text: string;
    starts: number[];
    ends: number[];
}

export interface DisplayLineOffsetMapping {
    joinedText: string;
    joinedOffset: number;
    lineStart: number;
    lineEnd: number;
    mapJoinedRangeToDisplay: (joinedStart: number, joinedLength: number) => { startChar: number; length: number };
}

export interface PrepareLookupOptions {
    text: string;
    tapOffset: number;
    language?: YomitanLanguage | string | null;
    scanResolution?: ScanResolutionSetting;
    lineStart?: number;
    lineEnd?: number;
}

export interface PreparedLookupRequest {
    text: string;
    byteIndex: number;
    startChar: number;
    endChar: number;
    resolution: EffectiveScanResolution;
    selection: LookupSelection | null;
}

export const CONTINUATION_GAP_RATIO = 0.18;

const textEncoder = new TextEncoder();

const WHITESPACE_REGEX = /\s/u;
const LETTER_REGEX = /\p{L}/u;
const COMBINING_MARK_REGEX = /\p{M}/u;
const LOOKUP_START_CHAR_REGEX = /[\p{L}\p{N}\p{M}]/u;
const UNSPACED_SCRIPT_REGEX =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\p{Script=Yi}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
const NEUTRAL_SCRIPT_REGEX = /[\p{Script=Common}\p{Script=Inherited}\p{Cn}]/u;
const CLOSING_PUNCT_CATEGORY_REGEX = /[\p{Pe}\p{Pf}]/u;
const OPENING_PUNCT_CATEGORY_REGEX = /[\p{Ps}\p{Pi}]/u;

const CLOSING_POINTS: ReadonlySet<number> = new Set(
    Array.from(',.;:!?%…،؛؟۔।॥։').map((ch) => ch.codePointAt(0) as number),
);

const CHARACTER_SCAN_LANGUAGES: ReadonlySet<string> = new Set([
    'japanese',
    'ja',
    'jp',
    'jpn',
    'chinese',
    'zh',
    'zh-cn',
    'zh-tw',
    'zh-hans',
    'zh-hant',
    'cantonese',
    'yue',
    'zh-hk',
    'korean',
    'ko',
    'kor',
]);

const UNKNOWN_LANGUAGE_TOKENS: ReadonlySet<string> = new Set(['', 'unknown', 'auto']);

export const ELISION_ANCHOR_LANGUAGES: ReadonlyArray<string> = ['italian'];

const ELISION_ANCHOR_LANGUAGE_SET: ReadonlySet<string> = new Set([...ELISION_ANCHOR_LANGUAGES, 'it']);

const shouldAnchorAfterApostrophe = (language?: string | null): boolean => {
    if (!language) {
        return false;
    }
    return ELISION_ANCHOR_LANGUAGE_SET.has(language.trim().toLowerCase().replace(/_/g, '-'));
};

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

const codePointAtSafe = (text: string, index: number): number => text.codePointAt(index) ?? 0;

const codePointLength = (codePoint: number): number => (codePoint > 0xffff ? 2 : 1);

const codePointBefore = (text: string, endExclusive: number): { codePoint: number; startIndex: number } => {
    const low = text.charCodeAt(endExclusive - 1);
    if (low >= 0xdc00 && low <= 0xdfff && endExclusive >= 2) {
        const high = text.charCodeAt(endExclusive - 2);
        if (high >= 0xd800 && high <= 0xdbff) {
            return {
                codePoint: codePointAtSafe(text, endExclusive - 2),
                startIndex: endExclusive - 2,
            };
        }
    }
    return {
        codePoint: low,
        startIndex: endExclusive - 1,
    };
};

const isCombiningMark = (codePoint: number): boolean => COMBINING_MARK_REGEX.test(String.fromCodePoint(codePoint));

const isLetterCodePoint = (codePoint: number): boolean => LETTER_REGEX.test(String.fromCodePoint(codePoint));

const isWhitespaceCodePoint = (codePoint: number): boolean => WHITESPACE_REGEX.test(String.fromCodePoint(codePoint));

const isLineBreakHyphen = (codePoint: number): boolean =>
    codePoint === 0x002d || codePoint === 0x2010 || codePoint === 0x00ad;

const isApostrophe = (codePoint: number): boolean => codePoint === 0x0027 || codePoint === 0x2019;

const isInternalWordConnector = (char: string): boolean =>
    char === "'" || char === '\u2019' || char === '-' || char === '\u2010' || char === '\u2011';

const isLookupStartChar = (char: string): boolean => LOOKUP_START_CHAR_REGEX.test(char);

export const spacingOfCodePoint = (codePoint: number): ScriptSpacing => {
    const ch = String.fromCodePoint(codePoint);
    if (WHITESPACE_REGEX.test(ch)) {
        return 'neutral';
    }
    if (
        (codePoint >= 0x3000 && codePoint <= 0x303f) ||
        (codePoint >= 0xff00 && codePoint <= 0xff9f) ||
        (codePoint >= 0x30fb && codePoint <= 0x30fc)
    ) {
        return 'unspaced';
    }
    if (UNSPACED_SCRIPT_REGEX.test(ch)) {
        return 'unspaced';
    }
    if (NEUTRAL_SCRIPT_REGEX.test(ch)) {
        return 'neutral';
    }
    return 'spaced';
};

export const dominantSpacing = (text: string): ScriptSpacing => {
    let spaced = 0;
    let unspaced = 0;
    let index = 0;
    while (index < text.length) {
        const cp = codePointAtSafe(text, index);
        const spacing = spacingOfCodePoint(cp);
        if (spacing === 'spaced') {
            spaced += 1;
        } else if (spacing === 'unspaced') {
            unspaced += 1;
        }
        index += codePointLength(cp);
    }
    if (unspaced === 0 && spaced === 0) {
        return 'neutral';
    }
    return unspaced > spaced ? 'unspaced' : 'spaced';
};

export const isClosingPunctuation = (codePoint: number): boolean => {
    if (CLOSING_POINTS.has(codePoint)) {
        return true;
    }
    return CLOSING_PUNCT_CATEGORY_REGEX.test(String.fromCodePoint(codePoint));
};

export const isOpeningPunctuation = (codePoint: number): boolean => {
    if (codePoint === 0x00bf || codePoint === 0x00a1) {
        return true;
    }
    return OPENING_PUNCT_CATEGORY_REGEX.test(String.fromCodePoint(codePoint));
};

const lastBaseIndex = (text: string): number => {
    let index = text.length;
    while (index > 0) {
        const { codePoint, startIndex } = codePointBefore(text, index);
        index = startIndex;
        if (!isCombiningMark(codePoint)) {
            return index;
        }
    }
    return -1;
};

const nearestSpacing = (text: string, fromEnd: boolean): ScriptSpacing => {
    if (fromEnd) {
        let index = text.length;
        while (index > 0) {
            const { codePoint, startIndex } = codePointBefore(text, index);
            const spacing = spacingOfCodePoint(codePoint);
            if (spacing !== 'neutral') {
                return spacing;
            }
            if (isWhitespaceCodePoint(codePoint)) {
                return 'neutral';
            }
            index = startIndex;
        }
        return 'neutral';
    }

    let index = 0;
    while (index < text.length) {
        const codePoint = codePointAtSafe(text, index);
        const spacing = spacingOfCodePoint(codePoint);
        if (spacing !== 'neutral') {
            return spacing;
        }
        if (isWhitespaceCodePoint(codePoint)) {
            return 'neutral';
        }
        index += codePointLength(codePoint);
    }
    return 'neutral';
};

interface JoinEdges {
    last: number;
    first: number;
    leftSpacing: ScriptSpacing;
    rightSpacing: ScriptSpacing;
    touchesWhitespace: boolean;
}

const computeJoinEdges = (previous: string, next: string): JoinEdges | null => {
    if (!previous || !next) {
        return null;
    }
    const baseIdx = lastBaseIndex(previous);
    const last =
        baseIdx >= 0 ? codePointAtSafe(previous, baseIdx) : codePointBefore(previous, previous.length).codePoint;
    const first = codePointAtSafe(next, 0);
    return {
        last,
        first,
        leftSpacing: nearestSpacing(previous, true),
        rightSpacing: nearestSpacing(next, false),
        touchesWhitespace: isWhitespaceCodePoint(last) || isWhitespaceCodePoint(first),
    };
};

const edgesAreUnspaced = (edges: JoinEdges, context: ScriptSpacing): boolean => {
    if (spacingOfCodePoint(edges.last) === 'unspaced' || spacingOfCodePoint(edges.first) === 'unspaced') {
        return true;
    }
    const left = edges.leftSpacing === 'neutral' ? context : edges.leftSpacing;
    const right = edges.rightSpacing === 'neutral' ? context : edges.rightSpacing;
    return left === 'unspaced' || right === 'unspaced';
};

const hasLetterBeforeLast = (previous: string): boolean => {
    const end = lastBaseIndex(previous);
    if (end <= 0) {
        return false;
    }
    const { codePoint } = codePointBefore(previous, end);
    return isLetterCodePoint(codePoint);
};

export const lineSeparator = (previous: string, next: string, context: ScriptSpacing = 'neutral'): string => {
    const edges = computeJoinEdges(previous, next);
    if (!edges || edges.touchesWhitespace || edgesAreUnspaced(edges, context)) {
        return '';
    }
    if (isClosingPunctuation(edges.first) || isOpeningPunctuation(edges.last)) {
        return '';
    }
    if (isLineBreakHyphen(edges.last) && hasLetterBeforeLast(previous) && isLetterCodePoint(edges.first)) {
        return '';
    }
    if (isApostrophe(edges.last) && hasLetterBeforeLast(previous) && isLetterCodePoint(edges.first)) {
        return '';
    }
    return ' ';
};

export const fragmentSeparator = (
    previous: string,
    next: string,
    gapRatio: number | null | undefined,
    context: ScriptSpacing = 'neutral',
): string => {
    const edges = computeJoinEdges(previous, next);
    if (!edges || edges.touchesWhitespace || edgesAreUnspaced(edges, context)) {
        return '';
    }
    if (gapRatio == null || !Number.isFinite(gapRatio) || gapRatio <= CONTINUATION_GAP_RATIO) {
        return '';
    }
    if (isClosingPunctuation(edges.first) || isOpeningPunctuation(edges.last)) {
        return '';
    }
    return ' ';
};

export const joinOcrLines = (lines: ReadonlyArray<string>): JoinedOcrLines => {
    if (lines.length === 0) {
        return { text: '', starts: [], ends: [] };
    }
    const context = dominantSpacing(lines.join(''));
    const starts: number[] = [];
    const ends: number[] = [];
    let text = '';

    for (let i = 0; i < lines.length; i++) {
        if (i > 0) {
            text += lineSeparator(lines[i - 1], lines[i], context);
        }
        starts.push(text.length);
        text += lines[i];
        ends.push(text.length);
    }

    return { text, starts, ends };
};

export const joinDisplayLinesWithOffsetMap = (displayText: string, rawOffset: number): DisplayLineOffsetMapping => {
    const segments: Array<{ text: string; rawStart: number; rawEnd: number }> = [];
    const breakRegex = /[\u200B\r\n]+/g;
    let cursor = 0;
    let match = breakRegex.exec(displayText);

    while (match !== null) {
        segments.push({
            text: displayText.slice(cursor, match.index),
            rawStart: cursor,
            rawEnd: match.index,
        });
        cursor = match.index + match[0].length;
        match = breakRegex.exec(displayText);
    }

    segments.push({
        text: displayText.slice(cursor),
        rawStart: cursor,
        rawEnd: displayText.length,
    });

    const nonEmpty = segments.filter((seg) => seg.text.length > 0);
    if (nonEmpty.length === 0) {
        return {
            joinedText: '',
            joinedOffset: 0,
            lineStart: 0,
            lineEnd: 0,
            mapJoinedRangeToDisplay: () => ({ startChar: 0, length: 0 }),
        };
    }

    const joined = joinOcrLines(nonEmpty.map((seg) => seg.text));
    const safeRawOffset = clamp(rawOffset, 0, displayText.length);

    let lineIdx = nonEmpty.length - 1;
    let inLineOffset = nonEmpty[lineIdx].text.length;
    for (let i = 0; i < nonEmpty.length; i++) {
        const seg = nonEmpty[i];
        if (safeRawOffset < seg.rawEnd) {
            lineIdx = i;
            inLineOffset = Math.max(0, safeRawOffset - seg.rawStart);
            break;
        }
    }

    const joinedOffset = clamp(joined.starts[lineIdx] + inLineOffset, 0, joined.text.length);
    const lineStart = joined.starts[lineIdx];
    const lineEnd = joined.ends[lineIdx];

    const mapJoinedIndexToDisplay = (joinedIndex: number, isEnd: boolean): number => {
        const clamped = clamp(joinedIndex, 0, joined.text.length);
        for (let i = 0; i < nonEmpty.length; i++) {
            const jStart = joined.starts[i];
            const jEnd = joined.ends[i];
            if (isEnd ? clamped <= jEnd : clamped < jEnd) {
                const offsetInSeg = clamp(clamped - jStart, 0, nonEmpty[i].text.length);
                return nonEmpty[i].rawStart + offsetInSeg;
            }
        }
        return nonEmpty[nonEmpty.length - 1].rawEnd;
    };

    return {
        joinedText: joined.text,
        joinedOffset,
        lineStart,
        lineEnd,
        mapJoinedRangeToDisplay: (joinedStart: number, joinedLength: number) => {
            const startChar = mapJoinedIndexToDisplay(joinedStart, false);
            const endChar = mapJoinedIndexToDisplay(joinedStart + Math.max(1, joinedLength), true);
            return {
                startChar,
                length: Math.max(1, endChar - startChar),
            };
        },
    };
};

export const isWholeWordScanLanguage = (language?: string | null): boolean => {
    if (!language) {
        return false;
    }
    const normalized = language.trim().toLowerCase().replace(/_/g, '-');
    if (UNKNOWN_LANGUAGE_TOKENS.has(normalized)) {
        return false;
    }
    return !CHARACTER_SCAN_LANGUAGES.has(normalized);
};

export const effectiveScanResolution = (
    stored?: ScanResolutionSetting | string | null,
    language?: string | null,
): EffectiveScanResolution => {
    if (stored === 'word' || stored === 'character') {
        return stored;
    }
    return isWholeWordScanLanguage(language) ? 'word' : 'character';
};

export const effectiveSearchResolution = (
    stored?: SearchResolutionSetting | string | null,
    language?: string | null,
): EffectiveSearchResolution => {
    if (stored === 'word' || stored === 'letter') {
        return stored;
    }
    return isWholeWordScanLanguage(language) ? 'word' : 'letter';
};

const isWholeWordCharAt = (text: string, index: number, lineStart: number, lineEnd: number): boolean => {
    if (index < lineStart || index >= lineEnd) {
        return false;
    }
    const char = text[index];
    if (isLookupStartChar(char)) {
        return true;
    }
    if (!isInternalWordConnector(char)) {
        return false;
    }
    return (
        index > lineStart &&
        index + 1 < lineEnd &&
        isLookupStartChar(text[index - 1]) &&
        isLookupStartChar(text[index + 1])
    );
};

export const buildLookupSelection = (
    text: string,
    tapOffset: number,
    wholeWord: boolean,
    lineStart: number = 0,
    lineEnd: number = text.length,
    anchorAfterApostrophe: boolean = false,
): LookupSelection | null => {
    if (!text.length) {
        return null;
    }
    const safeLineStart = clamp(lineStart, 0, text.length);
    const safeLineEnd = clamp(lineEnd, safeLineStart, text.length);
    if (safeLineStart === safeLineEnd) {
        return null;
    }
    const tap = clamp(tapOffset, safeLineStart, safeLineEnd - 1);

    if (!wholeWord) {
        if (!isLookupStartChar(text[tap])) {
            return null;
        }
        let end = tap;
        while (end < safeLineEnd && text[end] !== '\n' && text[end] !== '\r') {
            end += 1;
        }
        const query = text.slice(tap, end);
        if (!query.trim()) {
            return null;
        }
        return {
            query,
            start: tap,
            end,
            tappedOffset: tap,
        };
    }

    if (!isWholeWordCharAt(text, tap, safeLineStart, safeLineEnd)) {
        return null;
    }

    let start = tap;
    while (start > safeLineStart && isWholeWordCharAt(text, start - 1, safeLineStart, safeLineEnd)) {
        start -= 1;
    }

    let end = tap + 1;
    while (end < safeLineEnd && isWholeWordCharAt(text, end, safeLineStart, safeLineEnd)) {
        end += 1;
    }

    if (anchorAfterApostrophe) {
        let apostropheIndex = -1;
        for (let i = tap - 1; i >= start; i -= 1) {
            const cp = codePointAtSafe(text, i);
            if (isApostrophe(cp)) {
                apostropheIndex = i;
                break;
            }
        }
        if (apostropheIndex >= start && apostropheIndex + 1 < end) {
            start = apostropheIndex + 1;
        }
    }

    if (start >= end) {
        return null;
    }

    return {
        query: text.slice(start, end),
        start,
        end,
        tappedOffset: tap,
    };
};

const findLineBounds = (text: string, offset: number): { lineStart: number; lineEnd: number } => {
    const safeOffset = clamp(offset, 0, text.length);
    let lineStart = safeOffset;
    while (lineStart > 0 && text[lineStart - 1] !== '\n' && text[lineStart - 1] !== '\r') {
        lineStart -= 1;
    }
    let lineEnd = safeOffset;
    while (lineEnd < text.length && text[lineEnd] !== '\n' && text[lineEnd] !== '\r') {
        lineEnd += 1;
    }
    return { lineStart, lineEnd };
};

export const prepareLookupRequest = (options: PrepareLookupOptions): PreparedLookupRequest => {
    const { text, tapOffset, language, scanResolution } = options;
    const resolution = effectiveScanResolution(scanResolution, language);
    const bounds =
        options.lineStart !== undefined && options.lineEnd !== undefined
            ? { lineStart: options.lineStart, lineEnd: options.lineEnd }
            : findLineBounds(text, tapOffset);
    const selection = buildLookupSelection(
        text,
        tapOffset,
        resolution === 'word',
        bounds.lineStart,
        bounds.lineEnd,
        shouldAnchorAfterApostrophe(language),
    );
    const safeTap = clamp(tapOffset, 0, text.length);
    const startChar = selection ? selection.start : safeTap;
    const endChar = selection ? selection.end : safeTap;
    const byteIndex = textEncoder.encode(text.slice(0, startChar)).length;

    return {
        text,
        byteIndex,
        startChar,
        endChar,
        resolution,
        selection,
    };
};
