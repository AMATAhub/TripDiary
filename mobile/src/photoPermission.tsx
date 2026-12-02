/**
 * Android 사진 권한 안내. 웹 첫 화면이 처음 열린 뒤 한 번만 보여요(이미 권한이 있으면 건너뛰어요).
 * 사진 실험 빌드(Galaxy S24)에서, 이 권한(READ_MEDIA_IMAGES + ACCESS_MEDIA_LOCATION)이 있어야
 * WebView 파일 고르기로 올린 사진에 GPS가 남았어요. 권한이 없어도 사진은 그대로 올라가고 위치만 빠져요.
 * iOS는 이 안내를 띄우지 않아요. 앱 안 사진 고르기(usePhotoBridge.ts)를 처음 열 때 시스템 권한 창으로 한 번 물어요.
 */
import { getPermissionsAsync, requestPermissionsAsync, type GranularPermission } from 'expo-media-library';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';

import { Button } from './Button';
import { copy } from './copy';
import { readFlags, writeFlags } from './flags';
import { Sheet } from './Sheet';
import type { Palette } from './theme';

/** app.json의 expo-media-library granularPermissions와 같아야 해요(다르면 요청이 오류로 끝나요) */
const PHOTO_ONLY: GranularPermission[] = ['photo'];
/** 첫 화면이 보인 뒤 잠깐 기다렸다가 띄워요 */
const SHOW_DELAY_MS = 800;

type Step = { kind: 'none' } | { kind: 'ask' } | { kind: 'denied'; canAskAgain: boolean };

export function usePhotoPermissionPrompt(webReady: boolean) {
  const [step, setStep] = useState<Step>({ kind: 'none' });
  const started = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (!webReady || started.current || Platform.OS !== 'android') return;
    started.current = true;
    if (readFlags().photoPermissionAsked) return;
    // 웹 화면이 잠깐 오류로 바뀌어도 한 번 잡은 차례는 그대로 둬요(화면을 떠날 때만 멈춰요)
    timer.current = setTimeout(() => {
      getPermissionsAsync(false, PHOTO_ONLY)
        .then((response) => {
          writeFlags({ photoPermissionAsked: true });
          if (!response.granted && mounted.current) setStep({ kind: 'ask' });
        })
        .catch(() => {
          /* 권한 상태를 읽지 못하면 이번에는 묻지 않아요(다음 실행에 다시 봐요) */
        });
    }, SHOW_DELAY_MS);
  }, [webReady]);

  const allow = () => {
    setStep({ kind: 'none' });
    requestPermissionsAsync(false, PHOTO_ONLY)
      .then((response) => {
        if (!response.granted && mounted.current) setStep({ kind: 'denied', canAskAgain: response.canAskAgain });
      })
      .catch(() => {
        if (mounted.current) setStep({ kind: 'denied', canAskAgain: false });
      });
  };
  const close = () => setStep({ kind: 'none' });
  const openSettings = () => {
    setStep({ kind: 'none' });
    Linking.openSettings().catch(() => {
      /* 설정을 열지 못해도 안내 문구에 경로가 있어요 */
    });
  };

  return { step, allow, close, openSettings };
}

type SheetsProps = ReturnType<typeof usePhotoPermissionPrompt> & { palette: Palette };

export function PhotoPermissionSheets({ step, allow, close, openSettings, palette }: SheetsProps) {
  return (
    <>
      <Sheet visible={step.kind === 'ask'} title={copy.photoSheet.title} body={copy.photoSheet.body} palette={palette} onDismiss={close}>
        <Button label={copy.photoSheet.allow} onPress={allow} palette={palette} />
        <Button label={copy.photoSheet.later} onPress={close} palette={palette} kind="secondary" />
      </Sheet>
      <Sheet visible={step.kind === 'denied'} title={copy.photoDenied.title} body={copy.photoDenied.body} palette={palette} onDismiss={close}>
        {step.kind === 'denied' && !step.canAskAgain ? <Button label={copy.photoDenied.openSettings} onPress={openSettings} palette={palette} /> : null}
        <Button label={copy.photoDenied.ok} onPress={close} palette={palette} kind={step.kind === 'denied' && !step.canAskAgain ? 'secondary' : 'primary'} />
      </Sheet>
    </>
  );
}
