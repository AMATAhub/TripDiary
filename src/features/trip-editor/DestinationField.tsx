import { type KeyboardEvent, useId, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { countryByCode, findCity, findCountry, flagEmoji, searchCities } from '@/domain/countries';
import type { Destination } from '@/domain/types';
import { Chip, TextField, cx, isImeComposing } from '@/ui';
import { MAX_DESTINATIONS, addDestination, parseDestinationInput } from './model';
import styles from './editor.module.css';

interface Option {
  key: string;
  label: string;
  /** 국기 이모지(사전에 있는 도시만) */
  flag?: string;
  dest: Destination | null;
}

interface Props {
  id: string;
  destinations: Destination[];
  onChange: (destinations: Destination[]) => void;
  error?: string;
  /** (새 디자인, 플래그 editor.flagChips) 돋보기 검색 칸 하나에 고른 곳을 "국기 + 지역 이름" 칩으로 넣어요 */
  search?: boolean;
}

/** 고른 곳의 국기: 나라 코드가 없으면 나라 이름으로 사전에서 찾아요(직접 쓴 곳은 없을 수 있어요) */
function destFlag(dest: Destination): string {
  return flagEmoji(dest.countryCode || findCountry(dest.country)?.code);
}

const destLabel = (dest: Destination): string => (dest.country && dest.country !== dest.city ? `${dest.city} · ${dest.country}` : dest.city);

/** 나라·도시 입력. 사전에서 자동 완성하고, 사전에 없는 곳은 쓴 그대로 추가해요. */
export function DestinationField({ id, destinations, onChange, error, search = false }: Props) {
  const listId = useId();
  const [text, setText] = useState('');
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);

  const options = useMemo<Option[]>(() => {
    const query = text.trim();
    if (!query) return [];
    const found = searchCities(query, 6).map<Option>((city) => ({
      key: `city-${city.en}`,
      label: `${city.ko} · ${countryByCode(city.countryCode)?.ko ?? ''}`,
      flag: flagEmoji(city.countryCode),
      dest: parseDestinationInput(city.ko),
    }));
    if (!findCity(query)) found.push({ key: 'free', label: `“${query}” 그대로 추가`, dest: parseDestinationInput(query) });
    return found;
  }, [text]);

  const commit = (dest: Destination | null) => {
    if (dest) onChange(addDestination(destinations, dest));
    setText('');
    setActive(-1);
    setOpen(false);
  };

  const commitText = () => {
    const picked = active >= 0 ? options[active]?.dest : undefined;
    commit(picked ?? parseDestinationInput(text));
  };

  const handleChange = (value: string) => {
    // 쉼표로 이어 쓰면 앞의 것들은 바로 추가해요: "교토, 오사카"
    if (value.includes(',')) {
      const parts = value.split(',');
      const rest = parts.pop() ?? '';
      let next = destinations;
      for (const part of parts) next = addDestination(next, parseDestinationInput(part));
      onChange(next);
      setText(rest.replace(/^\s+/, ''));
    } else {
      setText(value);
    }
    setActive(-1);
    setOpen(true);
  };

  const full = destinations.length >= MAX_DESTINATIONS;
  const expanded = open && options.length > 0;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === 'ArrowDown' && options.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActive((index) => (index + 1) % options.length);
    } else if (event.key === 'ArrowUp' && options.length > 0) {
      event.preventDefault();
      setActive((index) => (index <= 0 ? options.length - 1 : index - 1));
    } else if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'Backspace' && text === '' && destinations.length > 0) {
      onChange(destinations.slice(0, -1));
    }
  };

  const suggestList = expanded ? (
    <ul className={cx(styles.suggest, search && styles.suggestSearch)} id={listId} role="listbox" aria-label="도시 추천">
      {options.map((option, index) => (
        <li key={option.key} id={`${listId}-${index}`} role="option" aria-selected={index === active}>
          <button
            type="button"
            tabIndex={-1}
            className={styles.suggestItem}
            data-active={index === active || undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => commit(option.dest)}
          >
            {search && option.flag ? (
              <span className="flag" aria-hidden="true">
                {option.flag}{' '}
              </span>
            ) : null}
            {option.label}
          </button>
        </li>
      ))}
    </ul>
  ) : null;

  if (search) {
    // 시안: 돋보기 칸 하나. 고른 곳은 칸 안 오른쪽에 "🇫🇷 파리" 칩으로, 누르면 빼요
    return (
      <div className={styles.destField}>
        <label htmlFor={id} className="sr-only">
          나라·도시
        </label>
        <div className={styles.searchWrap}>
        <div className={cx(styles.searchBox, error && styles.searchBoxInvalid)}>
          <Search size={18} strokeWidth={1.75} aria-hidden="true" className={styles.searchIcon} />
          <input
            id={id}
            className={styles.searchInput}
            value={text}
            onChange={(event) => handleChange(event.target.value)}
            onKeyDown={(event) => {
              onKeyDown(event);
              if (event.key === 'Enter' && !isImeComposing(event)) {
                event.preventDefault();
                commitText();
              }
            }}
            onBlur={() => {
              if (text.trim()) commitText();
              setOpen(false);
            }}
            onFocus={() => setOpen(true)}
            placeholder={full ? '더 추가할 수 없어요' : '교토, 오사카'}
            disabled={full}
            autoComplete="off"
            enterKeyHint="done"
            role="combobox"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : `${id}-hint`}
          />
          {destinations.length > 0 ? (
            <ul className={styles.searchChips} aria-label="고른 여행지">
              {destinations.map((dest, index) => {
                const flag = destFlag(dest);
                return (
                  <li key={dest.city}>
                    <button type="button" className={styles.flagChip} aria-label={`${destLabel(dest)}, 빼기`} title="누르면 빼요" onClick={() => onChange(destinations.filter((_, i) => i !== index))}>
                      {flag ? (
                        <span className="flag" aria-hidden="true">
                          {flag}
                        </span>
                      ) : null}
                      <span>{dest.city}</span>
                      <X size={12} strokeWidth={2.5} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
        {suggestList}
        </div>
        {error ? (
          <p className={styles.searchError} id={`${id}-error`} role="alert">
            {error}
          </p>
        ) : (
          <p className="sr-only" id={`${id}-hint`}>
            쉼표나 Enter로 여러 곳을 넣어요. 목록에 없는 곳도 쓴 그대로 넣을 수 있어요.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={styles.destField}>
      <TextField
        id={id}
        label="나라·도시"
        value={text}
        onChange={handleChange}
        onEnter={commitText}
        onKeyDown={onKeyDown}
        onBlur={() => {
          if (text.trim()) commitText();
          setOpen(false);
        }}
        onFocus={() => setOpen(true)}
        placeholder={full ? '더 추가할 수 없어요' : '교토, 오사카'}
        disabled={full}
        autoComplete="off"
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        error={error}
        hint={error ? undefined : '쉼표나 Enter로 여러 곳을 넣어요. 목록에 없는 곳도 쓴 그대로 넣을 수 있어요.'}
      />
      {suggestList}
      {destinations.length > 0 ? (
        <ul className={styles.chips} aria-label="고른 여행지">
          {destinations.map((dest, index) => (
            <li key={dest.city}>
              <Chip
                variant="lime"
                icon={X}
                ariaLabel={`${destLabel(dest)}, 빼기`}
                title="누르면 빼요"
                onClick={() => onChange(destinations.filter((_, i) => i !== index))}
              >
                {destLabel(dest)}
              </Chip>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
