import { describe, expect, it } from 'vitest';

import {
    getDefaultSettings,
    mergeProfileWithDeviceSettings,
    normalizeSavedSettings,
    stripDeviceOnlySettings,
} from '@/Manatan/services/profileStoreLogic';
import { cleanPunctuation } from '@/Manatan/utils/api';
import { isNoSpaceLanguage, NO_SPACE_LANGUAGES } from '@/Manatan/utils/language';
import noSpaceLanguagesData from '@/Manatan/utils/noSpaceLanguages.json';
import {
    buildLookupSelection,
    CONTINUATION_GAP_RATIO,
    dominantSpacing,
    effectiveScanResolution,
    effectiveSearchResolution,
    fragmentSeparator,
    isWholeWordScanLanguage,
    joinDisplayLinesWithOffsetMap,
    joinOcrLines,
    lineSeparator,
    prepareLookupRequest,
    spacingOfCodePoint,
} from '@/Manatan/utils/wordBoundary';

describe('wordBoundary resolution defaults and overrides', () => {
    it('classifies whole-word scan languages according to spec', () => {
        expect(isWholeWordScanLanguage('english')).toBe(true);
        expect(isWholeWordScanLanguage('portuguese')).toBe(true);
        expect(isWholeWordScanLanguage('spanish')).toBe(true);
        expect(isWholeWordScanLanguage('french')).toBe(true);
        expect(isWholeWordScanLanguage('german')).toBe(true);
        expect(isWholeWordScanLanguage('russian')).toBe(true);
        expect(isWholeWordScanLanguage('arabic')).toBe(true);

        expect(isWholeWordScanLanguage('japanese')).toBe(false);
        expect(isWholeWordScanLanguage('chinese')).toBe(false);
        expect(isWholeWordScanLanguage('cantonese')).toBe(false);
        expect(isWholeWordScanLanguage('korean')).toBe(false);
        expect(isWholeWordScanLanguage('')).toBe(false);
        expect(isWholeWordScanLanguage('   ')).toBe(false);
        expect(isWholeWordScanLanguage('unknown')).toBe(false);
        expect(isWholeWordScanLanguage(null)).toBe(false);
        expect(isWholeWordScanLanguage(undefined)).toBe(false);
    });

    it('resolves auto scan and search resolutions per language', () => {
        expect(effectiveScanResolution('', 'portuguese')).toBe('word');
        expect(effectiveScanResolution('', 'spanish')).toBe('word');
        expect(effectiveScanResolution('', 'english')).toBe('word');
        expect(effectiveScanResolution('', 'japanese')).toBe('character');
        expect(effectiveScanResolution('', 'chinese')).toBe('character');
        expect(effectiveScanResolution('', 'cantonese')).toBe('character');
        expect(effectiveScanResolution('', 'korean')).toBe('character');
        expect(effectiveScanResolution('', '')).toBe('character');

        expect(effectiveSearchResolution('', 'portuguese')).toBe('word');
        expect(effectiveSearchResolution('', 'english')).toBe('word');
        expect(effectiveSearchResolution('', 'japanese')).toBe('letter');
        expect(effectiveSearchResolution('', 'korean')).toBe('letter');
    });

    it('lets explicit scan and search resolution overrides win', () => {
        expect(effectiveScanResolution('word', 'japanese')).toBe('word');
        expect(effectiveScanResolution('character', 'english')).toBe('character');
        expect(effectiveScanResolution('character', 'portuguese')).toBe('character');

        expect(effectiveSearchResolution('word', 'japanese')).toBe('word');
        expect(effectiveSearchResolution('letter', 'english')).toBe('letter');
    });
});

describe('buildLookupSelection', () => {
    it('selects whole word when tapping mid-word in Spanish and Portuguese', () => {
        const spanish = 'voy a escoger';
        const tapInEscoger = spanish.indexOf('coger');
        expect(buildLookupSelection(spanish, tapInEscoger, true)).toEqual({
            query: 'escoger',
            start: 6,
            end: 13,
            tappedOffset: tapInEscoger,
        });

        const portuguese = 'palavra';
        const tapInVra = portuguese.indexOf('vra');
        expect(buildLookupSelection(portuguese, tapInVra, true)).toEqual({
            query: 'palavra',
            start: 0,
            end: 7,
            tappedOffset: tapInVra,
        });
    });

    it('preserves internal word connectors for elision and hyphenated compounds', () => {
        const french = "l'esprit libre";
        expect(buildLookupSelection(french, 3, true)).toEqual({
            query: "l'esprit",
            start: 0,
            end: 8,
            tappedOffset: 3,
        });
        expect(buildLookupSelection(french, 1, true)?.query).toBe("l'esprit");

        const smartApostrophe = 'l\u2019esprit';
        expect(buildLookupSelection(smartApostrophe, 2, true)?.query).toBe('l\u2019esprit');

        const portugueseCompound = 'bem-estar social';
        expect(buildLookupSelection(portugueseCompound, 5, true)).toEqual({
            query: 'bem-estar',
            start: 0,
            end: 9,
            tappedOffset: 5,
        });
        expect(buildLookupSelection(portugueseCompound, 3, true)?.query).toBe('bem-estar');

        const nonBreakingHyphen = 'bem\u2011estar';
        expect(buildLookupSelection(nonBreakingHyphen, 4, true)?.query).toBe('bem\u2011estar');
    });

    it('clamps word selection to the active line bounds', () => {
        const multiline = 'firstword\nsecondword';
        const tapInSecond = multiline.indexOf('cond');
        const selection = buildLookupSelection(multiline, tapInSecond, true, 10, multiline.length);
        expect(selection).toEqual({
            query: 'secondword',
            start: 10,
            end: 20,
            tappedOffset: tapInSecond,
        });

        const clamped = buildLookupSelection('abcde', 2, true, 1, 4);
        expect(clamped).toEqual({
            query: 'bcd',
            start: 1,
            end: 4,
            tappedOffset: 2,
        });
    });

    it('keeps character scanning from tapped offset for CJK runs', () => {
        const japanese = '日本語のテスト';
        expect(buildLookupSelection(japanese, 2, false)).toEqual({
            query: '語のテスト',
            start: 2,
            end: 7,
            tappedOffset: 2,
        });
    });

    it('returns null when tapping whitespace or standalone punctuation in word mode', () => {
        expect(buildLookupSelection('hello, world', 5, true)).toBeNull();
        expect(buildLookupSelection('hello, world', 6, true)).toBeNull();
    });
});

