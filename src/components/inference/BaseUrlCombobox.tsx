import { useEffect, useRef, useState } from "react";
import styles from "../InferencePanel.module.css";

const BASE_URL_PRESETS = [
  "http://127.0.0.1:1234/v1",
  "http://127.0.0.1:11434/v1",
] as const;
const CUSTOM_BASE_URLS_STORAGE_KEY = "csv-llm.custom-base-urls";

const isValidBaseUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const loadCustomBaseUrls = () => {
  try {
    const savedValue = window.localStorage.getItem(
      CUSTOM_BASE_URLS_STORAGE_KEY,
    );
    const parsedValue: unknown = savedValue ? JSON.parse(savedValue) : [];
    if (!Array.isArray(parsedValue)) return [];

    return [
      ...new Set(
        parsedValue.filter(
          (value): value is string =>
            typeof value === "string" &&
            isValidBaseUrl(value) &&
            !BASE_URL_PRESETS.includes(
              value as (typeof BASE_URL_PRESETS)[number],
            ),
        ),
      ),
    ];
  } catch {
    return [];
  }
};

type BaseUrlComboboxProps = {
  value: string;
  onChange: (value: string) => void;
};

/** Editable endpoint history kept separate from the inference form itself. */
export function BaseUrlCombobox({ value, onChange }: BaseUrlComboboxProps) {
  const [customUrls, setCustomUrls] = useState<string[]>(loadCustomBaseUrls);
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const trimmedValue = value.trim();
  const canSaveCurrent =
    isValidBaseUrl(trimmedValue) &&
    !BASE_URL_PRESETS.includes(
      trimmedValue as (typeof BASE_URL_PRESETS)[number],
    ) &&
    !customUrls.includes(trimmedValue);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CUSTOM_BASE_URLS_STORAGE_KEY,
        JSON.stringify(customUrls),
      );
    } catch {
      // Storage can be disabled without affecting the editable URL field.
    }
  }, [customUrls]);

  const saveCurrentUrl = () => {
    if (!canSaveCurrent) return;
    onChange(trimmedValue);
    setCustomUrls((current) => [...current, trimmedValue]);
  };

  return (
    <div
      className={styles.baseUrlCombobox}
      ref={rootRef}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget)) {
          saveCurrentUrl();
          setIsOpen(false);
        }
      }}
    >
      <div className={styles.baseUrlControl}>
        <input
          id="inference-base-url"
          role="combobox"
          aria-autocomplete="list"
          aria-controls="base-url-options"
          aria-expanded={isOpen}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setIsOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              saveCurrentUrl();
              setIsOpen(true);
            } else if (event.key === "Escape") {
              setIsOpen(false);
              event.currentTarget.blur();
            }
          }}
          placeholder="For example, https://api.example.com/v1"
        />
        <button
          className={styles.baseUrlToggle}
          type="button"
          aria-label="Toggle base URL presets"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((current) => !current)}
        >
          <span aria-hidden="true">▾</span>
        </button>
      </div>

      {isOpen ? (
        <div
          id="base-url-options"
          className={styles.baseUrlMenu}
          role="listbox"
          aria-label="Base URL presets"
        >
          <div className={styles.baseUrlSectionLabel}>Presets</div>
          {BASE_URL_PRESETS.map((url) => (
            <button
              className={styles.baseUrlOption}
              type="button"
              role="option"
              aria-selected={value === url}
              key={url}
              title={url}
              onClick={() => {
                onChange(url);
                setIsOpen(false);
              }}
            >
              {url}
            </button>
          ))}

          {customUrls.length > 0 ? (
            <>
              <div className={styles.baseUrlSectionLabel}>Saved by you</div>
              {customUrls.map((url) => (
                <div className={styles.customBaseUrlOption} key={url}>
                  <button
                    className={styles.baseUrlOption}
                    type="button"
                    role="option"
                    aria-selected={value === url}
                    title={url}
                    onClick={() => {
                      onChange(url);
                      setIsOpen(false);
                    }}
                  >
                    {url}
                  </button>
                  <button
                    className={styles.deleteBaseUrl}
                    type="button"
                    aria-label={`Delete saved base URL ${url}`}
                    title="Delete saved URL"
                    onClick={() =>
                      setCustomUrls((current) =>
                        current.filter((item) => item !== url),
                      )
                    }
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </div>
              ))}
            </>
          ) : null}

          {canSaveCurrent ? (
            <button
              className={styles.saveBaseUrl}
              type="button"
              onClick={saveCurrentUrl}
            >
              Save current URL
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
