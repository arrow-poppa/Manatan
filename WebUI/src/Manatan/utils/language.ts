import type { YomitanLanguage } from '@/Manatan/types';
import noSpaceLanguagesData from '@/Manatan/utils/noSpaceLanguages.json';

export interface YomitanLanguageOption {
    value: YomitanLanguage;
    label: string;
}

export const YOMITAN_LANGUAGE_OPTIONS: ReadonlyArray<YomitanLanguageOption> = [
    { value: 'japanese', label: 'Japanese' },
    { value: 'english', label: 'English' },
    { value: 'chinese', label: 'Chinese' },
    { value: 'korean', label: 'Korean' },
    { value: 'arabic', label: 'Arabic' },
    { value: 'spanish', label: 'Spanish' },
    { value: 'french', label: 'French' },
    { value: 'german', label: 'German' },
    { value: 'portuguese', label: 'Portuguese' },
    { value: 'bulgarian', label: 'Bulgarian' },
    { value: 'cantonese', label: 'Cantonese' },
    { value: 'czech', label: 'Czech' },
    { value: 'danish', label: 'Danish' },
    { value: 'estonian', label: 'Estonian' },
    { value: 'finnish', label: 'Finnish' },
    { value: 'georgian', label: 'Georgian' },
    { value: 'greek', label: 'Greek' },
    { value: 'hebrew', label: 'Hebrew' },
    { value: 'hindi', label: 'Hindi' },
    { value: 'hungarian', label: 'Hungarian' },
    { value: 'indonesian', label: 'Indonesian' },
    { value: 'italian', label: 'Italian' },
    { value: 'kannada', label: 'Kannada' },
    { value: 'khmer', label: 'Khmer' },
    { value: 'lao', label: 'Lao' },
    { value: 'latin', label: 'Latin' },
    { value: 'latvian', label: 'Latvian' },
    { value: 'maltese', label: 'Maltese' },
    { value: 'mongolian', label: 'Mongolian' },
    { value: 'dutch', label: 'Dutch' },
    { value: 'norwegian', label: 'Norwegian' },
    { value: 'persian', label: 'Persian' },
    { value: 'polish', label: 'Polish' },
    { value: 'romanian', label: 'Romanian' },
    { value: 'russian', label: 'Russian' },
    { value: 'swedish', label: 'Swedish' },
    { value: 'tagalog', label: 'Tagalog' },
    { value: 'thai', label: 'Thai' },
    { value: 'turkish', label: 'Turkish' },
    { value: 'ukrainian', label: 'Ukrainian' },
    { value: 'vietnamese', label: 'Vietnamese' },
    { value: 'welsh', label: 'Welsh' },
];

const LANGUAGE_LABEL_MAP = Object.fromEntries(
    YOMITAN_LANGUAGE_OPTIONS.map((option) => [option.value, option.label]),
) as Readonly<Record<YomitanLanguage, string>>;

export const getYomitanLanguageLabel = (language?: YomitanLanguage): string => {
    if (!language) {
        return LANGUAGE_LABEL_MAP.japanese;
    }

    return LANGUAGE_LABEL_MAP[language] ?? language;
};

const VALID_YOMITAN_LANGUAGES: ReadonlySet<string> = new Set(YOMITAN_LANGUAGE_OPTIONS.map((option) => option.value));

export const NO_SPACE_LANGUAGES: ReadonlyArray<YomitanLanguage> = noSpaceLanguagesData.noSpaceLanguages.filter(
    (language): language is YomitanLanguage => VALID_YOMITAN_LANGUAGES.has(language),
);

const NO_SPACE_LANGUAGE_SET: ReadonlySet<YomitanLanguage> = new Set(NO_SPACE_LANGUAGES);

export const isNoSpaceLanguage = (language?: YomitanLanguage): boolean =>
    NO_SPACE_LANGUAGE_SET.has(language || 'japanese');
