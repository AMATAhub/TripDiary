import { useState } from 'react';
import { ExternalLink, Languages } from 'lucide-react';
import type { LanguageInfo } from '@/domain/languages';
import type { PlaceLocal } from '@/domain/types';
import { MAX_TRANSLATE_CHARS, type TranslateFailReason, googleTranslateUrl, isTranslateConnected, papagoUrl, translate } from '@/platform/translate';
import { Button, Dialog, Icon, Note, TextAreaField } from '@/ui';
import { LOCAL_FIELD_LABEL, LOCAL_FIELD_MAX, type LocalField } from './localText';
import styles from './plan.module.css';

export interface TranslateTarget {
  field: LocalField;
  /** 한국어 원문 */
  original: string;
  /** 이미 저장된 번역(같은 언어일 때만 고치기로 열어요) */
  existing: string;
  /** 이 언어로 저장하면 지워지는 다른 언어 번역 칸 수 */
  dropped: number;
}

const FAIL_MESSAGE: Record<TranslateFailReason, string> = {
  'not-connected': '앱 안에서 바로 번역하는 기능은 아직 연결되지 않았어요. 아래 번역 사이트를 이용해 주세요.',
  network: '번역 서비스에 연결하지 못했어요. 쓰던 글은 그대로예요. 잠시 뒤에 다시 하거나 번역 사이트를 이용해 주세요.',
  'too-long': `글이 너무 길어요. ${MAX_TRANSLATE_CHARS}자까지만 번역할 수 있어요.`,
  unsupported: '이 언어는 번역할 수 없어요.',
};

/**
 * 번역하기: 원문과 "무엇이 어디로 전달되는지"를 먼저 보여 주고, 사람이 누를 때만 보내요.
 * 연결된 번역 서비스가 없으면 번역 사이트(Papago·Google 번역)를 새 탭으로 열고 결과를 붙여 넣어요.
 */
export function TranslateDialog({ placeName, target, lang, onSave, onClose }: { placeName: string; target: TranslateTarget | null; lang: LanguageInfo; onSave: (text: string, source: PlaceLocal['source']) => void; onClose: () => void }) {
  const connected = isTranslateConnected();
  return (
    <Dialog open={target !== null} onClose={onClose} title={connected ? `${lang.ko}로 번역하기` : '번역 사이트에서 번역하기'} wide>
      {target ? <TranslateForm key={`${target.field}-${lang.code}`} placeName={placeName} target={target} lang={lang} connected={connected} onSave={onSave} onClose={onClose} /> : null}
    </Dialog>
  );
}

function TranslateForm({ placeName, target, lang, connected, onSave, onClose }: { placeName: string; target: TranslateTarget; lang: LanguageInfo; connected: boolean; onSave: (text: string, source: PlaceLocal['source']) => void; onClose: () => void }) {
  const { field, original } = target;
  const label = LOCAL_FIELD_LABEL[field];
  const [draft, setDraft] = useState(target.existing);
  const [machineText, setMachineText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<TranslateFailReason | null>(null);
  const tooLong = original.length > MAX_TRANSLATE_CHARS;
  // 연결된 서비스가 없거나 방금 연결에 실패하면 번역 사이트 안내를 보여 줘요
  const external = !connected || failure === 'not-connected' || failure === 'network';
  const papago = papagoUrl(original, 'ko', lang.code);
  const google = googleTranslateUrl(original, 'ko', lang.code);
  const trimmed = draft.trim();

  const run = async () => {
    setBusy(true);
    setFailure(null);
    const result = await translate(original, 'ko', lang.code);
    setBusy(false);
    if (result.ok) {
      setDraft(result.text);
      setMachineText(result.text);
    } else setFailure(result.reason);
  };

  return (
    <div className={styles.tdForm}>
      <p className={styles.tdLead}>
        {placeName} {label} 원문 (한국어)
      </p>
      <blockquote className={styles.tdOriginal} lang="ko">
        {original}
      </blockquote>

      <Note tone="warn">
        <p className={styles.tdNoteLine}>
          {connected
            ? `‘번역하기’를 누르면 위 글(${original.length}자)이 번역 서비스로 전송돼요. 누르기 전에는 아무것도 보내지 않아요.`
            : `아래 번역 사이트 버튼을 누르면 위 글(${original.length}자)이 그 사이트로 전달돼요. 앱이 자동으로 보내지는 않아요.`}
        </p>
        {field === 'note' ? <p className={styles.tdNoteLine}>메모는 개인 기록이에요. 예약 정보나 알레르기처럼 보내도 괜찮은 내용인지 확인해 주세요.</p> : null}
      </Note>

      {connected ? (
        <div>
          <Button variant="primary" size="sm" icon={Languages} onClick={run} disabled={busy || tooLong} aria-busy={busy}>
            {busy ? '번역하는 중…' : `${lang.ko}로 번역하기`}
          </Button>
        </div>
      ) : null}
      {failure ? <Note tone="error">{FAIL_MESSAGE[failure]}</Note> : null}

      {external ? (
        tooLong ? (
          <Note tone="warn">
            원문이 {original.length}자예요. 번역 사이트로는 {MAX_TRANSLATE_CHARS}자까지만 열 수 있어요. 메모를 나눠서 따로 번역한 뒤 아래에 붙여 넣어 주세요.
          </Note>
        ) : (
          <div className={styles.tdLinks}>
            {papago ? (
              <a className={styles.extLink} href={papago} target="_blank" rel="noopener noreferrer" aria-label={`Papago에서 열기, ${lang.ko}로 번역 (새 탭)`}>
                Papago에서 열기
                <Icon icon={ExternalLink} size={15} />
              </a>
            ) : null}
            {google ? (
              <a className={styles.extLink} href={google} target="_blank" rel="noopener noreferrer" aria-label={`Google 번역에서 열기, ${lang.ko}로 번역 (새 탭)`}>
                Google 번역에서 열기
                <Icon icon={ExternalLink} size={15} />
              </a>
            ) : null}
            {!papago ? <p className={styles.fineNote}>{lang.ko}는 Papago에서 지원하는지 확인하지 못해 Google 번역만 열 수 있어요.</p> : null}
          </div>
        )
      ) : null}
      {external && !tooLong ? <p className={styles.fineNote}>번역 사이트가 새 탭으로 열려요. 거기서 결과를 복사해 아래에 붙여 넣고 저장해 주세요.</p> : null}

      <TextAreaField
        label={`${lang.ko} ${label} 번역`}
        hint={`${lang.ko}로 쓴 글을 넣어요. 사람이 확인한 글만 저장해 주세요. (${trimmed.length}/${LOCAL_FIELD_MAX[field]}자)`}
        value={draft}
        onChange={(value) => {
          setDraft(value);
        }}
        rows={field === 'note' ? 5 : 3}
        maxLength={LOCAL_FIELD_MAX[field]}
        lang={lang.code}
      />
      {target.dropped > 0 ? <Note tone="warn">지금 저장된 번역은 다른 언어예요. {lang.ko}로 저장하면 다른 칸 {target.dropped}개의 번역은 지워져요. 되돌리기로 살릴 수 있어요.</Note> : null}

      <div className={styles.formActions}>
        <Button variant="quiet" size="sm" onClick={onClose}>
          닫기
        </Button>
        <Button variant="primary" size="sm" disabled={trimmed === ''} onClick={() => onSave(trimmed, machineText !== null && trimmed === machineText.trim() ? 'machine' : 'user')}>
          저장
        </Button>
      </div>
    </div>
  );
}