describe('script spacing and OCR line/fragment separators', () => {
    it('classifies spaced, unspaced, and neutral scripts', () => {
        expect(spacingOfCodePoint('a'.codePointAt(0) as number)).toBe('spaced');
        expect(spacingOfCodePoint('Д'.codePointAt(0) as number)).toBe('spaced');
        expect(spacingOfCodePoint('Ω'.codePointAt(0) as number)).toBe('spaced');
        expect(spacingOfCodePoint('한'.codePointAt(0) as number)).toBe('spaced');
        expect(spacingOfCodePoint('日'.codePointAt(0) as number)).toBe('unspaced');
        expect(spacingOfCodePoint('あ'.codePointAt(0) as number)).toBe('unspaced');
        expect(spacingOfCodePoint('カ'.codePointAt(0) as number)).toBe('unspaced');
        expect(spacingOfCodePoint('ก'.codePointAt(0) as number)).toBe('unspaced');
        expect(spacingOfCodePoint('5'.codePointAt(0) as number)).toBe('neutral');
        expect(spacingOfCodePoint(' '.codePointAt(0) as number)).toBe('neutral');

        expect(dominantSpacing('Hello world')).toBe('spaced');
        expect(dominantSpacing('日本語のテスト')).toBe('unspaced');
        expect(dominantSpacing('12345')).toBe('neutral');
    });

    it('computes script-aware line separators', () => {
        expect(lineSeparator('first', 'second')).toBe(' ');
        expect(lineSeparator('voy a', 'escoger')).toBe(' ');
        expect(lineSeparator('日本', '語')).toBe('');
        expect(lineSeparator('palav-', 'ra')).toBe('');
        expect(lineSeparator("l'", 'esprit')).toBe('');
        expect(lineSeparator('hello', '!')).toBe('');
        expect(lineSeparator('¿', 'qué')).toBe('');
        expect(lineSeparator('hello ', 'world')).toBe('');
    });

    it('computes geometry-aware fragment separators', () => {
        expect(fragmentSeparator('el', 'saxofon', 0.35)).toBe(' ');
        expect(fragmentSeparator('pal', 'avra', CONTINUATION_GAP_RATIO)).toBe('');
        expect(fragmentSeparator('pal', 'avra', 0.1)).toBe('');
        expect(fragmentSeparator('el', 'saxofon', null)).toBe('');
        expect(fragmentSeparator('日本', '語', 0.5)).toBe('');
        expect(fragmentSeparator('hola', '!', 0.4)).toBe('');
        expect(fragmentSeparator('(', 'hola', 0.4)).toBe('');
    });

    it('joins OCR lines and maps display offsets accurately', () => {
        expect(joinOcrLines(['first', 'second']).text).toBe('first second');
        expect(joinOcrLines(['日本', '語']).text).toBe('日本語');
        expect(joinOcrLines(['bem-', 'estar']).text).toBe('bem-estar');

        const mapped = joinDisplayLinesWithOffsetMap('voy a\nescoger', 8);
        expect(mapped.joinedText).toBe('voy a escoger');
        expect(mapped.joinedOffset).toBe(8);
        expect(mapped.lineStart).toBe(6);
        expect(mapped.lineEnd).toBe(13);
        expect(mapped.mapJoinedRangeToDisplay(6, 7)).toEqual({ startChar: 6, length: 7 });
    });
});

