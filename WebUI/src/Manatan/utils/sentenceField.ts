const SENTENCE_FURIGANA_MAP_TYPES = new Set(['Sentence Furigana', 'Sentence Furigana with Bold Word']);

interface HtmlToken {
    raw: string;
    base: string;
    start: number;
    end: number;
}

export const isSentenceFuriganaMapType = (mapType: string): boolean => SENTENCE_FURIGANA_MAP_TYPES.has(mapType);

export const needsSentenceFuriganaMapping = (fieldMap: Record<string, string>): boolean =>
    Object.values(fieldMap).some(isSentenceFuriganaMapType);

const boldTargetWordInPlainText = (sentence: string, targetWord: string): string => {
    if (!sentence || !targetWord) {
        return sentence;
    }

    let result = '';
    let searchIndex = 0;
    let matchIndex = sentence.indexOf(targetWord, searchIndex);

    while (matchIndex !== -1) {
        result += sentence.slice(searchIndex, matchIndex);
        result += `<b>${targetWord}</b>`;
        searchIndex = matchIndex + targetWord.length;
        matchIndex = sentence.indexOf(targetWord, searchIndex);
    }

    result += sentence.slice(searchIndex);
    return result;
};

const extractRubyBaseText = (rubyHtml: string): string =>
    rubyHtml
        .replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/gi, '')
        .replace(/<rp\b[^>]*>[\s\S]*?<\/rp>/gi, '')
        .replace(/<[^>]+>/g, '');

const tokenizeHtml = (html: string): { tokens: HtmlToken[]; baseText: string } => {
    const tokens: HtmlToken[] = [];
    const tagPattern = /<ruby\b[^>]*>[\s\S]*?<\/ruby>|<[^>]+>/gi;
    let baseText = '';
    let lastIndex = 0;

    const pushPlainText = (text: string) => {
        Array.from(text).forEach((char) => {
            const start = baseText.length;
            baseText += char;
            tokens.push({ raw: char, base: char, start, end: baseText.length });
        });
    };

    let match = tagPattern.exec(html);
    while (match !== null) {
        if (match.index > lastIndex) {
            pushPlainText(html.slice(lastIndex, match.index));
        }

        const raw = match[0];
        const isRuby = /^<ruby\b/i.test(raw);
        const base = isRuby ? extractRubyBaseText(raw) : '';
        const start = baseText.length;
        baseText += base;
        tokens.push({ raw, base, start, end: baseText.length });

        lastIndex = match.index + raw.length;
        match = tagPattern.exec(html);
    }

    if (lastIndex < html.length) {
        pushPlainText(html.slice(lastIndex));
    }

    return { tokens, baseText };
};

const boldTargetWordInHtml = (html: string, targetWord: string): string => {
    if (!html || !targetWord) {
        return html;
    }

    const { tokens, baseText } = tokenizeHtml(html);
    const matchRanges: Array<{ start: number; end: number }> = [];
    let searchIndex = 0;
    let matchIndex = baseText.indexOf(targetWord, searchIndex);

    while (matchIndex !== -1) {
        matchRanges.push({ start: matchIndex, end: matchIndex + targetWord.length });
        searchIndex = matchIndex + targetWord.length;
        matchIndex = baseText.indexOf(targetWord, searchIndex);
    }

    if (matchRanges.length === 0) {
        return html;
    }

    const tokenMatchIds = tokens.map((token) => {
        if (token.base.length === 0) {
            return -1;
        }
        return matchRanges.findIndex((range) => token.start < range.end && token.end > range.start);
    });

    let result = '';
    let activeMatchId = -1;

    tokens.forEach((token, idx) => {
        const matchId = tokenMatchIds[idx];
        if (matchId !== activeMatchId) {
            if (activeMatchId !== -1) {
                result += '</b>';
            }
            if (matchId !== -1) {
                result += '<b>';
            }
            activeMatchId = matchId;
        }
        result += token.raw;
    });

    if (activeMatchId !== -1) {
        result += '</b>';
    }

    return result;
};

export const mapSentenceFieldValue = (
    mapType: string,
    sentence: string,
    sentenceFurigana: string,
    targetWord: string,
): string | null => {
    switch (mapType) {
        case 'Sentence':
            return sentence;
        case 'Sentence Furigana':
            return sentenceFurigana;
        case 'Sentence with Bold Word':
            return boldTargetWordInPlainText(sentence, targetWord);
        case 'Sentence Furigana with Bold Word':
            return boldTargetWordInHtml(sentenceFurigana, targetWord);
        default:
            return null;
    }
};
