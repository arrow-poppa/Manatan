import React, { useEffect, useMemo, useState } from 'react';
import IconButton from '@mui/material/IconButton';
import ClearIcon from '@mui/icons-material/Clear';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { SecretStore, secretStore } from '@/Manatan/services/secretStore';

export interface SecretInputFieldProps {
    id: string;
    label: string;
    secretId: string;
    placeholder?: string;
    helperText?: string;
    disabled?: boolean;
    store?: SecretStore;
    onChange?: (hasValue: boolean) => void;
}

const fieldContainerStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
};

const inputWrapperStyle: React.CSSProperties = {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
};

const inputActionsStyle: React.CSSProperties = {
    position: 'absolute',
    right: 6,
    top: '50%',
    transform: 'translateY(-50%)',
    display: 'flex',
    gap: '2px',
    alignItems: 'center',
};

const inputStyle: React.CSSProperties = {
    paddingRight: '72px',
};

const maskedInputStyle: React.CSSProperties = {
    ...inputStyle,
    WebkitTextSecurity: 'disc',
} as React.CSSProperties;

const captionStyle: React.CSSProperties = {
    fontSize: '0.8em',
    color: '#aaa',
};

const errorCaptionStyle: React.CSSProperties = {
    fontSize: '0.8em',
    color: '#e74c3c',
};

export const supportsCssTextSecurity = (): boolean => {
    if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') {
        return false;
    }
    return CSS.supports('-webkit-text-security', 'disc') || CSS.supports('text-security', 'disc');
};

export const SecretInputField: React.FC<SecretInputFieldProps> = ({
    id,
    label,
    secretId,
    placeholder,
    helperText,
    disabled = false,
    store = secretStore,
    onChange,
}) => {
    const [value, setValue] = useState<string>(() => store.get(secretId) ?? '');
    const [visible, setVisible] = useState<boolean>(false);
    const [saveError, setSaveError] = useState<boolean>(false);
    const useCssMasking = useMemo(() => supportsCssTextSecurity(), []);

    useEffect(() => {
        setValue(store.get(secretId) ?? '');
        setVisible(false);
        setSaveError(false);
    }, [secretId, store]);

    const handleValueChange = (nextValue: string) => {
        if (nextValue.length > 0) {
            const saved = store.set(secretId, nextValue);
            if (!saved) {
                setSaveError(true);
                setValue(store.get(secretId) ?? '');
                onChange?.(store.has(secretId));
                return;
            }
            setSaveError(false);
            setValue(nextValue);
            onChange?.(true);
            return;
        }

        const deleted = store.delete(secretId);
        setSaveError(!deleted);
        if (deleted) {
            setValue('');
        } else {
            setValue(store.get(secretId) ?? '');
        }
        onChange?.(store.has(secretId));
    };

    const handleClear = () => {
        const deleted = store.delete(secretId);
        if (!deleted) {
            setSaveError(true);
            return;
        }
        setSaveError(false);
        setValue('');
        setVisible(false);
        onChange?.(false);
    };

    const shouldMaskWithPasswordFallback = !visible && !useCssMasking;
    const effectiveInputStyle = !visible && useCssMasking ? maskedInputStyle : inputStyle;

    return (
        <div style={fieldContainerStyle}>
            <label htmlFor={id} style={{ fontSize: '0.9em', color: '#ccc' }}>
                {label}
            </label>
            <div style={inputWrapperStyle}>
                <input
                    id={id}
                    type={shouldMaskWithPasswordFallback ? 'password' : 'text'}
                    value={value}
                    onChange={(event) => handleValueChange(event.target.value)}
                    placeholder={placeholder}
                    disabled={disabled}
                    autoComplete={shouldMaskWithPasswordFallback ? 'new-password' : 'off'}
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    style={effectiveInputStyle}
                />
                <div style={inputActionsStyle}>
                    <IconButton
                        size="small"
                        onClick={() => setVisible((prev) => !prev)}
                        disabled={disabled}
                        aria-label={visible ? 'Hide secret' : 'Show secret'}
                        style={{ padding: 4, color: '#ccc' }}
                    >
                        {visible ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                    </IconButton>
                    <IconButton
                        size="small"
                        onClick={handleClear}
                        disabled={disabled || value.length === 0}
                        aria-label="Clear secret"
                        style={{ padding: 4, color: '#ccc' }}
                    >
                        <ClearIcon fontSize="small" />
                    </IconButton>
                </div>
            </div>
            <div style={captionStyle}>Stored on this device only</div>
            {saveError && (
                <div role="alert" style={errorCaptionStyle}>
                    Could not save on this device
                </div>
            )}
            {helperText && <div style={captionStyle}>{helperText}</div>}
        </div>
    );
};
