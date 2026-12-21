import { defineConfig } from 'wxt';
import { hostMatches } from './src/model';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    default_locale: 'en',
    name: '__MSG_appName__',
    description: '__MSG_appDescription__',
    permissions: ['sidePanel', 'storage'],
    host_permissions: hostMatches,
    action: {
      default_title: '__MSG_openPanel__',
    },
  },
});
