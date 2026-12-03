import React, { useMemo, useState } from 'react';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import { useOCR } from '@/Manatan/context/OCRContext';
import { DEFAULT_PROFILE_ID } from '@/Manatan/services/profileStoreLogic';
import { YomitanLanguage } from '@/Manatan/types';
import { getYomitanLanguageLabel, YOMITAN_LANGUAGE_OPTIONS } from '@/Manatan/utils/language';

type ProfileEditorMode = 'none' | 'create' | 'duplicate' | 'rename';

export interface ProfileSettingsSectionProps {
    onProfileChanged?: () => void;
}

const sectionBoxStyle: React.CSSProperties = {
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    padding: 'var(--settings-section-padding, 15px)',
    borderRadius: '8px',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    marginBottom: 'var(--settings-section-margin, 20px)',
};

const subPanelStyle: React.CSSProperties = {
    marginTop: '12px',
    padding: '12px',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: '6px',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
};

const actionButtonStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '5px',
    padding: '6px 10px',
    fontSize: '0.85em',
    cursor: 'pointer',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    color: 'white',
    borderRadius: '4px',
};

const primaryButtonStyle: React.CSSProperties = {
    ...actionButtonStyle,
    backgroundColor: '#27ae60',
    borderColor: '#219150',
    fontWeight: 600,
};

const dangerButtonStyle: React.CSSProperties = {
    ...actionButtonStyle,
    backgroundColor: 'rgba(192, 57, 43, 0.2)',
    borderColor: '#c0392b',
    color: '#f4d3cf',
};

const selectStyle: React.CSSProperties = {
    padding: '6px 8px',
    borderRadius: '4px',
    border: '1px solid #444',
    background: '#222',
    color: 'white',
};

const primaryFieldLabelStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    fontSize: '0.9em',
    color: '#ccc',
};

const fieldLabelStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    fontSize: '0.85em',
    color: '#ccc',
};

const getErrorMessage = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message ? error.message : fallback;

