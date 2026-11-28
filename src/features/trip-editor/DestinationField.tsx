import { useId, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { countryByCode, findCity, searchCities } from '@/domain/countries';
import type { Destination } from '@/domain/types';
import { Chip, TextField, isImeComposing } from '@/ui';
import { MAX_DESTINATIONS, addDestination, parseDestinationInput } from './model';
import styles from './editor.module.css';

interface Option {
  key: string;
  label: string;
  dest: Destination | null;
}

interface Props {
  id: string;
  destinations: Destination[];
  onChange: (destinations: Destination[]) => void;
  error?: string;
}

/** 나라·도시 입력. 사전에서 자동 완성하고, 사전에 없는 곳은 쓴 그대로 추가해요. */
export function DestinationField({ id, destinations, onChange, error }: Props) {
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

  return (
    <div className={styles.destField}>
      <TextField
        id={id}
        label="나라·도시"
        value={text}
        onChange={handleChange}
        onEnter={commitText}
        onKeyDown={(event) => {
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
        }}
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
      {expanded ? (
        <ul className={styles.suggest} id={listId} role="listbox" aria-label="도시 추천">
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
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {destinations.length > 0 ? (
        <ul className={styles.chips} aria-label="고른 여행지">
          {destinations.map((dest, index) => (
            <li key={dest.city}>
              <Chip
                variant="lime"
                icon={X}
                ariaLabel={`${dest.country && dest.country !== dest.city ? `${dest.city} · ${dest.country}` : dest.city}, 빼기`}
                title="누르면 빼요"
                onClick={() => onChange(destinations.filter((_, i) => i !== index))}
              >
                {dest.country && dest.country !== dest.city ? `${dest.city} · ${dest.country}` : dest.city}
              </Chip>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
