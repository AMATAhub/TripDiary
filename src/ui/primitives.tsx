import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { Link, type To } from 'react-router';
import { CircleAlert, Info, type LucideIcon, TriangleAlert } from 'lucide-react';
import styles from './ui.module.css';
import { useBackClose } from './backClose';
import { ToastOutlet } from './toast';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/** 아이콘 공통 크기·선 굵기 (1.5px 라인 아이콘 한 세트) */
export function Icon({ icon: IconComponent, size = 16, className }: { icon: LucideIcon; size?: number; className?: string }) {
  return <IconComponent size={size} strokeWidth={1.5} aria-hidden="true" className={className} />;
}

// ───────────── 카드 ─────────────

interface CardProps {
  children: ReactNode;
  variant?: 'card' | 'strong';
  flush?: boolean;
  className?: string;
  style?: CSSProperties;
  /** 카드 제목 요소의 id (aria-labelledby) */
  labelledBy?: string;
  label?: string;
  as?: 'section' | 'article' | 'div' | 'form' | 'aside';
}

export function Card({ children, variant = 'card', flush, className, style, labelledBy, label, as: Tag = 'section' }: CardProps) {
  return (
    <Tag className={cx(styles.card, variant === 'strong' && styles.cardStrong, flush && styles.cardFlush, className)} style={style} aria-labelledby={labelledBy} aria-label={label}>
      {children}
    </Tag>
  );
}

export function CardHead({ icon, title, right, id, onPhoto, level = 2 }: { icon?: LucideIcon; title: string; right?: ReactNode; id?: string; onPhoto?: boolean; level?: 2 | 3 }) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className={cx(styles.cardHead, onPhoto && styles.onPhoto)}>
      <Heading className={styles.cardTitle} id={id}>
        {icon ? <Icon icon={icon} size={16} /> : null}
        {title}
      </Heading>
      {right ? <div className={styles.cardHeadRight}>{right}</div> : null}
    </div>
  );
}

// ───────────── 칩 ─────────────

type ChipVariant = 'light' | 'photo' | 'dashed' | 'pink' | 'lime' | 'warn';

interface ChipProps {
  children: ReactNode;
  variant?: ChipVariant;
  selected?: boolean;
  to?: To;
  onClick?: () => void;
  icon?: LucideIcon;
  className?: string;
  title?: string;
  ariaLabel?: string;
  pressed?: boolean;
  disabled?: boolean;
}

export function Chip({ children, variant = 'light', selected, to, onClick, icon, className, title, ariaLabel, pressed, disabled }: ChipProps) {
  const classes = cx(
    styles.chip,
    variant === 'photo' && styles.chipPhoto,
    variant === 'dashed' && styles.chipDashed,
    variant === 'pink' && styles.chipPink,
    variant === 'lime' && styles.chipLime,
    variant === 'warn' && styles.chipWarn,
    selected && styles.chipSelected,
    className,
  );
  const content = (
    <>
      {icon ? <Icon icon={icon} size={14} /> : null}
      {children}
    </>
  );
  if (to !== undefined) {
    return (
      <Link to={to} className={classes} title={title} aria-label={ariaLabel}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={classes} onClick={onClick} title={title} aria-label={ariaLabel} aria-pressed={pressed ?? (selected !== undefined ? selected : undefined)} disabled={disabled}>
        {content}
      </button>
    );
  }
  return (
    <span className={classes} title={title} aria-label={ariaLabel}>
      {content}
    </span>
  );
}

// ───────────── 버튼 ─────────────

type ButtonVariant = 'primary' | 'ghost' | 'quiet' | 'danger';

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  block?: boolean;
  icon?: LucideIcon;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

function buttonClass(variant: ButtonVariant, size: 'md' | 'sm', block?: boolean, className?: string) {
  return cx(
    styles.button,
    variant === 'primary' && styles.buttonPrimary,
    variant === 'ghost' && styles.buttonGhost,
    variant === 'quiet' && styles.buttonQuiet,
    variant === 'danger' && styles.buttonDanger,
    size === 'sm' && styles.buttonSmall,
    block && styles.buttonBlock,
    className,
  );
}

export function Button({ variant = 'ghost', size = 'md', block, icon, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, block, className)} {...rest}>
      {icon ? <Icon icon={icon} size={18} /> : null}
      {children}
    </button>
  );
}

export function LinkButton({ to, variant = 'ghost', size = 'md', block, icon, className, children, ariaLabel }: { to: To; variant?: ButtonVariant; size?: 'md' | 'sm'; block?: boolean; icon?: LucideIcon; className?: string; children: ReactNode; ariaLabel?: string }) {
  return (
    <Link to={to} className={buttonClass(variant, size, block, className)} aria-label={ariaLabel}>
      {icon ? <Icon icon={icon} size={18} /> : null}
      {children}
    </Link>
  );
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children' | 'aria-label'> {
  icon: LucideIcon;
  /** 화면 낭독기와 툴팁에 쓰는 이름 (필수) */
  label: string;
  variant?: 'light' | 'photo' | 'bare';
  size?: 'md' | 'sm';
  className?: string;
}

