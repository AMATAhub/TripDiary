import { useState } from 'react';
import { Backpack, ClipboardPaste, Copy, Download, ListChecks, Plus, Save, Trash2, X } from 'lucide-react';
import { fieldPath, usePreferences, useStore } from '@/data/hooks';
import { STARTER_LISTS, addPackingItems, decodePackingText, encodePackingCode, packingProgress, removePackingItem, saveTemplate, togglePackingItem, type SharedPackingList } from '@/domain/packing';
import { LIMITS, type PackingItem, type Trip } from '@/domain/types';
import { PresenceScope, usePresenceRow } from '@/features/collab-presence';
import { copyText } from '@/features/shared/clipboard';
import { getNow } from '@/platform/clock';
import { Button, Card, CardHead, Chip, Dialog, EmptyState, IconButton, Note, TextAreaField, TextField, cx, useToast } from '@/ui';
import styles from './packing.module.css';

/**
 * 준비물 체크리스트: 여행마다 항목을 적고 챙긴 것은 체크해요.
 * - "목록 저장": 이름을 붙여 이 기기에 저장(최대 5개)하거나 공유 코드를 복사해요.
 * - "불러오기": 저장한 목록·기본 목록·받은 공유 코드(또는 한 줄에 하나씩 쓴 글)를 이 여행에 더해요.
 */
export function PackingChecklist(props: { trip: Trip; compact?: boolean }) {
  return (
    <PresenceScope tripId={props.trip.id}>
      <PackingChecklistBody {...props} />
    </PresenceScope>
  );
}

