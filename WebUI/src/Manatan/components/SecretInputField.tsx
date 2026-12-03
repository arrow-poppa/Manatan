import React, { useEffect, useState } from 'react';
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

const captionStyle: React.CSSProperties = {
    fontSize: '0.8em',
    color: '#aaa',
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

    useEffect(() => {
        setValue(store.get(secretId) ?? '');
        setVisible(false);
    }, [secretId, store]);

    const handleValueChange = (nextValue: string) => {
        setValue(nextValue);
        if (nextValue.length > 0) {
            store.set(secretId, nextValue);
            onChange?.(true);
        } else {
            store.delete(secretId);
            onChange?.(false);
        }
    };

    const handleClear = () => {
        store.delete(secretId);
        setValue('');
        setVisible(false);
        onChange?.(false);
    };

    return (
        <div style={fieldContainerStyle}>
            <label htmlFor={id} style={{ fontSize: '0.9em', color: '#ccc' }}>
                {label}
            </label>
            <div style={inputWrapperStyle}>
                <input
                    id={id}
                    type={visible ? 'text' : 'password'}
                    value={value}
                    onChange={(event) => handleValueChange(event.target.value)}
                    placeholder={placeholder}
                    disabled={disabled}
                    autoComplete="off"
                    spellCheck={false}
                    style={inputStyle}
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
            {helperText && <div style={captionStyle}>{helperText}</div>}
        </div>
    );
};
