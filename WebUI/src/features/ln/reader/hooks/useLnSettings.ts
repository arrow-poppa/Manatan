import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    LNReaderSettings,
    getDefaultLnSettings,
    getLnSettingsAsFullSettings,
    normalizeLnSettingsLanguage,
    readLegacyLnSettingsFromLocalStorage,
    saveLegacyLnSettingsToLocalStorage,
} from '@/features/ln/reader/utils/lnSettings';
import { useOCR } from '@/Manatan/context/OCRContext';
import { profileStore } from '@/Manatan/services/profileStore';
import { createInFlightSaveGate, DEFAULT_PROFILE_ID } from '@/Manatan/services/profileStoreLogic';

export function useLnSettings(language: string | undefined) {
    const { activeProfileId, registerBeforeProfileTransition } = useOCR();
    const effectiveLanguage = normalizeLnSettingsLanguage(language);
    const [settings, setSettingsState] = useState<LNReaderSettings>(() => getDefaultLnSettings());
    const settingsByLanguageRef = useRef<Record<string, LNReaderSettings>>({});
    const effectiveLanguageRef = useRef(effectiveLanguage);
    const activeProfileIdRef = useRef(activeProfileId);
    const hasLoadedInitialSettingsRef = useRef(false);
    const saveTimeoutRef = useRef<number | undefined>(undefined);
    const lnSaveQueueRef = useRef(createInFlightSaveGate());
    const pendingSaveRef = useRef<{
        profileId: string;
        settingsByLanguage: Record<string, LNReaderSettings>;
    } | null>(null);

    const flushPendingSave = useCallback(async () => {
        if (saveTimeoutRef.current !== undefined) {
            window.clearTimeout(saveTimeoutRef.current);
            saveTimeoutRef.current = undefined;
        }
        const pending = pendingSaveRef.current;
        if (pending) {
            await lnSaveQueueRef.current.enqueue(async (signal) => {
                await profileStore.saveProfileLnSettings(
                    pending.profileId,
                    activeProfileIdRef.current,
                    pending.settingsByLanguage,
                    signal,
                );
                if (pendingSaveRef.current === pending) {
                    pendingSaveRef.current = null;
                }
            });
        }
        await lnSaveQueueRef.current.waitForIdle();
    }, []);

    useEffect(() => {
        effectiveLanguageRef.current = effectiveLanguage;
    }, [effectiveLanguage]);

    useEffect(() => {
        activeProfileIdRef.current = activeProfileId;
    }, [activeProfileId]);

    useEffect(() => {
        if (!registerBeforeProfileTransition) {
            return undefined;
        }
        return registerBeforeProfileTransition(flushPendingSave);
    }, [flushPendingSave, registerBeforeProfileTransition]);

    useEffect(() => {
        let cancelled = false;
        const targetProfileId = activeProfileId;
        hasLoadedInitialSettingsRef.current = false;

        const loadSettings = async () => {
            try {
                await flushPendingSave();
            } catch (error) {
                console.error('[LNSettings] Failed to persist settings to server metadata:', error);
            }
            if (cancelled) {
                return;
            }
            const legacySettings = targetProfileId === DEFAULT_PROFILE_ID ? readLegacyLnSettingsFromLocalStorage() : {};
            try {
                const { settingsByLanguage } = await profileStore.loadProfileLnSettings(
                    targetProfileId,
                    legacySettings,
                );
                if (cancelled) {
                    return;
                }

                settingsByLanguageRef.current = settingsByLanguage;
                setSettingsState(settingsByLanguage[effectiveLanguageRef.current] ?? getDefaultLnSettings());
                hasLoadedInitialSettingsRef.current = true;
            } catch (error) {
                console.error('[LNSettings] Failed to load settings from server metadata:', error);
                if (cancelled) {
                    return;
                }
                settingsByLanguageRef.current = legacySettings;
                setSettingsState(legacySettings[effectiveLanguageRef.current] ?? getDefaultLnSettings());
                hasLoadedInitialSettingsRef.current = true;
            }
        };

        loadSettings();

        return () => {
            cancelled = true;
            flushPendingSave().catch(() => {
                // Pending edit remains buffered in ref if unmount flush fails.
            });
        };
    }, [activeProfileId, flushPendingSave]);

    useEffect(() => {
        if (!hasLoadedInitialSettingsRef.current) {
            return;
        }
        setSettingsState(settingsByLanguageRef.current[effectiveLanguage] ?? getDefaultLnSettings());
    }, [effectiveLanguage]);

    // Get settings as full Settings object for compatibility
    const fullSettings = useMemo(() => getLnSettingsAsFullSettings(settings), [settings]);

    const schedulePersist = useCallback(
        (settingsByLanguage: Record<string, LNReaderSettings>) => {
            if (saveTimeoutRef.current !== undefined) {
                window.clearTimeout(saveTimeoutRef.current);
            }

            const profileIdToSave = activeProfileIdRef.current;
            pendingSaveRef.current = {
                profileId: profileIdToSave,
                settingsByLanguage,
            };
            saveTimeoutRef.current = window.setTimeout(() => {
                saveTimeoutRef.current = undefined;
                flushPendingSave().catch(() => {
                    // Pending edit stays buffered in ref for retry on next edit or transition flush.
                });
            }, 300);

            // Keep legacy local cache in sync for backward compatibility and migration safety.
            if (profileIdToSave === DEFAULT_PROFILE_ID) {
                saveLegacyLnSettingsToLocalStorage(settingsByLanguage);
            }
        },
        [flushPendingSave],
    );

    const saveLanguageSettings = useCallback((nextSettings: LNReaderSettings) => {
        const nextByLanguage = {
            ...settingsByLanguageRef.current,
            [effectiveLanguage]: nextSettings,
        };
        settingsByLanguageRef.current = nextByLanguage;

        if (hasLoadedInitialSettingsRef.current) {
            schedulePersist(nextByLanguage);
        }
    }, [effectiveLanguage, schedulePersist]);

    const setSettings = useCallback((updates: Partial<LNReaderSettings>) => {
        setSettingsState(prev => {
            const updated = { ...prev, ...updates };
            saveLanguageSettings(updated);
            return updated;
        });
    }, [saveLanguageSettings]);

    // Update a single setting
    const updateSetting = useCallback(<K extends keyof LNReaderSettings>(
        key: K,
        value: LNReaderSettings[K]
    ) => {
        setSettingsState(prev => {
            const updated = { ...prev, [key]: value };
            saveLanguageSettings(updated);
            return updated;
        });
    }, [saveLanguageSettings]);

    return {
        settings,
        setSettings,
        updateSetting,
        fullSettings,
        language: effectiveLanguage,
    };
}
