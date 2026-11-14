/** index.html이 preload로 미리 받아 두는 서체 CSS. 두 곳을 같이 고쳐요. */
export const FONT_STYLESHEETS = ['/fonts/pretendard.css', '/fonts/gaegu.css'] as const;

/**
 * 서체 CSS를 렌더를 막지 않는 방식으로 붙여요. index.html의 `<link rel="preload" as="style">`가 이미 받아 둔 것을
 * 그대로 써요(다시 받지 않아요). 이미 붙어 있으면 아무것도 하지 않아요.
 */
export function attachFontStylesheets(doc: Document = document): void {
  for (const href of FONT_STYLESHEETS) {
    const exists = [...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].some((link) => link.getAttribute('href') === href);
    if (exists) continue;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    doc.head.appendChild(link);
  }
}
