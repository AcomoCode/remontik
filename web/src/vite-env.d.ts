/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  /** Базовый путь приложения: «/» или «/remontik/» (задаётся через VITE_BASE при сборке). */
  readonly BASE_URL: string;
  /**
   * Базовый адрес API облачных ссылок:
   * не задан — тот же origin (/api/...), «off» — облачные ссылки отключены (статическая сборка без сервера),
   * либо абсолютный URL внешнего сервера, например https://api.example.com.
   */
  readonly VITE_SHARE_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