export function IconButton({ icon, label, variant = 'light', size = 'md', className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      className={cx(styles.iconButton, variant === 'photo' && styles.iconButtonPhoto, variant === 'bare' && styles.iconButtonBare, size === 'sm' && styles.iconButtonSmall, className)}
      aria-label={label}
      title={label}
      {...rest}
    >
      <Icon icon={icon} size={size === 'sm' ? 15 : 18} />
    </button>
  );
}

export function IconLink({ to, icon, label, variant = 'light', size = 'md', className }: { to: To; icon: LucideIcon; label: string; variant?: 'light' | 'photo' | 'bare'; size?: 'md' | 'sm'; className?: string }) {
  return (
    <Link
      to={to}
      className={cx(styles.iconButton, variant === 'photo' && styles.iconButtonPhoto, variant === 'bare' && styles.iconButtonBare, size === 'sm' && styles.iconButtonSmall, className)}
      aria-label={label}
      title={label}
    >
      <Icon icon={icon} size={size === 'sm' ? 15 : 18} />
    </Link>
  );
}

// ───────────── 알약 탭 ─────────────

export interface TabItem<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** 파스텔 바탕으로 살짝 강조해요 (예: 계획의 "일정 만들기") */
  accent?: boolean;
}

/**
 * 트랙 안에서 선택된 항목(selector) 아래로 미끄러지는 알약의 자리. key가 바뀔 때(선택·이름이 바뀔 때)만 다시 재요.
 * 재기는 ResizeObserver의 첫 알림(브라우저가 배치를 마친 뒤, 칠하기 전)에서 해요. 커밋 중에 offsetLeft를 읽으면
 * 화면 전체 배치를 그 자리에서 억지로 해서, 계획 화면의 일정 옮기기·지우기 한 번에 CPU 4배 감속 기준 100ms 넘게 걸렸어요.
 * 칠하기 전에 반영되게 flushSync로 그려요. document.fonts.ready도 읽는 순간 배치를 억지로 해서 첫 알림 뒤에 읽어요.
 */
