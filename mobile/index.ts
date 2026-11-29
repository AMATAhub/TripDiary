import { registerRootComponent } from 'expo';

// App을 바로 등록하지 않고, 시작하다 오류가 나도 앱을 닫지 않고 알려 주는 껍데기로 감싸요 (src/Boot.tsx)
import BootRoot from './src/Boot';

// registerRootComponent calls AppRegistry.registerComponent('main', () => BootRoot);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(BootRoot);
