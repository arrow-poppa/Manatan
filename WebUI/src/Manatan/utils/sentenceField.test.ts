import { describe, expect, it } from 'vitest';

import {
    isSentenceFuriganaMapType,
    mapSentenceFieldValue,
    needsSentenceFuriganaMapping,
} from '@/Manatan/utils/sentenceField';

describe('mapSentenceFieldValue', () => {
    it('returns null for non-sentence mapping types', () => {
        expect(mapSentenceFieldValue('Target Word', 'これは本です', 'これは本です', '本')).toBeNull();
        expect(mapSentenceFieldValue('Glossary', 'これは本です', 'これは本です', '本')).toBeNull();
        expect(mapSentenceFieldValue('None', 'これは本です', 'これは本です', '本')).toBeNull();
    });

    it('maps plain Sentence and Sentence Furigana directly', () => {
        const sentence = '日本語を勉強する';
        const furigana = '<ruby>日本語<rt>にほんご</rt></ruby>を<ruby>勉強<rt>べんきょう</rt></ruby>する';

        expect(mapSentenceFieldValue('Sentence', sentence, furigana, '勉強')).toBe(sentence);
        expect(mapSentenceFieldValue('Sentence Furigana', sentence, furigana, '勉強')).toBe(furigana);
    });

    it('bolds all occurrences of the target word in plain text', () => {
        expect(mapSentenceFieldValue('Sentence with Bold Word', 'cat and cat', 'cat and cat', 'cat')).toBe(
            '<b>cat</b> and <b>cat</b>',
        );
        expect(mapSentenceFieldValue('Sentence with Bold Word', 'use c++ today', 'use c++ today', 'c++')).toBe(
            'use <b>c++</b> today',
        );
    });

    it('bolds target words across ruby and okurigana without breaking ruby tags', () => {
        const sentence = 'リンゴを食べる';
        const furigana = 'リンゴを<ruby>食<rt>た</rt></ruby>べる';

        expect(mapSentenceFieldValue('Sentence Furigana with Bold Word', sentence, furigana, '食べる')).toBe(
            'リンゴを<b><ruby>食<rt>た</rt></ruby>べる</b>',
        );
    });

    it('does not match or corrupt readings inside rt tags', () => {
        const sentence = '語とご';
        const furigana = '<ruby>語<rt>ご</rt></ruby>とご';

        expect(mapSentenceFieldValue('Sentence Furigana with Bold Word', sentence, furigana, 'ご')).toBe(
            '<ruby>語<rt>ご</rt></ruby>と<b>ご</b>',
        );
    });

    it('handles empty sentence or target word gracefully', () => {
        expect(mapSentenceFieldValue('Sentence with Bold Word', '', '', 'word')).toBe('');
        expect(mapSentenceFieldValue('Sentence with Bold Word', 'hello', 'hello', '')).toBe('hello');
        expect(mapSentenceFieldValue('Sentence Furigana with Bold Word', 'hello', 'hello', '')).toBe('hello');
    });

    it('detects when sentence furigana lookup is required', () => {
        expect(isSentenceFuriganaMapType('Sentence Furigana')).toBe(true);
        expect(isSentenceFuriganaMapType('Sentence Furigana with Bold Word')).toBe(true);
        expect(isSentenceFuriganaMapType('Sentence')).toBe(false);
        expect(needsSentenceFuriganaMapping({ Expr: 'Sentence Furigana with Bold Word' })).toBe(true);
        expect(needsSentenceFuriganaMapping({ Expr: 'Sentence', Word: 'Target Word' })).toBe(false);
    });
});