export function useSlidingThumb(ref: { current: HTMLElement | null }, selector: string, key: string): { x: number; w: number } | null {
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const track = ref.current;
    if (!track) return;
    const measure = () => {
      const active = track.querySelector<HTMLElement>(selector);
      const next = active ? { x: active.offsetLeft, w: active.offsetWidth } : null;
      setThumb((previous) => (previous && next && previous.x === next.x && previous.w === next.w ? previous : next));
    };
    let fontsWatched = false;
    const watchFonts = () => {
      if (fontsWatched) return;
      fontsWatched = true;
      void document.fonts?.ready.then(measure);
    };
    if (typeof ResizeObserver === 'undefined') {
      measure();
      watchFonts();
      return;
    }
    const observer = new ResizeObserver(() => {
      flushSync(measure);
      watchFonts();
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, [ref, selector, key]);
  return thumb;
}

/** 하나의 트랙 안에서 흰 알약이 미끄러지는 탭. 화살표 키로 이동해요. */
/**
 * 가로로 넘치는 탭 줄: 가려진 쪽이 있으면 'left' · 'right' · 'both'를 돌려줘요(그쪽 끝을 흐리게 해서 더 있다는 단서를 줘요).
 */
function useScrollMore(ref: RefObject<HTMLElement | null>): 'left' | 'right' | 'both' | null {
  const [more, setMore] = useState<'left' | 'right' | 'both' | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const update = () => {
      const left = element.scrollLeft > 2;
      const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 2;
      setMore(left && right ? 'both' : left ? 'left' : right ? 'right' : null);
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    return () => {
      element.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [ref]);
  return more;
}

export function PillTabs<T extends string>({ items, value, onChange, label, className }: { items: readonly TabItem<T>[]; value: T; onChange: (value: T) => void; label: string; className?: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  // items는 부르는 쪽에서 매번 새 배열로 오는 일이 많아서(계획 화면) 내용으로 비교해요.
  const thumb = useSlidingThumb(trackRef, '[aria-selected="true"]', `${value}\u0000${items.map((item) => `${item.value}\u0001${item.label}`).join('\u0000')}`);
  const more = useScrollMore(trackRef);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = items.findIndex((item) => item.value === value);
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    const next = items[(index + delta + items.length) % items.length];
    if (next) {
      onChange(next.value);
      // 선택이 주소 쿼리를 거쳐 늦게 바뀌어도 되도록 대상 탭을 바로 포커스해요.
      const tabs = trackRef.current?.querySelectorAll<HTMLElement>('[role="tab"]');
      tabs?.[(index + delta + items.length) % items.length]?.focus();
    }
  };

  return (
    <div className={cx(styles.track, className)} role="tablist" aria-label={label} ref={trackRef} onKeyDown={onKeyDown} data-more={more ?? undefined}>
      {thumb ? <span className={styles.trackThumb} style={{ transform: `translateX(${thumb.x}px)`, width: thumb.w }} aria-hidden="true" /> : null}
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button key={item.value} type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1} className={cx(styles.trackItem, active && styles.trackItemActive, item.accent && styles.trackItemAccent)} onClick={() => onChange(item.value)}>
            {item.icon ? <Icon icon={item.icon} size={16} /> : null}
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

// ───────────── 입력 ─────────────

/**
 * 한글 조합(IME) 중의 Enter는 무시해요. 모든 입력창이 이 함수를 거쳐요.
 */
export function isImeComposing(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

interface FieldShellProps {
  label: string;
  hint?: string;
  error?: string;
  hideLabel?: boolean;
  className?: string;
}

function FieldShell({ label, hint, error, hideLabel, className, id, children }: FieldShellProps & { id: string; children: ReactNode }) {
  return (
    <div className={cx(styles.field, className)}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : styles.fieldLabel}>
        {label}
      </label>
      {children}
      {error ? (
        <p className={styles.fieldError} id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className={styles.fieldHint} id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'onChange' | 'value'>, FieldShellProps {
  value: string;
  onChange: (value: string) => void;
  /** 조합이 끝난 Enter에서만 불려요 */
  onEnter?: () => void;
}

export function TextField({ label, hint, error, hideLabel, className, value, onChange, onEnter, onKeyDown, id: idProp, ...rest }: TextFieldProps) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell label={label} hint={hint} error={error} hideLabel={hideLabel} className={className} id={id}>
      <input
        id={id}
        className={cx(styles.input, error && styles.inputInvalid)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.key === 'Enter' && onEnter) {
            if (isImeComposing(event)) return;
            event.preventDefault();
            onEnter();
          }
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...rest}
      />
    </FieldShell>
  );
}

interface TextAreaFieldProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className' | 'onChange' | 'value'>, FieldShellProps {
  value: string;
  onChange: (value: string) => void;
}

export function TextAreaField({ label, hint, error, hideLabel, className, value, onChange, id: idProp, ...rest }: TextAreaFieldProps) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell label={label} hint={hint} error={error} hideLabel={hideLabel} className={className} id={id}>
      <textarea
        id={id}
        className={cx(styles.textarea, error && styles.inputInvalid)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...rest}
      />
    </FieldShell>
  );
}

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className' | 'onChange' | 'value'>, FieldShellProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
}

export function SelectField({ label, hint, error, hideLabel, className, value, onChange, options, id: idProp, ...rest }: SelectFieldProps) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell label={label} hint={hint} error={error} hideLabel={hideLabel} className={className} id={id}>
      <select id={id} className={styles.select} value={value} onChange={(event) => onChange(event.target.value)} {...rest}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

// ───────────── 화면 머리 ─────────────

/** 화면 제목 한 줄(22px 굵게) + 필요하면 보조 한 줄. 디스플레이 서체는 쓰지 않아요. */
export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className={styles.pageHeader}>
      <div>
        <h1 className={styles.pageTitle}>{title}</h1>
        {sub ? <p className={styles.pageSub}>{sub}</p> : null}
      </div>
      {actions ? <div className={styles.pageActions}>{actions}</div> : null}
    </header>
  );
}

// ───────────── 상태 ─────────────

/** 빈 상태: 무엇이 비었는지와 다음 행동을 알려 줘요 */
export function EmptyState({ title, body, actions, icon, className }: { title: string; body?: ReactNode; actions?: ReactNode; icon?: LucideIcon; className?: string }) {
  return (
    <div className={cx(styles.empty, className)}>
      {icon ? <Icon icon={icon} size={22} /> : null}
      <p className={styles.emptyTitle}>{title}</p>
      {body ? <p>{body}</p> : null}
      {actions ? <div className={styles.emptyActions}>{actions}</div> : null}
    </div>
  );
}

export function Skeleton({ height, width, className, style }: { height?: number | string; width?: number | string; className?: string; style?: CSSProperties }) {
  return <div className={cx(styles.skeleton, className)} style={{ height, width, ...style }} aria-hidden="true" />;
}

/** 안내·경고·오류 한 줄. tone="error"는 role=alert로 읽혀요. */
export function Note({ children, tone = 'info', className }: { children: ReactNode; tone?: 'info' | 'warn' | 'error'; className?: string }) {
  const icon = tone === 'error' ? CircleAlert : tone === 'warn' ? TriangleAlert : Info;
  return (
    <div className={cx(styles.note, tone === 'warn' && styles.noteWarn, tone === 'error' && styles.noteError, className)} role={tone === 'error' ? 'alert' : undefined}>
      <Icon icon={icon} size={15} />
      <div>{children}</div>
    </div>
  );
}

