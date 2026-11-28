import { registerRootComponent } from 'expo';

// 실험 빌드: App을 바로 등록하지 않고, 오류가 나도 화면에 보여 주는 껍데기로 감싸요 (src/lab/Boot.tsx)
import BootRoot from './src/lab/Boot';

registerRootComponent(BootRoot);