describe('prepareLookupRequest shared helper', () => {
    it('re-anchors spaced languages to word start and keeps full text for phrasal lookups', () => {
        const prepared = prepareLookupRequest({
            text: 'look up the word',
            tapOffset: 2,
            language: 'english',
            scanResolution: '',
        });
        expect(prepared.resolution).toBe('word');
        expect(prepared.startChar).toBe(0);
        expect(prepared.endChar).toBe(4);
        expect(prepared.byteIndex).toBe(0);
        expect(prepared.text).toBe('look up the word');
    });

    it('computes UTF-8 byteIndex for accented Latin words', () => {
        const text = 'ação bem-estar';
        const prepared = prepareLookupRequest({
            text,
            tapOffset: text.indexOf('estar'),
            language: 'portuguese',
            scanResolution: '',
        });
        expect(prepared.resolution).toBe('word');
        expect(prepared.selection?.query).toBe('bem-estar');
        expect(prepared.startChar).toBe(5);
        expect(prepared.byteIndex).toBe(new TextEncoder().encode('ação ').length);
    });

    it('preserves Japanese character scanning by default and honors explicit override', () => {
        const text = '日本語のテスト';
        const autoPrepared = prepareLookupRequest({
            text,
            tapOffset: 2,
            language: 'japanese',
            scanResolution: '',
        });
        expect(autoPrepared.resolution).toBe('character');
        expect(autoPrepared.startChar).toBe(2);
        expect(autoPrepared.byteIndex).toBe(new TextEncoder().encode('日本').length);

        const overridePrepared = prepareLookupRequest({
            text: 'look up',
            tapOffset: 2,
            language: 'english',
            scanResolution: 'character',
        });
        expect(overridePrepared.resolution).toBe('character');
        expect(overridePrepared.startChar).toBe(2);
    });

    it('anchors Italian taps after apostrophe while keeping French and English word starts', () => {
        const italian = "dell'anno scorso";
        const italianPrepared = prepareLookupRequest({
            text: italian,
            tapOffset: italian.indexOf('nno'),
            language: 'italian',
            scanResolution: '',
        });
        expect(italianPrepared.resolution).toBe('word');
        expect(italianPrepared.selection?.query).toBe('anno');
        expect(italianPrepared.startChar).toBe(5);

        const italianSmart = 'dell\u2019anno';
        const italianSmartPrepared = prepareLookupRequest({
            text: italianSmart,
            tapOffset: 6,
            language: 'italian',
            scanResolution: '',
        });
        expect(italianSmartPrepared.selection?.query).toBe('anno');

        const french = "l'esprit libre";
        const frenchPrepared = prepareLookupRequest({
            text: french,
            tapOffset: french.indexOf('esprit') + 2,
            language: 'french',
            scanResolution: '',
        });
        expect(frenchPrepared.selection?.query).toBe("l'esprit");
        expect(frenchPrepared.startChar).toBe(0);

        const english = "don't stop";
        const englishPrepared = prepareLookupRequest({
            text: english,
            tapOffset: english.indexOf('t'),
            language: 'english',
            scanResolution: '',
        });
        expect(englishPrepared.selection?.query).toBe("don't");
        expect(englishPrepared.startChar).toBe(0);
    });
});

describe('language-agnostic punctuation and shared no-space list', () => {
    it('runs cleanPunctuation only for no-space languages when language is provided', () => {
        expect(cleanPunctuation('bem-estar: ok!!', true, 'portuguese')).toBe('bem-estar: ok!!');
        expect(cleanPunctuation('look-up...', true, 'english')).toBe('look-up...');
        expect(cleanPunctuation('すごい!!', false, 'japanese')).toBe('すごい‼');
    });

    it('loads NO_SPACE_LANGUAGES from the shared JSON source of truth', () => {
        expect(NO_SPACE_LANGUAGES).toEqual(noSpaceLanguagesData.noSpaceLanguages);
        expect(isNoSpaceLanguage('japanese')).toBe(true);
        expect(isNoSpaceLanguage('chinese')).toBe(true);
        expect(isNoSpaceLanguage('cantonese')).toBe(true);
        expect(isNoSpaceLanguage('thai')).toBe(true);
        expect(isNoSpaceLanguage('lao')).toBe(true);
        expect(isNoSpaceLanguage('khmer')).toBe(true);
        expect(isNoSpaceLanguage('korean')).toBe(false);
        expect(isNoSpaceLanguage('english')).toBe(false);
        expect(isNoSpaceLanguage('portuguese')).toBe(false);
    });

    it('persists scanResolution and searchResolution through per-profile settings', () => {
        const defaults = getDefaultSettings();
        expect(defaults.scanResolution).toBe('');
        expect(defaults.searchResolution).toBe('');

        const snapshot = stripDeviceOnlySettings({
            ...defaults,
            scanResolution: 'word',
            searchResolution: 'letter',
        });
        expect(snapshot.scanResolution).toBe('word');
        expect(snapshot.searchResolution).toBe('letter');

        const merged = mergeProfileWithDeviceSettings(defaults, snapshot, {});
        expect(merged.scanResolution).toBe('word');
        expect(merged.searchResolution).toBe('letter');

        const normalized = normalizeSavedSettings({
            scanResolution: 'invalid' as never,
            searchResolution: 'invalid' as never,
        });
        expect(normalized.scanResolution).toBe('');
        expect(normalized.searchResolution).toBe('');
    });
});