// ───────────── 대화상자 ─────────────

/**
 * 모달 대화상자 (네이티브 <dialog>: 포커스 가두기·Esc 닫기 기본 제공).
 * 확인창은 되돌릴 수 없는 동작에만 써요. 그 밖의 삭제는 토스트의 되돌리기를 써요.
 * onClose는 사용자가 닫을 때(Esc·바깥 클릭)만 불려요. 코드로 open을 false로 바꿀 때는 불리지 않아요.
 */
function restoreFocus(target: HTMLElement | null) {
  if (target && target.isConnected && target !== document.body) target.focus({ preventScroll: true });
}

/**
 * 대화상자. 바깥(배경)을 누르거나 Esc를 누르거나 뒤로 가면 닫혀요(화면은 그대로).
 * unsaved가 true면(쓰던 내용이 있으면) 바로 닫지 않고 "지금 나가면 저장되지 않아요" 확인을 대화상자 안에 띄워요.
 * 행동 줄의 "취소"처럼 직접 닫는 버튼은 확인 없이 onClose를 불러요.
 */
export function Dialog({ open, onClose, title, children, actions, wide, unsaved = false, backCloses = true }: { open: boolean; onClose: () => void; title: string; children: ReactNode; actions?: ReactNode; wide?: boolean; unsaved?: boolean; /** 뒤로가기를 직접 다루는 창(새 여행의 "저장하지 않고 나갈까요?")만 false */ backCloses?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const confirmId = useId();
  const [confirming, setConfirming] = useState(false);
  const stayRef = useRef<HTMLButtonElement>(null);
  const dismiss = () => {
    if (unsaved) setConfirming(true);
    else onClose();
  };
  // Esc와 뒤로가기는 같아요. 확인이 떠 있을 때는 "계속 쓰기"
  const step = () => {
    if (confirming) setConfirming(false);
    else dismiss();
  };
  useBackClose(open && backCloses, step);
  useEffect(() => {
    if (confirming) stayRef.current?.focus();
  }, [confirming]);
  useEffect(() => {
    if (!open) setConfirming(false);
  }, [open]);

  const openerRef = useRef<HTMLElement | null>(null);

  // 열 때의 포커스 요소를 기억했다가 닫을 때(그리고 열린 채 unmount될 때) 돌려줘요.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    }
    if (!open && dialog.open) {
      dialog.close();
      restoreFocus(openerRef.current);
      openerRef.current = null;
    }
  }, [open]);

  useEffect(
    () => () => {
      if (openerRef.current) restoreFocus(openerRef.current);
    },
    [],
  );

  return (
    <dialog
      ref={ref}
      className={cx(styles.dialog, wide && styles.dialogWide)}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        step();
      }}
      onClose={(event) => {
        // 브라우저가 우리에게 묻지 않고 직접 닫은 경우(안드로이드 뒤로가기를 연달아 누름 등): 화면 상태와 맞춰요
        if (event.target !== ref.current || !open || ref.current.open) return;
        if (!unsaved) return onClose();
        ref.current.showModal();
        setConfirming(true);
      }}
      onClick={(event) => {
        if (event.target === ref.current) dismiss();
      }}
    >
      {open ? (
        <>
          <h2 className={styles.dialogTitle} id={titleId}>
            {title}
          </h2>
          <div className={styles.dialogBody} inert={confirming}>
            {children}
          </div>
          {actions ? (
            <div className={styles.dialogActions} inert={confirming}>
              {actions}
            </div>
          ) : null}
          {confirming ? (
            <div className={styles.dialogConfirm} role="alertdialog" aria-modal="true" aria-labelledby={confirmId}>
              <div className={styles.dialogConfirmBox}>
                <p className={styles.dialogConfirmTitle} id={confirmId}>
                  지금 나가면 저장되지 않아요
                </p>
                <p className={styles.dialogConfirmBody}>쓰던 내용이 사라져요. 저장하려면 계속 쓰기를 누른 뒤 저장 버튼을 눌러 주세요.</p>
                <div className={styles.dialogActions}>
                  <Button
                    variant="danger"
                    onClick={() => {
                      setConfirming(false);
                      onClose();
                    }}
                  >
                    나가기
                  </Button>
                  <Button ref={stayRef} variant="primary" onClick={() => setConfirming(false)}>
                    계속 쓰기
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          {/* 팝업이 떠 있는 동안 알림(되돌리기·오류)은 팝업 안에 보여요 */}
          <ToastOutlet />
        </>
      ) : null}
    </dialog>
  );
}