/** 같이 쓰는 여행이면 준비물 줄에 다른 멤버의 편집 중 표시가 붙어요 (위 PresenceScope 안) */
function PackingChecklistBody({ trip, compact }: { trip: Trip; compact?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const preferences = usePreferences();
  const templates = preferences.packingTemplates ?? [];
  const items = trip.packing ?? [];
  const { done, total } = packingProgress(items);
  const [text, setText] = useState('');
  const [dialog, setDialog] = useState<'save' | 'load' | null>(null);

  const write = (update: (current: readonly PackingItem[]) => PackingItem[]) => {
    store.updateTrip(trip.id, (current) => ({ ...current, packing: update(current.packing ?? []), updatedAt: getNow().toISOString() }));
  };

  const add = () => {
    const value = text.trim();
    if (!value) {
      toast.show({ message: '추가할 준비물을 적어 주세요.' });
      return;
    }
    let added = 0;
    write((current) => {
      const result = addPackingItems(current, [value]);
      added = result.added;
      return result.items;
    });
    if (added === 0) toast.show({ message: items.length >= LIMITS.maxPackingItems ? `준비물은 ${LIMITS.maxPackingItems}개까지 적을 수 있어요.` : '이미 있는 준비물이에요.' });
    setText('');
  };

  const addList = (list: SharedPackingList) => {
    let added = 0;
    write((current) => {
      const result = addPackingItems(current, list.items);
      added = result.added;
      return result.items;
    });
    toast.show({ message: added > 0 ? `“${list.name}”에서 ${added}개를 더했어요.` : '모두 이미 있는 준비물이에요.' });
    setDialog(null);
  };

  return (
    <Card labelledBy={`packing-${trip.id}`} className={cx(styles.card, compact && styles.compact)}>
      <CardHead id={`packing-${trip.id}`} icon={Backpack} title="준비물 체크리스트" right={total > 0 ? <Chip variant={done === total ? 'lime' : 'light'}>{done === total ? '다 챙겼어요' : `${done}/${total} 챙김`}</Chip> : undefined} />
      {total > 0 ? (
        <div className={styles.bar} role="progressbar" aria-label="챙긴 준비물" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          <span style={{ width: `${(done / total) * 100}%` }} />
        </div>
      ) : null}

      <div className={styles.addRow}>
        <TextField label="준비물 추가" hideLabel placeholder="예: 여권, 보조배터리" value={text} onChange={setText} onEnter={add} maxLength={LIMITS.packingItem} className={styles.addField} />
        <Button size="sm" icon={Plus} onClick={add}>
          추가
        </Button>
      </div>

      {total === 0 ? (
        <EmptyState icon={ListChecks} title="아직 적은 준비물이 없어요" body="직접 적거나, 저장한 목록·친구에게 받은 공유 코드를 불러와요." actions={<Button size="sm" icon={Download} onClick={() => setDialog('load')}>목록 불러오기</Button>} />
      ) : (
        <ul className={styles.list} aria-label="준비물">
          {items.map((item) => (
            <PackingRow key={item.id} item={item} onToggle={() => write((current) => togglePackingItem(current, item.id))} onRemove={() => write((current) => removePackingItem(current, item.id))} />
          ))}
        </ul>
      )}

      <div className={styles.actions}>
        <Button size="sm" variant="quiet" icon={Download} onClick={() => setDialog('load')}>
          불러오기
        </Button>
        {/* 꺼진 버튼은 글자 대비가 낮아져서, 늘 켜 두고 비어 있으면 안내해요 */}
        <Button size="sm" variant="quiet" icon={Save} onClick={() => (total === 0 ? toast.show({ message: '먼저 준비물을 적거나 불러와 주세요.' }) : setDialog('save'))}>
          목록 저장·공유
        </Button>
        {done > 0 ? (
          <Button size="sm" variant="quiet" onClick={() => write((current) => current.map((item) => ({ ...item, done: false })))}>
            체크 모두 풀기
          </Button>
        ) : null}
      </div>

      <SaveDialog open={dialog === 'save'} onClose={() => setDialog(null)} trip={trip} items={items} templates={templates} />
      <LoadDialog open={dialog === 'load'} onClose={() => setDialog(null)} onAdd={addList} templates={templates} />
    </Card>
  );
}

/** 준비물 한 줄. 같이 쓰는 여행이면 이 줄(체크 칸)에 들어간 동안 편집 중으로 보내고, 다른 멤버가 있으면 줄에 표시해요. */
function PackingRow({ item, onToggle, onRemove }: { item: PackingItem; onToggle: () => void; onRemove: () => void }) {
  const presence = usePresenceRow<HTMLLIElement>(fieldPath('packing', item.id), { report: true });
  // 설명("…님이 편집 중이에요")은 포커스가 가는 체크 칸에 붙여요
  const { 'aria-describedby': describedBy, ...rowProps } = presence.props;
  return (
    <li ref={presence.ref} className={cx(styles.item, item.done && styles.itemDone, presence.className)} style={presence.style} {...rowProps}>
      <label className={styles.check}>
        <input type="checkbox" checked={item.done} onChange={onToggle} aria-describedby={describedBy} />
        <span>{item.text}</span>
      </label>
      <IconButton icon={X} size="sm" variant="bare" label={`${item.text} 지우기`} onClick={onRemove} />
      {presence.overlay}
      {presence.description}
    </li>
  );
}

function SaveDialog({ open, onClose, trip, items, templates }: { open: boolean; onClose: () => void; trip: Trip; items: readonly PackingItem[]; templates: NonNullable<ReturnType<typeof usePreferences>['packingTemplates']> }) {
  const store = useStore();
  const toast = useToast();
  const [name, setName] = useState(`${trip.destinations[0]?.city ?? trip.name} 준비물`);
  const texts = items.map((item) => item.text);
  const taken = templates.some((template) => template.name.trim() === name.trim());

  const save = () => {
    const { templates: next, result } = saveTemplate(templates, name, texts, getNow().toISOString());
    if (result === 'saved' || result === 'replaced') store.updatePreferences((current) => ({ ...current, packingTemplates: next }));
    if (result === 'full') toast.error(`저장한 목록이 ${LIMITS.maxPackingTemplates}개라 더 저장할 수 없어요. 불러오기에서 안 쓰는 목록을 지워 주세요.`);
    else if (result === 'empty') toast.error('이름과 준비물이 있어야 저장할 수 있어요.');
    else {
      toast.show({ message: result === 'replaced' ? `“${name.trim()}” 목록을 새 내용으로 바꿨어요.` : `“${name.trim()}” 목록을 저장했어요.` });
      onClose();
    }
  };

  const copy = async () => {
    const ok = await copyText(encodePackingCode({ name, items: texts }));
    if (ok) toast.show({ message: '공유 코드를 복사했어요. 메신저에 붙여 넣어 보내세요.' });
    else toast.error('복사하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="목록 저장·공유"
      actions={
        <>
          <Button icon={Copy} onClick={() => void copy()}>
            공유 코드 복사
          </Button>
          <Button variant="primary" icon={Save} onClick={save}>
            {taken ? '덮어쓰기' : '내 목록에 저장'}
          </Button>
        </>
      }
    >
      <div className={styles.dialogBody}>
        <TextField label="목록 이름" value={name} onChange={setName} maxLength={LIMITS.packingTemplateName} hint={`예: 동남아 여행 필수품 리스트 · 저장한 목록 ${templates.length}/${LIMITS.maxPackingTemplates}`} />
        <p className={styles.muted}>준비물 {texts.length}개가 들어가요. 체크 여부는 저장·공유되지 않아요.</p>
        {taken ? <Note>같은 이름의 목록이 있어요. 저장하면 새 내용으로 바뀌어요.</Note> : null}
      </div>
    </Dialog>
  );
}

function LoadDialog({ open, onClose, onAdd, templates }: { open: boolean; onClose: () => void; onAdd: (list: SharedPackingList) => void; templates: NonNullable<ReturnType<typeof usePreferences>['packingTemplates']> }) {
  const store = useStore();
  const toast = useToast();
  const [pasted, setPasted] = useState('');
  const preview = pasted.trim() ? decodePackingText(pasted) : null;

  const removeTemplate = (id: string, name: string) => {
    const before = templates;
    store.updatePreferences((current) => ({ ...current, packingTemplates: (current.packingTemplates ?? []).filter((template) => template.id !== id) }));
    toast.undo(`“${name}” 목록을 지웠어요.`, () => store.updatePreferences((current) => ({ ...current, packingTemplates: before })));
  };

  const saveShared = (list: SharedPackingList) => {
    const { templates: next, result } = saveTemplate(templates, list.name, list.items, getNow().toISOString());
    if (result === 'saved' || result === 'replaced') store.updatePreferences((current) => ({ ...current, packingTemplates: next }));
    if (result === 'full') toast.error(`저장한 목록이 ${LIMITS.maxPackingTemplates}개예요. 하나를 지운 뒤 저장해 주세요.`);
    else if (result !== 'empty') toast.show({ message: `“${list.name}” 목록을 내 목록에 저장했어요.` });
  };

  return (
    <Dialog open={open} onClose={onClose} title="준비물 불러오기" wide actions={<Button onClick={onClose}>닫기</Button>}>
      <div className={styles.dialogBody}>
        <section className={styles.group} aria-labelledby="pk-mine">
          <h3 id="pk-mine" className={styles.groupTitle}>
            내 목록 <span className={styles.muted}>{templates.length}/{LIMITS.maxPackingTemplates}</span>
          </h3>
          {templates.length === 0 ? <p className={styles.muted}>아직 저장한 목록이 없어요. 체크리스트에서 ‘목록 저장·공유’로 저장해요.</p> : null}
          <ul className={styles.templateList}>
            {templates.map((template) => (
              <li key={template.id} className={styles.templateRow}>
                <span className={styles.templateName}>
                  {template.name} <span className={styles.muted}>· {template.items.length}개</span>
                </span>
                <Button size="sm" onClick={() => onAdd({ name: template.name, items: template.items })}>
                  이 여행에 더하기
                </Button>
                <IconButton icon={Trash2} size="sm" variant="bare" label={`${template.name} 목록 지우기`} onClick={() => removeTemplate(template.id, template.name)} />
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.group} aria-labelledby="pk-starter">
          <h3 id="pk-starter" className={styles.groupTitle}>
            기본 목록
          </h3>
          <div className={styles.starterRow}>
            {STARTER_LISTS.map((list) => (
              <Chip key={list.name} onClick={() => onAdd(list)}>
                {list.name} · {list.items.length}개
              </Chip>
            ))}
          </div>
        </section>

        <section className={styles.group} aria-labelledby="pk-paste">
          <h3 id="pk-paste" className={styles.groupTitle}>
            <ClipboardPaste size={15} strokeWidth={1.6} aria-hidden="true" /> 공유 코드 붙여넣기
          </h3>
          <TextAreaField label="받은 공유 코드" hideLabel value={pasted} onChange={setPasted} rows={3} placeholder="TRIPDIARY-PACK1:… 코드나, 한 줄에 하나씩 쓴 준비물을 붙여 넣어요" />
          {pasted.trim() && !preview ? <Note tone="error">읽을 수 없는 코드예요. 끝까지 복사했는지 확인해 주세요.</Note> : null}
          {preview ? (
            <div className={styles.preview}>
              <p>
                <strong>{preview.name}</strong> <span className={styles.muted}>· {preview.items.length}개</span>
              </p>
              <p className={styles.muted}>{preview.items.slice(0, 12).join(', ')}{preview.items.length > 12 ? ' …' : ''}</p>
              <div className={styles.actions}>
                <Button size="sm" variant="primary" onClick={() => onAdd(preview)}>
                  이 여행에 더하기
                </Button>
                <Button size="sm" icon={Save} onClick={() => saveShared(preview)}>
                  내 목록에 저장
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </Dialog>
  );
}