export const ProfileSettingsSection: React.FC<ProfileSettingsSectionProps> = ({ onProfileChanged }) => {
    const {
        profiles,
        activeProfileId,
        isSwitchingProfile,
        switchProfile,
        createProfile,
        duplicateProfile,
        renameProfile,
        deleteProfile,
        showConfirm,
        showAlert,
        closeDialog,
    } = useOCR();

    const activeProfile = useMemo(
        () => profiles.find((profile) => profile.id === activeProfileId) ?? profiles[0],
        [profiles, activeProfileId],
    );

    const [mode, setMode] = useState<ProfileEditorMode>('none');
    const [nameInput, setNameInput] = useState<string>('');
    const [languageInput, setLanguageInput] = useState<YomitanLanguage>('japanese');
    const [hasEditedCreateName, setHasEditedCreateName] = useState<boolean>(false);

    const isDefaultProfile = !activeProfile || activeProfile.id === DEFAULT_PROFILE_ID;

    const resetEditor = () => {
        setMode('none');
        setNameInput('');
        setHasEditedCreateName(false);
    };

    const handleSwitchChange = async (nextProfileId: string) => {
        if (!nextProfileId || nextProfileId === activeProfileId) {
            return;
        }
        try {
            resetEditor();
            await switchProfile(nextProfileId);
            onProfileChanged?.();
        } catch (error) {
            showAlert('Profile Error', getErrorMessage(error, 'Failed to switch profile.'));
        }
    };

    const openCreateEditor = () => {
        const defaultLanguage: YomitanLanguage = activeProfile?.language === 'japanese' ? 'english' : 'japanese';
        setLanguageInput(defaultLanguage);
        setNameInput(getYomitanLanguageLabel(defaultLanguage));
        setHasEditedCreateName(false);
        setMode('create');
    };

    const openDuplicateEditor = () => {
        if (!activeProfile) {
            return;
        }
        setNameInput(`${activeProfile.name} (Copy)`);
        setMode('duplicate');
    };

    const openRenameEditor = () => {
        if (!activeProfile) {
            return;
        }
        setNameInput(activeProfile.name);
        setMode('rename');
    };

    const handleCreateSubmit = async () => {
        const trimmedName = nameInput.trim() || getYomitanLanguageLabel(languageInput);
        try {
            await createProfile({ name: trimmedName, language: languageInput });
            resetEditor();
            onProfileChanged?.();
        } catch (error) {
            showAlert('Profile Error', getErrorMessage(error, 'Failed to create profile.'));
        }
    };

    const handleDuplicateSubmit = async () => {
        if (!activeProfile) {
            return;
        }
        const trimmedName = nameInput.trim() || `${activeProfile.name} (Copy)`;
        try {
            await duplicateProfile(activeProfile.id, trimmedName);
            resetEditor();
            onProfileChanged?.();
        } catch (error) {
            showAlert('Profile Error', getErrorMessage(error, 'Failed to duplicate profile.'));
        }
    };

    const handleRenameSubmit = async () => {
        if (!activeProfile) {
            return;
        }
        const trimmedName = nameInput.trim();
        if (!trimmedName) {
            showAlert('Profile Error', 'Profile name cannot be empty.');
            return;
        }
        try {
            await renameProfile(activeProfile.id, trimmedName);
            resetEditor();
        } catch (error) {
            showAlert('Profile Error', getErrorMessage(error, 'Failed to rename profile.'));
        }
    };

    const handleDeleteClick = () => {
        if (!activeProfile || isDefaultProfile) {
            return;
        }

        showConfirm(
            'Delete Profile?',
            `Delete profile "${activeProfile.name}"? Active profile will switch back to default first.`,
            async () => {
                closeDialog();
                try {
                    resetEditor();
                    await deleteProfile(activeProfile.id);
                    onProfileChanged?.();
                } catch (error) {
                    showAlert('Profile Error', getErrorMessage(error, 'Failed to delete profile.'));
                }
            },
        );
    };

    return (
        <>
            <h3>Settings Profiles</h3>
            <div style={sectionBoxStyle}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <label htmlFor="manatanProfileSelect" style={primaryFieldLabelStyle}>
                        Active Profile
                        <select
                            id="manatanProfileSelect"
                            value={activeProfileId}
                            disabled={isSwitchingProfile}
                            onChange={(event) => {
                                handleSwitchChange(event.target.value);
                            }}
                            style={selectStyle}
                        >
                            {profiles.map((profile) => (
                                <option key={profile.id} value={profile.id}>
                                    {`${profile.name} (${getYomitanLanguageLabel(profile.language)})`}
                                </option>
                            ))}
                        </select>
                    </label>
                    <Typography variant="caption" sx={{ color: '#aaa' }}>
                        Each profile stores its study language, dictionary toggles and order, Anki mapping, and reader
                        settings. Device-only layout settings and API keys stay shared on this device.
                    </Typography>
                </div>

                <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1.5 }}>
                    <button
                        type="button"
                        onClick={mode === 'create' ? resetEditor : openCreateEditor}
                        disabled={isSwitchingProfile}
                        style={actionButtonStyle}
                    >
                        <AddIcon fontSize="small" />
                        New
                    </button>
                    <button
                        type="button"
                        onClick={mode === 'duplicate' ? resetEditor : openDuplicateEditor}
                        disabled={isSwitchingProfile || !activeProfile}
                        style={actionButtonStyle}
                    >
                        <ContentCopyIcon fontSize="small" />
                        Duplicate
                    </button>
                    <button
                        type="button"
                        onClick={mode === 'rename' ? resetEditor : openRenameEditor}
                        disabled={isSwitchingProfile || !activeProfile}
                        style={actionButtonStyle}
                    >
                        <EditIcon fontSize="small" />
                        Rename
                    </button>
                    {!isDefaultProfile && (
                        <button
                            type="button"
                            onClick={handleDeleteClick}
                            disabled={isSwitchingProfile}
                            style={dangerButtonStyle}
                        >
                            <DeleteIcon fontSize="small" />
                            Delete
                        </button>
                    )}
                </Stack>

                {isSwitchingProfile && (
                    <Typography variant="caption" sx={{ display: 'block', mt: 1, color: '#7cc8ff' }}>
                        Applying profile settings and dictionaries...
                    </Typography>
                )}

                {mode === 'create' && (
                    <div style={subPanelStyle}>
                        <Typography variant="subtitle2" sx={{ color: '#ddd' }}>
                            Create Profile
                        </Typography>
                        <label htmlFor="manatanNewProfileName" style={fieldLabelStyle}>
                            Profile Name
                            <input
                                id="manatanNewProfileName"
                                type="text"
                                value={nameInput}
                                onChange={(event) => {
                                    setNameInput(event.target.value);
                                    setHasEditedCreateName(true);
                                }}
                                placeholder="e.g. Spanish"
                                disabled={isSwitchingProfile}
                            />
                        </label>
                        <label htmlFor="manatanNewProfileLanguage" style={fieldLabelStyle}>
                            Learning Language
                            <select
                                id="manatanNewProfileLanguage"
                                value={languageInput}
                                onChange={(event) => {
                                    const nextLanguage = event.target.value as YomitanLanguage;
                                    setLanguageInput(nextLanguage);
                                    if (!hasEditedCreateName) {
                                        setNameInput(getYomitanLanguageLabel(nextLanguage));
                                    }
                                }}
                                disabled={isSwitchingProfile}
                                style={selectStyle}
                            >
                                {YOMITAN_LANGUAGE_OPTIONS.map((option) => (
                                    <option key={option.value} value={option.value}>
                                        {option.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <Typography variant="caption" sx={{ color: '#aaa' }}>
                            Starts with the current dictionaries; import or toggle dictionaries for this profile after
                            creating it.
                        </Typography>
                        <Stack direction="row" spacing={1}>
                            <button
                                type="button"
                                onClick={handleCreateSubmit}
                                disabled={isSwitchingProfile}
                                style={primaryButtonStyle}
                            >
                                Create Profile
                            </button>
                            <button
                                type="button"
                                onClick={resetEditor}
                                disabled={isSwitchingProfile}
                                style={actionButtonStyle}
                            >
                                Cancel
                            </button>
                        </Stack>
                    </div>
                )}

                {mode === 'duplicate' && (
                    <div style={subPanelStyle}>
                        <Typography variant="subtitle2" sx={{ color: '#ddd' }}>
                            Duplicate Profile
                        </Typography>
                        <label htmlFor="manatanDuplicateProfileName" style={fieldLabelStyle}>
                            New Profile Name
                            <input
                                id="manatanDuplicateProfileName"
                                type="text"
                                value={nameInput}
                                onChange={(event) => setNameInput(event.target.value)}
                                placeholder="Enter profile name"
                                disabled={isSwitchingProfile}
                            />
                        </label>
                        <Stack direction="row" spacing={1}>
                            <button
                                type="button"
                                onClick={handleDuplicateSubmit}
                                disabled={isSwitchingProfile}
                                style={primaryButtonStyle}
                            >
                                Duplicate
                            </button>
                            <button
                                type="button"
                                onClick={resetEditor}
                                disabled={isSwitchingProfile}
                                style={actionButtonStyle}
                            >
                                Cancel
                            </button>
                        </Stack>
                    </div>
                )}

                {mode === 'rename' && (
                    <div style={subPanelStyle}>
                        <Typography variant="subtitle2" sx={{ color: '#ddd' }}>
                            Rename Profile
                        </Typography>
                        <label htmlFor="manatanRenameProfileName" style={fieldLabelStyle}>
                            Profile Name
                            <input
                                id="manatanRenameProfileName"
                                type="text"
                                value={nameInput}
                                onChange={(event) => setNameInput(event.target.value)}
                                placeholder="Enter new name"
                                disabled={isSwitchingProfile}
                            />
                        </label>
                        <Stack direction="row" spacing={1}>
                            <button
                                type="button"
                                onClick={handleRenameSubmit}
                                disabled={isSwitchingProfile}
                                style={primaryButtonStyle}
                            >
                                Save Name
                            </button>
                            <button
                                type="button"
                                onClick={resetEditor}
                                disabled={isSwitchingProfile}
                                style={actionButtonStyle}
                            >
                                Cancel
                            </button>
                        </Stack>
                    </div>
                )}
            </div>
        </>
    );
};
