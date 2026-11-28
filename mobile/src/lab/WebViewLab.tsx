/**
 * 5번 방법: react-native-webview 안의 <input type="file">로 고른 사진이 GPS를 지키는지 봐요.
 * 웹 페이지는 바이트를 조각(base64)으로 나눠 postMessage로 보내고, 앱에서 웹과 같은 exifr로 읽어요.
 * 페이지는 앱 안의 인라인 HTML이고 바깥 주소를 열지 않아요.
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { base64ByteLength, decodeBase64Into } from './base64';
import { missingReason, readExifFromBytes } from './exif';
import type { MethodResult, PhotoReport } from './types';

export type WebViewKind = 'image' | 'any';

const CHUNK_BYTES = 3 * 64 * 1024; // 3의 배수라 조각마다 base64 패딩이 생기지 않아요

const HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  body{font-family:sans-serif;margin:0;padding:12px;font-size:15px}
  label{display:block;margin:0 0 12px;padding:14px;border:1px solid #888;border-radius:10px}
  input{display:block;margin-top:8px;font-size:15px}
  #s{font-size:13px;color:#555}
</style></head>
<body>
  <label>5a. accept="image/*"<input id="img" type="file" accept="image/*" multiple></label>
  <label>5b. accept="*/*"<input id="any" type="file" accept="*/*" multiple></label>
  <div id="s">파일을 고르면 앱으로 보내요.</div>
<script>
(function(){
  var CHUNK = ${CHUNK_BYTES};
  var seq = 0;
  function post(m){ window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
  function readSlice(blob){
    return new Promise(function(resolve, reject){
      var r = new FileReader();
      r.onload = function(){ var s = String(r.result); resolve(s.slice(s.indexOf(',') + 1)); };
      r.onerror = function(){ reject(r.error); };
      r.readAsDataURL(blob);
    });
  }
  async function send(kind, files){
    post({ t: 'batch', kind: kind, count: files.length });
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var id = 'f' + (++seq);
      var total = Math.ceil(f.size / CHUNK) || 1;
      post({ t: 'start', kind: kind, id: id, name: f.name, size: f.size, type: f.type, lastModified: f.lastModified, total: total });
      try {
        for (var c = 0; c < total; c++) {
          var data = await readSlice(f.slice(c * CHUNK, Math.min(f.size, (c + 1) * CHUNK)));
          post({ t: 'chunk', kind: kind, id: id, index: c, data: data });
        }
        post({ t: 'end', kind: kind, id: id });
      } catch (e) {
        post({ t: 'fail', kind: kind, id: id, error: String(e) });
      }
    }
    post({ t: 'done', kind: kind });
    document.getElementById('s').textContent = files.length + '장을 보냈어요.';
  }
  ['img', 'any'].forEach(function(elId){
    var el = document.getElementById(elId);
    var kind = elId === 'img' ? 'image' : 'any';
    el.addEventListener('change', function(){
      var files = Array.prototype.slice.call(el.files || []);
      el.value = '';
      if (files.length === 0) { post({ t: 'canceled', kind: kind }); return; }
      send(kind, files);
    });
  });
})();
</script></body></html>`;

type Pending = {
  kind: WebViewKind;
  name: string;
  size: number;
  type: string;
  lastModified: number;
  total: number;
  bytes: Uint8Array;
  offset: number;
  received: number;
};

type Message =
  | { t: 'batch'; kind: WebViewKind; count: number }
  | { t: 'start'; kind: WebViewKind; id: string; name: string; size: number; type: string; lastModified: number; total: number }
  | { t: 'chunk'; kind: WebViewKind; id: string; index: number; data: string }
  | { t: 'end'; kind: WebViewKind; id: string }
  | { t: 'fail'; kind: WebViewKind; id: string; error: string }
  | { t: 'done'; kind: WebViewKind }
  | { t: 'canceled'; kind: WebViewKind };

function parseMessage(raw: string): Message | null {
  try {
    const value = JSON.parse(raw) as Partial<Message> | null;
    if (!value || typeof value !== 'object' || typeof value.t !== 'string') return null;
    if (value.kind !== 'image' && value.kind !== 'any') return null;
    return value as Message;
  } catch {
    return null;
  }
}

const MAX_FILE_BYTES = 80 * 1024 * 1024;

type Props = {
  onResult: (kind: WebViewKind, update: (prev: MethodResult) => MethodResult) => void;
};

export function WebViewLab({ onResult }: Props) {
  const pending = useRef(new Map<string, Pending>());
  const inFlight = useRef<Promise<void>[]>([]);
  const [uploadSupported, setUploadSupported] = useState<string>('확인 중');

  useEffect(() => {
    let alive = true;
    // 공용 타입(WebView.d.ts)에는 없고 Android·iOS 구현에만 있는 정적 함수예요.
    const check = (WebView as unknown as { isFileUploadSupported?: () => Promise<boolean> }).isFileUploadSupported;
    if (!check) {
      setUploadSupported('확인 함수 없음');
      return;
    }
    check()
      .then((ok: boolean) => alive && setUploadSupported(ok ? '지원' : '지원 안 함'))
      .catch((error: unknown) => alive && setUploadSupported(`확인 실패: ${String(error)}`));
    return () => {
      alive = false;
    };
  }, []);

  const finish = async (id: string, failure?: string) => {
    const item = pending.current.get(id);
    pending.current.delete(id);
    if (!item) return;
    const via = item.kind === 'image' ? 'WebView image/* 파일 바이트 (exifr)' : 'WebView */* 파일 바이트 (exifr)';
    const notes = [`mime: ${item.type || '?'}`, `크기: ${item.size} B (받음 ${item.offset} B)`, `File.lastModified: ${item.lastModified ? new Date(item.lastModified).toISOString() : '?'}`];
    let photo: PhotoReport;
    if (failure) {
      photo = { name: item.name, uri: '(WebView File)', readings: [{ via, error: failure }], notes };
    } else {
      const facts = await readExifFromBytes(item.bytes.subarray(0, item.offset));
      photo = {
        name: item.name,
        uri: '(WebView File)',
        takenAt: facts.takenAt,
        device: facts.device,
        readings: [
          {
            via,
            lat: facts.lat,
            lng: facts.lng,
            error: missingReason(facts),
          },
        ],
        notes,
      };
    }
    onResult(item.kind, (prev) => ({ ...prev, photos: [...prev.photos, photo] }));
  };

  const onMessage = (event: WebViewMessageEvent) => {
    const message = parseMessage(event.nativeEvent.data);
    if (!message) return;
    switch (message.t) {
      case 'batch':
        onResult(message.kind, () => ({ status: 'running', photos: [], notes: [`파일 업로드 지원: ${uploadSupported}`, `고른 파일: ${message.count}개`] }));
        break;
      case 'canceled':
        onResult(message.kind, (prev) => ({ ...prev, status: 'canceled', notes: [`파일 업로드 지원: ${uploadSupported}`] }));
        break;
      case 'start': {
        const size = Math.min(Math.max(0, Number(message.size) || 0), MAX_FILE_BYTES);
        pending.current.set(message.id, {
          kind: message.kind,
          name: String(message.name),
          size: Number(message.size) || 0,
          type: String(message.type ?? ''),
          lastModified: Number(message.lastModified) || 0,
          total: Number(message.total) || 1,
          bytes: new Uint8Array(size),
          offset: 0,
          received: 0,
        });
        break;
      }
      case 'chunk': {
        const item = pending.current.get(message.id);
        if (!item || typeof message.data !== 'string') return;
        if (item.offset + base64ByteLength(message.data) > item.bytes.length) return;
        item.offset += decodeBase64Into(message.data, item.bytes, item.offset);
        item.received += 1;
        break;
      }
      case 'end':
        inFlight.current.push(finish(message.id));
        break;
      case 'fail':
        inFlight.current.push(finish(message.id, `WebView에서 못 읽었어요: ${String(message.error)}`));
        break;
      case 'done': {
        // 읽는 중인 사진이 모두 끝난 뒤 상태를 바꿔요
        const waiting = inFlight.current.splice(0);
        void Promise.allSettled(waiting).then(() => onResult(message.kind, (prev) => ({ ...prev, status: 'done' })));
        break;
      }
    }
  };

  return (
    <View>
      <Text style={styles.meta}>WebView 파일 업로드 지원: {uploadSupported}</Text>
      <View style={styles.frame}>
        <WebView originWhitelist={['*']} source={{ html: HTML }} onMessage={onMessage} style={styles.webview} nestedScrollEnabled={false} scrollEnabled={false} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  meta: { fontSize: 13, color: '#444', marginBottom: 8 },
  frame: { height: 260, borderRadius: 8, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: '#999' },
  webview: { flex: 1 },
});
