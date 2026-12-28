import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zhCN from './locales/zh-CN';

export type AppLanguagePreference = 'system' | 'zh-CN' | 'zh-TW' | 'en' | 'id' | 'vi';

export function readStoredAppLanguagePreference(): AppLanguagePreference {
  return 'zh-CN';
}

export async function applyAppLanguagePreference(_pref: AppLanguagePreference): Promise<void> {
  await i18n.changeLanguage('zh-CN');
}

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources: {
      'zh-CN': { translation: zhCN },
    },
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    interpolation: { escapeValue: false },
  });
}

export default i18n;
